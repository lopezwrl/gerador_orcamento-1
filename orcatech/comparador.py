import json
import logging
import os
import errno
import time
import re
import threading
from contextlib import contextmanager
from concurrent.futures import ThreadPoolExecutor, as_completed, wait, FIRST_COMPLETED

from .paths import CACHE_DIR, DEBUG_DIR, INSTANCE_DIR
from .scrapers.kabum import buscar_kabum
from .scrapers.mercadolivre import buscar_mercadolivre
from .scrapers.amazon import buscar_amazon
from .scrapers.terabyte import buscar_terabyte
from .scrapers.americanas import buscar_americanas
from .scrapers.ibyte import buscar_ibyte

from .scrapers.gshield import buscar_gshield
from .scrapers.aliexpress import buscar_aliexpress
from .scrapers.fastshop import buscar_fastshop
from .scrapers.gigantec import buscar_gigantec
from .scrapers.makerhero import buscar_makerhero
from .scrapers.kalunga import buscar_kalunga
from .scrapers.errors import BloqueioLoja
from .providers import (
    buscar_com_provider_oficial,
    buscar_feed_afiliados_ativo,
    circuit_breaker,
)

CACHE_HORAS = 6
TOTAL_LOJAS = 12  # lojas nativas fixas (apenas lojas reais, sem comparadores)
STORE_TIMEOUT_SEGUNDOS = 75
STORE_LOCKS = {
    nome: threading.Lock()
    for nome in (
        'mercadolivre', 'kabum', 'amazon', 'terabyte',
        'americanas', 'ibyte', 'gshield', 'aliexpress',
        'fastshop', 'gigantec', 'makerhero', 'kalunga',
    )
}

# Descarta itens irrelevantes e protege o comparador contra acessórios incompatíveis.
FILTRAR_RESULTADOS = True

# Fontes conhecidas por misturar acessórios, PCs completos e outras categorias.
LOJAS_FILTRO_ESTRITO = {'Gshield', 'AliExpress', 'Americanas', 'Mercado Livre'}

# Quantos termos da busca (tipo, processador, GB, modelo) o produto pode deixar
# de citar no título. 0 = severo (todos precisam aparecer). 1 = mais tolerante.
FILTRO_ESTRITO_TOLERANCIA = 0

os.makedirs(CACHE_DIR, exist_ok=True)


@contextmanager
def _lock_arquivo_loja(nome, sem_espera=False):
    pasta = INSTANCE_DIR / "locks"
    pasta.mkdir(parents=True, exist_ok=True)
    arquivo = open(pasta / f"loja_{nome}.lock", "a+b")
    adquirido = False
    try:
        arquivo.seek(0, os.SEEK_END)
        if arquivo.tell() == 0:
            arquivo.write(b"0")
            arquivo.flush()
        arquivo.seek(0)
        if os.name == "nt":
            import msvcrt

            modo = msvcrt.LK_NBLCK if sem_espera else msvcrt.LK_LOCK
            while True:
                try:
                    msvcrt.locking(arquivo.fileno(), modo, 1)
                    adquirido = True
                    break
                except OSError as exc:
                    if exc.errno not in (errno.EACCES, errno.EDEADLK, errno.EAGAIN):
                        raise
                    if sem_espera:
                        break
                    time.sleep(0.2)
        else:
            import fcntl

            modo = fcntl.LOCK_EX | (fcntl.LOCK_NB if sem_espera else 0)
            try:
                fcntl.flock(arquivo.fileno(), modo)
                adquirido = True
            except BlockingIOError:
                pass
        yield adquirido
    finally:
        if adquirido:
            if os.name == "nt":
                import msvcrt

                arquivo.seek(0)
                msvcrt.locking(arquivo.fileno(), msvcrt.LK_UNLCK, 1)
            else:
                import fcntl

                fcntl.flock(arquivo.fileno(), fcntl.LOCK_UN)
        arquivo.close()

# ═══════════════════════════════════════════════════════════════════
# NORMALIZAÇÃO
# ═══════════════════════════════════════════════════════════════════

def _norm(texto):
    import unicodedata
    t = texto.lower().strip()
    t = unicodedata.normalize('NFD', t)
    t = ''.join(c for c in t if unicodedata.category(c) != 'Mn')
    return t

def _normalizar_compostos(texto_norm):
    t = re.sub(r'\bni[\s-]*mh\b', 'nimh', texto_norm)
    t = re.sub(r'\bni[\s-]*cd\b', 'nicd', t)
    t = re.sub(r'\bli[\s-]*ion\b', 'liion', t)
    return t

def _tokens(texto):
    return set(re.findall(r'\b\w+\b', _normalizar_compostos(_norm(texto))))

_STOP = {
    'de','do','da','dos','das','para','com','sem','e','ou','em','um',
    'uma','o','a','os','as','no','na','por','the','and','for',
    'with','la','le','global','preto','azul','branco','verde','dourado',
    'prata','roxo','rose','cinza','dual','sim','nfc','oled','lcd','ips',
    'amoled','super','novo','new','original','oficial','lacrado',
    'versao','cor','cores',
}

_PALAVRAS_SPEC = {
    'gb','tb','mb','mhz','mp','hz','w','v','ah','mah','pol','polegada',
    'ram','rom','cpu','gpu','ghz','nm','ms','fps','nit','px',
}

# ═══════════════════════════════════════════════════════════════════
# SPECS
# ═══════════════════════════════════════════════════════════════════

