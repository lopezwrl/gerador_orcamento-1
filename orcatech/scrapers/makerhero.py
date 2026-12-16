"""Scraper MakerHero (ex-FilipeFlop) — eletrônica, placas, baterias, fontes e módulos."""

import re
from urllib.parse import quote_plus
from bs4 import BeautifulSoup

from .errors import BloqueioLoja, pagina_com_bloqueio
from .http_client import requisitar_resiliente

BASE = "https://www.makerhero.com"
_RE_PRECO = re.compile(r"R\$\s*([\d\.]+,\d{2})")


def _fmt_brl(valor):
    return f"R$ {valor:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")


def _parse_brl(texto):
    m = _RE_PRECO.search(texto or "")
    if not m:
        return 0.0
    try:
        return float(m.group(1).replace(".", "").replace(",", "."))
    except ValueError:
        return 0.0


def buscar_makerhero(produto):
    termo = (produto or "").strip()
    if not termo:
        return []

    url = f"{BASE}/?s={quote_plus(termo)}&post_type=product"
    headers = {
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "pt-BR,pt;q=0.9",
        "Referer": BASE + "/",
    }
    produtos = []
    vistos = set()
    try:
        r = requisitar_resiliente(
            "makerhero",
            url,
            headers=headers,
            timeout=12,
            warmup_url=BASE + "/",
        )
        if r.status_code != 200 or not r.text:
            return []

        soup = BeautifulSoup(r.text, "html.parser")
        cards = soup.select("li.product")
        for card in cards:
            try:
                if "outofstock" in (card.get("class") or []):
                    continue
                h2 = card.select_one("h2.woocommerce-loop-product__title, h2, h3")
                a = card.select_one("a.woocommerce-LoopProduct-link[href], a[href*='/produto/']")
                if not a:
                    continue
                nome = (h2.get_text(" ", strip=True) if h2 else "") or (a.get_text(" ", strip=True) or "").strip()
                link = (a.get("href") or "").strip()
                if link.startswith("/"):
                    link = BASE + link
                if not nome or not link or link in vistos:
                    continue

                # Prefere preço PIX quando exibido; senão preço principal
                pix_el = card.select_one(".wc-simulador-parcelas-detalhes-valor .woocommerce-Price-amount")
                main_el = card.select_one(".price .electro-price ins .woocommerce-Price-amount, .price .electro-price .woocommerce-Price-amount, span.price .woocommerce-Price-amount")
                preco_float = _parse_brl(pix_el.get_text(" ", strip=True) if pix_el else "")
                if preco_float <= 0:
                    preco_float = _parse_brl(main_el.get_text(" ", strip=True) if main_el else "")
                if preco_float <= 0:
                    continue

                img = card.select_one("img")
                imagem = ""
                if img:
                    imagem = (img.get("data-src") or img.get("src") or "").strip()
                    if imagem.startswith("data:"):
                        imagem = ""

                vistos.add(link)
                produtos.append({
                    "site": "MakerHero",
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
            raise BloqueioLoja("MakerHero sinalizou bloqueio anti-bot.")
        print(f"[MakerHero] {len(produtos)} produtos extraídos")
        return produtos
    except BloqueioLoja:
        raise
    except Exception as e:
        print(f"[MakerHero] Erro: {e}")
        return []
