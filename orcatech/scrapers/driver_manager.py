"""
driver_manager.py
Usa o chromedriver.exe local da pasta do projeto.
Sem download automático desnecessário.

CORREÇÃO DESTA VERSÃO:
  - Removido _service_cache: um objeto Service não pode ser reutilizado
    entre chamadas — depois de encerrado (driver.quit()), ele fica em
    estado inválido e a próxima thread que tentar usá-lo abre uma janela
    Chrome órfã ou trava silenciosamente. Cada _driver() no scraper
    deve criar seu próprio Service via obter_driver_path().
  - pre_aquecer() mantido: só resolve o caminho do binário, não abre
    nenhuma janela Chrome — seguro chamar no __main__ do app.py.
"""

import os
import shutil
import tempfile
import threading
from pathlib import Path

_PASTA_PROJETO      = Path(__file__).parent
_CHROMEDRIVER_LOCAL = _PASTA_PROJETO / "chromedriver.exe"

_path_cache  = None
_edge_path_cache = None
_binary_cache = None
_edge_binary_cache = None
_lock        = threading.Lock()

# ─────────────────────────────────────────────────────────────────────────
# LIMITADOR DE CONCORRÊNCIA DO SELENIUM
#
# Problema observado: quando várias lojas baseadas em Selenium (Mercado
# Livre, Amazon, Terabyte, Americanas) sobem ao mesmo tempo via
# ThreadPoolExecutor, os processos chromedriver.exe tentam iniciar no
# MESMO instante. Isso já causou dois sintomas diferentes:
#   1) "unexpectedly exited. Status code was: 3221225773" (0xC0000005)
#   2) "DevToolsActivePort file doesn't exist" + WinError 1455
#      ("O arquivo de paginação é muito pequeno") — este último é um
#      erro do PRÓPRIO WINDOWS: a memória virtual da máquina não aguenta
#      abrir vários processos Chrome completos ao mesmo tempo.
#
# Solução: um semáforo global que permite só 1 navegador Selenium aberto
# por vez. As lojas via requests (Buscapé, Zoom, Bondfaro, iBytes,
# Gshield, KaBuM) não usam Selenium e continuam 100% em paralelo, sem
# qualquer limitação — só as 4 que abrem navegador ficam em fila.
#
# Isso deixa a busca alguns segundos mais lenta, mas evita o crash.
# Se AINDA travar mesmo com 1 por vez, o problema é o arquivo de
# paginação do Windows estar pequeno demais (ver README/orientação
# passada junto com este arquivo).
# ─────────────────────────────────────────────────────────────────────────
SELENIUM_SEMAPHORE = threading.Semaphore(2)

# O undetected-chromedriver "remenda" o chromedriver.exe em disco ao iniciar.
# Dois uc.Chrome() iniciando ao mesmo tempo (ex: Mercado Livre + Amazon)
# disputam esse arquivo (PermissionError / WinError 32). Este lock serializa
# só a CRIAÇÃO do driver; depois de aberto, as buscas rodam em paralelo.
UC_START_LOCK = threading.Lock()


def aplicar_flags_economia_memoria(options):
    """
    Reduz o consumo de RAM/processos de cada instância do Chrome, sem
    comprometer o carregamento de páginas pesadas em JavaScript
    (Mercado Livre, Amazon). Flags mais agressivas como
    --renderer-process-limit=1 e --disable-features=site-per-process
    foram removidas: elas deixavam essas páginas lentas/incompletas
    (causando "0 cards encontrados" e timeout na Amazon).
    """
    options.add_argument("--disable-extensions")
    options.add_argument("--disable-background-networking")
    options.add_argument("--disable-default-apps")
    options.add_argument("--disable-sync")
    options.add_argument("--metrics-recording-only")
    options.add_argument("--mute-audio")
    return options

# Caminhos onde o Chrome costuma ser instalado no Windows.
# Cobre instalação padrão (admin), 32 bits e instalação por usuário
# (comum quando o Chrome foi instalado sem privilégios de administrador).
_CAMINHOS_CHROME_WINDOWS = [
    os.environ.get("CHROME_BINARY_PATH", ""),
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    str(Path(os.environ.get("LOCALAPPDATA", "")) / "Google" / "Chrome" / "Application" / "chrome.exe"),
]