_SPEC_PATTERNS = [
    (re.compile(r'(\d+)\s*gb\s*ram\b', re.I),                             'Memória RAM',          1),
    (re.compile(r'\bram\s*(\d+)\s*gb\b', re.I),                           'Memória RAM',          1),
    (re.compile(r'(\d+)\s*tb\b(?!\s*ram)', re.I),                         'Armazenamento_TB',     2),
    (re.compile(r'(\d+)\s*gb(?!\s*ram)(?!\s*de\s*ram)(?!\s*gddr)', re.I), 'Armazenamento_GB',     2),
    (re.compile(r'(\d+)\s*mp\b', re.I),                                   'Câmera',               3),
    (re.compile(r'(\d+[.,]?\d*)\s*(?:"|\bpol(?:egadas?)?\b)', re.I),      'Tela',                 4),
    (re.compile(r'(\d+)\s*hz\b', re.I),                                   'Taxa de Atualização',  5),
    (re.compile(r'(\d+)\s*mah\b', re.I),                                  'Bateria',              6),
    (re.compile(r'(\d{3,5})\s*x\s*(\d{3,5})\b'),                          'Resolução',            7),
    (re.compile(r'(\d+(?:[.,]\d+)?)\s*w\b(?!att)', re.I),                 'Potência',             8),
    (re.compile(r'(\d+)\s*mb/s\b', re.I),                                 'Velocidade Leitura',   9),
    (re.compile(r'\b(i[3579])[\s-]?\d{3,5}\w*', re.I),                    'Processador',         10),
    (re.compile(r'\b(ryzen\s*[3579])\b', re.I),                           'Processador',         10),
    (re.compile(r'\b(rtx\s*\d{3,4})\b', re.I),                            'Placa de Vídeo',      11),
    (re.compile(r'\b(gtx\s*\d{3,4})\b', re.I),                            'Placa de Vídeo',      11),
    (re.compile(r'\b(5g|4g|3g)\b', re.I),                                 'Rede',                12),
    (re.compile(r'\b(usb-?c|type-?c)\b', re.I),                           'Conector',            13),
    (re.compile(r'\b(bluetooth\s*[\d.]*)\b', re.I),                       'Conectividade',       14),
    (re.compile(r'\b(nfc)\b', re.I),                                      'NFC',                 15),
]

_UNIDADE_POR_LABEL = {
    'Memória RAM': 'GB', 'Armazenamento_GB': 'GB', 'Armazenamento_TB': 'TB',
    'Câmera': 'MP', 'Tela': '"', 'Taxa de Atualização': 'Hz',
    'Bateria': 'mAh', 'Potência': 'W', 'Velocidade Leitura': 'MB/s',
}

def _extrair_specs(nome, max_specs=6):
    if not nome:
        return []
    achados = []
    labels_vistos = set()
    for pattern, label, prioridade in _SPEC_PATTERNS:
        categoria = 'Armazenamento' if label.startswith('Armazenamento') else label
        if categoria in labels_vistos:
            continue
        m = pattern.search(nome)
        if not m:
            continue
        if label == 'Resolução':
            valor = f"{m.group(1)} x {m.group(2)} px"
        elif label == 'Tela':
            valor = f'{m.group(1).replace(",",".")}\"'
        elif label in ('Processador','Placa de Vídeo','Rede','Conector','Conectividade','NFC'):
            valor = m.group(1).strip().upper() if label in ('Rede','Conector','NFC') else m.group(0).strip()
        else:
            unidade = _UNIDADE_POR_LABEL.get(label, '')
            valor = f"{m.group(1)}{unidade}"
        achados.append((prioridade, categoria, valor))
        labels_vistos.add(categoria)
    achados.sort(key=lambda x: x[0])
    return [f"{label}: {valor}" for _, label, valor in achados[:max_specs]]

# ═══════════════════════════════════════════════════════════════════
# DEDUPLICAÇÃO
# ═══════════════════════════════════════════════════════════════════

# Links "genéricos" que alguns scrapers usam como fallback quando não
# conseguem extrair o link real do produto (home da loja). Não podem
# ser usados como chave de deduplicação, senão produtos DIFERENTES da
# mesma loja (que caíram nesse fallback) seriam descartados por engano.
_LINKS_GENERICOS = {
    "https://www.americanas.com.br",
    "https://www.terabyteshop.com.br",
    "https://www.gshield.com.br",
    "https://gorilashield.com.br",
    "https://www.gorilashield.com.br",
    "https://www.ibyte.com.br",
    "https://www.kabum.com.br",
    "https://www.amazon.com.br",
    "https://site.fastshop.com.br",
    "https://www.gigantec.com.br",
    "https://www.makerhero.com",
    "https://www.kalunga.com.br",
}

def _deduplicar(produtos):
    """
    Remove produtos duplicados. Causa raiz observada: algumas lojas
    (ex.: Americanas) às vezes renderizam o MESMO card duas vezes no
    HTML (uma versão com imagem carregada, outra sem, por exemplo),
    e como cada card vira um item na lista, o mesmo produto entra
    repetido no resultado final.

    Chave de deduplicação:
      - Se o produto tem um link de produto real (não é um dos links
        genéricos de home usados como fallback): (loja, link).
      - Caso contrário: (loja, nome normalizado, preço) — cobre os
        casos em que o link não foi capturado.
    """
    vistos = set()
    resultado = []
    duplicados = 0

    for p in produtos:
        site = p.get('site', '')
        link = (p.get('link') or '').strip().lower().rstrip('/')

        if link and link not in _LINKS_GENERICOS:
            chave = (site, link)
        else:
            chave = (site, _norm(p.get('nome', '')), round(p.get('preco', 0), 2))

        if chave in vistos:
            duplicados += 1
            continue

        vistos.add(chave)
        resultado.append(p)

    if duplicados:
        print(f"[Dedup] {duplicados} produto(s) duplicado(s) removido(s)")

    return resultado

# ═══════════════════════════════════════════════════════════════════
# FILTRO
# ═══════════════════════════════════════════════════════════════════

