"""
Orquestrador de provedores oficiais, feeds de afiliados e Circuit Breaker por loja.

Prioridade de coleta:
  1. API Oficial (Mercado Livre Developers OAuth / Amazon PA-API 5.0), se configurada no .env
  2. Feed de Afiliados (CSV/JSON), se configurado no .env
  3. Scraper local existente como fallback (protegido por Circuit Breaker)
"""

import os
import threading
import time

from . import affiliate_feed, amazon_paapi, mercadolivre_api


class CircuitBreaker:
    """Pausa temporariamente uma loja que apresentou bloqueios repetidos."""

    def __init__(self, falhas_para_abrir=2, cooldown_segundos=180):
        self.falhas_para_abrir = falhas_para_abrir
        self.cooldown_segundos = cooldown_segundos
        self._lock = threading.Lock()
        self._estados = {}

    def _cooldown(self):
        try:
            return max(
                30,
                int(os.environ.get("CIRCUIT_BREAKER_COOLDOWN_SEGUNDOS", str(self.cooldown_segundos))),
            )
        except ValueError:
            return self.cooldown_segundos

    def esta_aberto(self, loja):
        with self._lock:
            st = self._estados.get(loja)
            if not st:
                return False
            if st["aberto_ate"] > time.time():
                return True
            st["aberto_ate"] = 0.0
            return False

    def tempo_restante(self, loja):
        with self._lock:
            st = self._estados.get(loja)
            if not st:
                return 0
            restante = int(st["aberto_ate"] - time.time())
            return max(0, restante)

    def registrar_sucesso(self, loja):
        with self._lock:
            self._estados[loja] = {"falhas": 0, "aberto_ate": 0.0}

    def registrar_bloqueio(self, loja):
        with self._lock:
            st = self._estados.setdefault(loja, {"falhas": 0, "aberto_ate": 0.0})
            st["falhas"] += 1
            if st["falhas"] >= self.falhas_para_abrir:
                st["aberto_ate"] = time.time() + self._cooldown()

    def estado(self, loja):
        restante = self.tempo_restante(loja)
        with self._lock:
            falhas = self._estados.get(loja, {}).get("falhas", 0)
        return {
            "aberto": restante > 0,
            "falhas": falhas,
            "restante_seg": restante,
        }

    def resetar(self):
        with self._lock:
            self._estados.clear()


circuit_breaker = CircuitBreaker()


def fallback_scraper_ativo():
    return os.environ.get("PROVIDER_FALLBACK_SCRAPER", "true").strip().lower() not in {
        "0", "false", "no", "nao", "off"
    }


def buscar_com_provider_oficial(nome_loja, produto):
    """
    Tenta buscar via API oficial se configurada para `nome_loja`.
    Retorna:
      - list[dict] quando um provider oficial está configurado e respondeu.
      - None quando não há provider oficial configurado (comparador segue para o scraper).
    """
    if nome_loja == "mercadolivre" and mercadolivre_api.configurado():
        return mercadolivre_api.buscar_mercadolivre_api(produto)
    if nome_loja == "amazon" and amazon_paapi.configurado():
        return amazon_paapi.buscar_amazon_paapi(produto)
    return None


def buscar_feed_afiliados_ativo(produto):
    """Retorna ofertas do feed de afiliados caso configurado no ambiente."""
    if not affiliate_feed.configurado():
        return []
    return affiliate_feed.buscar_feed_afiliados(produto)


_LOJAS_META = [
    ("kabum", "KaBuM", "kabum", "Next.js JSON"),
    ("terabyte", "Terabyte", "terabyte", "HTTP Direto"),
    ("ibyte", "iBytes", "ibytes", "API VTEX"),
    ("amazon", "Amazon", "amazon", "HTTP Direto"),
    ("americanas", "Americanas", "americanas", "API VTEX"),
    ("mercadolivre", "Mercado Livre", "mercadolivre", "Scraper"),
    ("gshield", "Gshield", "gshield", "Acessórios"),
    ("aliexpress", "AliExpress", "aliexpress", "Internacional"),
    ("fastshop", "Fast Shop", "fastshop", "API VTEX"),
    ("gigantec", "Gigantec", "gigantec", "Hardware"),
    ("makerhero", "MakerHero", "makerhero", "Eletrônica"),
    ("kalunga", "Kalunga", "kalunga", "Periféricos"),
]


def status_fontes():
    """Retorna o modo de coleta ativo e saúde do circuit breaker para cada loja."""
    fontes = []
    for loja_id, nome, logo_slug, modo_padrao in _LOJAS_META:
        oficial = False
        modo = modo_padrao
        if loja_id == "mercadolivre" and mercadolivre_api.configurado():
            oficial = True
            modo = "API Oficial"
        elif loja_id == "amazon" and amazon_paapi.configurado():
            oficial = True
            modo = "PA-API 5.0"
        elif loja_id == "ibyte":
            oficial = True

        cb = circuit_breaker.estado(loja_id)
        fontes.append({
            "id": loja_id,
            "nome": nome,
            "logo": logo_slug,
            "modo": modo,
            "oficial": oficial,
            "pausada": cb["aberto"],
            "restante_seg": cb["restante_seg"],
        })

    if affiliate_feed.configurado():
        fontes.append({
            "id": "affiliate_feed",
            "nome": "Feed Parceiros",
            "logo": "",
            "modo": "Feed Afiliado",
            "oficial": True,
            "pausada": False,
            "restante_seg": 0,
        })
    return fontes
