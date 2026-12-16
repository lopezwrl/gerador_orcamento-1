from dotenv import load_dotenv
from .paths import INSTANCE_DIR, PROJECT_ROOT

load_dotenv(PROJECT_ROOT / ".env")

from pathlib import Path
from flask import (
    Flask, abort, render_template, request, send_file, redirect,
    url_for, jsonify, Response, send_from_directory, session
)
from .comparador import (
    comparar,
    ler_cache_historico,
    TOTAL_LOJAS,
)
from .providers import status_fontes
from .gerar_pdf import gerar_pdf
from .gerar_excel import gerar_excel_comparacao, gerar_excel_orcamento
from .scrapers.driver_manager import pre_aquecer
from .models import db
import os
import json
import re
import secrets
import time
import threading
import unicodedata
from datetime import datetime
from decimal import Decimal, InvalidOperation
from statistics import median

from flask_login import LoginManager, current_user, login_user
from flask_migrate import Migrate
from flask_wtf.csrf import CSRFProtect, generate_csrf
from .auth_routes import auth_bp, limiter
from .models import AlertaPreco, Usuario

INSTANCE_DIR.mkdir(parents=True, exist_ok=True)
app = Flask(__name__, instance_path=str(INSTANCE_DIR), instance_relative_config=True)

_em_teste = os.environ.get("TESTING") == "1"
app.config["SQLALCHEMY_DATABASE_URI"] = (
    "sqlite://"
    if _em_teste and "DATABASE_URL" not in os.environ
    else os.environ.get("DATABASE_URL", "sqlite:///orcatech.db")
)
app.config["SQLALCHEMY_TRACK_MODIFICATIONS"] = False
app.config["TESTING"] = _em_teste
app.config["DEBUG"] = os.environ.get("FLASK_DEBUG", "").lower() in {"1", "true", "yes"}
_app_env = os.environ.get("APP_ENV", "").strip().lower()
_require_login_env = os.environ.get("REQUIRE_LOGIN")
if _require_login_env is not None:
    app.config["REQUIRE_LOGIN"] = _require_login_env.strip().lower() in {"1", "true", "yes", "sim"}
else:
    app.config["REQUIRE_LOGIN"] = _em_teste or _app_env in {"production", "prod"}
app.config["SESSION_COOKIE_HTTPONLY"] = True
app.config["SESSION_COOKIE_SAMESITE"] = "Lax"
app.config["SESSION_COOKIE_SECURE"] = _app_env in {"production", "prod"}
if not app.config["REQUIRE_LOGIN"] or app.config["DEBUG"]:
    app.config["SEND_FILE_MAX_AGE_DEFAULT"] = 0
app.config["RATELIMIT_STORAGE_URI"] = os.environ.get(
    "RATELIMIT_STORAGE_URI", "memory://"
)
try:
    app.config["ORCAMENTO_VALIDADE_DIAS"] = int(
        os.environ.get("ORCAMENTO_VALIDADE_DIAS", "15")
    )
except ValueError as exc:
    raise RuntimeError("ORCAMENTO_VALIDADE_DIAS deve ser um número inteiro.") from exc
if app.config["ORCAMENTO_VALIDADE_DIAS"] < 1:
    raise RuntimeError("ORCAMENTO_VALIDADE_DIAS deve ser maior que zero.")
try:
    app.config["LINK_COMPARTILHAMENTO_DIAS"] = int(
        os.environ.get("LINK_COMPARTILHAMENTO_DIAS", "7")
    )
    app.config["ORCAMENTO_MAX_EMAILS_HORA"] = int(
        os.environ.get("ORCAMENTO_MAX_EMAILS_HORA", "5")
    )
except ValueError as exc:
    raise RuntimeError(
        "LINK_COMPARTILHAMENTO_DIAS e ORCAMENTO_MAX_EMAILS_HORA devem ser inteiros."
    ) from exc
if app.config["LINK_COMPARTILHAMENTO_DIAS"] < 1:
    raise RuntimeError("LINK_COMPARTILHAMENTO_DIAS deve ser maior que zero.")