_ACESSORIOS = {
    'pelicula','capa','capinha','case','carcaca','bumper','protetor',
    'skin','adesivo','sticker','grip','holder','pop','socket','anel',
    'suporte','kickstand','cabo','carregador','fonte','adaptador',
    'carregamento','dock','hub','splitter','conector','plug','tomada',
    'auricular','earphone','earbuds','headset','pano','microfibra',
    'limpa','limpeza','spray','bateria','touch','flex','microfone',
    'lente','botao','tampa','traseira','reposicao','modulo','cartao',
    'microsd','sdxc','sdhc','pendrive','toner','tinta','cartucho',
    'refil','extensor','arm','fixacao','book','livro','manual','curso',
    'frontal','usado',
}

_BUSCA_EH_ACESSORIO = {
    'pelicula','capa','capinha','carregador','cabo','fone','suporte',
    'cartao','memoria','adaptador','bateria','hub','dock','fonte',
    'headset','earphone','earbuds','kit',
}

_INCOMPAT = {
    'redmi':      {'notebook','computador','desktop','monitor','tablet','impressora','processador','placa'},
    'iphone':     {'notebook','computador','desktop','monitor','tablet','impressora','galaxy','redmi','motorola','samsung'},
    'galaxy':     {'notebook','computador','desktop','monitor','tablet','impressora','iphone','redmi','motorola'},
    'motorola':   {'notebook','computador','desktop','monitor','tablet','impressora','iphone','redmi','galaxy'},
    'smartphone': {'notebook','computador','desktop','monitor','impressora'},
    'celular':    {'notebook','computador','desktop','monitor','impressora'},
    'notebook':   {'smartphone','celular','iphone','galaxy','redmi','motorola','desktop'},
    'computador': {'smartphone','celular','iphone','galaxy','redmi','motorola'},
    'desktop':    {'smartphone','celular','iphone','galaxy','redmi','motorola'},
    'rtx':        {'notebook','computador','desktop','monitor'},
    'gtx':        {'notebook','computador','desktop','monitor'},
    'monitor':    {'notebook','computador','smartphone','celular','tablet'},
    'ssd':        {'notebook','computador','desktop'},
    'fone':       {'notebook','computador','monitor','smartphone','celular','tablet'},
}

_RE_SPEC = re.compile(
    r'\b\d+(?:[.,]\d+)?\s*(gb|tb|mb|mp|mah|ah|mhz|ghz|hz|w|v|pol|polegada|nm|ms|fps|nit)\b',
    re.IGNORECASE
)

def _termos_modelo_alnum(texto_norm):
    sem_specs = _RE_SPEC.sub(' ', texto_norm)
    return {
        termo
        for termo in re.findall(r'\b[a-z0-9]+\b', sem_specs)
        if re.search(r'[a-z]', termo) and re.search(r'\d', termo)
    }

def _spec_presente(numero, unidade, texto_norm):
    sufixo = {'gb': r'g(?:b)?', 'tb': r't(?:b)?'}.get(unidade, re.escape(unidade))
    if '.' in numero or ',' in numero:
        partes = [re.escape(parte) for parte in re.split(r'[.,]', numero)]
        padrao_num = r'[.,\s]+'.join(partes)
    else:
        padrao_num = re.escape(numero)
    return bool(re.search(rf'(?<![\d.]){padrao_num}\s*{sufixo}\b', texto_norm))

def _extrair_num_modelo(texto):
    t = _norm(texto)
    t = _RE_SPEC.sub(' ', t)
    t = re.sub(r'\b5g\b|\b4g\b|\b3g\b|\blte\b', ' ', t)
    t = re.sub(r'\d+[.,]\d+', ' ', t)
    nums = re.findall(r'\b(\d{1,4})\b', t)
    resultado = set()
    for n in nums:
        ni = int(n)
        if 1 <= ni <= 9999 and not (2015 <= ni <= 2030):
            resultado.add(n)
    return resultado

def _modelo_bate(num_busca, nome_produto):
    n = nome_produto.lower()
    n = _RE_SPEC.sub(' ', n)
    n = re.sub(r'\b5g\b|\b4g\b|\b3g\b|\blte\b', ' ', n)
    n = re.sub(r'\d+[.,]\d+', ' ', n)
    return bool(re.search(r'\b' + re.escape(num_busca) + r'\b', n))

