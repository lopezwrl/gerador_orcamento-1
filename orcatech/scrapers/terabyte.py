from bs4 import BeautifulSoup
from selenium import webdriver
from selenium.webdriver.common.by import By
from selenium.webdriver.chrome.service import Service
from selenium.webdriver.chrome.options import Options
from selenium.webdriver.support.ui import WebDriverWait
from selenium.webdriver.support import expected_conditions as EC
from .driver_manager import (
    obter_driver_path, aplicar_binary_location, aplicar_perfil_temporario,
    aplicar_flags_economia_memoria, SELENIUM_SEMAPHORE, versao_principal_chrome,
    limpar_perfil_temporario,
)
from .errors import BloqueioLoja, pagina_com_bloqueio
from urllib.parse import quote_plus
import re
import time


def _fmt_brl(valor):
    return f"R$ {valor:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")


def _buscar_terabyte_http(produto):
    try:
        from curl_cffi import requests as cffi
    except ImportError:
        return None

    url = f"https://www.terabyteshop.com.br/busca?str={quote_plus(produto.strip())}"
    headers = {
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "pt-BR,pt;q=0.9,en-US;q=0.8",
    }
    try:
        r = cffi.get(url, impersonate="chrome", headers=headers, timeout=12)
        if r.status_code in (403, 429):
            raise BloqueioLoja(f"Terabyte respondeu HTTP {r.status_code}.")
        if r.status_code != 200 or not r.text:
            return []

        soup = BeautifulSoup(r.text, "html.parser")
        cards = (
            soup.select("#prodarea .product-item")
            or soup.select(".product-item")
            or soup.select("div.pbox")
        )
        produtos = []
        vistos = set()
        for card in cards:
            if card.get("data-tss-estoque") == "0":
                continue

            nome = ""
            a_nome = card.select_one("a.product-item__name")
            if a_nome:
                nome = a_nome.get_text(" ", strip=True) or (a_nome.get("title") or "").strip()
            if not nome:
                el = card.select_one("span.prod-name, h2, h3, a[title]")
                if el:
                    nome = el.get_text(" ", strip=True) or (el.get("title") or "").strip()
            if not nome or len(nome) <= 3:
                continue

            preco_float = 0.0
            preco_texto = "R$ --"
            raw_tss = (card.get("data-tss-price") or "").strip()
            if raw_tss:
                try:
                    preco_float = float(raw_tss)
                    if preco_float > 0:
                        preco_texto = _fmt_brl(preco_float)
                except ValueError:
                    preco_float = 0.0
            if preco_float <= 0:
                txt = card.get_text(" ", strip=True)
                m = re.search(r"por:\s*R\$\s*([\d\.]+,\d{2})", txt, re.I) or re.search(r"R\$\s*([\d\.]+,\d{2})", txt)
                if m:
                    preco_float = float(m.group(1).replace(".", "").replace(",", "."))
                    preco_texto = _fmt_brl(preco_float)
            if preco_float <= 0:
                continue

            link = "https://www.terabyteshop.com.br"
            a_link = card.select_one("a.product-item__name[href]") or card.select_one("a[href*='/produto/']") or card.select_one("a[href]")
            if a_link and a_link.get("href"):
                href = a_link["href"].strip()
                link = href if href.startswith("http") else "https://www.terabyteshop.com.br" + href
            if link in vistos:
                continue
            vistos.add(link)

            imagem = ""
            img = card.select_one("img.image-thumbnail") or card.select_one("img")
            if img:
                imagem = (img.get("src") or img.get("data-src") or "").strip()

            produtos.append({
                "site": "Terabyte",
                "nome": nome[:140],
                "preco_texto": preco_texto,
                "preco": preco_float,
                "imagem": imagem,
                "link": link,
                "specs": [],
            })
            if len(produtos) >= 10:
                break

        if not produtos and pagina_com_bloqueio(r.text, str(r.url)):
            raise BloqueioLoja("Terabyte sinalizou bloqueio anti-bot.")
        print(f"[Terabyte HTTP] {len(produtos)} produtos extraídos")
        return produtos
    except BloqueioLoja:
        raise
    except Exception as e:
        print(f"[Terabyte HTTP] Erro: {e}")
        return []


def buscar_terabyte(produto):
    try:
        http_res = _buscar_terabyte_http(produto)
        if http_res:
            return http_res
    except BloqueioLoja:
        pass
    with SELENIUM_SEMAPHORE:
        return _buscar_terabyte(produto)


