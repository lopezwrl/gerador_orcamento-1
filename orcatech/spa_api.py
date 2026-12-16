"""JSON API blueprint (/api/v1) powering the React frontend without duplicating backend logic."""

from collections import defaultdict
from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal, InvalidOperation
import secrets
from urllib.parse import urlencode

from flask import Blueprint, abort, current_app, jsonify, request, session, url_for
from flask_login import current_user, login_required, login_user, logout_user
from flask_wtf.csrf import generate_csrf
from sqlalchemy import and_, func, or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import joinedload

from .auth import admin_required, approver_required, comprador_required, owner_or_admin
from .auth_routes import _safe_next, _slug_operador, limiter
from .comparador import TOTAL_LOJAS, comparar, ler_cache_historico
from .compartilhamento_routes import STATUS_COMPARTILHAVEIS
from .email_service import enfileirar_email, notificar_aprovadores, notificar_solicitante
from .empresarial_routes import _TRANSICOES_PEDIDO, _codigo_valido, _dados_relatorio, _limite_monetario
from .empresarial_service import (
    emitir_pedidos_compra,
    expressao_total_orcamento,
    funcionalidade_empresarial_ativa,
    usuario_pode_aprovar,
    validar_unidade_orcamento,
)
from .fornecedores_routes import _parse_preco
from .frete_service import calcular_frete_produtos, cep_por_coordenadas, consultar_cep
from .models import (
    AlertaPreco,
    Aprovacao,
    CentroCusto,
    Cotacao,
    Departamento,
    EnvioEmail,
    Fornecedor,
    Monitoramento,
    Orcamento,
    OrcamentoHistorico,
    OrcamentoItem,
    PedidoCompra,
    PrecoHistorico,
    Usuario,
    db,
)
from .monitoramento_routes import _LOJAS as _LOJAS_MONITORAMENTO
from .monitoramento_service import (
    modelos_compativeis,
    obter_radar_promocoes,
    verificar_monitoramentos_usuario,
)
from .orcamento_service import (
    adicionar_item_ao_orcamento,
    get_or_create_fornecedor,
    get_or_create_produto_busca,
    get_orcamento_ativo,
    registrar_cotacao,
)
from .orcamento_workflow import ErroWorkflow, congelar_precos, pode_transicionar, transicionar, validade_padrao
from .providers import status_fontes

spa_bp = Blueprint("spa", __name__, url_prefix="/api/v1")


def _json_data():
    return request.get_json(silent=True) or {}


def _utcnow():
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _limpar_tipo(tipo_raw):
    texto = str(tipo_raw or "Custo Benefício")
    for em in ("💰", "🔥", "⭐"):
        texto = texto.replace(em, "")
    return texto.strip() or "Custo Benefício"


def _serializar_produtos(produtos):
    itens = []
    for p in produtos:
        item = dict(p)
        item["tipo"] = _limpar_tipo(item.get("tipo"))
        itens.append(item)
    return itens


def _serializar_usuario(u):
    if not u or not getattr(u, "is_authenticated", False):
        return None
    return {
        "id": u.id,
        "nome": u.nome,
        "email": u.email,
        "papel": u.papel,
        "ativo": u.ativo,
        "departamento_id": u.departamento_id,
        "departamento_nome": u.departamento.nome if u.departamento else None,
    }


def _carrinho_resumo():
    orc = get_orcamento_ativo(criar_se_nao_existir=False)
    if not orc:
        return 0, {}
    qtds = {}
    for item in orc.itens:
        chave = f"{(item.nome_produto or '')[:255]}|{item.fornecedor_nome}"
        qtds[chave] = qtds.get(chave, 0) + (item.quantidade or 0)
    return len(orc.itens), qtds


def _alertas_nao_lidos_count():
    if not current_user.is_authenticated:
        return 0
    return (
        AlertaPreco.query.filter(
            AlertaPreco.lido_em.is_(None),
            AlertaPreco.monitoramento.has(usuario_id=current_user.id),
        ).count()
    )


def _estado_sessao():
    require_login = bool(current_app.config.get("REQUIRE_LOGIN", True))
    operador = session.get("operador_nome")
    autenticado = bool(current_user.is_authenticated) if require_login else bool(operador and current_user.is_authenticated)
    carrinho_count, _ = _carrinho_resumo() if autenticado else (0, {})
    return {
        "require_login": require_login,
        "authenticated": autenticado,
        "operador_nome": operador or (current_user.nome if current_user.is_authenticated else ""),
        "user": _serializar_usuario(current_user) if autenticado else None,
        "carrinho_count": carrinho_count,
        "alertas_nao_lidos": _alertas_nao_lidos_count() if autenticado else 0,
        "empresarial_ativa": funcionalidade_empresarial_ativa(),
        "total_lojas": TOTAL_LOJAS,
        "csrf_token": generate_csrf(),
    }


@spa_bp.route("/session", methods=["GET"])
def api_session():
    return jsonify(_estado_sessao())


@spa_bp.route("/entrar", methods=["POST"])
def api_entrar():
    if current_app.config.get("REQUIRE_LOGIN", True):
        return jsonify(ok=False, error="Modo de login por conta ativo."), 400
    data = _json_data()
    nome = " ".join(str(data.get("nome", "")).split())[:80]
    if len(nome) < 2:
        return jsonify(ok=False, error="Informe seu nome (mínimo 2 caracteres) para auditoria."), 400
    email = f"{_slug_operador(nome)}@orcatech.local"
    usuario = Usuario.query.filter(func.lower(Usuario.email) == email).first()
    if usuario is None:
        usuario = Usuario(nome=nome, email=email, papel="admin", ativo=True)
        usuario.set_senha(secrets.token_urlsafe(32))
        db.session.add(usuario)
    else:
        usuario.nome = nome
        usuario.ativo = True
    db.session.commit()
    session.clear()
    session["operador_nome"] = usuario.nome
    login_user(usuario)
    return jsonify(ok=True, session=_estado_sessao(), next=_safe_next(data.get("next")) or "/")


@spa_bp.route("/login", methods=["POST"])
@limiter.limit("5 per minute", methods=["POST"])
def api_login():
    if not current_app.config.get("REQUIRE_LOGIN", True):
        return api_entrar()
    data = _json_data()
    email = str(data.get("email", "")).strip().lower()
    senha = str(data.get("senha", ""))
    usuario = Usuario.query.filter(func.lower(Usuario.email) == email).first()
    if usuario and usuario.ativo and usuario.checar_senha(senha):
        session.clear()
        login_user(usuario)
        return jsonify(ok=True, session=_estado_sessao(), next=_safe_next(data.get("next")) or "/")
    return jsonify(ok=False, error="E-mail ou senha inválidos."), 401


@spa_bp.route("/logout", methods=["POST"])
def api_logout():
    if current_app.config.get("REQUIRE_LOGIN", True):
        if current_user.is_authenticated:
            logout_user()
        return jsonify(ok=True, redirect="/login")
    session.pop("operador_nome", None)
    return jsonify(ok=True, redirect="/entrar")


@spa_bp.route("/dashboard", methods=["GET"])
@login_required
def api_dashboard():
    from .app import ler_historico, ultima_pesquisa

    historico = ler_historico()
    recentes = []
    for idx, item in enumerate(reversed(historico[-6:])):
        real_idx = len(historico) - 1 - idx
        d = dict(item)
        d["id"] = real_idx
        recentes.append(d)
    return jsonify({
        "fontes": status_fontes(),
        "historico": recentes,
        "ultima": ultima_pesquisa(),
        "promocoes": obter_radar_promocoes(current_user.id, limite=6),
    })