if app.config["ORCAMENTO_MAX_EMAILS_HORA"] < 1:
    raise RuntimeError("ORCAMENTO_MAX_EMAILS_HORA deve ser maior que zero.")
try:
    app.config["MONITORAMENTOS_LIMITE_USUARIO"] = int(
        os.environ.get("MONITORAMENTOS_LIMITE_USUARIO", "50")
    )
    app.config["MONITORAMENTO_JITTER_SEGUNDOS"] = int(
        os.environ.get("MONITORAMENTO_JITTER_SEGUNDOS", "300")
    )
except ValueError as exc:
    raise RuntimeError(
        "MONITORAMENTOS_LIMITE_USUARIO e MONITORAMENTO_JITTER_SEGUNDOS devem ser inteiros."
    ) from exc
if app.config["MONITORAMENTOS_LIMITE_USUARIO"] < 1:
    raise RuntimeError("MONITORAMENTOS_LIMITE_USUARIO deve ser maior que zero.")
if app.config["MONITORAMENTO_JITTER_SEGUNDOS"] < 0:
    raise RuntimeError("MONITORAMENTO_JITTER_SEGUNDOS não pode ser negativo.")
app.config["ALERTAS_PRECO_POR_EMAIL"] = os.environ.get(
    "ALERTAS_PRECO_POR_EMAIL", "false"
).strip().lower() in {"1", "true", "yes", "sim"}
app.config["FEATURE_EMPRESARIAL_ENABLED"] = os.environ.get(
    "FEATURE_EMPRESARIAL_ENABLED", "false"
).strip().lower() in {"1", "true", "yes", "sim"}
try:
    app.config["ALCADA_APROVACAO_LIMITE"] = Decimal(
        os.environ.get("ALCADA_APROVACAO_LIMITE", "10000.00").replace(",", ".")
    ).quantize(Decimal("0.01"))
except (InvalidOperation, ValueError) as exc:
    raise RuntimeError("ALCADA_APROVACAO_LIMITE deve ser um valor monetário válido.") from exc
if (
    not app.config["ALCADA_APROVACAO_LIMITE"].is_finite()
    or app.config["ALCADA_APROVACAO_LIMITE"] <= 0
):
    raise RuntimeError("ALCADA_APROVACAO_LIMITE deve ser maior que zero.")
app.config["ADMIN_PODE_AUTOAPROVAR"] = os.environ.get(
    "ADMIN_PODE_AUTOAPROVAR", "false"
).strip().lower() in {"1", "true", "yes", "sim"}
app.config["APP_BASE_URL"] = os.environ.get("APP_BASE_URL", "http://127.0.0.1:5000").rstrip("/")
app.config["SMTP_HOST"] = os.environ.get("SMTP_HOST", "").strip()
app.config["SMTP_PORT"] = os.environ.get("SMTP_PORT", "587").strip()
app.config["SMTP_USERNAME"] = os.environ.get("SMTP_USERNAME", "").strip()
app.config["SMTP_PASSWORD"] = os.environ.get("SMTP_PASSWORD", "")
app.config["SMTP_USE_TLS"] = os.environ.get("SMTP_USE_TLS", "true").strip().lower() in {
    "1", "true", "yes", "sim"
}
app.config["SMTP_FROM"] = os.environ.get("SMTP_FROM", "").strip()

secret_key = os.environ.get("SECRET_KEY")
if not secret_key:
    if not app.config["TESTING"]:
        raise RuntimeError("A variável SECRET_KEY deve estar definida no arquivo .env.")
    secret_key = "testing-only-secret-key"
app.config["SECRET_KEY"] = secret_key

db.init_app(app)
csrf = CSRFProtect(app)
migrate = Migrate(app, db)
login_manager = LoginManager(app)
login_manager.login_view = "auth.login"
limiter.init_app(app)


@login_manager.user_loader
def carregar_usuario(usuario_id):
    usuario = db.session.get(Usuario, int(usuario_id))
    return usuario if usuario and usuario.ativo else None


