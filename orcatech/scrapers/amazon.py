"""
scraping_amazon.py

Duas tentativas, nesta ordem:
  1) Selenium comum em headless (o método original do projeto), com
     timeout maior e user-agent coerente com o Chrome instalado.
  2) Se a 1 não trouxer produtos: undetected-chromedriver com janela
     fora da tela (mesmo método do Mercado Livre), passando antes pela
     home da Amazon e digitando na caixa de pesquisa.

Em qualquer falha, imprime o título da página que a Amazon devolveu e
salva o HTML em instance/debug/ para diagnóstico.
"""
import random
import re
import time
from urllib.parse import quote_plus
from bs4 import BeautifulSoup
from ..paths import DEBUG_DIR

import undetected_chromedriver as uc
from selenium import webdriver
from selenium.webdriver.common.by import By
from selenium.webdriver.common.keys import Keys
from selenium.webdriver.chrome.service import Service
from selenium.webdriver.chrome.options import Options
from selenium.webdriver.support.ui import WebDriverWait
from selenium.webdriver.support import expected_conditions as EC

from .driver_manager import (
    SELENIUM_SEMAPHORE, UC_START_LOCK,
    aplicar_binary_location, aplicar_perfil_temporario,
    versao_principal_chrome, limpar_perfil_temporario, fechar_driver_silencioso,
    iniciar_chrome_ou_edge, criar_driver_edge, localizar_chrome_binary, localizar_edge_binary,
)
from .errors import BloqueioLoja, pagina_com_bloqueio
from .http_client import requisitar_resiliente, resetar_sessao

SELETOR_CARD = "div[data-component-type='s-search-result']"
_RE_PRECO = re.compile(r"([\d\.]+,\d{2})")


def _url_busca(produto):
    return f"https://www.amazon.com.br/s?k={quote_plus(produto)}"


def buscar_amazon(produto):
    try:
        produtos = _buscar_selenium(produto)
    except BloqueioLoja as e:
        print(f"[Amazon] Método primário bloqueado ({e}) — tentando fallback...")
        produtos = []
    if produtos:
        return produtos
    print("[Amazon] Método primário sem resultado — tentando com undetected-chromedriver...")
    return _buscar_uc(produto)


# ───────────────────────── utilidades ─────────────────────────

def _pagina_de_erro(driver):
    """A Amazon devolve 'Algo deu errado' quando desconfia de automação."""
    try:
        t = (driver.title or "").lower()
    except Exception:
        return False
    return "algo deu errado" in t or "something went wrong" in t


def _bloqueada(driver):
    try:
        origem = driver.page_source or ""
        return pagina_com_bloqueio(origem, driver.current_url) or _pagina_de_erro(driver)
    except Exception:
        return False


def _aguardar_resultados(driver, segundos):
    """Espera os cards OU a página de erro. True se há cards."""
    try:
        WebDriverWait(driver, segundos).until(
            lambda d: d.find_elements(By.CSS_SELECTOR, SELETOR_CARD) or _pagina_de_erro(d)
        )
    except Exception:
        pass
    return bool(driver.find_elements(By.CSS_SELECTOR, SELETOR_CARD))


def _diagnosticar(driver, metodo):
    try:
        print(f"[Amazon][DEBUG][{metodo}] URL final: {driver.current_url} | título: {driver.title!r}")
        arquivo_debug = DEBUG_DIR / f"debug_amazon_{metodo}.html"
        with open(arquivo_debug, "w", encoding="utf-8") as f:
            f.write(driver.page_source)
        print(f"[Amazon] HTML de diagnóstico salvo em {arquivo_debug}")
        if "captcha" in driver.page_source.lower():
            print(f"[Amazon][{metodo}] Bloqueio por CAPTCHA detectado.")
        elif _pagina_de_erro(driver):
            print(f"[Amazon][{metodo}] Amazon devolveu 'Algo deu errado' (bloqueio de automação).")
        else:
            print(f"[Amazon][{metodo}] Produtos não carregaram a tempo.")
    except Exception:
        pass


def _extrair_produtos(driver):
    produtos = []
    cards = driver.find_elements(By.CSS_SELECTOR, SELETOR_CARD)
    print(f"[Amazon] {len(cards)} produtos encontrados")

    for card in cards[:10]:
        try:
            nome = card.find_element(By.CSS_SELECTOR, "h2 span").text

            try:
                inteiro = card.find_element(
                    By.CSS_SELECTOR, ".a-price-whole"
                ).text.replace('.', '').replace(',', '')
                try:
                    centavos = card.find_element(By.CSS_SELECTOR, ".a-price-fraction").text
                except Exception:
                    centavos = "00"
                preco_float = float(f"{inteiro}.{centavos}")
                preco_texto = f"R$ {inteiro},{centavos}"
            except Exception:
                preco_float = 0.0
                preco_texto = "R$ --"

            try:
                href = card.find_element(By.CSS_SELECTOR, "h2 a").get_attribute("href")
                if href.startswith("/"):
                    href = "https://www.amazon.com.br" + href
            except Exception:
                href = "https://www.amazon.com.br"

            try:
                imagem = card.find_element(By.CSS_SELECTOR, "img.s-image").get_attribute("src")
            except Exception:
                imagem = ""

            try:
                avaliacao = card.find_element(By.CSS_SELECTOR, "span.a-icon-alt").text
            except Exception:
                avaliacao = ""

            produtos.append({
                "site": "Amazon",
                "nome": nome,
                "preco_texto": preco_texto,
                "preco": preco_float,
                "imagem": imagem,
                "link": href,
                "specs": [avaliacao] if avaliacao else [],
            })
        except Exception:
            pass
    return produtos


