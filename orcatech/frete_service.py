"""Serviço de CEP, geolocalização e comparação de frete/prazo entre lojas."""

from concurrent.futures import ThreadPoolExecutor
import re
import threading

from .scrapers.http_client import requisitar_resiliente

_CEP_CACHE = {}
_CEP_LOCK = threading.Lock()
_FRETE_SIM_CACHE = {}

_REGIOES_UF = {
    "SP": "Sudeste", "RJ": "Sudeste", "MG": "Sudeste", "ES": "Sudeste",
    "PR": "Sul", "SC": "Sul", "RS": "Sul",
    "DF": "Centro-Oeste", "GO": "Centro-Oeste", "MT": "Centro-Oeste", "MS": "Centro-Oeste",
    "BA": "Nordeste", "SE": "Nordeste", "AL": "Nordeste", "PE": "Nordeste",
    "PB": "Nordeste", "RN": "Nordeste", "CE": "Nordeste", "PI": "Nordeste", "MA": "Nordeste",
    "PA": "Norte", "AP": "Norte", "AM": "Norte", "RR": "Norte",
    "AC": "Norte", "RO": "Norte", "TO": "Norte",
}

_ORIGEM_LOJAS = {
    "Mercado Livre": {"uf": "SP", "vtex": None, "frete_gratis_min": 79.0},
    "Amazon": {"uf": "SP", "vtex": None, "frete_gratis_min": 79.0},
    "KaBuM": {"uf": "ES", "vtex": None, "frete_gratis_min": None},
    "Terabyte": {"uf": "PR", "vtex": None, "frete_gratis_min": None},
    "Gigantec": {"uf": "PR", "vtex": None, "frete_gratis_min": None},
    "MakerHero": {"uf": "SC", "vtex": None, "frete_gratis_min": 299.0},
    "Kalunga": {"uf": "SP", "vtex": None, "frete_gratis_min": 249.0},
    "Gshield": {"uf": "SP", "vtex": None, "frete_gratis_min": 149.0},
    "iBytes": {"uf": "CE", "vtex": "https://www.ibyte.com.br", "frete_gratis_min": None},
    "Fast Shop": {"uf": "SP", "vtex": "https://site.fastshop.com.br", "frete_gratis_min": None},
    "Americanas": {"uf": "SP", "vtex": "https://www.americanas.com.br", "frete_gratis_min": None},
    "AliExpress": {"uf": "INTL", "vtex": None, "frete_gratis_min": 99.0},
}


def normalizar_cep(cep_raw):
    digitos = re.sub(r"\D", "", str(cep_raw or ""))
    return digitos if len(digitos) == 8 else ""


def formatar_cep(cep):
    c = normalizar_cep(cep)
    return f"{c[:5]}-{c[5:]}" if c else ""


def uf_por_cep(cep):
    c = normalizar_cep(cep)
    if not c:
        return "SP", "Sudeste"
    p2 = int(c[:2])
    if 1 <= p2 <= 19:
        uf = "SP"
    elif 20 <= p2 <= 28:
        uf = "RJ"
    elif p2 == 29:
        uf = "ES"
    elif 30 <= p2 <= 39:
        uf = "MG"
    elif 40 <= p2 <= 48:
        uf = "BA"
    elif p2 == 49:
        uf = "SE"
    elif 50 <= p2 <= 56:
        uf = "PE"
    elif p2 == 57:
        uf = "AL"
    elif p2 == 58:
        uf = "PB"
    elif p2 == 59:
        uf = "RN"
    elif 60 <= p2 <= 63:
        uf = "CE"
    elif p2 == 64:
        uf = "PI"
    elif p2 == 65:
        uf = "MA"
    elif 66 <= p2 <= 68:
        uf = "PA"
    elif p2 == 69:
        uf = "AM"
    elif 70 <= p2 <= 73:
        uf = "DF"
    elif 74 <= p2 <= 76:
        uf = "GO"
    elif p2 == 77:
        uf = "TO"
    elif p2 == 78:
        uf = "MT"
    elif p2 == 79:
        uf = "MS"
    elif 80 <= p2 <= 87:
        uf = "PR"
    elif 88 <= p2 <= 89:
        uf = "SC"
    elif 90 <= p2 <= 99:
        uf = "RS"
    else:
        uf = "SP"
    return uf, _REGIOES_UF.get(uf, "Sudeste")


