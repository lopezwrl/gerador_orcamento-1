"""Scraper Kalunga — periféricos, carregadores, baterias, cabos e suprimentos de TI."""

import re
from urllib.parse import quote
from bs4 import BeautifulSoup

from .errors import BloqueioLoja, pagina_com_bloqueio
from .http_client import requisitar_resiliente

BASE = "https://www.kalunga.com.br"
_RE_PRECO = re.compile(r"R\$\s*([\d\.]+,\d{2})")


def _fmt_brl(valor):
    return f"R$ {valor:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")


def buscar_kalunga(produto):
    termo = (produto or "").strip()
    if not termo:
        return []

    url = f"{BASE}/busca/{quote(termo)}"
    headers = {
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "pt-BR,pt;q=0.9",
        "Referer": BASE + "/",
    }
    produtos = []
    vistos = set()
    try:
        r = requisitar_resiliente(
            "kalunga",
            url,
            headers=headers,
            timeout=12,
            warmup_url=BASE + "/",
        )
        if r.status_code != 200 or not r.text:
            return []

        soup = BeautifulSoup(r.text, "html.parser")
        cards = soup.select(".blocoproduto")
        for card in cards:
            try:
                a = card.select_one("a.blocoproduto__link[href]") or card.select_one("a[href*='/prod/']")
                if not a:
                    continue
                h2 = card.select_one("h2.blocoproduto__title, h2, h3")
                nome = (
                    (a.get("title") or "").strip()
                    or (h2.get_text(" ", strip=True) if h2 else "")
                    or a.get_text(" ", strip=True)
                )
                link = (a.get("href") or "").strip()
                if link.startswith("/"):
                    link = BASE + link
                if not nome or not link or link in vistos:
                    continue

                el_preco = card.select_one(".blocoproduto__price")
                txt_preco = el_preco.get_text(" ", strip=True) if el_preco else card.get_text(" ", strip=True)
                m = _RE_PRECO.search(txt_preco)
                if not m:
                    continue
                preco_float = float(m.group(1).replace(".", "").replace(",", "."))
                if preco_float <= 0:
                    continue

                imagem = ""
                source = card.select_one("picture source[data-srcset], picture source[srcset]")
                if source:
                    srcset = (source.get("data-srcset") or source.get("srcset") or "").strip()
                    imagem = srcset.split(",")[0].split(" ")[0].strip()
                if not imagem:
                    img = card.select_one("img.blocoproduto__image, img")
                    if img:
                        for attr in ("data-src", "src"):
                            cand = (img.get(attr) or "").strip()
                            if cand and not cand.startswith("data:"):
                                imagem = cand
                                break

                vistos.add(link)
                produtos.append({
                    "site": "Kalunga",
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
            raise BloqueioLoja("Kalunga sinalizou bloqueio anti-bot.")
        print(f"[Kalunga] {len(produtos)} produtos extraídos")
        return produtos
    except BloqueioLoja:
        raise
    except Exception as e:
        print(f"[Kalunga] Erro: {e}")
        return []