@app.context_processor
def disponibilizar_alertas_nao_lidos():
    if not current_user.is_authenticated:
        return {"alertas_nao_lidos": 0}
    quantidade = (
        AlertaPreco.query.filter(
            AlertaPreco.lido_em.is_(None),
            AlertaPreco.monitoramento.has(usuario_id=current_user.id),
        )
        .count()
    )
    return {"alertas_nao_lidos": quantidade}


def _obter_ou_criar_usuario_local():
    usuario = (
        Usuario.query.filter_by(ativo=True, papel="admin").order_by(Usuario.id.asc()).first()
        or Usuario.query.filter_by(ativo=True).order_by(Usuario.id.asc()).first()
    )
    if usuario:
        return usuario
    usuario = Usuario(
        nome="Operador Local",
        email="local@orcatech.local",
        papel="admin",
        ativo=True,
    )
    usuario.set_senha(secrets.token_urlsafe(32))
    db.session.add(usuario)
    db.session.commit()
    return usuario


@app.before_request
def exigir_login():
    if request.endpoint in {
        "static",
        "favicon",
        "auth.login",
        "auth.logout",
        "auth.entrar",
        "compartilhamento.publico",
        "spa.api_session",
        "spa.api_entrar",
        "spa.api_login",
        "spa.api_logout",
    }:
        return None
    if not app.config.get("REQUIRE_LOGIN", True):
        if not session.get("operador_nome") or not current_user.is_authenticated:
            if request.path.startswith("/api/v1/"):
                return jsonify(ok=False, error="Identificação necessária."), 401
            if request.path.startswith("/api/") or request.path.startswith("/status/") or request.path.startswith("/progresso/") or request.path.startswith("/stream/"):
                login_user(_obter_ou_criar_usuario_local())
                return None
            return redirect(url_for("auth.entrar", next=request.full_path.rstrip("?")))
        return None
    if not current_user.is_authenticated:
        if request.path.startswith("/api/v1/"):
            return jsonify(ok=False, error="Autenticação necessária."), 401
        return redirect(url_for("auth.login", next=request.full_path.rstrip("?")))
    return None


_SPA_ENDPOINTS = {
    "home",
    "aguardando",
    "resultado",
    "rever",
    "orcamentos",
    "relatorios",
    "auth.entrar",
    "auth.login",
    "auth.usuarios",
    "fornecedores.listar",
    "orcamento.carrinho",
    "orcamento.detalhe",
    "aprovacoes.fila",
    "monitoramento.listar",
    "empresarial.estrutura",
    "empresarial.relatorios",
    "empresarial.pedidos_orcamento",
    "empresarial.detalhe_pedido",
}


def _spa_index_path():
    return Path(app.root_path) / "static" / "spa" / "index.html"


@app.before_request
def servir_react_spa():
    if app.config.get("TESTING") or request.method != "GET":
        return None
    if request.args.get("ssr") == "1" or request.endpoint not in _SPA_ENDPOINTS:
        return None
    if request.endpoint in {"empresarial.estrutura", "empresarial.relatorios", "empresarial.pedidos_orcamento", "empresarial.detalhe_pedido"}:
        if not app.config.get("FEATURE_EMPRESARIAL_ENABLED"):
            abort(404)
    if request.endpoint == "auth.usuarios" and (not app.config.get("REQUIRE_LOGIN") or current_user.papel != "admin"):
        return redirect(url_for("home"))
    spa_file = _spa_index_path()
    if not spa_file.is_file():
        return None
    html = spa_file.read_text(encoding="utf-8").replace("{{ csrf_token() }}", generate_csrf())
    resp = Response(html, mimetype="text/html")
    resp.headers["Cache-Control"] = "no-store, private"
    return resp


@app.after_request
def adicionar_cabecalhos_seguranca(response):
    response.headers.setdefault(
        "Content-Security-Policy",
        "default-src 'self'; "
        "script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; "
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
        "font-src 'self' data: https://fonts.gstatic.com; "
        "img-src 'self' data: https:; "
        "connect-src 'self'; "
        "object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
    )
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    return response