def consultar_cep(cep_raw):
    cep = normalizar_cep(cep_raw)
    if not cep:
        return None
    with _CEP_LOCK:
        if cep in _CEP_CACHE:
            return dict(_CEP_CACHE[cep])

    uf_fallback, regiao_fallback = uf_por_cep(cep)
    dados = {
        "cep": cep,
        "cep_formatado": formatar_cep(cep),
        "cidade": "",
        "uf": uf_fallback,
        "regiao": regiao_fallback,
        "bairro": "",
        "logradouro": "",
    }
    try:
        r = requisitar_resiliente(
            "viacep",
            f"https://viacep.com.br/ws/{cep}/json/",
            headers={"Accept": "application/json"},
            timeout=5,
            tentativas=1,
            levantar_bloqueio=False,
        )
        if r.status_code == 200:
            payload = r.json() or {}
            if not payload.get("erro"):
                uf = (payload.get("uf") or uf_fallback).upper()
                dados.update({
                    "cidade": (payload.get("localidade") or "").strip(),
                    "uf": uf,
                    "regiao": _REGIOES_UF.get(uf, regiao_fallback),
                    "bairro": (payload.get("bairro") or "").strip(),
                    "logradouro": (payload.get("logradouro") or "").strip(),
                })
    except Exception:
        pass

    with _CEP_LOCK:
        _CEP_CACHE[cep] = dict(dados)
    return dados


def cep_por_coordenadas(lat, lon):
    """Resolve latitude/longitude (Geolocation do navegador) para o CEP mais próximo."""
    try:
        lat_f = float(lat)
        lon_f = float(lon)
    except (TypeError, ValueError):
        return None

    try:
        r = requisitar_resiliente(
            "nominatim",
            "https://nominatim.openstreetmap.org/reverse",
            params={
                "format": "jsonv2",
                "lat": f"{lat_f:.6f}",
                "lon": f"{lon_f:.6f}",
                "addressdetails": 1,
                "zoom": 18,
            },
            headers={
                "Accept": "application/json",
                "User-Agent": "OrcaTech/2.0 (comparador-orcamentos)",
            },
            timeout=6,
            tentativas=1,
            levantar_bloqueio=False,
        )
        if r.status_code == 200:
            addr = (r.json() or {}).get("address") or {}
            cep = normalizar_cep(addr.get("postcode"))
            if cep:
                info = consultar_cep(cep)
                if info:
                    if not info["cidade"]:
                        info["cidade"] = (
                            addr.get("city")
                            or addr.get("town")
                            or addr.get("municipality")
                            or ""
                        )
                    return info
    except Exception:
        pass
    return None


def _fmt_brl(valor):
    if valor <= 0:
        return "Grátis"
    return f"R$ {valor:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")


def _parse_shipping_estimate_dias(est):
    m = re.match(r"(\d+)\s*(bd|d|h)", str(est or "").strip().lower())
    if not m:
        return None
    n = int(m.group(1))
    un = m.group(2)
    if un == "h":
        return 1 if n > 12 else 0
    return n