_CAMINHOS_EDGE_WINDOWS = [
    os.environ.get("EDGE_BINARY_PATH", ""),
    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
    r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
    str(Path(os.environ.get("LOCALAPPDATA", "")) / "Microsoft" / "Edge" / "Application" / "msedge.exe"),
]


def localizar_edge_binary() -> str:
    """Localiza o executável do Microsoft Edge (msedge.exe) como fallback quando Chrome não existe."""
    global _edge_binary_cache
    if _edge_binary_cache is not None:
        return _edge_binary_cache
    with _lock:
        if _edge_binary_cache is not None:
            return _edge_binary_cache
        for caminho in _CAMINHOS_EDGE_WINDOWS:
            if caminho and Path(caminho).exists():
                print(f"[Driver] Edge encontrado em: {caminho}")
                _edge_binary_cache = caminho
                return _edge_binary_cache
        which_edge = shutil.which("msedge") or shutil.which("microsoft-edge") or ""
        if which_edge and Path(which_edge).exists():
            _edge_binary_cache = which_edge
            return _edge_binary_cache
        _edge_binary_cache = ""
        return _edge_binary_cache


def versao_principal_edge():
    """Retorna a versão principal do Microsoft Edge instalado ou None."""
    try:
        import winreg
        for raiz in (winreg.HKEY_CURRENT_USER, winreg.HKEY_LOCAL_MACHINE):
            try:
                with winreg.OpenKey(raiz, r"Software\Microsoft\Edge\BLBeacon") as k:
                    return int(str(winreg.QueryValueEx(k, "version")[0]).split(".")[0])
            except OSError:
                continue
    except Exception:
        pass
    return None


def localizar_chrome_binary() -> str:
    """
    Tenta localizar o executável do Chrome (chrome.exe) instalado na
    máquina. Retorna "" se não encontrar — nesse caso o Selenium usa o
    comportamento padrão dele, que já é suficiente no Linux/Mac.

    Isso resolve o erro 'cannot find Chrome binary' que ocorre no
    Windows quando o Chrome não está em um dos caminhos que o Selenium
    procura automaticamente (ex: instalado só para o usuário atual).

    Pode ser sobrescrito definindo a variável de ambiente
    CHROME_BINARY_PATH com o caminho completo do chrome.exe.
    """
    global _binary_cache
    if _binary_cache is not None:
        return _binary_cache

    with _lock:
        if _binary_cache is not None:
            return _binary_cache
        for caminho in _CAMINHOS_CHROME_WINDOWS:
            if caminho and Path(caminho).exists():
                print(f"[Driver] Chrome encontrado em: {caminho}")
                _binary_cache = caminho
                return _binary_cache
        print(
            "[Driver] ⚠️  Chrome não encontrado nos caminhos padrão. "
            "Se o erro 'cannot find Chrome binary' aparecer, defina a "
            "variável de ambiente CHROME_BINARY_PATH com o caminho do "
            "chrome.exe (ex: no .env: CHROME_BINARY_PATH=C:\\...\\chrome.exe)."
        )
        _binary_cache = ""
        return _binary_cache


def versao_principal_chrome():
    """
    Retorna a versão principal do Chrome instalado (ex: 154) ou None.

    Evita fixar version_main no código: o Chrome se atualiza sozinho e um
    número fixo (ex: 151) quebra o undetected-chromedriver com
    "This version of ChromeDriver only supports Chrome version X".
    Se retornar None, o undetected-chromedriver tenta detectar sozinho.
    """
    # 1) Registro do Windows (mais confiável)
    try:
        import winreg
        for raiz in (winreg.HKEY_CURRENT_USER, winreg.HKEY_LOCAL_MACHINE):
            try:
                with winreg.OpenKey(raiz, r"Software\Google\Chrome\BLBeacon") as k:
                    return int(str(winreg.QueryValueEx(k, "version")[0]).split(".")[0])
            except OSError:
                continue
    except Exception:
        pass

    # 2) Fallback: pasta de versão ao lado do chrome.exe (ex: ...\Application\154.0.8037.57)
    try:
        import re
        binario = localizar_chrome_binary()
        if binario:
            versoes = [
                int(d.name.split(".")[0])
                for d in Path(binario).parent.iterdir()
                if d.is_dir() and re.fullmatch(r"\d+\.\d+\.\d+\.\d+", d.name)
            ]
            if versoes:
                return max(versoes)
    except Exception:
        pass
    return None