@spa_bp.route("/buscar", methods=["POST"])
@login_required
def api_buscar():
    from .app import _iniciar_job_busca

    data = _json_data()
    produto = str(data.get("produto", "")).strip() or "tecnologia"
    solicitante = str(data.get("solicitante", "")).strip() or current_user.nome
    forcar = bool(data.get("forcar_busca"))
    job_id = _iniciar_job_busca(produto, solicitante, forcar=forcar)
    return jsonify(ok=True, job_id=job_id, produto=produto, solicitante=solicitante)


@spa_bp.route("/aguardando/<job_id>", methods=["GET"])
@login_required
def api_aguardando_info(job_id):
    from .app import _jobs, _jobs_lock

    with _jobs_lock:
        job = _jobs.get(job_id)
    if not job or job["usuario_id"] != current_user.id:
        abort(404)
    return jsonify({
        "job_id": job_id,
        "produto": job["produto"],
        "solicitante": job.get("solicitante") or current_user.nome,
        "status": job["status"],
        "progresso": job.get("progresso", 0),
        "lojas": job.get("lojas", {}),
        "produtos_encontrados": job.get("produtos_encontrados", 0),
    })


@spa_bp.route("/resultado/<job_id>", methods=["GET"])
@login_required
def api_resultado(job_id):
    from .app import _jobs, _jobs_lock

    with _jobs_lock:
        job = _jobs.get(job_id)
    if not job or job["usuario_id"] != current_user.id:
        abort(404)
    if job["status"] != "done":
        return jsonify(done=False, status=job["status"], job_id=job_id), 202
    res = job["resultado"]
    carrinho_count, carrinho_qtds = _carrinho_resumo()
    return jsonify({
        "done": True,
        "produto": res["produto"],
        "solicitante": job.get("solicitante") or current_user.nome,
        "produtos": _serializar_produtos(res["produtos"]),
        "do_cache": res["do_cache"],
        "lojas_status": res.get("lojas_status", {}),
        "carrinho_count": carrinho_count,
        "carrinho_qtds": carrinho_qtds,
    })


@spa_bp.route("/rever/<int:indice>", methods=["GET"])
@login_required
def api_rever(indice):
    from .app import _iniciar_job_busca, ler_historico

    historico = ler_historico()
    if indice < 0 or indice >= len(historico):
        abort(404)
    item = historico[indice]
    produto = item["produto"]
    resultado = ler_cache_historico(produto)
    if resultado is None:
        job_id = _iniciar_job_busca(produto, current_user.nome, forcar=False)
        return jsonify(cached=False, job_id=job_id, produto=produto)
    carrinho_count, carrinho_qtds = _carrinho_resumo()
    return jsonify({
        "cached": True,
        "produto": produto,
        "solicitante": current_user.nome,
        "produtos": _serializar_produtos(resultado["produtos"]),
        "do_cache": resultado["do_cache"],
        "lojas_status": resultado.get("lojas_status", {}),
        "carrinho_count": carrinho_count,
        "carrinho_qtds": carrinho_qtds,
    })


@spa_bp.route("/localizacao/cep/<cep>", methods=["GET"])
@login_required
def api_consultar_cep(cep):
    info = consultar_cep(cep)
    if not info:
        return jsonify(ok=False, error="CEP inválido. Informe 8 dígitos."), 400
    return jsonify(ok=True, cep_info=info)


@spa_bp.route("/localizacao/cep", methods=["POST"])
@login_required
def api_cep_por_localizacao():
    data = _json_data()
    info = cep_por_coordenadas(data.get("lat"), data.get("lon"))
    if not info:
        return jsonify(
            ok=False,
            error="Não foi possível identificar o CEP automaticamente. Digite seu CEP manualmente.",
        ), 422
    return jsonify(ok=True, cep_info=info)


@spa_bp.route("/frete/simular", methods=["POST"])
@login_required
def api_simular_frete():
    data = _json_data()
    cep = data.get("cep", "")
    produtos = data.get("produtos")
    if not isinstance(produtos, list):
        return jsonify(ok=False, error="Lista de produtos inválida."), 400
    resultado = calcular_frete_produtos(produtos, cep)
    if not resultado["cep_info"]:
        return jsonify(ok=False, error="CEP inválido. Informe 8 dígitos."), 400
    return jsonify({
        "ok": True,
        "cep_info": resultado["cep_info"],
        "produtos": _serializar_produtos(resultado["produtos"]),
        "comparacao_frete": resultado["comparacao_frete"],
    })


@spa_bp.route("/orcamentos", methods=["GET"])
@login_required
def api_orcamentos():
    from .app import _jobs, _jobs_lock, ler_historico

    historico = ler_historico()
    orcamentos_view = []
    for i, item in enumerate(historico):
        item_com_id = dict(item)
        item_com_id["id"] = i
        orcamentos_view.append(item_com_id)
    orcamentos_view.reverse()

    with _jobs_lock:
        jobs_ativos = [
            {
                "id": jid,
                "produto": j["produto"],
                "solicitante": j.get("solicitante") or "",
                "status": j.get("status"),
                "produtos_encontrados": j.get("produtos_encontrados", 0),
            }
            for jid, j in _jobs.items()
            if j["usuario_id"] == current_user.id and j["status"] in ("pending", "running")
        ]

    orcamentos_salvos = (
        Orcamento.query.order_by(Orcamento.criado_em.desc()).limit(30).all()
        if current_user.papel == "admin"
        else Orcamento.query.filter_by(usuario_id=current_user.id)
        .order_by(Orcamento.criado_em.desc())
        .limit(30)
        .all()
    )
    salvos_json = [
        {
            "id": o.id,
            "numero": o.numero,
            "solicitante": o.solicitante or "Não informado",
            "status": o.status,
            "total": float(o.total),
            "itens_count": len(o.itens),
            "criado_em": o.criado_em.strftime("%d/%m/%Y %H:%M") if o.criado_em else "",
        }
        for o in orcamentos_salvos
        if o.status != "rascunho"
    ]
    auditoria_q = (
        OrcamentoHistorico.query.join(Orcamento)
        .order_by(OrcamentoHistorico.criado_em.desc())
    )
    if current_user.papel != "admin":
        auditoria_q = auditoria_q.filter(Orcamento.usuario_id == current_user.id)
    auditoria_json = [
        {
            "id": h.id,
            "orcamento_id": h.orcamento_id,
            "orcamento_numero": h.orcamento.numero if h.orcamento else f"#{h.orcamento_id}",
            "operador": h.usuario.nome if h.usuario else "Sistema",
            "status_anterior": h.status_de or "novo",
            "status_novo": h.status_para,
            "comentario": h.comentario or "",
            "criado_em": h.criado_em.strftime("%d/%m/%Y %H:%M") if h.criado_em else "",
        }
        for h in auditoria_q.limit(25).all()
    ]
    return jsonify({
        "orcamentos": orcamentos_view,
        "jobs_ativos": jobs_ativos,
        "orcamentos_salvos": salvos_json,
        "auditoria_recente": auditoria_json,
    })


@spa_bp.route("/fornecedores", methods=["GET", "POST"])
@login_required
def api_fornecedores():
    if request.method == "POST":
        if current_user.papel != "admin":
            abort(403)
        data = _json_data()
        nome = str(data.get("nome", "")).strip()
        if not nome:
            return jsonify(ok=False, error="Informe o nome do fornecedor."), 400
        if Fornecedor.query.filter(db.func.lower(Fornecedor.nome) == nome.lower()).first():
            return jsonify(ok=False, error=f'Já existe um fornecedor chamado "{nome}".'), 400
        tipo = str(data.get("tipo", "manual"))
        db.session.add(
            Fornecedor(
                nome=nome,
                tipo=tipo if tipo in ("online", "manual") else "manual",
                site=str(data.get("site", "")).strip() or None,
                contato=str(data.get("contato", "")).strip() or None,
            )
        )
        db.session.commit()
        return jsonify(ok=True, msg=f'Fornecedor "{nome}" cadastrado.')

    fornecedores = Fornecedor.query.order_by(Fornecedor.ativo.desc(), Fornecedor.nome).all()
    lista = []
    for f in fornecedores:
        datas = [c.coletado_em for c in f.cotacoes if c.coletado_em]
        lista.append({
            "id": f.id,
            "nome": f.nome,
            "tipo": f.tipo,
            "site": f.site or "",
            "contato": f.contato or "",
            "ativo": bool(f.ativo),
            "cotacoes_count": len(f.cotacoes),
            "ultima_cotacao": max(datas).strftime("%d/%m/%Y") if datas else "—",
        })
    return jsonify({"fornecedores": lista})


