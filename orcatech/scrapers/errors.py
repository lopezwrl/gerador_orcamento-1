import re

_MARCADORES_BLOQUEIO = (
    "access denied",
    "too many requests",
    "verify you are human",
    "are you a human",
    "robot check",
    "temporarily blocked",
    "unusual traffic",
)
_RE_BLOCO_SCRIPT_STYLE = re.compile(
    r"<(script|style)\b[^>]*>.*?</\1>|<!--.*?-->",
    re.IGNORECASE | re.DOTALL,
)
_RE_TAG_HTML = re.compile(r"<[^>]+>")
_RE_PALAVRA_CAPTCHA = re.compile(r"\bcaptcha\b", re.IGNORECASE)


class BloqueioLoja(RuntimeError):
    """A loja indicou explicitamente um bloqueio ou uma verificação anti-bot."""


def pagina_com_bloqueio(html, url=""):
    endereco = (url or "").casefold()
    if any(
        marcador in endereco
        for marcador in ("account-verification", "captcha", "blocked")
    ):
        return True

    # Ignora scripts/estilos (ex.: configs de reCAPTCHA de login em lojas Magento)
    # para não confundir página normal de busca sem resultados com bloqueio anti-bot.
    sem_scripts = _RE_BLOCO_SCRIPT_STYLE.sub(" ", html or "")
    texto_visivel = _RE_TAG_HTML.sub(" ", sem_scripts).casefold()
    if _RE_PALAVRA_CAPTCHA.search(texto_visivel):
        return True
    return any(marcador in texto_visivel for marcador in _MARCADORES_BLOQUEIO)
