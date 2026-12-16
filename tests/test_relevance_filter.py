import json

import pytest

from orcatech import comparador


def _product(nome, site="Gshield", preco=99.9):
    return {
        "site": site,
        "nome": nome,
        "preco": preco,
        "preco_texto": f"R$ {preco:.2f}",
        "link": "",
        "specs": [],
    }


@pytest.mark.parametrize(
    ("busca", "nome"),
    [
        ("Notebook i7 16GB", 'Capa Neoflex para Notebook 15,6"'),
        ("Mouse Gamer", "Mouse Pad Gamer Grande"),
        ("Teclado Mecânico", "Capa Protetora para Teclado Mecânico"),
        ("Cadeira Gamer", "Almofada para Cadeira Gamer"),
        ("SSD 1TB", "Cabo SATA para SSD 1TB"),
        ("Notebook", "Mochila para Notebook 15,6"),
        ("Monitor Gamer", "Filtro de Privacidade para Monitor Gamer"),
        ("Notebook", "Organizador de acessórios para Notebook"),
    ],
)
def test_rejeita_acessorios_e_categorias_incorretas(busca, nome, monkeypatch, tmp_path):
    arquivo_log = tmp_path / "filtro.jsonl"
    monkeypatch.setattr(comparador, "_ARQUIVO_DIAGNOSTICO_FILTRO", arquivo_log)

    assert comparador._filtrar_estrito(busca, [_product(nome)]) == []

    registro = json.loads(arquivo_log.read_text(encoding="utf-8").splitlines()[-1])
    assert registro["motivo"] in {"acessorio", "categoria", "tipo"}
    assert registro["produto"] == busca
    assert registro["item"] == nome
    assert registro["loja"] == "Gshield"
    assert "categoria" in registro
    assert "termos" in registro


@pytest.mark.parametrize(
    ("busca", "nome"),
    [
        ("Mouse Gamer", "Mouse Gamer USB M220"),
        ("Cadeira Gamer", "Cadeira Gamer Reclinável"),
        ("SSD Kingston 1TB NV2", "SSD Kingston 1TB NV2"),
        ("Teclado Mecânico", "Teclado Mecânico ABNT2"),
        ("Notebook", "Samsung Galaxy Book6"),
    ],
)
def test_preserva_produtos_da_categoria_pesquisada(busca, nome, monkeypatch, tmp_path):
    monkeypatch.setattr(
        comparador, "_ARQUIVO_DIAGNOSTICO_FILTRO", tmp_path / "filtro.jsonl"
    )
    assert comparador._filtrar_estrito(busca, [_product(nome)])


def test_filtro_de_categoria_tambem_cobre_todas_as_lojas_mistas(monkeypatch, tmp_path):
    monkeypatch.setattr(
        comparador, "_ARQUIVO_DIAGNOSTICO_FILTRO", tmp_path / "filtro.jsonl"
    )
    lojas = (
        "Gshield", "AliExpress", "Americanas", "Mercado Livre",
        "Amazon", "KaBuM", "Terabyte", "iBytes",
    )
    resultados = [
        _product("Mouse Pad Gamer XL", site=loja) for loja in lojas
    ] + [
        _product("Mouse Gamer USB M220", site=loja) for loja in lojas
    ]

    filtrados = comparador._aplicar_filtro_estrito("Mouse Gamer", resultados)

    assert len(filtrados) == len(lojas)
    assert all(item["nome"] == "Mouse Gamer USB M220" for item in filtrados)


@pytest.mark.parametrize(
    "site",
    (
        "Mercado Livre", "KaBuM", "Amazon", "Terabyte",
        "Americanas", "iBytes", "Gshield", "AliExpress",
    ),
)
def test_filtro_global_exige_modelo_e_capacidade_exatos(site, monkeypatch, tmp_path):
    monkeypatch.setattr(
        comparador, "_ARQUIVO_DIAGNOSTICO_FILTRO", tmp_path / "filtro.jsonl"
    )
    produtos = [
        _product("SSD Kingston NV2 1TB", site=site),
        _product("SSD Kingston NV1 1TB", site=site),
        _product("SSD Kingston NV3 1TB", site=site),
        _product("SSD Kingston NV2 500GB", site=site),
    ]

    resultado = comparador._filtrar("SSD Kingston NV2 1TB", produtos)

    assert [item["nome"] for item in resultado] == ["SSD Kingston NV2 1TB"]