def _filtrar(produto, produtos):
    b_norm = _normalizar_compostos(_norm(produto))
    b_tok = _tokens(produto)
    b_tok_sem_specs = _tokens(_RE_SPEC.sub(' ', b_norm))
    busca_eh_acessorio = bool(b_tok & _BUSCA_EH_ACESSORIO)
    chaves = [
        t for t in b_tok_sem_specs
        if t not in _STOP and not t.isdigit()
        and len(t) > 1 and t not in _PALAVRAS_SPEC
    ]
    nums_modelo_busca = _extrair_num_modelo(produto)
    termos_modelo = _termos_modelo_alnum(b_norm)
    specs_busca = _RE_SPEC_BUSCA.findall(b_norm)

    incompat = set()
    for cat, bloco in _INCOMPAT.items():
        if cat in b_tok:
            incompat |= bloco

    resultado = []
    c_acess = c_incompat = c_modelo = c_specs = c_relev = 0

    for p in produtos:
        nome  = p.get('nome', '')
        texto_produto = ' '.join([nome, *(p.get('specs') or [])])
        nome_norm = _normalizar_compostos(_norm(texto_produto))
        n_tok = _tokens(texto_produto)
        # Segmento principal do anúncio (antes de "para / compatível com ...")
        # evita rejeitar "SSD NVMe 1TB para Notebook e Desktop" como incompatível.
        assunto_norm = re.split(
            r'\b(?:para|pra|for|compativel|compat|ideal)\b',
            _norm(nome),
            maxsplit=1,
        )[0]
        tokens_assunto = _tokens(assunto_norm)

        if not busca_eh_acessorio:
            if n_tok & _ACESSORIOS:
                if not all(
                    (c in n_tok) or bool(n_tok & _CATEGORIAS_PRINCIPAIS.get(c, set()))
                    for c in chaves
                ):
                    c_acess += 1
                    _registrar_rejeicao(
                        produto, p, 'acessorio',
                        _primeira_categoria(re.findall(r'\w+', _norm(nome)))[0],
                        n_tok & _ACESSORIOS,
                    )
                    continue

        termos_modelo_faltantes = termos_modelo - n_tok
        if termos_modelo_faltantes:
                    c_modelo += 1
                    _registrar_rejeicao(
                        produto, p, 'termos',
                        _primeira_categoria(re.findall(r'\w+', _norm(nome)))[0],
                        termos_modelo_faltantes,
                    )
                    continue

        specs_faltantes = [
            f'{numero}{unidade}'
            for numero, unidade in specs_busca
            if not _spec_presente(numero, unidade, nome_norm)
        ]
        if specs_faltantes:
                    c_specs += 1
                    _registrar_rejeicao(
                        produto, p, 'termos',
                        _primeira_categoria(re.findall(r'\w+', _norm(nome)))[0],
                        specs_faltantes,
                    )
                    continue

        if incompat and (tokens_assunto & incompat):
            c_incompat += 1
            _registrar_rejeicao(
                produto, p, 'tipo',
                _primeira_categoria(re.findall(r'\w+', _norm(nome)))[0],
                tokens_assunto & incompat,
            )
            continue

        if nums_modelo_busca:
            algum_bate = any(_modelo_bate(nb, nome) for nb in nums_modelo_busca)
            if not algum_bate:
                c_modelo += 1
                _registrar_rejeicao(
                    produto, p, 'termos',
                    _primeira_categoria(re.findall(r'\w+', _norm(nome)))[0],
                    nums_modelo_busca,
                )
                continue

        if not chaves:
            resultado.append(p)
            continue

        matches = sum(
            1 for c in chaves
            if (c in n_tok) or bool(n_tok & _SINONIMOS.get(c, _CATEGORIAS_PRINCIPAIS.get(c, set())))
        )
        threshold = max(1, round(len(chaves) * 0.80))
        if matches >= threshold:
            resultado.append(p)
        else:
            c_relev += 1
            _registrar_rejeicao(
                produto, p, 'termos',
                _primeira_categoria(re.findall(r'\w+', _norm(nome)))[0],
                set(chaves) - n_tok,
            )

    print(
        f"[Filtro] '{produto}': {len(produtos)} -> {len(resultado)} "
        f"| acess:{c_acess} incompat:{c_incompat} modelo:{c_modelo} "
        f"specs:{c_specs} irrelevante:{c_relev}"
    )
    return resultado

# ═══════════════════════════════════════════════════════════════════
# CATEGORIA E RELEVÂNCIA
# ═══════════════════════════════════════════════════════════════════
#
# Regras, na ordem:
#   1. Tipo do produto: se a busca cita notebook/PC/celular/tablet/monitor,
#      o título precisa citar o mesmo tipo (ou sinônimo: notebook = laptop...).
#   2. Acessório: capa, mochila, película, suporte etc. ANTES da palavra do
#      tipo ("Capa Neoflex para Notebook") reprova. "Para/compatível com"
#      antes do tipo também reprova.
#   3. Termos da busca: processador (i7), GB/TB/Hz etc. e número de modelo
#      precisam aparecer no título (aceita "16GB", "16 GB" e "16G").

_NOTEBOOKS   = {'notebook', 'laptop', 'ultrabook', 'chromebook', 'netbook', 'macbook'}
_COMPUTADORES = {'computador', 'pc', 'desktop', 'cpu', 'minipc'}
_CELULARES   = {'celular', 'smartphone', 'telefone', 'iphone'}
_MARCAS_CELULAR = {'galaxy', 'redmi', 'poco', 'xiaomi', 'motorola', 'realme', 'samsung'}

# palavra digitada na busca -> palavras aceitas no título
_SINONIMOS = {
    'notebook': _NOTEBOOKS, 'laptop': _NOTEBOOKS, 'ultrabook': _NOTEBOOKS,
    'computador': _COMPUTADORES, 'pc': _COMPUTADORES, 'desktop': _COMPUTADORES,
    'celular': _CELULARES, 'smartphone': _CELULARES, 'telefone': _CELULARES,
    'tablet': {'tablet', 'ipad'},
    'monitor': {'monitor'},
    'fone': {'fone', 'headset', 'headphone', 'earbuds', 'earphone', 'auricular'},
    'bateria': {'bateria', 'baterias', 'bat'},
}

_CATEGORIAS_PRINCIPAIS = {
    'notebook': _NOTEBOOKS,
    'computador': _COMPUTADORES,
    'pc': _COMPUTADORES,
    'desktop': _COMPUTADORES,
    'celular': _CELULARES,
    'smartphone': _CELULARES,
    'telefone': _CELULARES,
    'tablet': {'tablet', 'ipad'},
    'monitor': {'monitor'},
    'mouse': {'mouse'},
    'teclado': {'teclado', 'keyboard'},
    'cadeira': {'cadeira'},
    'ssd': {'ssd', 'nvme'},
    'hd': {'hd', 'hdd'},
    'memoria': {'memoria'},
    'processador': {'processador', 'cpu'},
    'placa': {'placa'},
    'fonte': {'fonte'},
    'bateria': {'bateria', 'baterias', 'bat'},
    'cabo': {'cabo'},
    'suporte': {'suporte'},
    'capa': {'capa', 'capinha', 'case'},
    'pelicula': {'pelicula', 'protetor'},
    'filtro': {'filtro'},
    'mochila': {'mochila'},
    'almofada': {'almofada'},
    'organizador': {'organizador'},
    'mousepad': {'mousepad', 'pad'},
    'webcam': {'webcam'},
    'headset': {'headset', 'fone', 'headphone', 'earbuds', 'earphone', 'auricular'},
    'carregador': {'carregador'},
    'adaptador': {'adaptador'},
    'hub': {'hub'},
    'dock': {'dock'},
}