def _fechar(driver):
    fechar_driver_silencioso(driver)


# ───────────────── método 1: HTTP TLS Chrome (curl_cffi) + fallback Selenium ─────────────────

def _parse_html_amazon(html):
    soup = BeautifulSoup(html, "html.parser")
    cards = [
        c for c in soup.select("div[data-component-type]")
        if c.get("data-component-type") == "s-search-result"
    ]
    print(f"[Amazon] {len(cards)} produtos encontrados (HTML)")
    produtos = []
    for card in cards[:12]:
        try:
            h2 = card.select_one("h2 span") or card.select_one("h2")
            nome = h2.get_text(" ", strip=True) if h2 else ""
            if not nome:
                continue

            preco_float = 0.0
            preco_texto = "R$ --"
            off = card.select_one(".a-price .a-offscreen")
            if off:
                m = _RE_PRECO.search(off.get_text(" ", strip=True))
                if m:
                    preco_float = float(m.group(1).replace(".", "").replace(",", "."))
                    preco_texto = f"R$ {m.group(1)}"
            if preco_float <= 0:
                w = card.select_one(".a-price-whole")
                f = card.select_one(".a-price-fraction")
                inteiro = re.sub(r"[^\d]", "", w.get_text(strip=True)) if w else ""
                centavos = re.sub(r"[^\d]", "", f.get_text(strip=True)) if f else "00"
                if inteiro:
                    centavos = (centavos or "00")[:2].ljust(2, "0")
                    preco_float = float(f"{inteiro}.{centavos}")
                    preco_texto = f"R$ {int(inteiro):,}".replace(",", ".") + f",{centavos}"

            href = "https://www.amazon.com.br"
            a = card.select_one("h2 a[href]") or card.select_one("a.a-link-normal[href]")
            asin = (card.get("data-asin") or "").strip()
            raw_href = (a.get("href") if a else "") or ""
            if raw_href.startswith("/sspa/click") and asin:
                href = f"https://www.amazon.com.br/dp/{asin}"
            elif raw_href:
                href = raw_href if raw_href.startswith("http") else "https://www.amazon.com.br" + raw_href
            elif asin:
                href = f"https://www.amazon.com.br/dp/{asin}"

            img = card.select_one("img.s-image")
            imagem = (img.get("src") or "") if img else ""
            av = card.select_one("span.a-icon-alt")
            avaliacao = av.get_text(strip=True) if av else ""

            if preco_float > 0:
                produtos.append({
                    "site": "Amazon",
                    "nome": nome[:200],
                    "preco_texto": preco_texto,
                    "preco": preco_float,
                    "imagem": imagem,
                    "link": href,
                    "specs": [avaliacao] if avaliacao else [],
                })
                if len(produtos) >= 10:
                    break
        except Exception:
            continue
    return produtos


def _buscar_curl_cffi(produto):
    headers = {
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
        "Accept-Language": "pt-BR,pt;q=0.9,en-US;q=0.8",
        "Referer": "https://www.amazon.com.br/",
    }
    try:
        for tentativa in range(2):
            r = requisitar_resiliente(
                "amazon",
                "https://www.amazon.com.br/s",
                params={"k": produto},
                headers=headers,
                timeout=12,
                warmup_url="https://www.amazon.com.br/",
                tentativas=2,
                levantar_bloqueio=False,
            )
            html = r.text or ""
            baixo = html.lower()
            bloqueio_explicito = (
                pagina_com_bloqueio(html, str(getattr(r, "url", "")))
                or "algo deu errado" in baixo
                or "something went wrong" in baixo
            )
            if r.status_code in (403, 429, 503) and "s-search-result" not in html:
                resetar_sessao("amazon")
                if bloqueio_explicito:
                    raise BloqueioLoja("Amazon sinalizou bloqueio anti-bot.")
                time.sleep(0.4)
                continue
            produtos = _parse_html_amazon(html)
            if produtos:
                return produtos
            if bloqueio_explicito:
                resetar_sessao("amazon")
                try:
                    with open(DEBUG_DIR / "debug_amazon_cffi.html", "w", encoding="utf-8") as f:
                        f.write(html)
                except Exception:
                    pass
                raise BloqueioLoja("Amazon sinalizou bloqueio anti-bot.")
            if tentativa == 0:
                time.sleep(0.4)
        return []
    except ImportError:
        return None
    except BloqueioLoja:
        raise
    except Exception as e:
        print(f"[Amazon] Erro curl_cffi: {e}")
        return []