@spa_bp.route("/fornecedores/<int:fornecedor_id>/editar", methods=["POST"])
@admin_required
def api_fornecedor_editar(fornecedor_id):
    f = Fornecedor.query.get_or_404(fornecedor_id)
    data = _json_data()
    nome = str(data.get("nome", "")).strip()
    if not nome:
        return jsonify(ok=False, error="O nome não pode ficar vazio."), 400
    outro = Fornecedor.query.filter(
        db.func.lower(Fornecedor.nome) == nome.lower(), Fornecedor.id != f.id
    ).first()
    if outro:
        return jsonify(ok=False, error=f'Já existe outro fornecedor chamado "{nome}".'), 400
    tipo = str(data.get("tipo", f.tipo))
    f.nome = nome
    f.tipo = tipo if tipo in ("online", "manual") else f.tipo
    f.site = str(data.get("site", "")).strip() or None
    f.contato = str(data.get("contato", "")).strip() or None
    db.session.commit()
    return jsonify(ok=True, msg="Fornecedor atualizado.")


@spa_bp.route("/fornecedores/<int:fornecedor_id>/ativo", methods=["POST"])
@admin_required
def api_fornecedor_ativo(fornecedor_id):
    f = Fornecedor.query.get_or_404(fornecedor_id)
    f.ativo = not f.ativo
    db.session.commit()
    return jsonify(ok=True, ativo=f.ativo, msg=f'"{f.nome}" {"ativado" if f.ativo else "desativado"}.')


@spa_bp.route("/fornecedores/cotacao-manual", methods=["POST"])
@login_required
def api_cotacao_manual():
    data = _json_data()
    try:
        fornecedor_id = int(data.get("fornecedor_id") or 0)
    except (TypeError, ValueError):
        fornecedor_id = 0
    fornecedor = db.session.get(Fornecedor, fornecedor_id)
    produto_pesquisado = str(data.get("produto_busca", "")).strip()
    nome = str(data.get("nome", "")).strip() or produto_pesquisado
    preco = _parse_preco(data.get("preco"))
    frete = _parse_preco(data.get("frete"))
    try:
        quantidade = max(1, int(data.get("quantidade") or 1))
    except (TypeError, ValueError):
        quantidade = 1

    if not fornecedor or not fornecedor.ativo:
        return jsonify(ok=False, error="Escolha um fornecedor ativo."), 400
    if not produto_pesquisado or not preco or preco <= 0:
        return jsonify(ok=False, error="Informe o produto e um preço válido."), 400

    produto_busca = get_or_create_produto_busca(produto_pesquisado)
    cotacao = Cotacao(
        produto_busca_id=produto_busca.id,
        fornecedor_id=fornecedor.id,
        nome_produto=nome[:255],
        preco=preco,
        link=str(data.get("link", "")).strip() or None,
        frete=frete,
        prazo_entrega=str(data.get("prazo_entrega", "")).strip()[:80] or None,
        forma_pagamento=str(data.get("forma_pagamento", "")).strip()[:120] or None,
        origem="manual",
    )
    db.session.add(cotacao)
    db.session.flush()
    orcamento, _ = adicionar_item_ao_orcamento(produto_busca, cotacao, quantidade=quantidade)
    return jsonify(ok=True, msg=f'Cotação de "{fornecedor.nome}" adicionada ao carrinho.', carrinho_count=len(orcamento.itens))


def _serializar_carrinho(orc):
    if not orc:
        return {"orcamento": None}
    itens = []
    for item in orc.itens:
        c = item.cotacao_escolhida
        itens.append({
            "id": item.id,
            "quantidade": item.quantidade,
            "preco_unitario": float(item.preco_unitario),
            "subtotal": float(item.subtotal),
            "frete": float(item.frete),
            "nome_produto": c.nome_produto if c else item.produto_busca.nome_pesquisado,
            "termo_busca": item.produto_busca.nome_pesquisado if item.produto_busca else "",
            "fornecedor_nome": c.fornecedor.nome if c else "—",
            "imagem": c.imagem if c else "",
            "link": c.link if c else "",
        })
    return {
        "orcamento": {
            "id": orc.id,
            "numero": orc.numero,
            "total": float(orc.total),
            "itens": itens,
        }
    }


@spa_bp.route("/carrinho", methods=["GET"])
@login_required
def api_carrinho():
    orcamento = get_orcamento_ativo(criar_se_nao_existir=False)
    res = _serializar_carrinho(orcamento)
    empresarial_ativa = funcionalidade_empresarial_ativa()
    res["empresarial_ativa"] = empresarial_ativa
    if empresarial_ativa:
        res["departamentos"] = [
            {"id": d.id, "codigo": d.codigo, "nome": d.nome}
            for d in Departamento.query.order_by(Departamento.nome).all()
            if current_user.papel == "admin" or current_user.departamento_id == d.id
        ]
        res["centros_custo"] = [
            {
                "id": cc.id,
                "codigo": cc.codigo,
                "nome": cc.nome,
                "departamento_id": cc.departamento_id,
                "departamento_codigo": cc.departamento.codigo,
                "limite_gasto": float(cc.limite_gasto),
            }
            for cc in CentroCusto.query.order_by(CentroCusto.nome).all()
            if current_user.papel == "admin" or current_user.departamento_id == cc.departamento_id
        ]
    else:
        res["departamentos"] = []
        res["centros_custo"] = []
    return jsonify(res)


@spa_bp.route("/carrinho/adicionar", methods=["POST"])
@login_required
def api_carrinho_adicionar():
    data = _json_data()
    produto_pesquisado = str(data.get("produto_busca", "")).strip()
    nome = str(data.get("nome", "")).strip()
    site = str(data.get("site", "")).strip()
    link = str(data.get("link", "")).strip() or None
    imagem = str(data.get("imagem", "")).strip() or None
    try:
        preco = float(data.get("preco", 0))
    except (TypeError, ValueError):
        preco = 0.0
    try:
        quantidade = max(1, int(data.get("quantidade", 1)))
    except (TypeError, ValueError):
        quantidade = 1

    if not produto_pesquisado or not nome or preco <= 0:
        return jsonify(ok=False, error="Não foi possível adicionar esse item ao orçamento."), 400

    produto_busca = get_or_create_produto_busca(produto_pesquisado)
    cotacao = registrar_cotacao(
        produto_busca, nome_produto=nome, preco=preco, site=site, link=link, imagem=imagem, origem="scraping"
    )
    orcamento, item = adicionar_item_ao_orcamento(produto_busca, cotacao, quantidade=quantidade)
    return jsonify(ok=True, quantidade=item.quantidade, count=len(orcamento.itens))


@spa_bp.route("/carrinho/item/<int:item_id>/quantidade", methods=["POST"])
@login_required
def api_carrinho_quantidade(item_id):
    item = OrcamentoItem.query.options(joinedload(OrcamentoItem.orcamento)).filter_by(id=item_id).first_or_404()
    owner_or_admin(item.orcamento)
    if item.orcamento.status != "rascunho":
        abort(403)
    data = _json_data()
    try:
        nova_qtd = int(data.get("quantidade", item.quantidade))
    except (TypeError, ValueError):
        nova_qtd = item.quantidade
    orcamento = item.orcamento
    if nova_qtd <= 0:
        db.session.delete(item)
    else:
        item.quantidade = nova_qtd
    db.session.commit()
    res = _serializar_carrinho(get_orcamento_ativo(criar_se_nao_existir=False))
    res["ok"] = True
    res["carrinho_count"] = len(orcamento.itens)
    return jsonify(res)