_ACESS_ESTRITO = {
    'capa', 'capinha', 'case', 'cases', 'mousepad', 'pad', 'almofada',
    'mochila', 'sleeve', 'bolsa', 'maleta', 'pasta', 'bag', 'luva',
    'pelicula', 'protetor', 'skin', 'adesivo', 'suporte', 'base', 'cooler',
    'carregador', 'fonte', 'cabo', 'adaptador', 'hub', 'dock', 'webcam',
    'cadeado', 'limpeza', 'organizador', 'estojo', 'alca', 'filtro',
    'privacidade', 'teclado', 'headset', 'fone', 'headphone', 'earbuds',
    'earphone', 'auricular', 'kit', 'apoio', 'descanso',
}
# Acessórios externos que quase nunca são características embutidas de outro produto
# (capa, película, mochila, mousepad, filtro de privacidade, etc.).
# Características legítimas como "teclado ABNT2", "webcam HD", "cabo USB-C" ou "fonte 500W"
# continuam bloqueadas se vierem ANTES da categoria principal, mas não derrubam o produto
# quando aparecem como especificação no final do título.
_ACESSORIOS_BLOQUEIO_FORTE = {
    'capa', 'capinha', 'case', 'cases', 'mousepad', 'pad', 'almofada',
    'mochila', 'sleeve', 'bolsa', 'maleta', 'pasta', 'bag', 'luva',
    'pelicula', 'protetor', 'skin', 'adesivo', 'suporte', 'organizador',
    'estojo', 'alca', 'filtro', 'privacidade', 'limpeza', 'cadeado',
}
_PECAS_ESTRITO = {
    'bateria', 'memoria', 'ram', 'hd', 'hdd', 'ssd', 'placa',
    'tela', 'display', 'dobradica', 'processador', 'cpu',
}
_CATEGORIAS_ACESSORIO = _ACESS_ESTRITO
_CATEGORIAS_NAO_PRINCIPAIS = _ACESS_ESTRITO | _PECAS_ESTRITO
_TERMOS_CATEGORIA = set().union(*_CATEGORIAS_PRINCIPAIS.values())
_ARQUIVO_DIAGNOSTICO_FILTRO = DEBUG_DIR / "filtro_relevancia.jsonl"
_diagnostico_lock = threading.Lock()
_MARCADORES_PARA = {'para', 'pra', 'p', 'for', 'compativel', 'compat'}
_GSHIELD_CATEGORIAS_ATENDIDAS = {
    'capa', 'pelicula', 'filtro', 'mochila', 'mousepad', 'mouse', 'teclado',
    'headset', 'carregador', 'cabo', 'suporte', 'organizador',
}

# PCs de mesa que não podem aparecer numa busca de notebook
_NAO_NOTEBOOK = {'desktop', 'gabinete', 'torre', 'minipc', 'aio'}

_RE_TOKEN_SPEC = re.compile(r'\d+(?:[.,]\d+)?(?:gb|tb|mb|mhz|ghz|hz|mah|ah|mp|pol|w|v)')
_RE_SPEC_BUSCA = re.compile(r'(\d+(?:[.,]\d+)?)\s*(gb|tb|hz|mah|mp|w|v|ah)\b')


def _primeira_categoria(tokens):
    if 'galaxy' in tokens:
        galaxy_index = tokens.index('galaxy')
        for indice, token in enumerate(tokens):
            if indice >= galaxy_index and re.fullmatch(r'book\d*', token):
                return 'notebook', indice
            if indice >= galaxy_index and re.fullmatch(r'tab\d*', token):
                return 'tablet', indice
    for indice, token in enumerate(tokens):
        if token == 'mouse' and indice + 1 < len(tokens) and tokens[indice + 1] == 'pad':
            return 'mousepad', indice
        if token == 'hd' and indice + 1 < len(tokens) and tokens[indice + 1] in {'ssd', 'nvme'}:
            return 'ssd', indice
        for categoria, sinonimos in _CATEGORIAS_PRINCIPAIS.items():
            if token in sinonimos:
                return categoria, indice
    for indice, token in enumerate(tokens):
        if token in _MARCAS_CELULAR:
            return 'celular', indice
    return None, None


def _categoria_busca(tokens):
    categoria, _ = _primeira_categoria(tokens)
    return categoria


def _busca_gshield_aplicavel(produto):
    tokens = re.findall(r'\w+', _norm(produto))
    categoria = _categoria_busca(tokens)
    return categoria in _GSHIELD_CATEGORIAS_ATENDIDAS


def _registrar_rejeicao(produto, item, motivo, categoria, termos):
    registro = {
        'produto': produto,
        'item': item.get('nome', ''),
        'loja': item.get('site', ''),
        'motivo': motivo,
        'categoria': categoria,
        'termos': sorted(termos),
        'timestamp': time.strftime('%Y-%m-%dT%H:%M:%S%z'),
    }
    try:
        with _diagnostico_lock:
            with open(_ARQUIVO_DIAGNOSTICO_FILTRO, 'a', encoding='utf-8') as arquivo:
                arquivo.write(json.dumps(registro, ensure_ascii=False) + '\n')
    except OSError:
        logging.getLogger(__name__).exception(
            'Não foi possível gravar o diagnóstico do filtro de relevância.'
        )