app.register_blueprint(auth_bp)
from .orcamento_routes import aprovacoes_bp, orcamento_bp
app.register_blueprint(orcamento_bp)
app.register_blueprint(aprovacoes_bp)
from .compartilhamento_routes import compartilhamento_bp
app.register_blueprint(compartilhamento_bp)
from .fornecedores_routes import fornecedores_bp
app.register_blueprint(fornecedores_bp)
from .monitoramento_routes import monitoramento_bp
app.register_blueprint(monitoramento_bp)
from .empresarial_routes import empresarial_bp
app.register_blueprint(empresarial_bp)
from .spa_api import spa_bp
app.register_blueprint(spa_bp)

@app.route('/favicon.ico')
def favicon():
    """Ícone da aba do navegador (vale para todas as páginas, mesmo sem <link> no template)."""
    return send_from_directory(os.path.join(app.root_path, 'static', 'favicon'),
                               'favicon.ico', mimetype='image/vnd.microsoft.icon')


from .paths import HISTORICO_FILE

_jobs = {}
_jobs_lock = threading.Lock()
_historico_lock = threading.Lock()
_JOB_TTL_SEGUNDOS = 7200
_JOB_MAX_MEMORIA = 100


def _limpar_jobs_antigos():
    """Remove jobs finalizados antigos para evitar crescimento infinito em memória."""
    agora = time.time()
    expirados = [
        jid for jid, j in _jobs.items()
        if j.get("status") in ("done", "error")
        and (agora - j.get("criado_ts", agora)) > _JOB_TTL_SEGUNDOS
    ]
    for jid in expirados:
        _jobs.pop(jid, None)
    if len(_jobs) > _JOB_MAX_MEMORIA:
        finalizados = sorted(
            (
                (j.get("criado_ts", 0), jid)
                for jid, j in _jobs.items()
                if j.get("status") in ("done", "error")
            )
        )
        for _, jid in finalizados[: len(_jobs) - _JOB_MAX_MEMORIA]:
            _jobs.pop(jid, None)


def ler_historico():
    with _historico_lock:
        if not os.path.exists(HISTORICO_FILE):
            return []
        try:
            with open(HISTORICO_FILE, "r", encoding="utf-8") as f:
                return json.load(f)
        except (OSError, json.JSONDecodeError):
            return []


def salvar_historico(produto, produtos):
    validos = [p for p in produtos if p.get("preco", 0) > 0]
    if not validos:
        return
    mais_barato = min(validos, key=lambda x: x["preco"])
    premium     = max(validos, key=lambda x: x["preco"])
    economia    = economia_mesmo_modelo(validos)
    registro = {
        "data": datetime.now().strftime("%d/%m/%Y %H:%M"),
        "produto": produto,
        "total": len(produtos),
        "mais_barato_nome":  mais_barato["nome"][:50],
        "mais_barato_preco": mais_barato["preco_texto"],
        "mais_barato_site":  mais_barato["site"],
        "premium_nome":  premium["nome"][:50],
        "premium_preco": premium["preco_texto"],
        "premium_site":  premium["site"],
        "economia": f"R$ {economia:,.2f}".replace(',','X').replace('.',',').replace('X','.')
    }
    with _historico_lock:
        if os.path.exists(HISTORICO_FILE):
            try:
                with open(HISTORICO_FILE, "r", encoding="utf-8") as f:
                    historico = json.load(f)
            except (OSError, json.JSONDecodeError):
                historico = []
        else:
            historico = []
        historico.append(registro)
        tmp = str(HISTORICO_FILE) + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(historico, f, ensure_ascii=False, indent=2)
        os.replace(tmp, HISTORICO_FILE)


def economia_mesmo_modelo(produtos):
    grupos = {}
    cores = {
        'preto', 'preta', 'branco', 'branca', 'azul', 'verde', 'cinza',
        'dourado', 'dourada', 'prata', 'roxo', 'rosa',
    }
    for produto in produtos:
        nome = unicodedata.normalize('NFD', produto.get('nome', '').lower())
        nome = ''.join(c for c in nome if unicodedata.category(c) != 'Mn')
        chave = tuple(
            token for token in re.findall(r'\w+', nome)
            if token not in cores
        )
        preco = produto.get('preco', 0)
        if chave and preco > 0:
            grupos.setdefault(chave, []).append(preco)

    economias = [
        median(precos) - min(precos)
        for precos in grupos.values()
        if len(precos) > 1
    ]
    return round(max(economias, default=0), 2)