@spa_bp.route("/carrinho/item/<int:item_id>/remover", methods=["POST"])
@login_required
def api_carrinho_remover(item_id):
    item = OrcamentoItem.query.options(joinedload(OrcamentoItem.orcamento)).filter_by(id=item_id).first_or_404()
    owner_or_admin(item.orcamento)
    if item.orcamento.status != "rascunho":
        abort(403)
    db.session.delete(item)
    db.session.commit()
    orc = get_orcamento_ativo(criar_se_nao_existir=False)
    res = _serializar_carrinho(orc)
    res["ok"] = True
    res["carrinho_count"] = len(orc.itens) if orc else 0
    return jsonify(res)


@spa_bp.route("/carrinho/finalizar", methods=["POST"])
@login_required
def api_carrinho_finalizar():
    orcamento = get_orcamento_ativo(criar_se_nao_existir=False)
    if not orcamento or not orcamento.itens:
        return jsonify(ok=False, error="Adicione pelo menos um item antes de finalizar."), 400
    owner_or_admin(orcamento)
    if orcamento.status != "rascunho":
        abort(403)
    data = _json_data()

    if funcionalidade_empresarial_ativa():
        try:
            departamento_id = int(data.get("departamento_id") or 0) or None
            centro_custo_id = int(data.get("centro_custo_id") or 0) or None
        except (TypeError, ValueError):
            return jsonify(ok=False, error="Unidade inválida."), 400
        orcamento.departamento_id = departamento_id
        orcamento.centro_custo_id = centro_custo_id
        try:
            validar_unidade_orcamento(current_user, departamento_id, centro_custo_id, orcamento)
        except ValueError as exc:
            db.session.rollback()
            return jsonify(ok=False, error=str(exc)), 400

    orcamento.solicitante = str(data.get("solicitante", "")).strip() or current_user.nome
    orcamento.observacoes = str(data.get("observacoes", "")).strip()
    orcamento.condicoes_comerciais = str(data.get("condicoes_comerciais", "")).strip()
    orcamento.validade = orcamento.validade or validade_padrao()
    comentario = str(data.get("comentario", "")).strip() or "Enviado para aprovação."
    try:
        congelar_precos(orcamento)
        transicionar(orcamento, "em_cotacao", current_user)
        transicionar(orcamento, "aguardando_aprovacao", current_user, comentario)
        db.session.commit()
    except ErroWorkflow as exc:
        db.session.rollback()
        return jsonify(ok=False, error=str(exc)), 400

    notificar_aprovadores(current_app._get_current_object(), orcamento.id)
    return jsonify(ok=True, orcamento_id=orcamento.id)


def _serializar_orcamento_detalhe(orcamento):
    pode_aprovar_orcamento = (
        orcamento.status == "aguardando_aprovacao"
        and usuario_pode_aprovar(current_user, orcamento)
    )
    empresarial = funcionalidade_empresarial_ativa()
    pode_emitir_pedido = (
        empresarial
        and orcamento.status == "aprovado"
        and current_user.papel in {"admin", "comprador"}
    )
    pode_decidir = orcamento.status == "aguardando_aprovacao" and (
        pode_transicionar("aguardando_aprovacao", "aprovado", current_user, orcamento)
        or pode_transicionar("aguardando_aprovacao", "reprovado", current_user, orcamento)
    )
    pode_reabrir = orcamento.status == "reprovado" and pode_transicionar("reprovado", "rascunho", current_user, orcamento)
    pode_marcar_compra = (
        not empresarial
        and orcamento.status == "aprovado"
        and pode_transicionar("aprovado", "compra_realizada", current_user, orcamento)
    )
    pode_renovar = (
        orcamento.status == "aguardando_aprovacao"
        and orcamento.expirado
        and (current_user.papel == "admin" or orcamento.usuario_id == current_user.id)
    )
    pode_gerenciar_link = current_user.papel == "admin" or orcamento.usuario_id == current_user.id
    link_ativo = (
        bool(orcamento.share_token)
        and not orcamento.share_revogado
        and orcamento.share_expira_em is not None
        and orcamento.share_expira_em > _utcnow()
    )
    link_publico = None
    whatsapp_url = None
    if link_ativo and pode_gerenciar_link:
        link_publico = current_app.config["APP_BASE_URL"] + url_for("compartilhamento.publico", token=orcamento.share_token)
        whatsapp_url = "https://wa.me/?" + urlencode({"text": f"Orçamento {orcamento.numero}: {link_publico}"})
    envios = (
        EnvioEmail.query.filter_by(orcamento_id=orcamento.id).order_by(EnvioEmail.criado_em.desc()).limit(10).all()
        if pode_gerenciar_link
        else []
    )
    return {
        "orcamento": {
            "id": orcamento.id,
            "numero": orcamento.numero,
            "status": orcamento.status,
            "solicitante": orcamento.solicitante or "Não informado",
            "criado_em": orcamento.criado_em.strftime("%d/%m/%Y %H:%M") if orcamento.criado_em else "",
            "validade": orcamento.validade.strftime("%d/%m/%Y") if orcamento.validade else None,
            "expirado": bool(orcamento.expirado),
            "total": float(orcamento.total),
            "condicoes_comerciais": orcamento.condicoes_comerciais or "",
            "observacoes": orcamento.observacoes or "",
            "departamento": orcamento.departamento.nome if orcamento.departamento else None,
            "centro_custo": (
                f"{orcamento.centro_custo.codigo} — {orcamento.centro_custo.nome}"
                if orcamento.centro_custo
                else None
            ),
            "share_expira_em": orcamento.share_expira_em.strftime("%d/%m/%Y %H:%M") if orcamento.share_expira_em else None,
            "itens": [
                {
                    "id": i.id,
                    "nome_produto": i.nome_produto,
                    "fornecedor_nome": i.fornecedor_nome,
                    "quantidade": i.quantidade,
                    "preco_unitario": float(i.preco_unitario),
                    "subtotal": float(i.subtotal),
                    "frete": float(i.frete),
                    "link": i.link or "",
                }
                for i in orcamento.itens
            ],
            "historico": [
                {
                    "id": ev.id,
                    "status_de": ev.status_de,
                    "status_para": ev.status_para,
                    "criado_em": ev.criado_em.strftime("%d/%m/%Y %H:%M") if ev.criado_em else "",
                    "usuario_nome": ev.usuario.nome if ev.usuario else "Sistema",
                    "comentario": ev.comentario or "",
                }
                for ev in orcamento.historico
            ],
        },
        "empresarial_ativa": empresarial,
        "pode_decidir": pode_decidir,
        "pode_reabrir": pode_reabrir,
        "pode_marcar_compra": pode_marcar_compra,
        "pode_emitir_pedido": pode_emitir_pedido,
        "pode_ver_pedidos": empresarial and (current_user.papel in {"admin", "comprador"} or orcamento.usuario_id == current_user.id),
        "pode_renovar": pode_renovar,
        "pode_gerenciar_link": pode_gerenciar_link,
        "pode_compartilhar": orcamento.status in STATUS_COMPARTILHAVEIS,
        "link_ativo": link_ativo,
        "link_publico": link_publico,
        "whatsapp_url": whatsapp_url,
        "link_dias": current_app.config["LINK_COMPARTILHAMENTO_DIAS"],
        "max_emails_hora": current_app.config["ORCAMENTO_MAX_EMAILS_HORA"],
        "envios_email": [
            {
                "id": e.id,
                "destinatario": e.destinatario,
                "criado_em": e.criado_em.strftime("%d/%m/%Y %H:%M") if e.criado_em else "",
                "sucesso": e.sucesso,
                "erro": e.erro or "",
            }
            for e in envios
        ],
        "pedidos_compra": (
            [
                {
                    "id": p.id,
                    "numero": p.numero,
                    "fornecedor_nome": p.snapshot_fornecedor_nome,
                    "status": p.status,
                    "total": float(p.total),
                }
                for p in orcamento.pedidos_compra
            ]
            if empresarial
            else []
        ),
    }