def _filtrar_estrito(produto, produtos, validar_termos=True):
    b_norm = _normalizar_compostos(_norm(produto))
    b_tok = _tokens(_RE_SPEC.sub(' ', b_norm))
    tokens_busca = re.findall(r'\w+', b_norm)
    categoria_busca = _categoria_busca(tokens_busca)
    busca_acessorio = categoria_busca in _CATEGORIAS_ACESSORIO
    termos_acessorio_esperados = set()
    if busca_acessorio:
        termos_acessorio_esperados |= _CATEGORIAS_PRINCIPAIS.get(categoria_busca, set())
        if categoria_busca == 'capa':
            termos_acessorio_esperados |= {'protetor'}
        elif categoria_busca == 'pelicula':
            termos_acessorio_esperados |= {'protetor', 'filtro'}

    eh_busca_notebook = categoria_busca == 'notebook'
    chaves = [
        t for t in b_tok
        if t not in _STOP and not t.isdigit() and len(t) > 1
        and t not in _PALAVRAS_SPEC and t not in _CATEGORIAS_ACESSORIO
        and t not in _TERMOS_CATEGORIA
        and not _RE_TOKEN_SPEC.fullmatch(t)
    ]
    specs = _RE_SPEC_BUSCA.findall(b_norm)
    nums_modelo = _extrair_num_modelo(produto)
    termos_modelo = _termos_modelo_alnum(b_norm)
    tolerancia_descritivos = FILTRO_ESTRITO_TOLERANCIA
    if len(chaves) >= 2 and (len(chaves) + len(specs) + (1 if categoria_busca else 0)) >= 4:
        tolerancia_descritivos = max(tolerancia_descritivos, 1)

    aprovados = []
    motivos = {'tipo': 0, 'categoria': 0, 'acessorio': 0, 'termos': 0}

    for p in produtos:
        nome = p.get('nome', '')
        nome_norm = _normalizar_compostos(_norm(nome))
        n_lista = re.findall(r'\w+', nome_norm)
        n_tok = set(n_lista)
        categoria_item, indice_item = _primeira_categoria(n_lista)
        motivo_rejeicao = None

        if categoria_busca and categoria_item != categoria_busca:
            if categoria_item in _CATEGORIAS_NAO_PRINCIPAIS:
                motivo_rejeicao = 'acessorio'
            else:
                motivo_rejeicao = 'tipo' if categoria_item else 'categoria'
        elif categoria_busca and indice_item is not None:
            antes = n_lista[:indice_item]
            if set(antes) & (_ACESS_ESTRITO | _PECAS_ESTRITO):
                motivo_rejeicao = 'acessorio'
            elif not busca_acessorio and set(antes[-4:]) & _MARCADORES_PARA:
                motivo_rejeicao = 'acessorio'
            elif eh_busca_notebook and (
                (n_tok & _NAO_NOTEBOOK) or re.search(r'\bmini\s*pc\b', nome_norm)
            ):
                motivo_rejeicao = 'categoria'

        acessorios_fortes_no_item = n_tok & _ACESSORIOS_BLOQUEIO_FORTE
        if not motivo_rejeicao and busca_acessorio:
            if acessorios_fortes_no_item - termos_acessorio_esperados:
                motivo_rejeicao = 'acessorio'
        elif not motivo_rejeicao and acessorios_fortes_no_item:
            motivo_rejeicao = 'acessorio'

        if motivo_rejeicao:
            motivos[motivo_rejeicao] += 1
            _registrar_rejeicao(
                produto, p, motivo_rejeicao, categoria_item,
                n_tok & _CATEGORIAS_ACESSORIO,
            )
            continue

        if not validar_termos:
            aprovados.append(p)
            continue

        faltando_obrigatorios = 0
        faltando_descritivos = 0
        termos_faltantes = []
        for termo in chaves:
            sinonimos = _SINONIMOS.get(
                termo, _CATEGORIAS_PRINCIPAIS.get(termo, {termo})
            )
            if not n_tok & sinonimos:
                if termo in termos_modelo:
                    faltando_obrigatorios += 1
                else:
                    faltando_descritivos += 1
                termos_faltantes.append(termo)
        for num, unidade in specs:
            if not _spec_presente(num, unidade, nome_norm):
                faltando_obrigatorios += 1
                termos_faltantes.append(f'{num}{unidade}')
        for numero_modelo in nums_modelo:
            if not _modelo_bate(numero_modelo, nome):
                faltando_obrigatorios += 1
                termos_faltantes.append(numero_modelo)
        if (
            faltando_obrigatorios > FILTRO_ESTRITO_TOLERANCIA
            or faltando_descritivos > tolerancia_descritivos
        ):
            motivos['termos'] += 1
            _registrar_rejeicao(produto, p, 'termos', categoria_item, termos_faltantes)
            continue

        aprovados.append(p)

    loja = produtos[0].get('site', '?') if produtos else '?'
    print(
        f"[FiltroEstrito] {loja} '{produto}': {len(produtos)} -> {len(aprovados)} "
        f"| tipo:{motivos['tipo']} acessorio:{motivos['acessorio']} termos:{motivos['termos']}"
    )
    return aprovados


def _aplicar_filtro_estrito(produto, produtos):
    """Aplica proteção de categoria em todas as lojas e termos estritos nas mistas."""
    resultado = []
    lojas = {p.get('site', '?') for p in produtos}
    for loja in lojas:
        da_loja = [p for p in produtos if p.get('site') == loja]
        if da_loja:
            resultado += _filtrar_estrito(
                produto,
                da_loja,
                validar_termos=loja in LOJAS_FILTRO_ESTRITO,
            )
    return resultado

# ═══════════════════════════════════════════════════════════════════
# CLASSIFICAÇÃO
# ═══════════════════════════════════════════════════════════════════

def _classificar(produtos):
    for p in produtos:
        if not p.get('specs'):
            p['specs'] = _extrair_specs(p.get('nome', ''))
    validos = [p for p in produtos if p.get('preco', 0) > 0]
    if not validos:
        for p in produtos:
            p['tipo'] = 'Custo Benefício'
        return produtos
    precos_ord = sorted(p['preco'] for p in validos)
    menor_preco = precos_ord[0]
    maior_preco = precos_ord[-1]
    if len(precos_ord) >= 6:
        corte_premium = precos_ord[int((len(precos_ord) - 1) * 0.85)]
    else:
        corte_premium = maior_preco
    for p in produtos:
        preco = p.get('preco', 0)
        if preco == menor_preco:
            p['tipo'] = 'Mais Barato'
        elif preco > menor_preco and preco >= corte_premium:
            p['tipo'] = 'Premium'
        else:
            p['tipo'] = 'Custo Benefício'
    return produtos