def aplicar_binary_location(options):
    """
    Define options.binary_location se conseguirmos localizar o Chrome.
    Chamar isso logo após criar as Options() em cada scraper, antes de
    criar o webdriver.Chrome(...).
    """
    caminho = localizar_chrome_binary()
    if caminho:
        options.binary_location = caminho
    return options


def aplicar_perfil_temporario(options):
    """
    Define um --user-data-dir novo e isolado (pasta temporária) para
    cada sessão do navegador.

    Sem isso, o Chrome/Brave tenta usar o perfil padrão do usuário. Se
    já existir outra instância do navegador aberta (ou um lock antigo
    sobrando de uma execução anterior que travou), o navegador some
    silenciosamente antes do ChromeDriver conseguir se conectar —
    é exatamente o erro "DevToolsActivePort file doesn't exist".

    Cada chamada gera uma pasta nova em %TEMP%, então múltiplas buscas
    em paralelo (threads) nunca disputam o mesmo perfil, e o usuário
    pode deixar o navegador normal aberto sem conflito.

    Também adiciona --remote-allow-origins=*: a partir do Chrome/Chromium
    111 essa flag passou a ser obrigatória para o ChromeDriver conseguir
    se conectar ao DevTools do navegador. Sem ela, o navegador abre e
    fecha sozinho quase instantaneamente — outra causa comum do mesmo
    erro "DevToolsActivePort file doesn't exist".
    """
    pasta = tempfile.mkdtemp(prefix="orcatech_chrome_")
    options.add_argument(f"--user-data-dir={pasta}")
    options.add_argument("--no-first-run")
    options.add_argument("--no-default-browser-check")
    options.add_argument("--remote-allow-origins=*")
    options._orcatech_temp_dir = pasta
    return options


def limpar_perfil_temporario(options_or_path):
    """Remove o diretório temporário de perfil do Chrome criado nesta sessão."""
    pasta = getattr(options_or_path, "_orcatech_temp_dir", options_or_path)
    if pasta and isinstance(pasta, (str, os.PathLike)):
        shutil.rmtree(pasta, ignore_errors=True)


def fechar_driver_silencioso(driver):
    """Encerra o driver evitando segunda chamada no __del__ do undetected-chromedriver."""
    if driver is None:
        return
    try:
        driver.quit()
    except Exception:
        pass
    try:
        driver.quit = lambda: None
    except Exception:
        pass


def _resolver_caminho() -> str:
    if _CHROMEDRIVER_LOCAL.exists():
        print(f"[Driver] chromedriver.exe local: {_CHROMEDRIVER_LOCAL}")
        return str(_CHROMEDRIVER_LOCAL)

    print("[Driver] chromedriver.exe não encontrado — baixando versão compatível...")
    try:
        from webdriver_manager.chrome import ChromeDriverManager
        caminho = ChromeDriverManager().install()
        print(f"[Driver] Baixado: {caminho}")
        return caminho
    except Exception as e:
        print(f"[Driver] Falha no download: {e}")
        return ""


def obter_driver_path() -> str:
    """
    Retorna o caminho (str) do chromedriver.exe.
    Thread-safe: resolve uma vez e cacheia só o PATH (não o Service).
    Cada scraper cria seu próprio Service(obter_driver_path()).
    """
    global _path_cache
    if _path_cache:
        return _path_cache
    with _lock:
        if not _path_cache:
            _path_cache = _resolver_caminho()
    return _path_cache


def get_service():
    """
    Retorna um Service NOVO a cada chamada.
    Nunca cacheia Service — objetos Service são de uso único por sessão.
    """
    from selenium.webdriver.chrome.service import Service
    return Service(obter_driver_path())