@spa_bp.route("/orcamento/<int:orcamento_id>", methods=["GET"])
@login_required
def api_orcamento_detalhe(orcamento_id):
    orcamento = Orcamento.query.get_or_404(orcamento_id)
    pode_aprovar = orcamento.status == "aguardando_aprovacao" and usuario_pode_aprovar(current_user, orcamento)
    permitido = (
        current_user.papel == "admin"
        or orcamento.usuario_id == current_user.id
        or pode_aprovar
        or (
            funcionalidade_empresarial_ativa()
            and current_user.papel == "comprador"
            and orcamento.status in {"aprovado", "compra_realizada"}
        )
    )
    if not permitido:
        abort(404)
    return jsonify(_serializar_orcamento_detalhe(orcamento))


@spa_bp.route("/orcamento/<int:orcamento_id>/decisao", methods=["POST"])
@approver_required
def api_orcamento_decisao(orcamento_id):
    orcamento = Orcamento.query.get_or_404(orcamento_id)
    if not usuario_pode_aprovar(current_user, orcamento):
        abort(404)
    data = _json_data()
    decisao = str(data.get("decisao", ""))
    comentario = str(data.get("comentario", "")).strip()
    if decisao not in {"aprovado", "reprovado"}:
        return jsonify(ok=False, error="Decisão inválida."), 400
    try:
        transicionar(orcamento, decisao, current_user, comentario)
        db.session.add(Aprovacao(orcamento_id=orcamento.id, usuario_id=current_user.id, decisao=decisao, comentario=comentario or None))
        db.session.commit()
    except ErroWorkflow as exc:
        db.session.rollback()
        return jsonify(ok=False, error=str(exc)), 400
    notificar_solicitante(current_app._get_current_object(), orcamento.id, current_user.id)
    return jsonify(ok=True, msg="Orçamento aprovado." if decisao == "aprovado" else "Orçamento reprovado.", **_serializar_orcamento_detalhe(orcamento))


@spa_bp.route("/orcamento/<int:orcamento_id>/reabrir", methods=["POST"])
@login_required
def api_orcamento_reabrir(orcamento_id):
    orcamento = Orcamento.query.get_or_404(orcamento_id)
    owner_or_admin(orcamento)
    data = _json_data()
    try:
        transicionar(orcamento, "rascunho", current_user, str(data.get("comentario", "")).strip() or "Orçamento reaberto.")
        orcamento.validade = validade_padrao()
        orcamento.share_revogado = True
        for item in orcamento.itens:
            item.snapshot_nome_produto = None
            item.snapshot_fornecedor_nome = None
            item.snapshot_preco_unit = None
            item.snapshot_frete = None
            item.snapshot_link = None
        db.session.commit()
    except ErroWorkflow as exc:
        db.session.rollback()
        return jsonify(ok=False, error=str(exc)), 400
    return jsonify(ok=True, msg="Orçamento reaberto.", **_serializar_orcamento_detalhe(orcamento))


@spa_bp.route("/orcamento/<int:orcamento_id>/renovar-validade", methods=["POST"])
@login_required
def api_orcamento_renovar(orcamento_id):
    orcamento = Orcamento.query.get_or_404(orcamento_id)
    owner_or_admin(orcamento)
    if orcamento.status != "aguardando_aprovacao" or not orcamento.expirado:
        abort(403)
    orcamento.validade = validade_padrao()
    db.session.commit()
    return jsonify(ok=True, msg="Validade renovada.", **_serializar_orcamento_detalhe(orcamento))


@spa_bp.route("/orcamento/<int:orcamento_id>/compra-realizada", methods=["POST"])
@login_required
def api_orcamento_compra(orcamento_id):
    if funcionalidade_empresarial_ativa():
        abort(404)
    orcamento = Orcamento.query.get_or_404(orcamento_id)
    owner_or_admin(orcamento)
    data = _json_data()
    try:
        transicionar(orcamento, "compra_realizada", current_user, str(data.get("comentario", "")).strip() or "Compra realizada.")
        db.session.commit()
    except ErroWorkflow as exc:
        db.session.rollback()
        return jsonify(ok=False, error=str(exc)), 400
    return jsonify(ok=True, msg="Compra marcada como realizada.", **_serializar_orcamento_detalhe(orcamento))


@spa_bp.route("/orcamento/<int:orcamento_id>/compartilhar", methods=["POST"])
@login_required
def api_orcamento_compartilhar(orcamento_id):
    orcamento = Orcamento.query.get_or_404(orcamento_id)
    owner_or_admin(orcamento)
    if orcamento.status not in STATUS_COMPARTILHAVEIS:
        abort(403)
    data = _json_data()
    acao = data.get("acao", "gerar")
    if acao == "revogar":
        if not orcamento.share_token:
            abort(404)
        orcamento.share_revogado = True
        db.session.commit()
        return jsonify(ok=True, msg="Link público revogado.", **_serializar_orcamento_detalhe(orcamento))
    orcamento.share_token = secrets.token_urlsafe(32)
    orcamento.share_expira_em = _utcnow() + timedelta(days=current_app.config["LINK_COMPARTILHAMENTO_DIAS"])
    orcamento.share_revogado = False
    db.session.commit()
    return jsonify(ok=True, msg="Link público atualizado.", **_serializar_orcamento_detalhe(orcamento))


@spa_bp.route("/orcamento/<int:orcamento_id>/email", methods=["POST"])
@login_required
def api_orcamento_email(orcamento_id):
    orcamento = Orcamento.query.get_or_404(orcamento_id)
    owner_or_admin(orcamento)
    destinatario = str(_json_data().get("destinatario", "")).strip()
    try:
        enfileirar_email(current_app._get_current_object(), orcamento.id, current_user.id, destinatario, anexar_pdf=True)
    except (ValueError, RuntimeError) as exc:
        return jsonify(ok=False, error=str(exc)), 400
    return jsonify(ok=True, msg="E-mail enfileirado para envio em segundo plano.", **_serializar_orcamento_detalhe(orcamento))


