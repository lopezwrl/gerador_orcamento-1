from types import SimpleNamespace
import sys

import pytest

from orcatech.scrapers.driver_manager import fechar_driver_silencioso
from orcatech.scrapers.errors import BloqueioLoja
from orcatech.scrapers import http_client


def test_requisitar_resiliente_rotaciona_perfil_e_aquece_cookies(monkeypatch):
    http_client.resetar_sessao("loja_teste")
    chamadas = []
    perfis_usados = []

    class _FakeSession:
        def __init__(self, impersonate):
            self.impersonate = impersonate
            perfis_usados.append(impersonate)

        def get(self, url, **_kwargs):
            chamadas.append((self.impersonate, url))
            if url == "https://loja.test/":
                return SimpleNamespace(status_code=200, text="ok")
            if len(perfis_usados) == 1:
                return SimpleNamespace(status_code=429, text="rate limit")
            return SimpleNamespace(status_code=200, text="ok")

        def close(self):
            pass

    monkeypatch.setitem(
        sys.modules,
        "curl_cffi",
        SimpleNamespace(requests=SimpleNamespace(Session=_FakeSession)),
    )
    monkeypatch.setattr(http_client.time, "sleep", lambda _s: None)

    resp = http_client.requisitar_resiliente(
        "loja_teste",
        "https://loja.test/busca",
        warmup_url="https://loja.test/",
        tentativas=3,
    )

    assert resp.status_code == 200
    assert len(perfis_usados) == 2
    assert perfis_usados[0] != perfis_usados[1]
    assert (perfis_usados[1], "https://loja.test/") in chamadas
    http_client.resetar_sessao("loja_teste")


def test_requisitar_resiliente_levanta_bloqueio_apos_esgotar_tentativas(monkeypatch):
    http_client.resetar_sessao("loja_bloqueada")

    class _FakeSession:
        def __init__(self, impersonate):
            self.impersonate = impersonate

        def get(self, _url, **_kwargs):
            return SimpleNamespace(status_code=403, text="forbidden")

        def close(self):
            pass

    monkeypatch.setitem(
        sys.modules,
        "curl_cffi",
        SimpleNamespace(requests=SimpleNamespace(Session=_FakeSession)),
    )
    monkeypatch.setattr(http_client.time, "sleep", lambda _s: None)

    with pytest.raises(BloqueioLoja):
        http_client.requisitar_resiliente(
            "loja_bloqueada",
            "https://loja.test/busca",
            tentativas=2,
        )
    http_client.resetar_sessao("loja_bloqueada")


def test_fechar_driver_silencioso_evita_duplo_quit():
    chamadas = []

    class _FakeDriver:
        def quit(self):
            chamadas.append("quit")

    drv = _FakeDriver()
    fechar_driver_silencioso(drv)
    drv.quit()
    assert chamadas == ["quit"]
