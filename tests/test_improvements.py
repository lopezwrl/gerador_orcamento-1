from decimal import Decimal
import os
from pathlib import Path
from types import SimpleNamespace

from pypdf import PdfReader

from orcatech import comparador, gerar_pdf as gerar_pdf_mod
from orcatech.models import AlertaPreco, Fornecedor, Monitoramento, ProdutoBusca, db
from orcatech.scrapers import americanas, driver_manager, ibyte


def test_monitoramentos_render_e_marcar_alerta_como_lido(
    application, client, make_user, login_as, csrf_token_for
):
    user = make_user("Ana", "ana@empresa.com")
    assert login_as(client, user.email).status_code == 302

    with application.app_context():
        busca = ProdutoBusca(nome_pesquisado="Teclado Mecânico")
        forn = Fornecedor(nome="KaBuM")
        db.session.add_all([busca, forn])
        db.session.flush()
        mon = Monitoramento(
            usuario_id=user.id,
            produto_busca_id=busca.id,
            fornecedor_id=forn.id,
            loja="kabum",
            nome_modelo="Teclado Mecânico Kumara",
            preco_referencia=Decimal("250.00"),
            gatilho_percentual=Decimal("10.00"),
        )
        db.session.add(mon)
        db.session.flush()
        alerta = AlertaPreco(
            monitoramento_id=mon.id,
            preco_anterior=Decimal("250.00"),
            preco_novo=Decimal("199.90"),
            reducao=Decimal("50.10"),
        )
        db.session.add(alerta)
        db.session.commit()
        alerta_id = alerta.id

    resp_lista = client.get("/monitoramentos")
    assert resp_lista.status_code == 200
    html = resp_lista.data.decode("utf-8")
    assert "Teclado Mecânico Kumara" in html
    assert "Marcar como lido" in html
    assert "motion.css" in html
    assert "sidebar-footer" in html

    token = csrf_token_for("/monitoramentos")
    resp_ler = client.post(
        f"/monitoramentos/alertas/{alerta_id}/ler",
        data={"csrf_token": token},
        follow_redirects=False,
    )
    assert resp_ler.status_code == 302

    with application.app_context():
        alerta_atualizado = db.session.get(AlertaPreco, alerta_id)
        assert alerta_atualizado.lido_em is not None


def test_rever_historico_nao_quebra_com_lojas_status(
    application, client, make_user, login_as, monkeypatch
):
    from orcatech import app as app_mod

    user = make_user("Carlos", "carlos@empresa.com")
    assert login_as(client, user.email).status_code == 302

    monkeypatch.setattr(
        app_mod,
        "ler_historico",
        lambda: [{"produto": "Mouse Gamer", "data": "2026-11-22", "menor": 120.0, "total": 1}],
    )
    monkeypatch.setattr(app_mod, "ler_cache_historico", lambda _p: None)
    monkeypatch.setattr(
        app_mod,
        "comparar",
        lambda produto, forcar_busca=False: {
            "produto": produto,
            "do_cache": True,
            "produtos": [
                {
                    "site": "KaBuM",
                    "nome": "Mouse Gamer Logitech G203",
                    "preco": 120.0,
                    "preco_texto": "R$ 120,00",
                    "link": "https://www.kabum.com.br/produto/1",
                    "imagem": "",
                    "tipo": "💰 Mais Barato",
                    "specs": [],
                }
            ],
            "lojas_status": {"kabum": "cache"},
        },
    )

    resp = client.get("/rever/0")
    assert resp.status_code == 200
    assert b"Mouse Gamer Logitech G203" in resp.data


def test_gerar_pdf_executivo_1_folha_com_curadoria_e_escape(monkeypatch, tmp_path):
    monkeypatch.setattr(gerar_pdf_mod, "PASTA_PDF", str(tmp_path))

    lojas = ["KaBuM", "Mercado Livre", "Amazon", "Terabyte", "iBytes", "Americanas"]
    produtos = [
        # Outlier muito barato
        {
            "site": "Americanas",
            "nome": "Keycap avulsa <promo> & teste",
            "preco": 9.90,
            "preco_texto": "R$ 9,90",
            "tipo": "💰 Mais Barato",
            "specs": [],
        },
        # Outlier absurdo
        {
            "site": "Amazon",
            "nome": "Monitor Corporativo 8K Industrial & Broadcast",
            "preco": 25000.00,
            "preco_texto": "R$ 25.000,00",
            "tipo": "🔥 Premium",
            "specs": [],
        },
    ]
    for idx in range(38):
        preco = 900.0 + idx * 25.0
        produtos.append({
            "site": lojas[idx % len(lojas)],
            "nome": f'Monitor Gamer 27" IPS <144Hz> & HDR Modelo #{idx + 1}',
            "preco": preco,
            "preco_texto": f"R$ {preco:,.2f}".replace(",", "X").replace(".", ",").replace("X", "."),
            "tipo": "⭐ Custo Benefício",
            "specs": ['Tela: 27"', "Taxa de Atualização: 144Hz"],
        })

    selecionados = gerar_pdf_mod.selecionar_ofertas_pdf(produtos, limite=6)
    assert len(selecionados) == 6
    assert len({p["site"] for p in selecionados}) >= 4
    assert min(p["preco"] for p in selecionados) >= 900.0
    assert max(p["preco"] for p in selecionados) <= 2000.0

    caminho = gerar_pdf_mod.gerar_pdf(
        'Monitor 27" / 144Hz: IPS & HDR',
        produtos,
        solicitante="Ana <Compras & TI>",
        limite=6,
        curar=True,
    )
    assert os.path.exists(caminho)
    reader = PdfReader(caminho)
    assert len(reader.pages) == 1
    texto = reader.pages[0].extract_text()
    assert "ORÇATECH" in texto
    assert "Mediana de Mercado" in texto
    assert "6 ofertas mais representativas de 40 encontradas" in texto