@spa_bp.route("/aprovacoes", methods=["GET"])
@approver_required
def api_aprovacoes():
    busca = request.args.get("q", "").strip()
    query = Orcamento.query.filter_by(status="aguardando_aprovacao")
    if funcionalidade_empresarial_ativa():
        total = expressao_total_orcamento()
        limite = Decimal(current_app.config["ALCADA_APROVACAO_LIMITE"])
        query = query.outerjoin(OrcamentoItem).outerjoin(Cotacao, OrcamentoItem.cotacao_escolhida_id == Cotacao.id).group_by(Orcamento.id)
        if current_user.papel == "aprovador":
            if current_user.departamento_id is None:
                query = query.filter(Orcamento.id == -1)
            else:
                query = query.filter(
                    Orcamento.departamento_id == current_user.departamento_id,
                    Orcamento.usuario_id != current_user.id,
                ).having(total <= limite)
        elif current_app.config.get("ADMIN_PODE_AUTOAPROVAR", False):
            query = query.having(or_(total > limite, and_(Orcamento.usuario_id == current_user.id, total <= limite)))
        else:
            query = query.filter(Orcamento.usuario_id != current_user.id).having(total > limite)
    if busca:
        query = query.filter(or_(Orcamento.numero.ilike(f"%{busca}%"), Orcamento.solicitante.ilike(f"%{busca}%")))
    desde_texto = request.args.get("desde", "").strip()
    ate_texto = request.args.get("ate", "").strip()
    try:
        desde = date.fromisoformat(desde_texto) if desde_texto else None
        ate = date.fromisoformat(ate_texto) if ate_texto else None
    except ValueError:
        return jsonify(ok=False, error="Informe datas válidas."), 400
    if desde and ate and desde > ate:
        return jsonify(ok=False, error="A data inicial não pode ser posterior à final."), 400
    if desde:
        query = query.filter(Orcamento.criado_em >= datetime.combine(desde, time.min))
    if ate:
        query = query.filter(Orcamento.criado_em < datetime.combine(ate + timedelta(days=1), time.min))
    pagina_numero = request.args.get("page", 1, type=int)
    pagina = query.order_by(Orcamento.criado_em.asc()).paginate(page=max(1, pagina_numero), per_page=15, error_out=False)
    agora = _utcnow()
    return jsonify({
        "items": [
            {
                "id": o.id,
                "numero": o.numero,
                "solicitante": o.solicitante or "Não informado",
                "total": float(o.total),
                "enviado_em": o.aguardando_desde.strftime("%d/%m/%Y"),
                "dias_parado": (agora - o.aguardando_desde).days,
            }
            for o in pagina.items
        ],
        "page": pagina.page,
        "pages": pagina.pages,
        "total": pagina.total,
    })


@spa_bp.route("/monitoramentos", methods=["GET", "POST"])
@login_required
def api_monitoramentos():
    if request.method == "POST":
        data = _json_data()
        try:
            termo_busca = str(data.get("termo_busca") or "").strip()
            nome_modelo = str(data.get("nome_modelo") or "").strip()
            loja = str(data.get("fornecedor") or "").strip()
            link = str(data.get("link") or "").strip() or None
            preco_ref = Decimal(str(data.get("preco_referencia") or "0").replace(",", ".")).quantize(Decimal("0.01"))
            gp_raw = str(data.get("gatilho_percentual") or "").strip().replace(",", ".")
            gv_raw = str(data.get("gatilho_valor") or "").strip().replace(",", ".")
            gatilho_percentual = Decimal(gp_raw).quantize(Decimal("0.01")) if gp_raw else None
            gatilho_valor = Decimal(gv_raw).quantize(Decimal("0.01")) if gv_raw else None
        except (InvalidOperation, ValueError):
            return jsonify(ok=False, error="Valores numéricos inválidos."), 400

        if not termo_busca or not nome_modelo or loja not in _LOJAS_MONITORAMENTO:
            return jsonify(ok=False, error="Dados de monitoramento inválidos."), 400
        if preco_ref <= 0 or (gatilho_percentual is None) == (gatilho_valor is None):
            return jsonify(ok=False, error="Informe exatamente um gatilho: percentual ou valor em reais."), 400
        if gatilho_percentual is not None and not Decimal("0") < gatilho_percentual <= Decimal("100"):
            return jsonify(ok=False, error="Percentual deve estar entre 0 e 100."), 400
        if gatilho_valor is not None and gatilho_valor <= 0:
            return jsonify(ok=False, error="Valor do gatilho deve ser maior que zero."), 400

        produto_busca = get_or_create_produto_busca(termo_busca)
        fornecedor = get_or_create_fornecedor(loja)
        existente = Monitoramento.query.filter_by(
            usuario_id=current_user.id,
            produto_busca_id=produto_busca.id,
            fornecedor_id=fornecedor.id,
            nome_modelo=nome_modelo,
        ).first()
        if existente:
            if not existente.ativo:
                existente.ativo = True
                existente.link = link
                existente.preco_referencia = preco_ref
                existente.gatilho_percentual = gatilho_percentual
                existente.gatilho_valor = gatilho_valor
                existente.proxima_verificacao = _utcnow()
                db.session.commit()
                return jsonify(ok=True, msg="Monitoramento reativado.")
            return jsonify(ok=True, msg="Este produto já está sendo monitorado.")

        ativos = Monitoramento.query.filter_by(usuario_id=current_user.id, ativo=True).count()
        limite = current_app.config["MONITORAMENTOS_LIMITE_USUARIO"]
        if ativos >= limite:
            return jsonify(ok=False, error=f"Limite de {limite} monitoramentos ativos atingido."), 400

        db.session.add(
            Monitoramento(
                usuario_id=current_user.id,
                produto_busca_id=produto_busca.id,
                fornecedor_id=fornecedor.id,
                loja=_LOJAS_MONITORAMENTO[loja],
                nome_modelo=nome_modelo,
                link=link,
                preco_referencia=preco_ref,
                gatilho_percentual=gatilho_percentual,
                gatilho_valor=gatilho_valor,
                proxima_verificacao=_utcnow(),
            )
        )
        db.session.commit()
        return jsonify(ok=True, msg="Monitoramento de preço criado.")

    monitoramentos = Monitoramento.query.filter_by(usuario_id=current_user.id).order_by(Monitoramento.criado_em.desc()).all()
    alertas = (
        AlertaPreco.query.join(AlertaPreco.monitoramento)
        .filter(Monitoramento.usuario_id == current_user.id)
        .order_by(AlertaPreco.lido_em.is_(None).desc(), AlertaPreco.criado_em.desc())
        .limit(100)
        .all()
    )
    desde = _utcnow().date() - timedelta(days=90)
    graficos = {}
    for m in monitoramentos:
        historicos = (
            PrecoHistorico.query.filter_by(fornecedor_id=m.fornecedor_id)
            .filter(PrecoHistorico.dia >= desde)
            .order_by(PrecoHistorico.dia)
            .all()
        )
        por_dia = defaultdict(list)
        for h in historicos:
            if modelos_compativeis(m.nome_modelo, h.nome_produto):
                por_dia[h.dia.isoformat()].append(float(h.preco))
        dias = sorted(por_dia)
        graficos[m.id] = {
            "labels": dias,
            "minimos": [min(por_dia[d]) for d in dias],
            "medias": [sum(por_dia[d]) / len(por_dia[d]) for d in dias],
        }
    return jsonify({
        "limite": current_app.config["MONITORAMENTOS_LIMITE_USUARIO"],
        "monitoramentos": [
            {
                "id": m.id,
                "nome_modelo": m.nome_modelo,
                "busca": m.produto_busca.nome_pesquisado if m.produto_busca else "",
                "fornecedor": m.fornecedor.nome if m.fornecedor else "",
                "preco_referencia": float(m.preco_referencia),
                "gatilho_percentual": float(m.gatilho_percentual) if m.gatilho_percentual is not None else None,
                "gatilho_valor": float(m.gatilho_valor) if m.gatilho_valor is not None else None,
                "ativo": bool(m.ativo),
                "link": m.link or "",
                "ultimo_check": m.ultimo_check.strftime("%d/%m/%Y %H:%M") if m.ultimo_check else None,
                "grafico": graficos.get(m.id, {"labels": [], "minimos": [], "medias": []}),
            }
            for m in monitoramentos
        ],
        "alertas": [
            {
                "id": a.id,
                "nome_modelo": a.monitoramento.nome_modelo,
                "fornecedor": a.monitoramento.fornecedor.nome,
                "link": a.monitoramento.link or "",
                "preco_anterior": float(a.preco_anterior),
                "preco_novo": float(a.preco_novo),
                "reducao": float(a.reducao),
                "lido": a.lido_em is not None,
                "criado_em": a.criado_em.strftime("%d/%m/%Y %H:%M"),
            }
            for a in alertas
        ],
    })