# ═══════════════════════════════════════════════════════════════════
# PROGRESSO
# ═══════════════════════════════════════════════════════════════════

_job_lock = threading.Lock()

def _iniciar(job, loja):
    if not job:
        return
    try:
        job['lojas'][loja] = {'status': 'running', 'count': 0}
    except Exception:
        pass

def _marcar(job, loja, status, n, total_lojas):
    if not job:
        return
    try:
        with _job_lock:
            job['lojas'][loja] = {'status': status, 'count': n}
            concluidas = sum(
                1 for v in job['lojas'].values()
                if isinstance(v, dict)
                and v.get('status') in (
                    'done', 'error', 'blocked', 'not_applicable', 'no_relevant'
                )
            )
            job['progresso']  = int((concluidas / total_lojas) * 100)
            job['concluidas'] = concluidas
    except Exception as e:
        print(f'[Progresso] {e}')

# ═══════════════════════════════════════════════════════════════════
# CACHE
# ═══════════════════════════════════════════════════════════════════

def _cache_path(produto):
    slug = re.sub(r'[^a-z0-9]+', '_', _norm(produto)).strip('_') or 'busca'
    return os.path.join(CACHE_DIR, slug[:80] + '.json')

def _cache_valido(produto):
    p = _cache_path(produto)
    return os.path.exists(p) and (time.time() - os.path.getmtime(p)) < CACHE_HORAS * 3600

def _salvar_cache(produto, dados):
    with open(_cache_path(produto), 'w', encoding='utf-8') as f:
        json.dump(dados, f, ensure_ascii=False, indent=2)

def _ler_cache(produto):
    with open(_cache_path(produto), 'r', encoding='utf-8') as f:
        return json.load(f)


def ler_cache_historico(produto):
    """Lê o último cache salvo para `produto`, mesmo após expirar o TTL de 6h."""
    caminho = _cache_path(produto)
    if not os.path.exists(caminho):
        return None
    try:
        dados = _ler_cache(produto)
    except Exception:
        return None
    prods = _aplicar_filtro_estrito(produto, dados.get('produtos', []))
    if FILTRAR_RESULTADOS:
        prods = _filtrar(produto, prods)
    dados['produtos'] = sorted(
        _classificar(prods),
        key=lambda p: (p.get('preco', 0) == 0, p.get('preco', 0)),
    )
    dados['do_cache'] = True
    dados.setdefault('lojas_status', {nome: 'cache' for nome in STORE_LOCKS})
    return dados

# ═══════════════════════════════════════════════════════════════════
# COMPARAR
# ═══════════════════════════════════════════════════════════════════