def _simular_vtex(base_url, sku_id, seller_id, cep):
    chave = (base_url, str(sku_id), str(seller_id), cep)
    with _CEP_LOCK:
        if chave in _FRETE_SIM_CACHE:
            return dict(_FRETE_SIM_CACHE[chave])
    try:
        r = requisitar_resiliente(
            f"vtex_frete_{base_url}",
            f"{base_url}/api/checkout/pub/orderForms/simulation?sc=1",
            method="POST",
            headers={"Accept": "application/json", "Content-Type": "application/json"},
            json_body={
                "items": [{"id": str(sku_id), "quantity": 1, "seller": str(seller_id)}],
                "postalCode": cep,
                "country": "BRA",
            },
            timeout=6,
            tentativas=1,
            levantar_bloqueio=False,
        )
        if r.status_code != 200:
            return None
        logistics = (r.json() or {}).get("logisticsInfo") or []
        if not logistics:
            return None
        slas = [
            s for s in (logistics[0].get("slas") or [])
            if s.get("deliveryChannel", "delivery") == "delivery"
        ]
        if not slas:
            slas = logistics[0].get("slas") or []
        if not slas:
            return None

        # Seleciona a opção de entrega de menor valor (tie-break: menor prazo)
        melhor = min(
            slas,
            key=lambda s: (
                float(s.get("price") or 0),
                _parse_shipping_estimate_dias(s.get("shippingEstimate")) or 99,
            ),
        )
        frete_valor = round(float(melhor.get("price") or 0) / 100.0, 2)
        dias = _parse_shipping_estimate_dias(melhor.get("shippingEstimate"))
        if dias is None:
            dias = 5
        prazo_texto = "Chega hoje" if dias == 0 else ("Chega amanhã" if dias == 1 else f"{dias} dias úteis")
        res = {
            "frete_valor": frete_valor,
            "frete_texto": _fmt_brl(frete_valor),
            "prazo_dias": dias,
            "prazo_texto": prazo_texto,
            "frete_origem": "loja",
            "transportadora": (melhor.get("name") or "").strip(),
        }
        with _CEP_LOCK:
            _FRETE_SIM_CACHE[chave] = dict(res)
        return res
    except Exception:
        return None


def _estimar_frete_regional(produto, info_cep):
    site = produto.get("site", "")
    preco = float(produto.get("preco") or 0)
    cfg = _ORIGEM_LOJAS.get(site, {"uf": "SP", "frete_gratis_min": None})
    origem_uf = cfg["uf"]
    dest_uf = info_cep["uf"]
    dest_regiao = info_cep["regiao"]
    origem_regiao = _REGIOES_UF.get(origem_uf, "Sudeste")

    selo = (produto.get("entrega_texto") or "").lower()
    frete_gratis_selo = bool(produto.get("frete_gratis")) or "frete gratis" in selo or "frete grátis" in selo

    if origem_uf == "INTL":
        dias = 18
        prazo_texto = "14–22 dias úteis (Intl)"
        frete_valor = 0.0 if (frete_gratis_selo or preco >= 99.0) else 24.90
        return {
            "frete_valor": frete_valor,
            "frete_texto": _fmt_brl(frete_valor),
            "prazo_dias": dias,
            "prazo_texto": prazo_texto,
            "frete_origem": "estimado",
        }

    if "hoje" in selo:
        dias = 0
        prazo_texto = "Chega hoje"
    elif "amanha" in selo or "amanhã" in selo:
        dias = 1
        prazo_texto = "Chega amanhã"
    elif origem_uf == dest_uf:
        dias = 2
        prazo_texto = "1–2 dias úteis"
    elif origem_regiao == dest_regiao:
        dias = 3
        prazo_texto = "2–4 dias úteis"
    elif {origem_regiao, dest_regiao} <= {"Sudeste", "Sul", "Centro-Oeste"}:
        dias = 5
        prazo_texto = "4–6 dias úteis"
    else:
        dias = 8
        prazo_texto = "6–10 dias úteis"

    if frete_gratis_selo or (cfg.get("frete_gratis_min") and preco >= cfg["frete_gratis_min"]):
        frete_valor = 0.0
    elif origem_uf == dest_uf:
        frete_valor = 14.90
    elif origem_regiao == dest_regiao:
        frete_valor = 21.90
    elif {origem_regiao, dest_regiao} <= {"Sudeste", "Sul", "Centro-Oeste"}:
        frete_valor = 29.90
    else:
        frete_valor = 42.90

    return {
        "frete_valor": round(frete_valor, 2),
        "frete_texto": _fmt_brl(frete_valor),
        "prazo_dias": dias,
        "prazo_texto": prazo_texto,
        "frete_origem": "loja" if (frete_gratis_selo or "amanha" in selo or "amanhã" in selo or "hoje" in selo) else "estimado",
    }