@spa_bp.route("/monitoramentos/<int:monitoramento_id>/desativar", methods=["POST"])
@login_required
def api_monitoramento_desativar(monitoramento_id):
    m = db.session.get(Monitoramento, monitoramento_id)
    if not m or m.usuario_id != current_user.id:
        abort(404)
    m.ativo = False
    db.session.commit()
    return jsonify(ok=True, msg="Monitoramento desativado.")


@spa_bp.route("/monitoramentos/alertas/<int:alerta_id>/ler", methods=["POST"])
@login_required
def api_alerta_ler(alerta_id):
    a = db.session.get(AlertaPreco, alerta_id)
    if not a or a.monitoramento.usuario_id != current_user.id:
        abort(404)
    if a.lido_em is None:
        a.lido_em = _utcnow()
        db.session.commit()
    return jsonify(ok=True, alertas_nao_lidos=_alertas_nao_lidos_count())


@spa_bp.route("/monitoramentos/verificar", methods=["POST"])
@login_required
def api_monitoramentos_verificar():
    resumo = verificar_monitoramentos_usuario(current_app._get_current_object(), current_user.id)
    return jsonify(
        ok=True,
        consultados=resumo["consultados"],
        alertas=resumo["alertas"],
        alertas_nao_lidos=_alertas_nao_lidos_count(),
        msg=(
            f"{resumo['alertas']} novo(s) alerta(s) detectado(s)!"
            if resumo["alertas"]
            else f"{resumo['consultados']} monitoramento(s) verificado(s); nenhuma nova queda abaixo do gatilho."
        ),
    )


@spa_bp.route("/promocoes", methods=["GET"])
@login_required
def api_promocoes():
    return jsonify({"promocoes": obter_radar_promocoes(current_user.id, limite=10)})


@spa_bp.route("/promocoes/atualizar", methods=["POST"])
@login_required
def api_promocoes_atualizar():
    from .monitoramento_service import persistir_resultados_precos

    data = _json_data()
    termos = data.get("termos") or ["Teclado Mecânico", "Mouse Gamer", "SSD NVMe 1TB"]
    if not isinstance(termos, list):
        termos = ["Teclado Mecânico", "Mouse Gamer"]
    atualizados = 0
    for termo in [str(t).strip() for t in termos[:3] if str(t).strip()]:
        res = comparar(termo, forcar_busca=True, salvar_cache=True)
        if res.get("produtos"):
            persistir_resultados_precos(termo, res["produtos"])
            atualizados += 1
    return jsonify(
        ok=True,
        atualizados=atualizados,
        promocoes=obter_radar_promocoes(current_user.id, limite=10),
    )


@spa_bp.route("/orcamento/<int:orcamento_id>/clonar", methods=["POST"])
@login_required
def api_orcamento_clonar(orcamento_id):
    origem = Orcamento.query.get_or_404(orcamento_id)
    if current_user.papel != "admin" and origem.usuario_id != current_user.id:
        abort(404)
    destino = get_orcamento_ativo(current_user.id)
    adicionados = 0
    for it in origem.itens:
        cot = it.cotacao_escolhida
        if not cot:
            continue
        adicionar_item_ao_orcamento(destino, cot, quantidade=it.quantidade or 1)
        adicionados += 1
    if adicionados:
        db.session.add(
            OrcamentoHistorico(
                orcamento_id=destino.id,
                usuario_id=current_user.id,
                status_de=destino.status,
                status_para=destino.status,
                comentario=f"Clonados {adicionados} item(ns) a partir de {origem.numero}.",
            )
        )
        db.session.commit()
    carrinho_count, _ = _carrinho_resumo()
    return jsonify(
        ok=True,
        adicionados=adicionados,
        carrinho_count=carrinho_count,
        msg=f"{adicionados} item(ns) copiado(s) de {origem.numero} para o carrinho.",
    )


@spa_bp.route("/usuarios", methods=["GET", "POST"])
@admin_required
def api_usuarios():
    if request.method == "POST":
        data = _json_data()
        nome = str(data.get("nome", "")).strip()
        email = str(data.get("email", "")).strip().lower()
        senha = str(data.get("senha", ""))
        papel = str(data.get("papel", "usuario"))
        departamento_id = data.get("departamento_id")
        departamento = db.session.get(Departamento, int(departamento_id)) if departamento_id else None
        papeis = {"admin", "usuario", "aprovador"}
        if funcionalidade_empresarial_ativa():
            papeis.add("comprador")
        if not nome or not email or "@" not in email:
            return jsonify(ok=False, error="Informe nome e e-mail válido."), 400
        if len(senha) < 12:
            return jsonify(ok=False, error="A senha deve ter pelo menos 12 caracteres."), 400
        if papel not in papeis:
            return jsonify(ok=False, error="Papel inválido."), 400
        if Usuario.query.filter(func.lower(Usuario.email) == email).first():
            return jsonify(ok=False, error="E-mail já cadastrado."), 400
        u = Usuario(nome=nome, email=email, papel=papel, ativo=True, departamento_id=departamento.id if departamento else None)
        u.set_senha(senha)
        db.session.add(u)
        db.session.commit()
        return jsonify(ok=True, msg="Usuário criado.")

    return jsonify({
        "usuarios": [_serializar_usuario(u) for u in Usuario.query.order_by(Usuario.nome).all()],
        "departamentos": [{"id": d.id, "nome": d.nome} for d in Departamento.query.order_by(Departamento.nome).all()],
        "empresarial_ativa": funcionalidade_empresarial_ativa(),
    })


@spa_bp.route("/usuarios/<int:usuario_id>/perfil", methods=["POST"])
@admin_required
def api_usuario_perfil(usuario_id):
    if not funcionalidade_empresarial_ativa():
        abort(404)
    u = db.session.get(Usuario, usuario_id)
    if not u:
        abort(404)
    data = _json_data()
    papel = str(data.get("papel", ""))
    dep_id = data.get("departamento_id")
    dep = db.session.get(Departamento, int(dep_id)) if dep_id else None
    if papel not in {"admin", "usuario", "aprovador", "comprador"}:
        return jsonify(ok=False, error="Papel inválido."), 400
    if dep_id and dep is None:
        return jsonify(ok=False, error="Departamento inválido."), 400
    if papel == "aprovador" and dep is None:
        return jsonify(ok=False, error="Vincule o aprovador a um departamento."), 400
    u.papel = papel
    u.departamento_id = dep.id if dep else None
    db.session.commit()
    return jsonify(ok=True, msg="Perfil atualizado.")


@spa_bp.route("/usuarios/<int:usuario_id>/ativo", methods=["POST"])
@admin_required
def api_usuario_ativo(usuario_id):
    u = db.session.get(Usuario, usuario_id)
    if not u:
        abort(404)
    if u.id == current_user.id:
        return jsonify(ok=False, error="Não é permitido desativar sua própria conta."), 400
    u.ativo = not u.ativo
    db.session.commit()
    return jsonify(ok=True, ativo=u.ativo)


