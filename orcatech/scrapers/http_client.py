"""Cliente HTTP compartilhado com persistência de cookies, rotação de perfil TLS e retry com jitter."""

import random
import threading
import time

from .errors import BloqueioLoja

_PERFIS_TLS = ("chrome146", "chrome142", "chrome136", "chrome131", "edge101")
_STATUS_BLOQUEIO = (403, 429)
_STATUS_RETENTAR = (403, 429, 503)

_SESSOES = {}
_SESSOES_LOCK = threading.Lock()
_LOJA_LOCKS = {}


def _lock_loja(loja_id):
    with _SESSOES_LOCK:
        lock = _LOJA_LOCKS.get(loja_id)
        if lock is None:
            lock = threading.Lock()
            _LOJA_LOCKS[loja_id] = lock
        return lock


def _nova_sessao(cffi, perfil):
    return cffi.Session(impersonate=perfil)


def _obter_sessao(cffi, loja_id, forcar_nova=False, perfil_idx=0):
    perfil = _PERFIS_TLS[perfil_idx % len(_PERFIS_TLS)]
    with _SESSOES_LOCK:
        entrada = _SESSOES.get(loja_id)
        if forcar_nova or entrada is None:
            if entrada is not None:
                try:
                    entrada[0].close()
                except Exception:
                    pass
            sess = _nova_sessao(cffi, perfil)
            _SESSOES[loja_id] = (sess, perfil)
            return sess, perfil
        return entrada


def resetar_sessao(loja_id):
    """Descarta a sessão persistida de uma loja (ex.: após bloqueio)."""
    with _SESSOES_LOCK:
        entrada = _SESSOES.pop(loja_id, None)
    if entrada is not None:
        try:
            entrada[0].close()
        except Exception:
            pass


def requisitar_resiliente(
    loja_id,
    url,
    *,
    method="GET",
    params=None,
    headers=None,
    json_body=None,
    timeout=12,
    warmup_url=None,
    tentativas=3,
    allow_redirects=True,
    levantar_bloqueio=True,
):
    """
    Executa uma requisição HTTP usando curl_cffi com sessão persistente por loja.

    Em caso de HTTP 403/429/503 ou erro transitório de rede, aguarda com jitter,
    rotaciona o perfil TLS do navegador, opcionalmente aquece os cookies na
    `warmup_url` e tenta novamente antes de sinalizar BloqueioLoja.
    """
    from curl_cffi import requests as cffi

    base_headers = {
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
        "Accept-Language": "pt-BR,pt;q=0.9,en-US;q=0.8",
    }
    if headers:
        base_headers.update(headers)

    lock = _lock_loja(loja_id)
    ultimo_status = None
    ultimo_erro = None

    with lock:
        for tentativa in range(max(1, tentativas)):
            sess, _ = _obter_sessao(
                cffi,
                loja_id,
                forcar_nova=(tentativa > 0),
                perfil_idx=tentativa,
            )
            if tentativa > 0 and warmup_url:
                try:
                    sess.get(
                        warmup_url,
                        headers=base_headers,
                        timeout=min(timeout, 8),
                        allow_redirects=True,
                    )
                    time.sleep(random.uniform(0.25, 0.55))
                except Exception:
                    pass

            try:
                kwargs = {
                    "params": params,
                    "headers": base_headers,
                    "timeout": timeout,
                    "allow_redirects": allow_redirects,
                }
                if json_body is not None:
                    kwargs["json"] = json_body
                if method.upper() == "POST":
                    resp = sess.post(url, **kwargs)
                else:
                    resp = sess.get(url, **kwargs)
                ultimo_status = resp.status_code

                if resp.status_code not in _STATUS_RETENTAR:
                    return resp

                resetar_sessao(loja_id)
            except Exception as exc:
                ultimo_erro = exc
                resetar_sessao(loja_id)

            if tentativa + 1 < tentativas:
                time.sleep(random.uniform(0.5, 1.2) * (tentativa + 1))

    if ultimo_status in _STATUS_BLOQUEIO and levantar_bloqueio:
        raise BloqueioLoja(f"{loja_id} respondeu HTTP {ultimo_status}.")
    if ultimo_erro is not None:
        raise ultimo_erro
    return resp