def ultima_pesquisa():
    historico = ler_historico()
    return historico[-1] if historico else None


def _parse_valor_brl(texto):
    """Converte 'R$ 7.735,19' -> 7735.19. Usado para reconstruir números
    a partir dos valores já formatados que ficam salvos no historico.json."""
    try:
        s = re.sub(r'[^\d,.]', '', str(texto))
        if not s:
            return 0.0
        if ',' in s and '.' in s:
            s = s.replace('.', '').replace(',', '.')
        elif ',' in s:
            s = s.replace(',', '.')
        return float(s)
    except Exception:
        return 0.0


def _worker(job_id, produto, forcar):
    with _jobs_lock:
        _jobs[job_id]["status"] = "running"
        job_ref = _jobs[job_id]

    try:
        resultado = comparar(
            produto,
            forcar_busca=forcar,
            job=job_ref,
        )
        if not resultado.get("do_cache"):
            with app.app_context():
                from .monitoramento_service import (
                    avaliar_alertas_diretos,
                    persistir_resultados_precos,
                )

                persistir_resultados_precos(produto, resultado["produtos"])
                avaliar_alertas_diretos(app, produto, resultado["produtos"])
        salvar_historico(produto, resultado["produtos"])
        with _jobs_lock:
            _jobs[job_id]["status"] = "done"
            _jobs[job_id]["resultado"] = resultado

    except Exception as e:
        with _jobs_lock:
            _jobs[job_id]["status"] = "error"
            _jobs[job_id]["erro"] = str(e)


@app.route('/')
def home():
    ultima    = ultima_pesquisa()
    historico = ler_historico()
    return render_template(
        'index.html',
        ultima=ultima,
        historico=historico,
        fontes=status_fontes(),
    )


@app.route('/api/fontes')
def api_fontes():
    return jsonify({"fontes": status_fontes()})


def _iniciar_job_busca(produto, solicitante, forcar=False):
    job_id = secrets.token_urlsafe(12)

    lojas_base = {
        "mercadolivre": {"status": "pending", "count": 0},
        "kabum":        {"status": "pending", "count": 0},
        "amazon":       {"status": "pending", "count": 0},
        "terabyte":     {"status": "pending", "count": 0},
        "americanas":   {"status": "pending", "count": 0},
        "ibyte":        {"status": "pending", "count": 0},
        "gshield":      {"status": "pending", "count": 0},
        "aliexpress":   {"status": "pending", "count": 0},
        "fastshop":     {"status": "pending", "count": 0},
        "gigantec":     {"status": "pending", "count": 0},
        "makerhero":    {"status": "pending", "count": 0},
        "kalunga":      {"status": "pending", "count": 0},
    }

    with _jobs_lock:
        _limpar_jobs_antigos()
        _jobs[job_id] = {
            "status": "pending",
            "criado_ts": time.time(),
            "usuario_id": current_user.id,
            "produto": produto,
            "solicitante": solicitante,
            "resultado": None,
            "progresso": 0,
            "lojas": lojas_base,
            "produtos_encontrados": 0,
        }

    t = threading.Thread(
        target=_worker,
        args=(job_id, produto, forcar),
        daemon=True,
    )
    t.start()
    return job_id


@app.route('/buscar', methods=['POST'])
def buscar():
    produto     = request.form.get('produto', '').strip() or 'tecnologia'
    solicitante = current_user.nome
    forcar      = request.form.get('forcar_busca') == '1'

    job_id = _iniciar_job_busca(produto, solicitante, forcar=forcar)
    return redirect(url_for('aguardando', job_id=job_id, solicitante=solicitante))


@app.route('/aguardando/<job_id>')
def aguardando(job_id):
    with _jobs_lock:
        job = _jobs.get(job_id)
    if not job or job["usuario_id"] != current_user.id:
        abort(404)
    return render_template('aguardando.html',
                           job_id=job_id,
                           produto=job['produto'],
                           solicitante=current_user.nome)