def _buscar_selenium(produto):
    cffi_res = _buscar_curl_cffi(produto)
    if cffi_res:
        return cffi_res
    if cffi_res is not None:
        return []

    options = Options()
    options.add_argument("--headless=new")
    options.add_argument("--disable-gpu")
    options.add_argument("--no-sandbox")
    options.add_argument("--window-size=1920,1080")
    options.add_argument("--lang=pt-BR")
    options.add_argument("--disable-blink-features=AutomationControlled")
    options.add_experimental_option("excludeSwitches", ["enable-automation"])
    options.add_experimental_option("useAutomationExtension", False)

    # User-agent com a MESMA versão do Chrome instalado (um UA de versão
    # diferente da real, ou "HeadlessChrome", é sinal de robô).
    versao = versao_principal_chrome() or 120
    options.add_argument(
        "user-agent=Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        f"AppleWebKit/537.36 (KHTML, like Gecko) Chrome/{versao}.0.0.0 Safari/537.36"
    )

    aplicar_binary_location(options)
    aplicar_perfil_temporario(options)

    driver = None
    opts_ativos = options
    try:
        with SELENIUM_SEMAPHORE:
            driver, opts_ativos = iniciar_chrome_ou_edge(options, headless=True)
            driver.set_page_load_timeout(35)
            driver.get(_url_busca(produto))

            if not _aguardar_resultados(driver, 15):
                _diagnosticar(driver, "selenium")
                if _bloqueada(driver):
                    raise BloqueioLoja("Amazon sinalizou bloqueio anti-bot.")
                return []
            return _extrair_produtos(driver)
    except BloqueioLoja:
        raise
    except Exception as e:
        print(f"[Amazon] Erro geral (selenium): {e}")
        return []
    finally:
        _fechar(driver)
        limpar_perfil_temporario(opts_ativos)


# ───────────────── método 2: undetected-chromedriver ─────────────────

def _buscar_uc(produto):
    options = uc.ChromeOptions()
    options.add_argument("--window-size=1920,1080")
    options.add_argument("--lang=pt-BR")
    options.add_argument("--disable-notifications")
    options.add_argument("--window-position=-2400,-2400")

    driver = None
    edge_opts = None
    try:
        with SELENIUM_SEMAPHORE:
            if not localizar_chrome_binary() and localizar_edge_binary():
                print("[Amazon] Chrome não encontrado — usando fallback Microsoft Edge...")
                driver, edge_opts = criar_driver_edge(headless=False, oculto_fora_tela=True)
            else:
                try:
                    with UC_START_LOCK:
                        driver = uc.Chrome(
                            options=options, headless=False, use_subprocess=True,
                            version_main=versao_principal_chrome(),
                        )
                except Exception as exc_uc:
                    if not localizar_edge_binary():
                        raise exc_uc
                    print(f"[Amazon] Chrome falhou ({exc_uc}) — usando fallback Microsoft Edge...")
                    driver, edge_opts = criar_driver_edge(headless=False, oculto_fora_tela=True)
            driver.set_page_load_timeout(40)

            url = _url_busca(produto)

            # Aquecimento: home primeiro (sessão de visitante) e busca pela caixa
            # de pesquisa, como uma pessoa faria.
            driver.get("https://www.amazon.com.br/")
            time.sleep(random.uniform(1.5, 2.5))
            try:
                caixa = WebDriverWait(driver, 8).until(
                    EC.element_to_be_clickable((By.ID, "twotabsearchtextbox"))
                )
                caixa.clear()
                caixa.send_keys(produto)
                time.sleep(random.uniform(0.3, 0.7))
                caixa.send_keys(Keys.ENTER)
            except Exception:
                driver.get(url)

            for tentativa in range(2):
                if _aguardar_resultados(driver, 12):
                    return _extrair_produtos(driver)
                if tentativa == 0:
                    print(f"[Amazon] uc tentativa {tentativa + 1} sem resultados "
                          f"(título: {driver.title!r}) — tentando de novo...")
                    time.sleep(random.uniform(2.0, 3.0))
                    driver.get(url)

            _diagnosticar(driver, "uc")
            if _bloqueada(driver):
                raise BloqueioLoja("Amazon sinalizou bloqueio anti-bot.")
            return []
    except BloqueioLoja:
        raise
    except Exception as e:
        print(f"[Amazon] Erro geral (uc): {e}")
        return []
    finally:
        _fechar(driver)
        if edge_opts is not None:
            limpar_perfil_temporario(edge_opts)