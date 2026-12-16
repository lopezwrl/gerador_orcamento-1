import re
from urllib.parse import quote_plus
from bs4 import BeautifulSoup
from .errors import BloqueioLoja, pagina_com_bloqueio


def _fmt_brl(valor):
    return f"R$ {valor:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")


def buscar_gigantec(produto):
    try:
        from curl_cffi import requests as cffi
    except ImportError:
        return []

    termo = (produto or "").strip()
    if not termo:
        return []

    url = f"https://www.gigantec.com.br/catalogsearch/result/?q={quote_plus(termo)}"
    headers = {
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "pt-BR,pt;q=0.9",
        "Referer": "https://www.gigantec.com.br/",
    }
    produtos = []
    vistos = set()
    try:
        r = cffi.get(url, impersonate="chrome", headers=headers, timeout=12)
        if r.status_code in (403, 429):
            raise BloqueioLoja(f"Gigantec respondeu HTTP {r.status_code}.")
        if r.status_code != 200 or not r.text:
            return []

        soup = BeautifulSoup(r.text, "html.parser")
        cards = soup.select("li.product-item, .product-item-info")
        for card in cards:
            try:
                a = card.select_one("a.product-item-link") or card.select_one("a[href*='.html']")
                if not a:
                    continue
                nome = a.get_text(" ", strip=True) or (a.get("title") or "").strip()
                link = (a.get("href") or "").strip()
                if link.startswith("/"):
                    link = "https://www.gigantec.com.br" + link
                if not nome or not link or link in vistos:
                    continue

                preco_float = 0.0
                el_amt = card.select_one("[data-price-amount]")
                if el_amt and el_amt.get("data-price-amount"):
                    try:
                        preco_float = float(el_amt["data-price-amount"])
                    except ValueError:
                        preco_float = 0.0
                if preco_float <= 0:
                    el_p = card.select_one("span.price")
                    if el_p:
                        m = re.search(r"([\d\.]+,\d{2})", el_p.get_text(" ", strip=True))
                        if m:
                            preco_float = float(m.group(1).replace(".", "").replace(",", "."))
                if preco_float <= 0:
                    continue

                img = card.select_one("img.product-image-photo") or card.select_one("img")
                imagem = ""
                if img:
                    imagem = (img.get("src") or img.get("data-src") or "").strip()

                vistos.add(link)
                produtos.append({
                    "site": "Gigantec",
                    "nome": nome[:160],
                    "preco_texto": _fmt_brl(preco_float),
                    "preco": round(preco_float, 2),
                    "imagem": imagem,
                    "link": link,
                    "specs": [],
                })
                if len(produtos) >= 10:
                    break
            except Exception:
                continue

        if not produtos and pagina_com_bloqueio(r.text, str(r.url)):
            raise BloqueioLoja("Gigantec sinalizou bloqueio anti-bot.")
        print(f"[Gigantec] {len(produtos)} produtos extraídos")
        return produtos
    except BloqueioLoja:
        raise
    except Exception as e:
        print(f"[Gigantec] Erro: {e}")
        return []