@pytest.mark.parametrize(
    ("busca", "esperado"),
    [
        ("Notebook i7 16GB", False),
        ("Celular Samsung", False),
        ("Monitor Gamer", False),
        ("PC Gamer", False),
        ("SSD Kingston 1TB", False),
        ("Mouse Gamer", True),
        ("Teclado Mecânico", True),
        ("Capa para iPhone", True),
        ("Película para celular", True),
    ],
)
def test_portao_da_gshield_por_categoria(busca, esperado):
    assert comparador._busca_gshield_aplicavel(busca) is esperado


def test_busca_por_acessorio_pode_retornar_o_acessorio_pedido(monkeypatch, tmp_path):
    monkeypatch.setattr(
        comparador, "_ARQUIVO_DIAGNOSTICO_FILTRO", tmp_path / "filtro.jsonl"
    )
    resultados = comparador._filtrar_estrito(
        "Capa para iPhone 15",
        [_product("Capa Neoflex para iPhone 15")],
    )
    assert len(resultados) == 1


def test_filtro_global_esta_ativo_por_padrao():
    assert comparador.FILTRAR_RESULTADOS is True


def test_economia_usa_mediana_somente_de_anuncios_do_mesmo_modelo():
    from orcatech.app import economia_mesmo_modelo

    produtos = [
        {"nome": "Mouse Gamer USB M220 Preto", "preco": 100},
        {"nome": "Mouse Gamer USB M220", "preco": 110},
        {"nome": "Mouse Gamer USB M220", "preco": 1000},
        {"nome": "Mouse Gamer diferente", "preco": 500},
    ]

    assert economia_mesmo_modelo(produtos) == 10


def test_nao_chama_gshield_para_busca_fora_do_catalogo(monkeypatch, tmp_path):
    monkeypatch.setattr(
        comparador, "_ARQUIVO_DIAGNOSTICO_FILTRO", tmp_path / "filtro.jsonl"
    )
    monkeypatch.setattr(comparador, "_salvar_cache", lambda *_: None)
    monkeypatch.setattr(comparador, "buscar_mercadolivre", lambda _: [])
    monkeypatch.setattr(comparador, "buscar_kabum", lambda _: [])
    monkeypatch.setattr(comparador, "buscar_amazon", lambda _: [])
    monkeypatch.setattr(comparador, "buscar_terabyte", lambda _: [])
    monkeypatch.setattr(comparador, "buscar_americanas", lambda _: [])
    monkeypatch.setattr(comparador, "buscar_ibyte", lambda _: [])
    monkeypatch.setattr(
        comparador,
        "buscar_gshield",
        lambda _: pytest.fail("Gshield não deve ser chamada para notebook"),
    )
    monkeypatch.setattr(comparador, "buscar_aliexpress", lambda _: [])
    monkeypatch.setattr(comparador, "buscar_fastshop", lambda _: [])
    monkeypatch.setattr(comparador, "buscar_gigantec", lambda _: [])
    monkeypatch.setattr(comparador, "buscar_makerhero", lambda _: [])
    monkeypatch.setattr(comparador, "buscar_kalunga", lambda _: [])
    job = {"lojas": {nome: {"status": "pending", "count": 0} for nome in comparador.STORE_LOCKS}}

    resultado = comparador.comparar("Notebook i7", forcar_busca=True, job=job)

    assert job["lojas"]["gshield"]["status"] == "not_applicable"
    assert job["progresso"] == 100
    assert resultado["lojas_status"]["gshield"] == "not_applicable"