@app.route('/status/<job_id>')
def status(job_id):
    """
    Retorna status completo do job incluindo progresso por loja.
    Mantido para compatibilidade — o aguardando.html deve passar a usar
    /stream/<job_id> (Server-Sent Events), mas esse endpoint continua
    funcionando como fallback via polling se precisar.
    """
    with _jobs_lock:
        job = _jobs.get(job_id)
    if not job or job["usuario_id"] != current_user.id:
        abort(404)

    return jsonify({
        "status": job["status"],
        "progresso": job.get("progresso", 0),
        "lojas": job.get("lojas", {}),
        "produtos_encontrados": job.get("produtos_encontrados", 0)
    })


@app.route('/progresso/<job_id>')
def progresso(job_id):
    """Alias mantido para compatibilidade retroativa."""
    return status(job_id)


@app.route('/stream/<job_id>')
def stream(job_id):
    """
    Server-Sent Events: empurra o status do job para o navegador assim que
    ele muda, em vez do front ficar perguntando (polling) a cada X segundos.
    O cliente consome com `new EventSource('/stream/<job_id>')`.
    """
    with _jobs_lock:
        job = _jobs.get(job_id)
    if not job or job["usuario_id"] != current_user.id:
        abort(404)

    def gerar():
        ultimo_estado = None
        tentativas_sem_job = 0

        while True:
            with _jobs_lock:
                job = _jobs.get(job_id)
                if job:
                    estado = {
                        "status": job.get("status", "pending"),
                        "progresso": job.get("progresso", 0),
                        "lojas": {
                            k: dict(v) if isinstance(v, dict) else v
                            for k, v in job.get("lojas", {}).items()
                        },
                        "produtos_encontrados": job.get("produtos_encontrados", 0),
                    }
                else:
                    estado = None

            if not estado:
                tentativas_sem_job += 1
                # Job pode ainda não ter sido registrado por uma fração de
                # segundo (corrida entre o redirect e a thread). Só desiste
                # de fato depois de algumas tentativas.
                if tentativas_sem_job > 5:
                    yield f"data: {json.dumps({'status': 'not_found'})}\n\n"
                    break
                time.sleep(0.3)
                continue

            if estado != ultimo_estado:
                yield f"data: {json.dumps(estado)}\n\n"
                ultimo_estado = estado

            if estado["status"] in ("done", "error"):
                break

            time.sleep(0.6)

    resp = Response(gerar(), mimetype="text/event-stream")
    resp.headers["Cache-Control"] = "no-cache"
    resp.headers["X-Accel-Buffering"] = "no"  # evita buffer se houver nginx na frente
    resp.headers["Connection"] = "keep-alive"
    return resp


@app.route('/resultado/<job_id>')
def resultado(job_id):
    with _jobs_lock:
        job = _jobs.get(job_id)
    if not job or job["usuario_id"] != current_user.id:
        abort(404)
    if job["status"] != "done":
        return redirect(url_for('aguardando', job_id=job_id))
    res = job["resultado"]
    return render_template('resultados.html',
                           produto=res['produto'],
                           solicitante=current_user.nome,
                           produtos=res['produtos'],
                           do_cache=res['do_cache'],
                           lojas_status=res.get('lojas_status', {}))


@app.route('/orcamentos')
def orcamentos():
    historico = ler_historico()
    orcamentos_view = []
    for i, item in enumerate(historico):
        item_com_id = dict(item)
        item_com_id['id'] = i
        orcamentos_view.append(item_com_id)
    orcamentos_view.reverse()  # mais recentes primeiro
    with _jobs_lock:
        jobs_ativos = {
            jid: j for jid, j in _jobs.items()
            if j["usuario_id"] == current_user.id
            and j["status"] in ("pending", "running")
        }
    return render_template('orcamentos.html', orcamentos=orcamentos_view, jobs_ativos=jobs_ativos)