def comparar(
    produto,
    forcar_busca=False,
    job=None,
    lojas_incluir=None,
    salvar_cache=True,
    pular_lojas_ocupadas=False,
):
    """Busca em paralelo, valida categorias, filtra relevância e classifica."""
    total_lojas = TOTAL_LOJAS

    if not forcar_busca and _cache_valido(produto):
        print(f"[Cache] '{produto}'")
        dados = _ler_cache(produto)
        dados['do_cache'] = True
        # Cache antigo pode ter sido salvo antes do filtro estrito: reaplica.
        prods = _aplicar_filtro_estrito(produto, dados.get('produtos', []))
        if FILTRAR_RESULTADOS:
            prods = _filtrar(produto, prods)
        dados['produtos'] = sorted(
            _classificar(prods),
            key=lambda p: (p.get('preco', 0) == 0, p.get('preco', 0))
        )
        dados['lojas_status'] = {
            nome: 'cache'
            for nome in STORE_LOCKS
        }
        if job:
            nomes_lojas = [
                'mercadolivre', 'kabum', 'amazon', 'terabyte',
                'americanas', 'ibyte', 'gshield', 'aliexpress',
                'fastshop', 'gigantec', 'makerhero', 'kalunga',
            ]
            with _job_lock:
                for nome in nomes_lojas:
                    if nome == 'gshield' and not _busca_gshield_aplicavel(produto):
                        estado = 'not_applicable'
                    elif nome == 'gshield' and not any(
                        p.get('site') == 'Gshield' for p in dados['produtos']
                    ):
                        estado = 'no_relevant'
                    else:
                        estado = 'done'
                    quantidade = sum(1 for p in dados['produtos'] if p.get('site') == {
                        'mercadolivre': 'Mercado Livre',
                        'kabum': 'KaBuM',
                        'amazon': 'Amazon',
                        'terabyte': 'Terabyte',
                        'americanas': 'Americanas',
                        'ibyte': 'iBytes',
                        'gshield': 'Gshield',
                        'aliexpress': 'AliExpress',
                        'fastshop': 'Fast Shop',
                        'gigantec': 'Gigantec',
                        'makerhero': 'MakerHero',
                        'kalunga': 'Kalunga',
                    }[nome])
                    job['lojas'][nome] = {'status': estado, 'count': quantidade}
                job['progresso'] = 100
                job['concluidas'] = len(nomes_lojas)
        return dados

    print(f"[Busca] Pesquisando '{produto}'...")
    todos = []

    inicio = time.time()

    lojas_fixas = [
        ('mercadolivre', buscar_mercadolivre),
        ('kabum',        buscar_kabum),
        ('amazon',       buscar_amazon),
        ('terabyte',     buscar_terabyte),
        ('americanas',   buscar_americanas),
        ('ibyte',        buscar_ibyte),
        ('gshield',      buscar_gshield),
        ('aliexpress',   buscar_aliexpress),
        ('fastshop',     buscar_fastshop),
        ('gigantec',     buscar_gigantec),
        ('makerhero',    buscar_makerhero),
        ('kalunga',      buscar_kalunga),
    ]
    if not _busca_gshield_aplicavel(produto):
        if job:
            _marcar(job, 'gshield', 'not_applicable', 0, total_lojas)
        lojas_fixas = [(nome, fn) for nome, fn in lojas_fixas if nome != 'gshield']
    if lojas_incluir is not None:
        nomes_solicitados = set(lojas_incluir)
        desconhecidas = nomes_solicitados - set(STORE_LOCKS)
        if desconhecidas:
            raise ValueError(
                f"Lojas não reconhecidas: {', '.join(sorted(desconhecidas))}."
            )
        lojas_fixas = [
            (nome, fn) for nome, fn in lojas_fixas if nome in nomes_solicitados
        ]

    fontes_estritas = {
        'mercadolivre': 'Mercado Livre',
        'americanas': 'Americanas',
        'gshield': 'Gshield',
        'aliexpress': 'AliExpress',
    }

    lojas_status = {
        nome: 'not_requested' for nome in STORE_LOCKS
    }
    if not _busca_gshield_aplicavel(produto):
        lojas_status['gshield'] = 'not_applicable'

    def _rodar(nome_loja, fn):
        lock = STORE_LOCKS[nome_loja]
        if pular_lojas_ocupadas and not lock.acquire(blocking=False):
            return [], 'busy'
        if not pular_lojas_ocupadas:
            lock.acquire()
        try:
            with _lock_arquivo_loja(nome_loja, sem_espera=pular_lojas_ocupadas) as lock_arquivo_ok:
                if not lock_arquivo_ok:
                    return [], 'busy'
                _iniciar(job, nome_loja)
                try:
                    print(f"-> {nome_loja} iniciado...")
                    t0  = time.time()
                    res = buscar_com_provider_oficial(nome_loja, produto)
                    if res is None:
                        if not forcar_busca and circuit_breaker.esta_aberto(nome_loja):
                            restante = circuit_breaker.tempo_restante(nome_loja)
                            raise BloqueioLoja(
                                f"{nome_loja} em pausa temporária de circuit breaker ({restante}s)."
                            )
                        res = fn(produto)
                    circuit_breaker.registrar_sucesso(nome_loja)
                    site = fontes_estritas.get(nome_loja)
                    if site:
                        res = _filtrar_estrito(produto, res, validar_termos=True)
                    else:
                        res = _filtrar_estrito(produto, res, validar_termos=False)
                    dt  = time.time() - t0
                    print(f"[OK] {nome_loja} concluido em {dt:.1f}s ({len(res)} produtos)")
                    status = 'no_relevant' if nome_loja == 'gshield' and not res else 'done'
                    _marcar(job, nome_loja, status, len(res), total_lojas)
                    return res, 'success'
                except Exception as e:
                    print(f"[ERRO] {nome_loja} falhou: {e}")
                    if isinstance(e, BloqueioLoja):
                        circuit_breaker.registrar_bloqueio(nome_loja)
                        status = 'blocked'
                    else:
                        status = 'error'
                    _marcar(job, nome_loja, status, 0, total_lojas)
                    return [], status
        finally:
            lock.release()

    # ── Lojas fixas, todas em paralelo com timeout global de segurança ─────
    executor = ThreadPoolExecutor(max_workers=max(total_lojas, 1))
    try:
        futuros = {
            executor.submit(_rodar, nome, fn): nome
            for nome, fn in lojas_fixas
        }
        pendentes = set(futuros.keys())
        prazo = inicio + STORE_TIMEOUT_SEGUNDOS
        while pendentes:
            restante = prazo - time.time()
            if restante <= 0:
                break
            prontos, pendentes = wait(
                pendentes, timeout=restante, return_when=FIRST_COMPLETED
            )
            if not prontos:
                break
            for futuro in prontos:
                nome = futuros[futuro]
                try:
                    res, status = futuro.result()
                    todos.extend(res)
                    lojas_status[nome] = status
                except Exception as e:
                    print(f"[Busca] Erro em futuro: {e}")
                    lojas_status[nome] = 'error'

        for futuro in pendentes:
            nome = futuros[futuro]
            print(f"[TIMEOUT] {nome} excedeu {STORE_TIMEOUT_SEGUNDOS}s.")
            lojas_status[nome] = 'error'
            _marcar(job, nome, 'error', 0, total_lojas)
    finally:
        executor.shutdown(wait=False, cancel_futures=True)

    print(f"[Busca] Todas as lojas concluidas em {time.time() - inicio:.1f}s (paralelo)")

    if lojas_incluir is None:
        try:
            feed_res = buscar_feed_afiliados_ativo(produto)
            if feed_res:
                todos.extend(_filtrar_estrito(produto, feed_res, validar_termos=False))
        except Exception as e:
            print(f"[Feed] Erro ao consultar feed de afiliados: {e}")

    todos = _deduplicar(todos)
    filtrados = _filtrar(produto, todos) if FILTRAR_RESULTADOS else list(todos)
    filtrados = _classificar(filtrados)
    filtrados = sorted(
        filtrados,
        key=lambda p: (p.get('preco', 0) == 0, p.get('preco', 0))
    )

    if job:
        try:
            job['produtos_encontrados'] = len(filtrados)
        except Exception:
            pass

    dados = {
        'produto': produto,
        'do_cache': False,
        'produtos': filtrados,
        'lojas_status': lojas_status,
    }
    lojas_executadas = [
        st for st in lojas_status.values()
        if st not in ('not_requested', 'not_applicable')
    ]
    falhas = sum(1 for st in lojas_executadas if st in ('blocked', 'error', 'busy'))
    cache_saudavel = bool(filtrados) and (
        not lojas_executadas or falhas < len(lojas_executadas) / 2
    )
    if salvar_cache and cache_saudavel and (lojas_incluir is None or len(lojas_fixas) == len(STORE_LOCKS)):
        _salvar_cache(produto, dados)
    print(f"[Busca] {len(todos)} brutos -> {len(filtrados)} relevantes.")
    return dados