def test_gshield_sem_resultado_relevante_fica_explicito(monkeypatch, tmp_path):
    monkeypatch.setattr(
        comparador, "_ARQUIVO_DIAGNOSTICO_FILTRO", tmp_path / "filtro.jsonl"
    )
    monkeypatch.setattr(comparador, "_salvar_cache", lambda *_: None)
    monkeypatch.setattr(comparador, "buscar_mercadolivre", lambda _: [])
    monkeypatch.setattr(comparador, "buscar_kabum", lambda _: [])
    monkeypatch.setattr(comparador, "buscar_amazon", lambda _: [])
    monkeypatch.setattr(comparador, "buscar_terabyte", lambda _: [])
    monkeypatch.setattr(comparador, "buscar_americanas", lambda _: [])
    monkeypatch.setattr(comparador, "buscar_ibyte", lambda _: [])
    monkeypatch.setattr(
        comparador,
        "buscar_gshield",
        lambda _: [_product("Mouse Pad Gamer")],
    )
    monkeypatch.setattr(comparador, "buscar_aliexpress", lambda _: [])
    monkeypatch.setattr(comparador, "buscar_fastshop", lambda _: [])
    monkeypatch.setattr(comparador, "buscar_gigantec", lambda _: [])
    monkeypatch.setattr(comparador, "buscar_makerhero", lambda _: [])
    monkeypatch.setattr(comparador, "buscar_kalunga", lambda _: [])
    job = {"lojas": {nome: {"status": "pending", "count": 0} for nome in comparador.STORE_LOCKS}}

    resultado = comparador.comparar("Mouse Gamer", forcar_busca=True, job=job)

    assert not any(produto["site"] == "Gshield" for produto in resultado["produtos"])
    assert job["lojas"]["gshield"]["status"] == "no_relevant"


def test_pagina_com_bloqueio_ignora_captcha_em_script_e_estilo():
    from orcatech.scrapers.errors import pagina_com_bloqueio

    html_loja_normal = """
    <html>
      <head>
        <style>.field-recaptcha .grecaptcha-badge { margin: 0 auto; }</style>
        <script>var cfg = {"captcha": {"user_login": {"isRequired": false}}};</script>
      </head>
      <body><div class="message notice">A sua pesquisa não retornou resultados.</div></body>
    </html>
    """
    assert pagina_com_bloqueio(html_loja_normal, "https://www.gigantec.com.br/catalogsearch/result/?q=teste") is False
    assert pagina_com_bloqueio("<html><body><p>Please verify you are human</p></body></html>", "https://loja.test") is True
    assert pagina_com_bloqueio("<html><body><h1>Solve the CAPTCHA</h1></body></html>", "https://loja.test") is True
    assert pagina_com_bloqueio("<html></html>", "https://loja.test/captcha") is True


def test_filtro_preserva_baterias_equivalentes_e_rejeita_incompativeis(monkeypatch, tmp_path):
    monkeypatch.setattr(
        comparador, "_ARQUIVO_DIAGNOSTICO_FILTRO", tmp_path / "filtro.jsonl"
    )
    busca = "Bateria Intelbras Ni-MH 600mAh 2.4V"
    itens = [
        _product("Bateria para Linha TS Intelbrás 2,4V/600mAh AAA (1350072)", site="Amazon"),
        _product("Bateria Para Linha Ts Intelbras 2,4v/600mah Aaa", site="Mercado Livre"),
        _product("15x Bat. 2.4v 600mah Aaa Para Intelbrás Modelo Ts (1350072)", site="Mercado Livre"),
        _product("Bateria FLEX FX-70U para Telefone sem Fio Ni-MH 2,4V 600mAh Pack 2", site="Amazon"),
        _product("BT183342 Baterias de telefone sem fio NiMH 2,4V 600mAh", site="Amazon"),
        _product("Bateria Nimh P/telefone Sem Fio 3,6v 600mah 3x2/3aa", site="Amazon"),
        _product("Bateria Para Telefone Sem Fio Flex, Ni-mh, 2.4v 850mah", site="KaBuM"),
        _product("Nobreak Intelbras ATTIV 1200VA-BI, 600W", site="Terabyte"),
        _product("Telefone sem Fio Intelbras TS 2510 Digital Bivolt", site="Americanas"),
        _product("Protetor CLAMPER Pocket Fit LCF 20 Amperes", site="Terabyte"),
    ]

    estritos = comparador._aplicar_filtro_estrito(busca, itens)
    finais = comparador._filtrar(busca, estritos)
    nomes_finais = [item["nome"] for item in finais]

    assert len(nomes_finais) == 5
    assert set(nomes_finais) == {
        "Bateria Para Linha Ts Intelbras 2,4v/600mah Aaa",
        "15x Bat. 2.4v 600mah Aaa Para Intelbrás Modelo Ts (1350072)",
        "Bateria para Linha TS Intelbrás 2,4V/600mAh AAA (1350072)",
        "Bateria FLEX FX-70U para Telefone sem Fio Ni-MH 2,4V 600mAh Pack 2",
        "BT183342 Baterias de telefone sem fio NiMH 2,4V 600mAh",
    }