def test_filtro_relevancia_preserva_produtos_validos_e_palavra_pro(monkeypatch, tmp_path):
    monkeypatch.setattr(comparador, "_ARQUIVO_DIAGNOSTICO_FILTRO", tmp_path / "filtro.jsonl")

    def item(nome, site="Amazon"):
        return {
            "site": site,
            "nome": nome,
            "preco": 450.0,
            "preco_texto": "R$ 450,00",
            "link": "",
            "specs": [],
        }

    # SSD NVMe com "Compatível com PC, Laptop" e ordem NVMe -> SSD
    ssds = [
        item("Kingston NV3 1TB M.2 2280 NVMe SSD"),
        item("SSD Interno NVMe M.2 2280 Compatível com PC, Laptop e PS5 1TB"),
        item("HD SSD Kingston 1TB NVMe"),
    ]
    aprov_estrito = comparador._aplicar_filtro_estrito("SSD 1TB", ssds)
    aprov_global = comparador._filtrar("SSD 1TB", aprov_estrito)
    assert len(aprov_global) == 3

    # Notebook citando teclado e webcam integrados
    nb = [item("Notebook Dell Inspiron 15 i7 16GB Teclado ABNT2 Webcam HD", site="Mercado Livre")]
    assert len(comparador._filtrar("Notebook i7 16GB", comparador._aplicar_filtro_estrito("Notebook i7 16GB", nb))) == 1

    # Teclado mecânico citando cabo USB-C
    tec = [item("Teclado Mecânico Redragon Kumara Switch Blue Cabo USB-C", site="Mercado Livre")]
    assert len(comparador._filtrar("Teclado Mecânico", comparador._aplicar_filtro_estrito("Teclado Mecânico", tec))) == 1

    # "pro" não pode ser descartada como stopword
    iphones = [
        item("iPhone 15 128GB Preto", site="Mercado Livre"),
        item("iPhone 15 Pro 128GB Titânio", site="Mercado Livre"),
    ]
    res_pro = comparador._aplicar_filtro_estrito("iPhone 15 Pro", iphones)
    assert [p["nome"] for p in res_pro] == ["iPhone 15 Pro 128GB Titânio"]


def test_cache_path_sanitizado_e_nao_envenena_cache_em_falha(monkeypatch, tmp_path):
    monkeypatch.setattr(comparador, "CACHE_DIR", tmp_path)
    caminho = Path(comparador._cache_path('../../Monitor 27" / IPS: 144Hz?'))
    assert caminho.parent == tmp_path
    assert all(ch not in caminho.name for ch in ('/', '\\', '"', ':', '?', '*'))

    # Se todas as lojas retornarem bloqueio/vazio, não grava cache
    monkeypatch.setattr(comparador, "_cache_valido", lambda _t: False)
    for fn_name in (
        "buscar_mercadolivre", "buscar_kabum", "buscar_amazon", "buscar_terabyte",
        "buscar_americanas", "buscar_ibyte", "buscar_gshield", "buscar_aliexpress",
        "buscar_fastshop", "buscar_gigantec",
    ):
        monkeypatch.setattr(comparador, fn_name, lambda _p: [])

    comparador.comparar("SSD 1TB", forcar_busca=True, salvar_cache=True)
    assert list(tmp_path.iterdir()) == []


def test_parsers_americanas_ibyte_e_limpeza_perfil_chrome():
    # Americanas deve ignorar parcela 10x de R$ 79,90 e pegar o preço à vista R$ 799,00
    texto_card = "Teclado Mecânico\nDe R$ 999,00\nPor R$ 799,00 no Pix\nou em até 10x de R$ 79,90 sem juros\nGanhe R$ 20,00 de volta"
    val, txt = americanas._extrair_preco_card(texto_card)
    assert val == 799.0
    assert txt == "R$ 799,00"

    # iBytes não deve dividir inteiros > 1000 por 100
    val_ib, txt_ib = ibyte._fmt_preco(2500)
    assert val_ib == 2500.0
    assert txt_ib == "R$ 2.500,00"

    # driver_manager limpa o diretório temporário de perfil do Chrome
    opts = SimpleNamespace(args=[], add_argument=lambda a: opts.args.append(a))
    driver_manager.aplicar_perfil_temporario(opts)
    pasta = Path(opts._orcatech_temp_dir)
    assert pasta.exists()
    driver_manager.limpar_perfil_temporario(opts)
    assert not pasta.exists()


def test_todas_as_telas_internas_usam_layout_padronizado(
    application, client, make_user, login_as
):
    admin = make_user("Admin UI", "admin-ui@empresa.com", papel="admin")
    assert login_as(client, admin.email).status_code == 302

    rotas = [
        "/",
        "/orcamentos",
        "/relatorios",
        "/orcamento/carrinho",
        "/fornecedores/",
        "/monitoramentos",
        "/aprovacoes",
        "/usuarios",
    ]
    for rota in rotas:
        resp = client.get(rota)
        assert resp.status_code == 200, f"Rota {rota} retornou {resp.status_code}"
        html = resp.data.decode("utf-8")
        assert "css/app.css" in html, f"{rota} sem app.css"
        assert "css/motion.css" in html, f"{rota} sem motion.css"
        assert "js/motion.js" in html, f"{rota} sem motion.js"
        assert "sidebar-footer" in html, f"{rota} sem sidebar-footer"
        assert "btn-sair" in html, f"{rota} sem btn-sair"
        assert "animacoes.css" not in html, f"{rota} ainda referencia animacoes.css"
        assert "nav-motion.css" not in html, f"{rota} ainda referencia nav-motion.css"