def obter_edge_driver_path() -> str:
    """Resolve e cacheia o caminho do msedgedriver para fallback em PCs sem Chrome."""
    global _edge_path_cache
    if _edge_path_cache:
        return _edge_path_cache
    with _lock:
        if not _edge_path_cache:
            try:
                from webdriver_manager.microsoft import EdgeChromiumDriverManager
                _edge_path_cache = EdgeChromiumDriverManager().install()
                print(f"[Driver] EdgeDriver pronto → {_edge_path_cache}")
            except Exception as exc:
                print(f"[Driver] Falha ao obter EdgeDriver: {exc}")
                _edge_path_cache = ""
    return _edge_path_cache


def criar_driver_edge(headless=True, oculto_fora_tela=False):
    """Cria instância do Microsoft Edge com perfil isolado e flags anti-detecção."""
    from selenium import webdriver
    from selenium.webdriver.edge.options import Options as EdgeOptions
    from selenium.webdriver.edge.service import Service as EdgeService

    edge_bin = localizar_edge_binary()
    if not edge_bin:
        raise RuntimeError("Microsoft Edge não encontrado para fallback.")

    options = EdgeOptions()
    options.binary_location = edge_bin
    if headless:
        options.add_argument("--headless=new")
    elif oculto_fora_tela:
        options.add_argument("--window-position=-2400,-2400")
    options.add_argument("--disable-gpu")
    options.add_argument("--no-sandbox")
    options.add_argument("--disable-dev-shm-usage")
    options.add_argument("--window-size=1920,1080")
    options.add_argument("--lang=pt-BR")
    options.add_argument("--disable-blink-features=AutomationControlled")
    options.add_argument("--disable-notifications")
    options.add_experimental_option("excludeSwitches", ["enable-automation", "enable-logging"])
    options.add_experimental_option("useAutomationExtension", False)
    versao = versao_principal_edge() or 124
    options.add_argument(
        "user-agent=Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        f"Chrome/{versao}.0.0.0 Safari/537.36 Edg/{versao}.0.0.0"
    )
    aplicar_perfil_temporario(options)
    aplicar_flags_economia_memoria(options)

    driver_path = obter_edge_driver_path()
    service = EdgeService(driver_path) if driver_path else EdgeService()
    driver = webdriver.Edge(service=service, options=options)
    try:
        driver.execute_cdp_cmd(
            "Page.addScriptToEvaluateOnNewDocument",
            {"source": "Object.defineProperty(navigator, 'webdriver', {get: () => undefined})"},
        )
    except Exception:
        pass
    return driver, options


def iniciar_chrome_ou_edge(options_chrome, headless=True, oculto_fora_tela=False):
    """Abre Chrome com `options_chrome` e cai para Microsoft Edge se o Chrome não estiver disponível."""
    from selenium import webdriver
    from selenium.webdriver.chrome.service import Service

    if localizar_chrome_binary():
        try:
            return webdriver.Chrome(service=Service(obter_driver_path()), options=options_chrome), options_chrome
        except Exception as exc_chrome:
            if not localizar_edge_binary():
                raise exc_chrome
            print(f"[Driver] Chrome indisponível ({exc_chrome}) — usando fallback Edge...")
    elif localizar_edge_binary():
        print("[Driver] Chrome não encontrado — usando fallback Microsoft Edge...")
        return criar_driver_edge(headless=headless, oculto_fora_tela=oculto_fora_tela)

    return webdriver.Chrome(service=Service(obter_driver_path()), options=options_chrome), options_chrome


def pre_aquecer():
    """
    Resolve o caminho do ChromeDriver uma vez antes de aceitar
    requisições — evita corrida entre threads paralelas no primeiro uso.
    Não abre nenhuma janela Chrome.
    """
    print("[Driver] Verificando chromedriver...")
    caminho = obter_driver_path()
    if caminho:
        print(f"[Driver] Pronto → {caminho}")
    else:
        print("[Driver] ⚠️  ChromeDriver não encontrado!")
    return caminho