@spa_bp.route("/empresarial/estrutura", methods=["GET", "POST"])
@admin_required
def api_empresarial_estrutura():
    if not funcionalidade_empresarial_ativa():
        abort(404)
    if request.method == "POST":
        data = _json_data()
        acao = data.get("acao")
        try:
            if acao == "departamento":
                codigo = _codigo_valido(data.get("codigo"))
                nome = str(data.get("nome", "")).strip()
                if not nome or len(nome) > 120:
                    raise ValueError("Informe um nome com até 120 caracteres.")
                db.session.add(Departamento(codigo=codigo, nome=nome))
            elif acao == "centro_custo":
                codigo = _codigo_valido(data.get("codigo"))
                nome = str(data.get("nome", "")).strip()
                dep_id = int(data.get("departamento_id") or 0)
                if not nome or db.session.get(Departamento, dep_id) is None:
                    raise ValueError("Dados de centro de custo inválidos.")
                limite = _limite_monetario(str(data.get("limite_gasto", "")))
                db.session.add(CentroCusto(codigo=codigo, nome=nome, departamento_id=dep_id, limite_gasto=limite))
            else:
                abort(400)
            db.session.commit()
            return jsonify(ok=True, msg="Estrutura salva.")
        except (ValueError, IntegrityError) as exc:
            db.session.rollback()
            return jsonify(ok=False, error=str(exc) if isinstance(exc, ValueError) else "Código ou nome já em uso."), 400

    return jsonify({
        "departamentos": [{"id": d.id, "codigo": d.codigo, "nome": d.nome} for d in Departamento.query.order_by(Departamento.nome).all()],
        "centros": [
            {
                "id": c.id,
                "codigo": c.codigo,
                "nome": c.nome,
                "departamento_id": c.departamento_id,
                "departamento_nome": c.departamento.nome,
                "limite_gasto": float(c.limite_gasto),
            }
            for c in CentroCusto.query.order_by(CentroCusto.departamento_id, CentroCusto.codigo).all()
        ],
    })


@spa_bp.route("/empresarial/departamentos/<int:departamento_id>/editar", methods=["POST"])
@admin_required
def api_empresarial_editar_depto(departamento_id):
    if not funcionalidade_empresarial_ativa():
        abort(404)
    dep = db.session.get(Departamento, departamento_id)
    if not dep:
        abort(404)
    data = _json_data()
    try:
        dep.codigo = _codigo_valido(data.get("codigo"))
        nome = str(data.get("nome", "")).strip()
        if not nome or len(nome) > 120:
            raise ValueError("Nome inválido.")
        dep.nome = nome
        db.session.commit()
        return jsonify(ok=True, msg="Departamento atualizado.")
    except (ValueError, IntegrityError) as exc:
        db.session.rollback()
        return jsonify(ok=False, error=str(exc) if isinstance(exc, ValueError) else "Código ou nome já em uso."), 400


@spa_bp.route("/empresarial/centros-custo/<int:centro_id>/editar", methods=["POST"])
@admin_required
def api_empresarial_editar_centro(centro_id):
    if not funcionalidade_empresarial_ativa():
        abort(404)
    c = db.session.get(CentroCusto, centro_id)
    if not c:
        abort(404)
    data = _json_data()
    try:
        nome = str(data.get("nome", "")).strip()
        if not nome or len(nome) > 120:
            raise ValueError("Nome inválido.")
        c.nome = nome
        c.limite_gasto = _limite_monetario(str(data.get("limite_gasto", "")))
        db.session.commit()
        return jsonify(ok=True, msg="Centro de custo atualizado.")
    except (ValueError, IntegrityError) as exc:
        db.session.rollback()
        return jsonify(ok=False, error=str(exc) if isinstance(exc, ValueError) else "Não foi possível atualizar."), 400


@spa_bp.route("/empresarial/relatorios", methods=["GET"])
@comprador_required
def api_empresarial_relatorios():
    if not funcionalidade_empresarial_ativa():
        abort(404)
    departamentos, centros = _dados_relatorio()
    return jsonify({
        "departamentos": [
            {
                "id": l["departamento"].id,
                "codigo": l["departamento"].codigo,
                "nome": l["departamento"].nome,
                "limite": float(l["limite"]),
                "realizado": float(l["realizado"]),
                "comprometido": float(l["comprometido"]),
                "disponivel": float(l["disponivel"]),
            }
            for l in departamentos
        ],
        "centros": [
            {
                "id": l["centro"].id,
                "departamento_nome": l["centro"].departamento.nome,
                "codigo": l["centro"].codigo,
                "nome": l["centro"].nome,
                "limite": float(l["centro"].limite_gasto),
                "realizado": float(l["realizado"]),
                "comprometido": float(l["comprometido"]),
                "disponivel": float(l["disponivel"]),
            }
            for l in centros
        ],
    })


@spa_bp.route("/empresarial/orcamentos/<int:orcamento_id>/pedidos", methods=["GET", "POST"])
@login_required
def api_empresarial_pedidos(orcamento_id):
    if not funcionalidade_empresarial_ativa():
        abort(404)
    orcamento = Orcamento.query.get_or_404(orcamento_id)
    if request.method == "POST":
        if current_user.papel not in {"admin", "comprador"}:
            abort(403)
        try:
            emitir_pedidos_compra(orcamento.id, current_user)
            db.session.commit()
        except (ValueError, IntegrityError) as exc:
            db.session.rollback()
            return jsonify(ok=False, error=str(exc)), 400
    elif current_user.papel not in {"admin", "comprador"} and orcamento.usuario_id != current_user.id:
        abort(404)
    return jsonify({
        "ok": True,
        "orcamento": {"id": orcamento.id, "numero": orcamento.numero, "status": orcamento.status},
        "pode_emitir": current_user.papel in {"admin", "comprador"} and orcamento.status == "aprovado" and not orcamento.pedidos_compra,
        "pedidos": [
            {"id": p.id, "numero": p.numero, "fornecedor": p.snapshot_fornecedor_nome, "status": p.status, "total": float(p.total)}
            for p in orcamento.pedidos_compra
        ],
    })


@spa_bp.route("/empresarial/pedidos/<int:pedido_id>", methods=["GET", "POST"])
@login_required
def api_empresarial_pedido_detalhe(pedido_id):
    if not funcionalidade_empresarial_ativa():
        abort(404)
    pedido = PedidoCompra.query.get_or_404(pedido_id)
    if request.method == "POST":
        if current_user.papel not in {"admin", "comprador"}:
            abort(403)
        data = _json_data()
        novo_status = str(data.get("status", ""))
        if novo_status not in _TRANSICOES_PEDIDO[pedido.status]:
            return jsonify(ok=False, error="Transição não permitida."), 400
        dt_txt = str(data.get("data_entrega", "")).strip()
        try:
            data_entrega = date.fromisoformat(dt_txt) if dt_txt else None
        except ValueError:
            return jsonify(ok=False, error="Data inválida."), 400
        pedido.status = novo_status
        pedido.data_entrega = data_entrega
        pedido.nota_fiscal = str(data.get("nota_fiscal", "")).strip()[:120] or None
        if novo_status == "enviado":
            pedido.enviado_em = _utcnow()
        elif novo_status == "recebido":
            pedido.recebido_em = _utcnow()
        db.session.commit()
    elif current_user.papel not in {"admin", "comprador"} and pedido.orcamento.usuario_id != current_user.id:
        abort(404)
    return jsonify({
        "ok": True,
        "pedido": {
            "id": pedido.id,
            "numero": pedido.numero,
            "orcamento_id": pedido.orcamento_id,
            "orcamento_numero": pedido.orcamento.numero,
            "fornecedor": pedido.snapshot_fornecedor_nome,
            "status": pedido.status,
            "total": float(pedido.total),
            "condicoes_comerciais": pedido.condicoes_comerciais or "",
            "criado_em": pedido.criado_em.strftime("%d/%m/%Y %H:%M") if pedido.criado_em else "—",
            "data_entrega": pedido.data_entrega.isoformat() if pedido.data_entrega else "",
            "nota_fiscal": pedido.nota_fiscal or "",
            "itens": [
                {
                    "id": it.id,
                    "nome_produto": it.nome_produto,
                    "quantidade": it.quantidade,
                    "preco_unitario": float(it.preco_unitario),
                    "frete": float(it.frete),
                    "subtotal": float(it.subtotal),
                    "link": it.link or "",
                }
                for it in pedido.itens
            ],
        },
        "transicoes": sorted(_TRANSICOES_PEDIDO[pedido.status]),
        "pode_atualizar": current_user.papel in {"admin", "comprador"},
    })
