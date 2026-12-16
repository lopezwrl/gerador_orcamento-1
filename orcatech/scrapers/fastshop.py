from urllib.parse import quote
from .errors import BloqueioLoja


def _fmt_brl(valor):
    return f"R$ {valor:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")


def buscar_fastshop(produto):
    try:
        from curl_cffi import requests as cffi
    except ImportError:
        return []

    termo = (produto or "").strip()
    if not termo:
        return []

    url = (
        "https://site.fastshop.com.br/api/catalog_system/pub/products/search/"
        f"?ft={quote(termo)}&_from=0&_to=11"
    )
    headers = {
        "Accept": "application/json",
        "Accept-Language": "pt-BR,pt;q=0.9",
        "Referer": "https://site.fastshop.com.br/",
    }
    produtos = []
    try:
        r = cffi.get(url, impersonate="chrome", headers=headers, timeout=12)
        if r.status_code in (403, 429):
            raise BloqueioLoja(f"Fast Shop respondeu HTTP {r.status_code}.")
        if r.status_code not in (200, 206):
            return []

        itens = r.json() or []
        for item in itens:
            try:
                nome = (item.get("productName") or item.get("name") or "").strip()
                if not nome:
                    continue

                link = (item.get("link") or item.get("url") or "").strip()
                if not link:
                    slug = (item.get("linkText") or "").strip()
                    link = f"https://site.fastshop.com.br/{slug}/p" if slug else "https://site.fastshop.com.br"
                elif link.startswith("/"):
                    link = "https://site.fastshop.com.br" + link

                imagem = ""
                melhor_preco = 0.0
                for sku in item.get("items") or []:
                    if not imagem:
                        imgs = sku.get("images") or []
                        if imgs and isinstance(imgs[0], dict):
                            imagem = imgs[0].get("imageUrl") or ""
                    for seller in sku.get("sellers") or []:
                        oferta = seller.get("commertialOffer") or {}
                        qtd = oferta.get("AvailableQuantity", 1)
                        if qtd is not None and qtd <= 0:
                            continue
                        cand = float(oferta.get("spotPrice") or oferta.get("Price") or 0)
                        if cand > 0 and (melhor_preco == 0.0 or cand < melhor_preco):
                            melhor_preco = cand

                if melhor_preco <= 0:
                    low = float(((item.get("priceRange") or {}).get("sellingPrice") or {}).get("lowPrice") or 0)
                    if low > 0:
                        melhor_preco = low

                if melhor_preco <= 0:
                    continue

                produtos.append({
                    "site": "Fast Shop",
                    "nome": nome[:160],
                    "preco_texto": _fmt_brl(melhor_preco),
                    "preco": round(melhor_preco, 2),
                    "imagem": imagem,
                    "link": link,
                    "specs": [],
                })
                if len(produtos) >= 10:
                    break
            except Exception:
                continue
        print(f"[Fast Shop] {len(produtos)} produtos extraídos")
        return produtos
    except BloqueioLoja:
        raise
    except Exception as e:
        print(f"[Fast Shop] Erro: {e}")
        return []