def _resumo_comparacao_frete(produtos):
    validos = [p for p in produtos if (p.get("preco") or 0) > 0 and p.get("total_com_frete") is not None]
    if not validos:
        return None
    mais_barato = min(validos, key=lambda p: (p["total_com_frete"], p.get("prazo_dias", 99)))
    mais_rapido = min(validos, key=lambda p: (p.get("prazo_dias", 99), p["total_com_frete"]))
    diff_valor = round(mais_rapido["total_com_frete"] - mais_barato["total_com_frete"], 2)
    diff_dias = int(mais_barato.get("prazo_dias", 0) - mais_rapido.get("prazo_dias", 0))

    mesmo_item = (
        mais_barato.get("site") == mais_rapido.get("site")
        and mais_barato.get("nome") == mais_rapido.get("nome")
    )
    if mesmo_item or (diff_valor <= 0.01 and diff_dias <= 0):
        resumo = (
            f"Melhor equilíbrio em {mais_barato['site']}: menor total "
            f"({_fmt_brl(mais_barato['total_com_frete'])}) e prazo de {mais_barato['prazo_texto']}."
        )
    else:
        resumo = (
            f"Mais barato: {mais_barato['site']} por {_fmt_brl(mais_barato['total_com_frete'])} "
            f"({mais_barato['prazo_texto']}). "
            f"Mais rápido: {mais_rapido['site']} ({mais_rapido['prazo_texto']}) por "
            f"{_fmt_brl(mais_rapido['total_com_frete'])} (+{_fmt_brl(diff_valor)}"
            + (f", {diff_dias} dia(s) antes" if diff_dias > 0 else "")
            + ")."
        )
    return {
        "mais_barato": {
            "site": mais_barato["site"],
            "nome": mais_barato["nome"],
            "total": mais_barato["total_com_frete"],
            "frete_texto": mais_barato["frete_texto"],
            "prazo_texto": mais_barato["prazo_texto"],
            "prazo_dias": mais_barato["prazo_dias"],
        },
        "mais_rapido": {
            "site": mais_rapido["site"],
            "nome": mais_rapido["nome"],
            "total": mais_rapido["total_com_frete"],
            "frete_texto": mais_rapido["frete_texto"],
            "prazo_texto": mais_rapido["prazo_texto"],
            "prazo_dias": mais_rapido["prazo_dias"],
        },
        "diferenca_valor": diff_valor,
        "diferenca_dias": diff_dias,
        "mesmo_item": mesmo_item,
        "resumo": resumo,
    }


def calcular_frete_produtos(produtos, cep_raw, limite_vtex=8):
    """Enriquece a lista de produtos com frete, prazo e total com frete para o CEP informado."""
    cep_limpo = normalizar_cep(cep_raw)
    info_cep = consultar_cep(cep_limpo) if cep_limpo else None
    if not info_cep:
        return {"cep_info": None, "produtos": list(produtos), "comparacao_frete": None}

    copia = [dict(p) for p in produtos]
    alvos_vtex = []
    for idx, p in enumerate(copia):
        cfg = _ORIGEM_LOJAS.get(p.get("site"), {})
        if cfg.get("vtex") and p.get("sku_id") and p.get("seller_id") and len(alvos_vtex) < limite_vtex:
            alvos_vtex.append((idx, cfg["vtex"], p["sku_id"], p["seller_id"]))

    resultados_vtex = {}
    if alvos_vtex:
        with ThreadPoolExecutor(max_workers=min(6, len(alvos_vtex))) as ex:
            futs = {
                ex.submit(_simular_vtex, base, sku, seller, info_cep["cep"]): idx
                for idx, base, sku, seller in alvos_vtex
            }
            for fut, idx in futs.items():
                try:
                    sim = fut.result(timeout=7)
                    if sim:
                        resultados_vtex[idx] = sim
                except Exception:
                    pass

    for idx, p in enumerate(copia):
        preco = float(p.get("preco") or 0)
        if preco <= 0:
            continue
        info_frete = resultados_vtex.get(idx) or _estimar_frete_regional(p, info_cep)
        p.update(info_frete)
        p["total_com_frete"] = round(preco + info_frete["frete_valor"], 2)
        p["total_com_frete_texto"] = _fmt_brl(p["total_com_frete"])

    return {
        "cep_info": info_cep,
        "produtos": copia,
        "comparacao_frete": _resumo_comparacao_frete(copia),
    }
