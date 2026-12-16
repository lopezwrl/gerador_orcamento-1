from types import SimpleNamespace

from orcatech import frete_service
from orcatech.scrapers import driver_manager, kalunga, makerhero


def test_makerhero_extrai_produtos_do_html(monkeypatch):
    html = """
    <ul>
      <li class="product instock">
        <a class="woocommerce-LoopProduct-link" href="https://www.makerhero.com/produto/bateria-18650/">
          <h2 class="woocommerce-loop-product__title">Bateria Lítio 18650 3.7V 2600mAh</h2>
          <img src="https://www.makerhero.com/img/18650.png" />
        </a>
        <span class="price"><span class="electro-price"><span class="woocommerce-Price-amount amount">R$ 34,90</span></span></span>
        <span class="wc-simulador-parcelas-detalhes-valor"><span class="woocommerce-Price-amount amount">R$ 33,15</span></span>
      </li>
    </ul>
    """
    monkeypatch.setattr(
        makerhero,
        "requisitar_resiliente",
        lambda *_args, **_kwargs: SimpleNamespace(status_code=200, text=html, url="https://www.makerhero.com/"),
    )
    itens = makerhero.buscar_makerhero("bateria 18650")
    assert len(itens) == 1
    assert itens[0]["site"] == "MakerHero"
    assert itens[0]["preco"] == 33.15
    assert itens[0]["preco_texto"] == "R$ 33,15"


def test_kalunga_extrai_produtos_do_html(monkeypatch):
    html = """
    <div class="blocoproduto">
      <a class="blocoproduto__link" href="/prod/carregador-20w/746147" title="Carregador Tomada USB-C 20W">
        <picture>
          <source data-srcset="https://img.kalunga.com.br/746147.webp" />
          <img class="blocoproduto__image" data-src="https://img.kalunga.com.br/746147.jpg" />
        </picture>
      </a>
      <span class="blocoproduto__price">R$ 59,90</span>
    </div>
    """
    monkeypatch.setattr(
        kalunga,
        "requisitar_resiliente",
        lambda *_args, **_kwargs: SimpleNamespace(status_code=200, text=html, url="https://www.kalunga.com.br/busca/carregador"),
    )
    itens = kalunga.buscar_kalunga("carregador")
    assert len(itens) == 1
    assert itens[0]["site"] == "Kalunga"
    assert itens[0]["preco"] == 59.9
    assert itens[0]["imagem"] == "https://img.kalunga.com.br/746147.webp"


def test_frete_compara_mais_barata_vs_mais_rapida(monkeypatch):
    monkeypatch.setattr(
        frete_service,
        "consultar_cep",
        lambda cep: {
            "cep": "01310100",
            "cep_formatado": "01310-100",
            "cidade": "São Paulo",
            "uf": "SP",
            "regiao": "Sudeste",
        } if cep == "01310100" else None,
    )
    produtos = [
        {"site": "AliExpress", "nome": "Bateria 2.4V", "preco": 25.0, "preco_texto": "R$ 25,00"},
        {"site": "Amazon", "nome": "Bateria 2.4V", "preco": 85.0, "preco_texto": "R$ 85,00", "entrega_texto": "Chega amanhã"},
    ]
    res = frete_service.calcular_frete_produtos(produtos, "01310-100")
    comp = res["comparacao_frete"]
    assert comp is not None
    assert comp["mais_barato"]["site"] == "AliExpress"
    assert comp["mais_rapido"]["site"] == "Amazon"
    assert comp["mais_rapido"]["prazo_dias"] == 1
    assert comp["diferenca_dias"] == 17


def test_api_localizacao_e_frete(client, make_user, login_as, monkeypatch):
    from orcatech import spa_api

    user = make_user("Comprador", "comprador@empresa.com")
    assert login_as(client, user.email).status_code == 302
    csrf = client.get("/api/v1/session").get_json()["csrf_token"]
    headers = {"X-CSRFToken": csrf}

    cep_fake = {
        "cep": "01310100",
        "cep_formatado": "01310-100",
        "cidade": "São Paulo",
        "uf": "SP",
        "regiao": "Sudeste",
    }
    monkeypatch.setattr(spa_api, "cep_por_coordenadas", lambda _lat, _lon: cep_fake)
    monkeypatch.setattr(frete_service, "consultar_cep", lambda _cep: cep_fake)
    r_loc = client.post("/api/v1/localizacao/cep", json={"lat": -23.56, "lon": -46.65}, headers=headers)
    assert r_loc.status_code == 200
    assert r_loc.get_json()["cep_info"]["cep_formatado"] == "01310-100"

    r_frete = client.post(
        "/api/v1/frete/simular",
        json={
            "cep": "01310-100",
            "produtos": [{"site": "Kalunga", "nome": "Carregador 20W", "preco": 59.9, "preco_texto": "R$ 59,90"}],
        },
        headers=headers,
    )
    assert r_frete.status_code == 200
    dados = r_frete.get_json()
    assert dados["ok"] is True
    assert dados["produtos"][0]["total_com_frete"] >= 59.9
    assert dados["comparacao_frete"] is not None


def test_driver_manager_fallback_para_edge_quando_chrome_ausente(monkeypatch):
    chamadas = []
    monkeypatch.setattr(driver_manager, "localizar_chrome_binary", lambda: "")
    monkeypatch.setattr(driver_manager, "localizar_edge_binary", lambda: "C:\\Edge\\msedge.exe")
    monkeypatch.setattr(
        driver_manager,
        "criar_driver_edge",
        lambda headless=True, oculto_fora_tela=False: chamadas.append((headless, oculto_fora_tela)) or ("edge_drv", "edge_opts"),
    )
    drv, opts = driver_manager.iniciar_chrome_ou_edge("chrome_opts", headless=True)
    assert drv == "edge_drv"
    assert opts == "edge_opts"
    assert chamadas == [(True, False)]