@app.route('/relatorios')
def relatorios():
    historico = ler_historico()
    total_cotacoes = len(historico)
    economias = [_parse_valor_brl(h.get('economia', '0')) for h in historico]
    economia_total = f"{sum(economias):,.2f}".replace(',', 'X').replace('.', ',').replace('X', '.')
    return render_template('relatorios.html', historico=historico, total_lojas=TOTAL_LOJAS,
                           total_cotacoes=total_cotacoes, economia_total=economia_total)


@app.route('/api/relatorios_dados')
def relatorios_dados():
    """
    Dados agregados do historico.json prontos para alimentar gráficos
    (Chart.js ou similar) na página de relatórios: economia acumulada,
    lojas mais baratas e produtos mais pesquisados.
    """
    historico = ler_historico()
    if not historico:
        return jsonify({"vazio": True})

    economias = [_parse_valor_brl(h.get("economia", "0")) for h in historico]

    economia_acumulada = []
    soma = 0.0
    for e in economias:
        soma += e
        economia_acumulada.append(round(soma, 2))

    contagem_lojas = {}
    for h in historico:
        loja = h.get("mais_barato_site") or "—"
        contagem_lojas[loja] = contagem_lojas.get(loja, 0) + 1

    contagem_produtos = {}
    for h in historico:
        p = (h.get("produto") or "—").strip().lower()
        contagem_produtos[p] = contagem_produtos.get(p, 0) + 1
    top_produtos = sorted(contagem_produtos.items(), key=lambda kv: -kv[1])[:8]

    return jsonify({
        "vazio": False,
        "total_buscas":   len(historico),
        "economia_total": round(sum(economias), 2),
        "economia_media": round(sum(economias) / len(economias), 2) if economias else 0,
        "labels":             [h.get("produto", "—")[:24] for h in historico],
        "datas":              [h.get("data", "") for h in historico],
        "economias":          economias,
        "economia_acumulada": economia_acumulada,
        "lojas_mais_baratas": contagem_lojas,
        "top_produtos": [{"produto": p, "vezes": v} for p, v in top_produtos],
    })


@app.route('/rever/<int:indice>')
def rever(indice):
    historico = ler_historico()
    if indice < 0 or indice >= len(historico):
        return redirect(url_for('orcamentos'))
    item    = historico[indice]
    produto = item['produto']
    resultado = ler_cache_historico(produto)
    if resultado is None:
        if app.config.get("TESTING"):
            resultado = comparar(produto, forcar_busca=False)
        else:
            job_id = _iniciar_job_busca(produto, current_user.nome, forcar=False)
            return redirect(url_for('aguardando', job_id=job_id, solicitante=current_user.nome))
    return render_template('resultados.html',
                           produto=produto,
                           solicitante=current_user.nome,
                           produtos=resultado['produtos'],
                           do_cache=resultado['do_cache'],
                           lojas_status=resultado.get('lojas_status', {}))


def _filtrar_selecionados_pdf(produtos, selecionados_raw):
    if not selecionados_raw:
        return None
    chaves = set(selecionados_raw)
    escolhidos = [
        p for p in produtos
        if f"{p.get('site', '')}|{p.get('nome', '')}|{p.get('preco', 0)}" in chaves
    ]
    return escolhidos or None


@app.route('/gerar_pdf', methods=['POST'])
def baixar_pdf():
    produto     = request.form.get('produto', 'produto')
    solicitante = request.form.get('solicitante', '') or current_user.nome
    try:
        limite = int(request.form.get('limite', '6'))
    except ValueError:
        limite = 6
    limite = max(3, min(limite, 15))
    lojas_filtro = request.form.getlist('lojas_ativas')
    selecionados_raw = request.form.getlist('selecionados')

    resultado = comparar(produto)
    produtos_pdf = list(resultado['produtos'])
    if lojas_filtro:
        permitidas = set(lojas_filtro)
        filtrados_loja = [p for p in produtos_pdf if p.get('site') in permitidas]
        if filtrados_loja:
            produtos_pdf = filtrados_loja
    escolhidos = _filtrar_selecionados_pdf(produtos_pdf, selecionados_raw)
    caminho_pdf = gerar_pdf(
        produto,
        escolhidos if escolhidos is not None else produtos_pdf,
        solicitante,
        limite=len(escolhidos) if escolhidos is not None else limite,
        curar=escolhidos is None,
    )
    return send_file(caminho_pdf, as_attachment=True,
                     download_name=os.path.basename(caminho_pdf),
                     mimetype='application/pdf')