def _buscar_terabyte(produto):
    options = Options()
    options.add_argument("--headless=new")
    options.add_argument("--disable-gpu")
    options.add_argument("--no-sandbox")
    options.add_argument("--disable-dev-shm-usage")
    options.add_argument("--window-size=1920,1080")
    options.add_argument("--disable-blink-features=AutomationControlled")
    options.add_argument("--disable-notifications")
    options.add_experimental_option("excludeSwitches", ["enable-automation", "enable-logging"])
    options.add_experimental_option("useAutomationExtension", False)
    v = versao_principal_chrome() or 124
    options.add_argument(
        "user-agent=Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        f"Chrome/{v}.0.0.0 Safari/537.36"
    )
    aplicar_binary_location(options)
    aplicar_perfil_temporario(options)
    aplicar_flags_economia_memoria(options)

    driver = None
    produtos = []

    try:
        driver = webdriver.Chrome(
            service=Service(obter_driver_path()),
            options=options
        )
        driver.set_page_load_timeout(35)
        driver.execute_script(
            "Object.defineProperty(navigator, 'webdriver', {get: () => undefined});"
        )
        url = f"https://www.terabyteshop.com.br/busca?str={quote_plus(produto.strip())}"
        print(f"[Terabyte] Acessando: {url}")
        driver.get(url)

        seletores_espera = [
            "div.product-item",
            "div.pbox",
            "li.product-item",
            "div[class*='pbox']",
            "div[id*='product']",
        ]

        cards = []
        combinado = ", ".join(seletores_espera)
        try:
            WebDriverWait(driver, 12).until(
                EC.presence_of_element_located((By.CSS_SELECTOR, combinado))
            )
            for sel in seletores_espera:
                found = driver.find_elements(By.CSS_SELECTOR, sel)
                if found:
                    cards = found
                    break
        except Exception:
            cards = []

        if not cards:
            driver.execute_script("window.scrollTo(0, 900);")
            time.sleep(1.5)
            cards = driver.find_elements(By.CSS_SELECTOR, "div.pbox, div.product-item")

        for card in cards[:16]:
            try:
                if card.get_attribute("data-tss-estoque") == "0":
                    continue

                nome = ""
                for sel in [
                    "a.product-item__name h2", "a.product-item__name", "span.prod-name", "h2", "h3",
                    "span[class*='name']", "a[class*='name']", "p[class*='name']",
                ]:
                    try:
                        nome = card.find_element(By.CSS_SELECTOR, sel).text.strip()
                        if nome and len(nome) > 3:
                            break
                    except Exception:
                        continue
                if not nome or len(nome) <= 3:
                    nome = card.get_attribute("title") or ""
                if not nome or len(nome) <= 3:
                    continue

                preco_float = 0.0
                preco_texto = "R$ --"
                raw_tss = (card.get_attribute("data-tss-price") or "").strip()
                if raw_tss:
                    try:
                        preco_float = float(raw_tss)
                        if preco_float > 0:
                            preco_texto = _fmt_brl(preco_float)
                    except ValueError:
                        preco_float = 0.0

                if preco_float == 0.0:
                    m = re.search(r"por:\s*R\$\s*([\d\.]+,\d{2})", card.text, re.I) or re.search(r"R\$\s*([\d\.]+,\d{2})", card.text)
                    if m:
                        try:
                            preco_float = float(m.group(1).replace(".", "").replace(",", "."))
                            preco_texto = _fmt_brl(preco_float)
                        except Exception:
                            pass

                link = "https://www.terabyteshop.com.br"
                try:
                    href = card.find_element(By.TAG_NAME, "a").get_attribute("href") or ""
                    if href:
                        link = href if href.startswith("http") else "https://www.terabyteshop.com.br" + href
                except Exception:
                    pass

                imagem = ""
                try:
                    img = card.find_element(By.TAG_NAME, "img")
                    imagem = img.get_attribute("src") or img.get_attribute("data-src") or ""
                except Exception:
                    pass

                if nome and preco_float > 0:
                    produtos.append({
                        "site": "Terabyte",
                        "nome": nome[:140],
                        "preco_texto": preco_texto,
                        "preco": preco_float,
                        "imagem": imagem,
                        "link": link,
                        "specs": [],
                    })
                    if len(produtos) >= 10:
                        break
            except Exception:
                pass

        if not produtos and pagina_com_bloqueio(driver.page_source, driver.current_url):
            raise BloqueioLoja("Terabyte sinalizou bloqueio anti-bot.")

    except BloqueioLoja:
        raise
    except Exception as e:
        print(f"[Terabyte] Erro geral: {e}")

    finally:
        if driver:
            try:
                driver.quit()
            except Exception:
                pass
        limpar_perfil_temporario(options)

    print(f"[Terabyte] {len(produtos)} produtos extraídos")
    return produtos