@app.route('/gerar_pdf_historico/<int:indice>', methods=['GET', 'POST'])
def gerar_pdf_historico(indice):
    historico = ler_historico()
    if indice < 0 or indice >= len(historico):
        return redirect(url_for('orcamentos'))
    item        = historico[indice]
    produto     = item['produto']
    solicitante = request.form.get('solicitante', '') or current_user.nome
    resultado   = ler_cache_historico(produto) or comparar(produto, forcar_busca=False)
    caminho_pdf = gerar_pdf(produto, resultado['produtos'], solicitante)
    return send_file(caminho_pdf, as_attachment=True,
                     download_name=os.path.basename(caminho_pdf),
                     mimetype='application/pdf')


@app.route('/gerar_excel', methods=['POST'])
def baixar_excel():
    produto = request.form.get('produto', 'produto')
    solicitante = request.form.get('solicitante', '') or current_user.nome
    try:
        limite = int(request.form.get('limite', '30'))
    except ValueError:
        limite = 30
    limite = max(5, min(limite, 50))
    lojas_filtro = request.form.getlist('lojas_ativas')
    selecionados_raw = request.form.getlist('selecionados')

    resultado = comparar(produto)
    produtos_xlsx = list(resultado['produtos'])
    if lojas_filtro:
        permitidas = set(lojas_filtro)
        filtrados_loja = [p for p in produtos_xlsx if p.get('site') in permitidas]
        if filtrados_loja:
            produtos_xlsx = filtrados_loja
    escolhidos = _filtrar_selecionados_pdf(produtos_xlsx, selecionados_raw)
    caminho_xlsx = gerar_excel_comparacao(
        produto,
        escolhidos if escolhidos is not None else produtos_xlsx,
        solicitante,
        limite=len(escolhidos) if escolhidos is not None else limite,
    )
    return send_file(
        caminho_xlsx,
        as_attachment=True,
        download_name=os.path.basename(caminho_xlsx),
        mimetype='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    )


@app.route('/orcamento/<int:orcamento_id>/excel', methods=['GET'])
def baixar_excel_orcamento(orcamento_id):
    from .models import Orcamento
    from .orcamento_workflow import usuario_pode_aprovar

    orcamento = Orcamento.query.get_or_404(orcamento_id)
    permitido = (
        current_user.papel == "admin"
        or orcamento.usuario_id == current_user.id
        or (orcamento.status == "aguardando_aprovacao" and usuario_pode_aprovar(current_user, orcamento))
    )
    if not permitido:
        abort(404)
    caminho_xlsx = gerar_excel_orcamento(orcamento)
    return send_file(
        caminho_xlsx,
        as_attachment=True,
        download_name=os.path.basename(caminho_xlsx),
        mimetype='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    )


def _iniciar_agendador_monitoramento():
    if app.config.get("TESTING") or getattr(app, "_monitor_scheduler_started", False):
        return
    if app.config.get("DEBUG") and os.environ.get("WERKZEUG_RUN_MAIN") != "true":
        return
    try:
        from apscheduler.schedulers.background import BackgroundScheduler
        from .monitoramento_service import verificar_precos

        scheduler = BackgroundScheduler(daemon=True)
        scheduler.add_job(
            lambda: verificar_precos(app),
            trigger="interval",
            minutes=15,
            id="verificar_precos_periodico",
            replace_existing=True,
        )
        scheduler.start()
        app._monitor_scheduler = scheduler
        app._monitor_scheduler_started = True
    except Exception as exc:
        print(f"[Monitoramento] Agendador não iniciado: {exc}")


_iniciar_agendador_monitoramento()


if __name__ == '__main__':
    print("✓ OrçaTech iniciado")

    # NÃO chame pre_aquecer() aqui — abre uma janela Chrome visível à toa.
    # O ChromeDriver é baixado automaticamente na primeira busca real.

    app.run(debug=app.config["DEBUG"], use_reloader=False, threaded=True)