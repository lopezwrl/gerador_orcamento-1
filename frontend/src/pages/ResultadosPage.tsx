import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, LayoutGroup, motion } from 'framer-motion';
import {
  ArrowRight,
  Award,
  Bell,
  Check,
  ChevronDown,
  Clock,
  DollarSign,
  FileDown,
  FileSpreadsheet,
  GitCompareArrows,
  HelpCircle,
  Image as ImageIcon,
  LocateFixed,
  MapPin,
  Package,
  Pencil,
  RefreshCw,
  Search,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Star,
  Store,
  Tag,
  TrendingUp,
  Truck,
  X,
  Zap,
} from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import { ApiError, apiGet, apiPost, submitFormDownload } from '../lib/api';
import { brl } from '../lib/format';
import { AnimatedNumber, Modal, OT_EASE, OT_SPRING, PageMotion, ResultsSkeleton, StatCard } from '../components/MotionPrimitives';
import { useToast } from '../components/ToastContext';

type ProdutoItem = {
  site: string;
  nome: string;
  preco: number;
  preco_texto: string;
  link?: string;
  imagem?: string;
  tipo: string;
  specs?: string[];
  sku_id?: string;
  seller_id?: string;
  frete_valor?: number;
  frete_texto?: string;
  prazo_dias?: number;
  prazo_texto?: string;
  frete_origem?: 'loja' | 'estimado';
  total_com_frete?: number;
  total_com_frete_texto?: string;
};

type CepInfo = {
  cep: string;
  cep_formatado: string;
  cidade: string;
  uf: string;
  regiao: string;
};

type ComparacaoFrete = {
  mais_barato: {
    site: string;
    nome: string;
    total: number;
    frete_texto: string;
    prazo_texto: string;
    prazo_dias: number;
  };
  mais_rapido: {
    site: string;
    nome: string;
    total: number;
    frete_texto: string;
    prazo_texto: string;
    prazo_dias: number;
  };
  diferenca_valor: number;
  diferenca_dias: number;
  mesmo_item: boolean;
  resumo: string;
};

const NOMES_LOJAS: Record<string, string> = {
  mercadolivre: 'Mercado Livre',
  kabum: 'KaBuM',
  amazon: 'Amazon',
  terabyte: 'Terabyte',
  americanas: 'Americanas',
  ibyte: 'iBytes',
  gshield: 'Gshield',
  aliexpress: 'AliExpress',
  fastshop: 'Fast Shop',
  gigantec: 'Gigantec',
  makerhero: 'MakerHero',
  kalunga: 'Kalunga',
};

export function ResultadosPage({
  mode,
  onRefreshSession,
}: {
  mode: 'job' | 'rever';
  onRefreshSession: () => Promise<void>;
}) {
  const { jobId, indice } = useParams<{ jobId?: string; indice?: string }>();
  const navigate = useNavigate();
  const { pushToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [produto, setProduto] = useState('');
  const [novaBusca, setNovaBusca] = useState('');
  const [solicitante, setSolicitante] = useState('');
  const [produtos, setProdutos] = useState<ProdutoItem[]>([]);
  const [doCache, setDoCache] = useState(false);
  const [lojasStatus, setLojasStatus] = useState<Record<string, string>>({});
  const [cartQtds, setCartQtds] = useState<Record<string, number>>({});

  const [ordenar, setOrdenar] = useState('padrao');
  const [lojasAtivas, setLojasAtivas] = useState<Set<string>>(new Set());
  const [modoLista, setModoLista] = useState(false);
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [pdfLimite, setPdfLimite] = useState('6');
  const [selecionadosPdf, setSelecionadosPdf] = useState<Set<string>>(new Set());
  const [monitorOpenKey, setMonitorOpenKey] = useState<string | null>(null);
  const [addedKey, setAddedKey] = useState<string | null>(null);
  const [shakeSearch, setShakeSearch] = useState(false);
  const [compararItens, setCompararItens] = useState<ProdutoItem[]>([]);
  const [compararAberto, setCompararAberto] = useState(false);
  const [guiaCompararAberto, setGuiaCompararAberto] = useState(false);
  const [cepInfo, setCepInfo] = useState<CepInfo | null>(null);
  const [cepInput, setCepInput] = useState(() => {
    try {
      return localStorage.getItem('orcatech_cep') || '';
    } catch {
      return '';
    }
  });
  const [editandoCep, setEditandoCep] = useState(false);
  const [detectandoLocal, setDetectandoLocal] = useState(false);
  const [calculandoFrete, setCalculandoFrete] = useState(false);
  const [comparacaoFrete, setComparacaoFrete] = useState<ComparacaoFrete | null>(null);

  const monitorRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let cancelado = false;
    setLoading(true);
    const url = mode === 'job' ? `/api/v1/resultado/${jobId}` : `/api/v1/rever/${indice}`;
    apiGet<{
      done?: boolean;
      cached?: boolean;
      job_id?: string;
      produto: string;
      solicitante: string;
      produtos: ProdutoItem[];
      do_cache: boolean;
      lojas_status: Record<string, string>;
      carrinho_qtds: Record<string, number>;
    }>(url)
      .then((d) => {
        if (cancelado) return;
        if ((mode === 'job' && d.done === false) || (mode === 'rever' && d.cached === false && d.job_id)) {
          navigate(`/aguardando/${d.job_id || jobId}`, { replace: true });
          return;
        }
        setProduto(d.produto);
        setNovaBusca(d.produto);
        setSolicitante(d.solicitante || '');
        const lista = d.produtos || [];
        setProdutos(lista);
        setDoCache(Boolean(d.do_cache));
        setLojasStatus(d.lojas_status || {});
        setCartQtds(d.carrinho_qtds || {});
        setLojasAtivas(new Set(lista.map((p) => p.site)));
        setLoading(false);
        const cepSalvo = cepInput.replace(/\D/g, '');
        if (cepSalvo.length === 8 && lista.length > 0) {
          void simularFreteParaCep(cepSalvo, lista, true);
        }
      })
      .catch((err) => {
        if (!cancelado) {
          const expirado = err instanceof ApiError && err.status === 404;
          pushToast({
            title: expirado ? 'Pesquisa anterior expirou' : 'Não foi possível carregar os resultados',
            detail: expirado
              ? 'Buscas temporárias são limpas ao reiniciar o servidor. Abra pelo histórico ou pesquise novamente.'
              : undefined,
            type: 'erro',
          });
          navigate('/orcamentos', { replace: true });
        }
      });
    return () => {
      cancelado = true;
    };
  }, [mode, jobId, indice, navigate, pushToast]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMonitorOpenKey(null);
    };
    const onClick = (e: MouseEvent) => {
      if (monitorRef.current && !monitorRef.current.contains(e.target as Node)) {
        setMonitorOpenKey(null);
      }
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('click', onClick);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('click', onClick);
    };
  }, []);

  const validos = useMemo(() => produtos.filter((p) => p.preco > 0), [produtos]);
  const media = useMemo(
    () => (validos.length ? validos.reduce((acc, p) => acc + p.preco, 0) / validos.length : 0),
    [validos]
  );
  const melhor = useMemo(
    () => (validos.length ? validos.reduce((a, b) => (b.preco < a.preco ? b : a), validos[0]) : null),
    [validos]
  );
  const maiorPreco = useMemo(
    () => (validos.length ? validos.reduce((a, b) => (b.preco > a.preco ? b : a), validos[0]) : null),
    [validos]
  );
  const lojasUnicas = useMemo(() => [...new Set(produtos.map((p) => p.site))], [produtos]);
  const lojasComPrecoCount = useMemo(() => new Set(validos.map((p) => p.site)).size, [validos]);
  const bloqueadas = useMemo(
    () => Object.entries(lojasStatus).filter(([, st]) => st === 'blocked').map(([k]) => k),
    [lojasStatus]
  );

  const produtosVisiveis = useMemo(() => {
    const filtrados = produtos.filter((p) => lojasAtivas.has(p.site));
    return [...filtrados].sort((a, b) => {
      if (ordenar === 'preco_desc') return b.preco - a.preco;
      if (ordenar === 'nome') return a.nome.localeCompare(b.nome);
      if (ordenar === 'total_frete') {
        const ta = a.total_com_frete ?? (a.preco > 0 ? a.preco : 1e12);
        const tb = b.total_com_frete ?? (b.preco > 0 ? b.preco : 1e12);
        return ta - tb;
      }
      if (ordenar === 'prazo') {
        const pa = a.prazo_dias ?? 999;
        const pb = b.prazo_dias ?? 999;
        if (pa !== pb) return pa - pb;
        return (a.total_com_frete ?? a.preco) - (b.total_com_frete ?? b.preco);
      }
      return (a.preco > 0 ? a.preco : 1e12) - (b.preco > 0 ? b.preco : 1e12);
    });
  }, [produtos, lojasAtivas, ordenar]);

  const simularFreteParaCep = async (cepBruto: string, listaBase?: ProdutoItem[], silencioso = false) => {
    const digitos = cepBruto.replace(/\D/g, '');
    if (digitos.length !== 8) {
      if (!silencioso) pushToast({ title: 'CEP inválido', detail: 'Informe os 8 dígitos do CEP.', type: 'erro' });
      return;
    }
    const alvo = listaBase || produtos;
    if (!alvo.length) return;
    setCalculandoFrete(true);
    try {
      const res = await apiPost<{
        ok: boolean;
        cep_info: CepInfo;
        produtos: ProdutoItem[];
        comparacao_frete: ComparacaoFrete | null;
      }>('/api/v1/frete/simular', { cep: digitos, produtos: alvo });
      setCepInfo(res.cep_info);
      setCepInput(res.cep_info.cep_formatado);
      setProdutos(res.produtos);
      setComparacaoFrete(res.comparacao_frete);
      setEditandoCep(false);
      try {
        localStorage.setItem('orcatech_cep', res.cep_info.cep_formatado);
      } catch {
        // ignore storage errors
      }
      if (!silencioso) {
        pushToast({
          title: `Frete calculado para ${res.cep_info.cep_formatado}`,
          detail: res.cep_info.cidade ? `${res.cep_info.cidade}/${res.cep_info.uf}` : res.cep_info.uf,
          type: 'sucesso',
        });
      }
    } catch (err) {
      if (!silencioso) {
        pushToast({
          title: 'Não foi possível calcular o frete',
          detail: err instanceof Error ? err.message : undefined,
          type: 'erro',
        });
      }
    } finally {
      setCalculandoFrete(false);
    }
  };

  const detectarLocalizacao = () => {
    if (!('geolocation' in navigator)) {
      setEditandoCep(true);
      pushToast({ title: 'Geolocalização indisponível', detail: 'Digite seu CEP manualmente.', type: 'erro' });
      return;
    }
    setDetectandoLocal(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const res = await apiPost<{ ok: boolean; cep_info: CepInfo }>('/api/v1/localizacao/cep', {
            lat: pos.coords.latitude,
            lon: pos.coords.longitude,
          });
          await simularFreteParaCep(res.cep_info.cep);
        } catch (err) {
          setEditandoCep(true);
          pushToast({
            title: 'Não achei seu CEP pela localização',
            detail: err instanceof Error ? err.message : 'Digite e edite o CEP manualmente.',
            type: 'erro',
          });
        } finally {
          setDetectandoLocal(false);
        }
      },
      () => {
        setDetectandoLocal(false);
        setEditandoCep(true);
        pushToast({
          title: 'Permissão de localização negada',
          detail: 'Você pode digitar e editar seu CEP manualmente.',
          type: 'erro',
        });
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 300000 }
    );
  };

  const iniciarNovaBusca = async (termo: string, forcar = false) => {
    if (!termo.trim()) {
      setShakeSearch(true);
      setTimeout(() => setShakeSearch(false), 400);
      return;
    }
    const res = await apiPost<{ ok: boolean; job_id: string }>('/api/v1/buscar', {
      produto: termo.trim(),
      solicitante,
      forcar_busca: forcar,
    });
    navigate(`/aguardando/${res.job_id}`);
  };

  const addCarrinho = async (item: ProdutoItem, key: string) => {
    const cartKey = `${item.nome.slice(0, 255)}|${item.site}`;
    const prevQtd = cartQtds[cartKey] || 0;
    // UI otimista (Limite de Doherty < 400ms)
    setCartQtds((prev) => ({ ...prev, [cartKey]: prevQtd + 1 }));
    setAddedKey(key);
    setTimeout(() => setAddedKey((cur) => (cur === key ? null : cur)), 1300);

    try {
      const res = await apiPost<{ ok: boolean; quantidade: number; count: number }>(
        '/api/v1/carrinho/adicionar',
        {
          produto_busca: produto,
          nome: item.nome,
          preco: item.preco,
          site: item.site,
          link: item.link || '',
          imagem: item.imagem || '',
        }
      );
      setCartQtds((prev) => ({ ...prev, [cartKey]: res.quantidade }));
      await onRefreshSession();
      pushToast({
        title: 'Adicionado ao orçamento',
        detail: item.nome,
        type: 'sucesso',
        linkTo: '/orcamento/carrinho',
        linkLabel: 'Ver carrinho',
      });
    } catch {
      setCartQtds((prev) => ({ ...prev, [cartKey]: prevQtd }));
      setAddedKey((cur) => (cur === key ? null : cur));
      pushToast({ title: 'Não foi possível adicionar', type: 'erro' });
    }
  };

  const criarMonitoramento = async (e: React.FormEvent<HTMLFormElement>, item: ProdutoItem) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    try {
      const res = await apiPost<{ ok: boolean; msg: string }>('/api/v1/monitoramentos', {
        termo_busca: produto,
        nome_modelo: item.nome,
        fornecedor: item.site,
        link: item.link || '',
        preco_referencia: item.preco,
        gatilho_percentual: String(fd.get('gatilho_percentual') || ''),
        gatilho_valor: String(fd.get('gatilho_valor') || ''),
      });
      setMonitorOpenKey(null);
      pushToast({ title: res.msg || 'Monitoramento criado', detail: item.nome, type: 'sucesso' });
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Erro ao criar alerta',
        type: 'erro',
      });
    }
  };

  if (loading) {
    return (
      <PageMotion>
        <ResultsSkeleton />
      </PageMotion>
    );
  }

  return (
    <PageMotion>
      {/* Barra de ação rápida de busca e exportação */}
      <motion.div
        initial={{ opacity: 0, y: -10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, ease: OT_EASE }}
        className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3.5 shadow-[var(--shadow-sm)]"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void iniciarNovaBusca(novaBusca);
          }}
          className={`relative flex min-w-[240px] flex-1 items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-3.5 py-2 focus-within:border-[var(--royal)] focus-within:ring-2 focus-within:ring-emerald-500/20 ${
            shakeSearch ? 'animate-[ot-shake_0.35s]' : ''
          }`}
        >
          <Search className="h-4 w-4 shrink-0 text-[var(--muted)]" />
          <input
            type="text"
            value={novaBusca}
            onChange={(e) => setNovaBusca(e.target.value)}
            aria-label="Nova busca"
            className="min-w-0 flex-1 bg-transparent text-sm font-medium text-[var(--text)] outline-none"
          />
          {novaBusca && (
            <button
              type="button"
              onClick={() => setNovaBusca('')}
              aria-label="Limpar"
              className="grid h-6 w-6 place-items-center rounded-full bg-[var(--surface3)] text-[var(--muted)] hover:text-[var(--royal)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </form>

        <div className="flex flex-wrap items-center gap-2">
          <motion.button
            whileHover={{ y: -1 }}
            whileTap={{ scale: 0.96 }}
            type="button"
            onClick={() => void iniciarNovaBusca(produto, true)}
            className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-xl border border-emerald-500/25 bg-[var(--teal-lt)] px-3.5 text-xs font-bold text-[var(--teal)] transition hover:bg-[var(--teal)] hover:text-white"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Atualizar Preços
          </motion.button>

          <select
            value={pdfLimite}
            onChange={(e) => setPdfLimite(e.target.value)}
            aria-label="Ofertas no PDF"
            className="h-10 cursor-pointer rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-3 text-xs font-semibold text-[var(--text)] outline-none"
          >
            <option value="6">PDF: Top 6 (1 folha)</option>
            <option value="8">PDF: Top 8</option>
            <option value="10">PDF: Top 10</option>
          </select>

          <motion.button
            whileHover={{ y: -1 }}
            whileTap={{ scale: 0.96 }}
            type="button"
            onClick={() =>
              submitFormDownload('/gerar_excel', {
                produto,
                solicitante,
                limite: pdfLimite === '6' ? '30' : pdfLimite,
                lojas_ativas: [...lojasAtivas],
                selecionados: [...selecionadosPdf],
              })
            }
            className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-[var(--teal-lt)] px-3.5 text-xs font-bold text-[var(--teal)] transition hover:bg-[var(--teal)] hover:text-white"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Exportar Excel
          </motion.button>

          <motion.button
            whileHover={{ y: -1 }}
            whileTap={{ scale: 0.96 }}
            type="button"
            onClick={() =>
              submitFormDownload('/gerar_pdf', {
                produto,
                solicitante,
                limite: pdfLimite,
                lojas_ativas: [...lojasAtivas],
                selecionados: [...selecionadosPdf],
              })
            }
            className="ot-brand-btn inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-xl px-4 text-xs font-bold text-white transition"
          >
            <FileDown className="h-3.5 w-3.5" />
            {selecionadosPdf.size > 0 ? `Exportar PDF (${selecionadosPdf.size})` : 'Exportar PDF'}
          </motion.button>
        </div>
      </motion.div>

      {bloqueadas.length > 0 && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-[var(--amber-lt)] px-4 py-3 text-xs font-medium text-[var(--text2)]">
          <span>
            Bloqueio temporário detectado em:{' '}
            <strong>{bloqueadas.map((b) => NOMES_LOJAS[b] || b).join(', ')}</strong>. As demais lojas continuam disponíveis.
          </span>
          <div className="flex gap-3 font-bold text-[var(--amber)]">
            {bloqueadas.includes('amazon') && (
              <a
                href={`https://www.amazon.com.br/s?k=${encodeURIComponent(produto)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="underline"
              >
                Abrir na Amazon
              </a>
            )}
            {bloqueadas.includes('mercadolivre') && (
              <a
                href={`https://lista.mercadolivre.com.br/${encodeURIComponent(produto)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="underline"
              >
                Abrir no Mercado Livre
              </a>
            )}
          </div>
        </div>
      )}

      {produtos.length > 0 && melhor && maiorPreco ? (
        <>
          <div className="mb-5 flex flex-col gap-4">
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.36, ease: OT_EASE }}
              className="ot-card flex flex-wrap items-center justify-between gap-3 px-5 py-4"
            >
              <div className="flex min-w-0 items-center gap-3.5">
                <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[var(--ice)] text-[var(--royal)]">
                  <ShoppingBag className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <small className="block text-[10.5px] font-bold uppercase tracking-wider text-[var(--muted)]">
                    Resultados para
                  </small>
                  <h1 className="truncate text-lg font-extrabold tracking-tight text-[var(--royal)] sm:text-xl">
                    "{produto}"
                  </h1>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2.5 text-xs text-[var(--muted)]">
                <span>
                  {solicitante ? `Solicitante: ${solicitante} · ` : ''}
                  <strong className="font-mono-num text-[var(--text)]">{validos.length}</strong> oferta(s) em{' '}
                  <strong className="font-mono-num text-[var(--text)]">{lojasComPrecoCount}</strong> loja(s)
                </span>
                {doCache && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/25 bg-[var(--amber-lt)] px-2.5 py-0.5 text-[10.5px] font-bold text-[var(--amber)]">
                    <Zap className="h-3 w-3" /> Resultado em cache
                  </span>
                )}
              </div>
            </motion.div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard icon={<Package className="h-4 w-4" />} label="Produtos" value={produtos.length} delay={0.04} />
              <StatCard
                icon={<Tag className="h-4 w-4" />}
                label="Menor Preço"
                value={melhor.preco}
                currency
                tone="teal"
                delta={media > melhor.preco ? `↓ ${brl(media - melhor.preco)} abaixo da média` : undefined}
                delay={0.09}
              />
              <StatCard
                icon={<TrendingUp className="h-4 w-4" />}
                label="Maior Preço"
                value={maiorPreco.preco}
                currency
                tone="purple"
                delay={0.14}
              />
              <StatCard
                icon={<Store className="h-4 w-4" />}
                label="Lojas"
                value={lojasComPrecoCount}
                tone="amber"
                delay={0.19}
              />
            </div>
          </div>

          {/* Controles */}
          <div className="ot-card mb-6 flex flex-col gap-3 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="flex items-center gap-2.5 text-xs font-bold text-[var(--muted)]">
                Ordenar por:
                <select
                  value={ordenar}
                  onChange={(e) => setOrdenar(e.target.value)}
                  className="cursor-pointer rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-3 py-2 text-xs font-semibold text-[var(--text)] outline-none"
                >
                  <option value="padrao">Menor preço primeiro (padrão)</option>
                  <option value="preco_asc">Menor preço</option>
                  <option value="preco_desc">Maior preço</option>
                  {comparacaoFrete && <option value="total_frete">Menor total (produto + frete)</option>}
                  {comparacaoFrete && <option value="prazo">Entrega mais rápida</option>}
                  <option value="nome">Nome (A-Z)</option>
                </select>
              </label>

              {/* Barra de Localização / CEP editável para Frete */}
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-3 py-1.5 text-xs">
                <MapPin className="h-3.5 w-3.5 text-[var(--royal)]" />
                {cepInfo && !editandoCep ? (
                  <>
                    <span className="font-semibold text-[var(--text)]">
                      CEP <strong className="font-mono-num">{cepInfo.cep_formatado}</strong>
                      {cepInfo.cidade ? ` · ${cepInfo.cidade}/${cepInfo.uf}` : ` · ${cepInfo.uf}`}
                    </span>
                    <button
                      type="button"
                      onClick={() => setEditandoCep(true)}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-[11px] font-bold text-[var(--royal)] hover:border-[var(--royal)]"
                    >
                      <Pencil className="h-3 w-3" /> Editar CEP
                    </button>
                  </>
                ) : (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void simularFreteParaCep(cepInput);
                    }}
                    className="flex items-center gap-1.5"
                  >
                    <input
                      type="text"
                      value={cepInput}
                      onChange={(e) => setCepInput(e.target.value)}
                      placeholder="CEP (ex: 01310-100)"
                      maxLength={9}
                      className="font-mono-num w-32 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs text-[var(--text)] outline-none focus:border-[var(--royal)]"
                    />
                    <button
                      type="submit"
                      disabled={calculandoFrete}
                      className="cursor-pointer rounded-lg bg-[var(--royal)] px-2.5 py-1 text-[11px] font-bold text-white disabled:opacity-60"
                    >
                      {calculandoFrete ? 'Calculando…' : 'Calcular frete'}
                    </button>
                  </form>
                )}
                <button
                  type="button"
                  onClick={detectarLocalizacao}
                  disabled={detectandoLocal || calculandoFrete}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-emerald-500/30 bg-[var(--teal-lt)] px-2.5 py-1 text-[11px] font-bold text-[var(--teal)] hover:bg-[var(--teal)] hover:text-white disabled:opacity-60"
                >
                  <LocateFixed className="h-3 w-3" />
                  {detectandoLocal ? 'Detectando…' : 'Detectar minha localização'}
                </button>
              </div>
            </div>

            <div className="flex flex-nowrap gap-2 overflow-x-auto pb-1 snap-x snap-mandatory sm:flex-wrap sm:overflow-visible sm:pb-0">
              {lojasUnicas.map((loja) => {
                const on = lojasAtivas.has(loja);
                return (
                  <motion.button
                    key={loja}
                    type="button"
                    whileTap={{ scale: 0.94 }}
                    onClick={() =>
                      setLojasAtivas((prev) => {
                        const next = new Set(prev);
                        if (next.has(loja)) next.delete(loja);
                        else next.add(loja);
                        return next;
                      })
                    }
                    className={`inline-flex shrink-0 snap-start cursor-pointer items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${
                      on
                        ? 'border-emerald-500/30 bg-[var(--ice)] text-[var(--royal)]'
                        : 'border-[var(--border)] bg-[var(--surface2)] text-[var(--muted)] opacity-60'
                    }`}
                  >
                    <Check className={`h-3 w-3 ${on ? 'opacity-100' : 'opacity-0'}`} />
                    {loja}
                  </motion.button>
                );
              })}
            </div>
          </div>

          {/* Melhor oferta (Regra do pico e do fim + Efeito Von Restorff) */}
          <motion.section
            initial={{ opacity: 0, y: 18, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.48, delay: 0.08, ease: OT_EASE }}
            className="mb-7 rounded-3xl border border-amber-500/35 bg-gradient-to-br from-[var(--teal-lt)] via-[var(--surface)] to-[var(--gold-lt)]/45 p-5 shadow-[var(--shadow)]"
          >
            <div className="mb-3 inline-flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-[var(--gold)]">
              <Award className="h-4 w-4" /> Melhor Oferta
            </div>
            <div className="grid grid-cols-1 items-center gap-5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 lg:grid-cols-[1.5fr_auto_1.2fr_auto]">
              <div className="flex items-center gap-3.5">
                <div className="grid h-20 w-28 shrink-0 place-items-center overflow-hidden rounded-xl border border-[var(--border)] bg-white p-1.5">
                  {melhor.imagem ? (
                    <img src={melhor.imagem} alt={melhor.nome} className="max-h-full max-w-full object-contain" />
                  ) : (
                    <ImageIcon className="h-6 w-6 text-[var(--muted2)]" />
                  )}
                </div>
                <div className="min-w-0">
                  <p className="line-clamp-2 text-sm font-bold text-[var(--text)]">{melhor.nome}</p>
                  <span className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-[var(--muted)]">
                    <Store className="h-3.5 w-3.5" /> {melhor.site}
                  </span>
                </div>
              </div>

              <div className="flex flex-col items-start">
                <strong className="font-mono-num text-2xl font-bold tracking-tight text-[var(--teal)]">
                  <AnimatedNumber value={melhor.preco} currency />
                </strong>
                {media > melhor.preco && (
                  <div className="mt-0.5 flex items-center gap-2">
                    <span className="rounded-full bg-[var(--gold)] px-2.5 py-0.5 text-[11px] font-extrabold text-white shadow-sm">
                      −{Math.round(((media - melhor.preco) / media) * 100)}%
                    </span>
                    <small className="text-[11px] text-[var(--muted)]">média {brl(media)}</small>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-1.5">
                {(melhor.specs || []).slice(0, 4).map((sp, i) => {
                  const [rot, val] = sp.split(': ');
                  return (
                    <span
                      key={i}
                      title={rot}
                      className="rounded-full border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1 text-[10.5px] font-semibold text-[var(--text2)]"
                    >
                      {val || sp}
                    </span>
                  );
                })}
              </div>

              {melhor.link && (
                <motion.a
                  whileHover={{ y: -2 }}
                  whileTap={{ scale: 0.96 }}
                  href={melhor.link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-[var(--teal)] px-6 text-xs font-bold text-white shadow-lg shadow-emerald-600/25 transition hover:brightness-110"
                >
                  Ver oferta <ArrowRight className="h-4 w-4" />
                </motion.a>
              )}
            </div>
          </motion.section>

          {comparacaoFrete && (
            <motion.section
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              className="ot-card mb-7 border-emerald-500/25 p-5"
            >
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-[var(--royal)]">
                  <Truck className="h-4 w-4" /> Comparativo Preço vs Prazo de Entrega
                </div>
                {cepInfo && (
                  <span className="text-[11px] font-semibold text-[var(--muted)]">
                    CEP {cepInfo.cep_formatado} ({cepInfo.cidade ? `${cepInfo.cidade}/${cepInfo.uf}` : cepInfo.uf})
                  </span>
                )}
              </div>
              <p className="mb-4 text-xs font-medium text-[var(--text2)]">{comparacaoFrete.resumo}</p>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div className="rounded-xl border border-emerald-500/30 bg-[var(--teal-lt)]/40 p-3.5">
                  <div className="mb-1 flex items-center justify-between text-[11px] font-bold text-[var(--teal)]">
                    <span>MAIS BARATA (COM FRETE)</span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3" /> {comparacaoFrete.mais_barato.prazo_texto}
                    </span>
                  </div>
                  <p className="line-clamp-1 text-xs font-bold text-[var(--text)]">
                    {comparacaoFrete.mais_barato.site} · {comparacaoFrete.mais_barato.nome}
                  </p>
                  <div className="mt-1 flex items-baseline gap-2">
                    <span className="font-mono-num text-base font-extrabold text-[var(--teal)]">
                      {brl(comparacaoFrete.mais_barato.total)}
                    </span>
                    <span className="text-[11px] text-[var(--muted)]">
                      (frete {comparacaoFrete.mais_barato.frete_texto})
                    </span>
                  </div>
                </div>
                <div className="rounded-xl border border-sky-500/30 bg-[var(--ice)]/60 p-3.5">
                  <div className="mb-1 flex items-center justify-between text-[11px] font-bold text-[var(--royal)]">
                    <span>CHEGA MAIS RÁPIDO</span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3" /> {comparacaoFrete.mais_rapido.prazo_texto}
                    </span>
                  </div>
                  <p className="line-clamp-1 text-xs font-bold text-[var(--text)]">
                    {comparacaoFrete.mais_rapido.site} · {comparacaoFrete.mais_rapido.nome}
                  </p>
                  <div className="mt-1 flex items-baseline gap-2">
                    <span className="font-mono-num text-base font-extrabold text-[var(--royal)]">
                      {brl(comparacaoFrete.mais_rapido.total)}
                    </span>
                    <span className="text-[11px] text-[var(--muted)]">
                      (frete {comparacaoFrete.mais_rapido.frete_texto})
                    </span>
                  </div>
                </div>
              </div>
            </motion.section>
          )}

          {/* Cabeçalho da grade */}
          <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
            <h2 className="text-base font-extrabold">
              Todos os resultados <span className="font-semibold text-[var(--muted)]">({produtosVisiveis.length})</span>
            </h2>
            <div className="flex items-center gap-2">
              <LayoutGroup id="view-toggle">
                <div className="inline-flex rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1">
                  {[
                    { id: 'grade', label: 'Grade', active: !modoLista },
                    { id: 'lista', label: 'Lista', active: modoLista },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setModoLista(opt.id === 'lista')}
                      className={`relative z-10 cursor-pointer rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                        opt.active ? 'text-[var(--royal)]' : 'text-[var(--muted)]'
                      }`}
                    >
                      {opt.active && (
                        <motion.span
                          layoutId="resultados-vt"
                          transition={OT_SPRING}
                          className="absolute inset-0 -z-10 rounded-lg bg-[var(--ice)]"
                        />
                      )}
                      {opt.label}
                    </button>
                  ))}
                </div>
              </LayoutGroup>

              <motion.button
                whileHover={{ scale: 1.06 }}
                whileTap={{ scale: 0.94 }}
                transition={OT_SPRING}
                type="button"
                onClick={() => setGuiaCompararAberto(true)}
                title="Como funciona a comparação"
                aria-label="Como funciona a comparação"
                className="grid h-10 w-10 cursor-pointer place-items-center rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--muted2)] shadow-[var(--shadow-sm)] transition hover:border-[var(--royal)] hover:bg-[var(--ice)] hover:text-[var(--royal)]"
              >
                <HelpCircle className="h-[18px] w-[18px]" />
              </motion.button>
            </div>
          </div>

          {/* Grid / Lista de produtos */}
          <div
            ref={monitorRef}
            className={`grid gap-5 ${modoLista ? 'grid-cols-1' : 'grid-cols-1 md:grid-cols-2 xl:grid-cols-3 items-start'}`}
          >
            {produtosVisiveis.map((item, idx) => {
              const cardKey = `${item.site}|${item.nome}|${item.preco}|${idx}`;
              const isExpanded = expandedKey === cardKey;
              const isBarato = item.tipo.includes('Mais Barato');
              const isPremium = item.tipo.includes('Premium');
              const cartQty = cartQtds[`${item.nome.slice(0, 255)}|${item.site}`] || 0;
              const pdfKey = `${item.site}|${item.nome}|${item.preco}`;
              const inPdf = selecionadosPdf.has(pdfKey);

              return (
                <motion.article
                  key={cardKey}
                  layout
                  initial={{ opacity: 0, y: 18 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.4, delay: Math.min(idx * 0.035, 0.28), ease: OT_EASE }}
                  whileHover={!isExpanded ? { y: -4 } : undefined}
                  onClick={() => setExpandedKey((cur) => (cur === cardKey ? null : cardKey))}
                  className={`relative cursor-pointer rounded-2xl border bg-[var(--surface)] shadow-[var(--shadow-sm)] transition-shadow hover:shadow-[var(--shadow-lg)] ${
                    inPdf
                      ? 'border-[var(--royal)] ring-2 ring-emerald-500/20'
                      : 'border-[var(--border)] hover:border-[var(--border2)]'
                  } ${addedKey === cardKey ? 'ot-changed' : ''} ${monitorOpenKey === cardKey ? 'z-30 overflow-visible' : 'overflow-hidden'} ${
                    modoLista ? 'grid grid-cols-1 sm:grid-cols-[210px_1fr]' : ''
                  }`}
                >
                  {(isBarato || isPremium) && (
                    <span
                      className={`absolute inset-x-0 top-0 z-10 h-[3px] ${
                        isBarato
                          ? 'bg-gradient-to-r from-[var(--teal)] to-emerald-400'
                          : 'bg-gradient-to-r from-[var(--purple)] to-violet-400'
                      }`}
                    />
                  )}

                  <div
                    className={`relative flex items-center justify-center overflow-hidden bg-white p-4 ${
                      modoLista ? 'h-full min-h-[170px] border-b sm:border-r sm:border-b-0 border-[var(--border)]' : 'h-52 border-b border-[var(--border)]'
                    }`}
                  >
                    <span
                      className={`absolute top-3 left-3 z-10 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10.5px] font-bold shadow-sm ${
                        isBarato
                          ? 'border-emerald-500/25 bg-[var(--teal-lt)] text-[var(--teal)]'
                          : isPremium
                          ? 'border-purple-500/25 bg-[var(--purple-lt)] text-[var(--purple)]'
                          : 'border-amber-500/25 bg-[var(--amber-lt)] text-[var(--amber)]'
                      }`}
                    >
                      {isBarato ? (
                        <DollarSign className="h-3 w-3" />
                      ) : isPremium ? (
                        <Star className="h-3 w-3" />
                      ) : (
                        <ShieldCheck className="h-3 w-3" />
                      )}
                      {item.tipo}
                    </span>

                    {cartQty > 0 && (
                      <motion.span
                        key={cartQty}
                        initial={{ scale: 0.4 }}
                        animate={{ scale: 1 }}
                        transition={OT_SPRING}
                        className="font-mono-num absolute top-3 right-3 z-10 grid h-6 min-w-6 place-items-center rounded-full bg-[var(--royal)] px-1.5 text-[11px] font-bold text-white shadow"
                      >
                        {cartQty}
                      </motion.span>
                    )}

                    <label
                      onClick={(e) => e.stopPropagation()}
                      className="absolute right-3 bottom-2.5 z-10 inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-slate-900/75 px-2.5 py-1 text-[10.5px] font-bold text-white backdrop-blur-sm"
                    >
                      <input
                        type="checkbox"
                        checked={inPdf}
                        onChange={() =>
                          setSelecionadosPdf((prev) => {
                            const next = new Set(prev);
                            if (next.has(pdfKey)) next.delete(pdfKey);
                            else next.add(pdfKey);
                            return next;
                          })
                        }
                        className="accent-emerald-600"
                      />
                      PDF
                    </label>

                    {item.imagem ? (
                      <img
                        src={item.imagem}
                        alt={item.nome}
                        loading="lazy"
                        className="max-h-full max-w-full object-contain transition-transform duration-500 hover:scale-105"
                      />
                    ) : (
                      <ImageIcon className="h-9 w-9 text-[var(--muted2)] opacity-50" />
                    )}
                  </div>

                  <div className="flex flex-col gap-2.5 p-4">
                    <p className={`text-sm font-bold leading-snug text-[var(--text)] ${isExpanded ? '' : 'line-clamp-2'}`}>
                      {item.nome}
                    </p>

                    {item.specs && item.specs.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {item.specs.slice(0, 4).map((sp, i) => {
                          const [rot, val] = sp.split(': ');
                          return (
                            <span
                              key={i}
                              title={rot}
                              className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-0.5 text-[10.5px] font-semibold text-[var(--text2)]"
                            >
                              <span className="h-1.5 w-1.5 rounded-full bg-[var(--teal)]" />
                              {val || sp}
                            </span>
                          );
                        })}
                      </div>
                    )}

                    <div className="flex items-center justify-between text-xs text-[var(--muted)]">
                      <span className="inline-flex items-center gap-1.5 font-semibold">
                        <Store className="h-3.5 w-3.5" /> {item.site}
                      </span>
                      {item.specs && item.specs.length > 0 && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--royal)]">
                          Detalhes
                          <motion.span animate={{ rotate: isExpanded ? 180 : 0 }} transition={{ duration: 0.25 }}>
                            <ChevronDown className="h-3.5 w-3.5" />
                          </motion.span>
                        </span>
                      )}
                    </div>

                    <AnimatePresence initial={false}>
                      {isExpanded && item.specs && item.specs.length > 0 && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: 'auto', opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.3, ease: OT_EASE }}
                          className="overflow-hidden border-t border-dashed border-[var(--border)] pt-2"
                        >
                          {item.specs.map((sp, i) => {
                            const [rot, val] = sp.split(': ');
                            return (
                              <motion.div
                                key={i}
                                initial={{ opacity: 0, y: 4, filter: 'blur(3px)' }}
                                animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                                transition={{ duration: 0.25, delay: i * 0.035 }}
                                className="flex items-baseline justify-between gap-2 border-b border-dashed border-[var(--border)] py-1 text-[11px] last:border-b-0"
                              >
                                <span className="font-semibold text-[var(--muted)]">{rot}</span>
                                <span className="font-mono-num truncate font-bold text-[var(--text2)]">{val}</span>
                              </motion.div>
                            );
                          })}
                        </motion.div>
                      )}
                    </AnimatePresence>

                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="mt-auto flex flex-col gap-3 border-t border-[var(--border)] pt-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span
                            className={`font-mono-num block text-2xl font-bold tracking-tight ${
                              isBarato
                                ? 'text-[var(--teal)]'
                                : isPremium
                                ? 'text-[var(--purple)]'
                                : 'text-[var(--text)]'
                            }`}
                          >
                            {item.preco_texto}
                          </span>
                          {item.prazo_texto && (
                            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-[var(--muted2)]">
                              <span className="inline-flex items-center gap-1 rounded-md bg-[var(--surface2)] px-1.5 py-0.5">
                                <Truck className="h-3 w-3 text-[var(--royal)]" />
                                {item.frete_texto === 'Grátis' ? 'Frete grátis' : `Frete ${item.frete_texto}`}
                              </span>
                              <span className="inline-flex items-center gap-1 rounded-md bg-[var(--surface2)] px-1.5 py-0.5">
                                <Clock className="h-3 w-3 text-[var(--teal)]" />
                                {item.prazo_texto}
                              </span>
                              {item.total_com_frete_texto && (
                                <span className="font-mono-num font-bold text-[var(--text)]">
                                  Total: {item.total_com_frete_texto}
                                </span>
                              )}
                              {item.frete_origem === 'estimado' && (
                                <span className="text-[10px] text-[var(--muted)]">(est.)</span>
                              )}
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setCompararItens((prev) => {
                              const exists = prev.some((x) => x.link === item.link && x.nome === item.nome && x.site === item.site);
                              if (exists) {
                                return prev.filter((x) => !(x.link === item.link && x.nome === item.nome && x.site === item.site));
                              }
                              if (prev.length >= 3) {
                                pushToast({ title: 'Comparador limitado a 3 ofertas', type: 'erro' });
                                return prev;
                              }
                              return [...prev, item];
                            })
                          }
                          className={`inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2 py-1 text-[10.5px] font-bold transition ${
                            compararItens.some((x) => x.link === item.link && x.nome === item.nome && x.site === item.site)
                              ? 'border-[var(--royal)] bg-[var(--ice)] text-[var(--royal)]'
                              : 'border-[var(--border)] bg-[var(--surface2)] text-[var(--muted2)] hover:border-[var(--royal)] hover:text-[var(--royal)]'
                          }`}
                        >
                          <GitCompareArrows className="h-3 w-3" /> Comparar
                        </button>
                      </div>

                      <div className="relative flex flex-wrap items-center gap-2">
                        <motion.button
                          whileTap={{ scaleX: 1.04, scaleY: 0.94 }}
                          type="button"
                          onClick={() => void addCarrinho(item, cardKey)}
                          className={`inline-flex h-9 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition ${
                            addedKey === cardKey
                              ? 'border-[var(--teal)] bg-[var(--teal)] text-white'
                              : 'border-[var(--border2)] bg-[var(--surface)] text-[var(--text2)] hover:border-[var(--royal)] hover:text-[var(--royal)]'
                          }`}
                        >
                          <AnimatePresence mode="popLayout" initial={false}>
                            {addedKey === cardKey ? (
                              <motion.span
                                key="added"
                                initial={{ opacity: 0, scale: 0.75 }}
                                animate={{ opacity: 1, scale: 1 }}
                                exit={{ opacity: 0, scale: 0.75 }}
                                transition={OT_SPRING}
                                className="inline-flex items-center gap-1.5"
                              >
                                <Check className="h-3.5 w-3.5" /> Adicionado
                              </motion.span>
                            ) : (
                              <motion.span
                                key="idle"
                                initial={{ opacity: 0, scale: 0.85 }}
                                animate={{ opacity: 1, scale: 1 }}
                                exit={{ opacity: 0, scale: 0.85 }}
                                transition={OT_SPRING}
                                className="inline-flex items-center gap-1.5"
                              >
                                <ShoppingCart className="h-3.5 w-3.5" /> Carrinho
                              </motion.span>
                            )}
                          </AnimatePresence>
                        </motion.button>

                        <div className="relative flex-1">
                          <motion.button
                            whileTap={{ scale: 0.95 }}
                            type="button"
                            onClick={() => setMonitorOpenKey((cur) => (cur === cardKey ? null : cardKey))}
                            className="inline-flex h-9 w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-[var(--border2)] bg-[var(--surface)] px-3 text-xs font-semibold text-[var(--text2)] transition hover:border-[var(--royal)] hover:text-[var(--royal)]"
                          >
                            <Bell className="h-3.5 w-3.5" /> Monitorar
                          </motion.button>

                          <AnimatePresence>
                            {monitorOpenKey === cardKey && (
                              <motion.form
                                initial={{ opacity: 0, scale: 0.92, y: -4 }}
                                animate={{ opacity: 1, scale: 1, y: 0 }}
                                exit={{ opacity: 0, scale: 0.94, y: -4 }}
                                transition={OT_SPRING}
                                onSubmit={(e) => void criarMonitoramento(e, item)}
                                className="absolute right-0 top-[calc(100%+6px)] z-40 w-64 origin-top-right rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3.5 shadow-[var(--shadow-lg)]"
                              >
                                <label className="mb-1 block text-[11px] font-bold text-[var(--muted)]">
                                  Queda mínima em %
                                </label>
                                <input
                                  name="gatilho_percentual"
                                  type="number"
                                  min="0.01"
                                  max="100"
                                  step="0.01"
                                  defaultValue="10"
                                  onInput={(e) => {
                                    const form = e.currentTarget.form;
                                    if (form) (form.elements.namedItem('gatilho_valor') as HTMLInputElement).value = '';
                                  }}
                                  className="ot-input h-9! py-1! text-xs!"
                                />
                                <label className="mt-2 mb-1 block text-[11px] font-bold text-[var(--muted)]">
                                  ou queda mínima em R$
                                </label>
                                <input
                                  name="gatilho_valor"
                                  type="number"
                                  min="0.01"
                                  step="0.01"
                                  placeholder="Vazio para usar %"
                                  onInput={(e) => {
                                    const form = e.currentTarget.form;
                                    if (form) (form.elements.namedItem('gatilho_percentual') as HTMLInputElement).value = '';
                                  }}
                                  className="ot-input h-9! py-1! text-xs!"
                                />
                                <button
                                  type="submit"
                                  className="mt-2.5 h-9 w-full cursor-pointer rounded-xl bg-[var(--royal)] text-xs font-bold text-white hover:bg-[var(--royal-lt)]"
                                >
                                  Salvar alerta
                                </button>
                              </motion.form>
                            )}
                          </AnimatePresence>
                        </div>

                        {item.link && (
                          <motion.a
                            whileHover={{ y: -1 }}
                            whileTap={{ scale: 0.96 }}
                            href={item.link}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="ot-brand-btn inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-bold text-white"
                          >
                            Ver produto <ArrowRight className="h-3.5 w-3.5" />
                          </motion.a>
                        )}
                      </div>
                    </div>
                  </div>
                </motion.article>
              );
            })}
          </div>
        </>
      ) : (
        <div className="ot-card border-dashed py-16 text-center">
          <div className="mx-auto mb-4 grid h-16 w-16 place-items-center rounded-2xl border border-[var(--border)] bg-[var(--surface2)] text-[var(--muted)]">
            <Search className="h-7 w-7" />
          </div>
          <h3 className="text-lg font-extrabold text-[var(--text)]">Nenhum produto encontrado</h3>
          <p className="mt-1 text-sm text-[var(--muted)]">Tente buscar novamente com termos diferentes.</p>
        </div>
      )}

      <AnimatePresence>
        {compararItens.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 24 }}
            transition={OT_SPRING}
            className="fixed bottom-20 left-1/2 z-40 flex w-max max-w-[calc(100vw-24px)] -translate-x-1/2 items-center justify-center gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 shadow-[var(--shadow-lg)] lg:bottom-5"
          >
            <span className="text-xs font-bold text-[var(--text)]">
              <strong className="font-mono-num text-[var(--royal)]">{compararItens.length}</strong>/3 selecionada(s)
            </span>
            <button
              type="button"
              disabled={compararItens.length < 2}
              onClick={() => setCompararAberto(true)}
              className="cursor-pointer rounded-xl bg-[var(--royal)] px-3.5 py-1.5 text-xs font-bold text-white disabled:opacity-50"
            >
              Comparar lado a lado
            </button>
            <button
              type="button"
              onClick={() => setCompararItens([])}
              aria-label="Limpar seleção"
              className="grid h-7 w-7 cursor-pointer place-items-center rounded-lg bg-[var(--surface2)] text-[var(--muted)] hover:text-[var(--danger)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <Modal open={guiaCompararAberto} onClose={() => setGuiaCompararAberto(false)} title="Como funciona o Comparador">
        <div className="flex flex-col items-center gap-4 text-center">
          <div className="grid h-12 w-12 place-items-center rounded-2xl bg-[var(--ice)] text-[var(--royal)]">
            <GitCompareArrows className="h-6 w-6" />
          </div>
          <p className="max-w-md text-xs leading-relaxed text-[var(--muted2)]">
            Compare até <strong>3 ofertas lado a lado</strong> para decidir qual entrega o melhor custo-benefício antes de colocar no carrinho.
          </p>
          <div className="grid w-full grid-cols-1 gap-3 text-left sm:grid-cols-3">
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface2)] p-3.5">
              <div className="mb-1.5 inline-flex h-6 w-6 items-center justify-center rounded-full bg-[var(--royal)] font-mono-num text-xs font-extrabold text-white">
                1
              </div>
              <h3 className="text-xs font-extrabold text-[var(--text)]">Marque nos cards</h3>
              <p className="mt-1 text-[11px] leading-relaxed text-[var(--muted2)]">
                Clique em <strong>Comparar</strong> em 2 ou 3 produtos dos resultados.
              </p>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface2)] p-3.5">
              <div className="mb-1.5 inline-flex h-6 w-6 items-center justify-center rounded-full bg-[var(--royal)] font-mono-num text-xs font-extrabold text-white">
                2
              </div>
              <h3 className="text-xs font-extrabold text-[var(--text)]">Barra inferior</h3>
              <p className="mt-1 text-[11px] leading-relaxed text-[var(--muted2)]">
                A barra centralizada aparece embaixo mostrando quantas ofertas estão marcadas.
              </p>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface2)] p-3.5">
              <div className="mb-1.5 inline-flex h-6 w-6 items-center justify-center rounded-full bg-[var(--gold)] font-mono-num text-xs font-extrabold text-white">
                3
              </div>
              <h3 className="text-xs font-extrabold text-[var(--text)]">Lado a lado</h3>
              <p className="mt-1 text-[11px] leading-relaxed text-[var(--muted2)]">
                Veja o <strong>menor preço destacado</strong>, diferença em <strong>+R$</strong>, especificações e link da loja.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setGuiaCompararAberto(false)}
            className="ot-brand-btn mt-1 h-10 cursor-pointer rounded-xl px-6 text-xs font-bold text-white"
          >
            Entendi
          </button>
        </div>
      </Modal>

      <Modal open={compararAberto} onClose={() => setCompararAberto(false)} title="Comparativo lado a lado">
        <div
          className={`grid grid-cols-1 gap-3 ${
            compararItens.length === 2 ? 'sm:grid-cols-2' : 'sm:grid-cols-2 lg:grid-cols-3'
          }`}
        >
          {compararItens.map((it, i) => {
            const minP = Math.min(...compararItens.map((c) => c.preco || Infinity));
            const diff = it.preco - minP;
            return (
              <div
                key={`${it.site}-${i}`}
                className={`flex flex-col gap-2.5 rounded-xl border p-3.5 ${
                  diff === 0 ? 'border-emerald-500/40 bg-[var(--teal-lt)]/40' : 'border-[var(--border)] bg-[var(--surface2)]'
                }`}
              >
                <div className="flex items-center justify-between text-xs font-bold">
                  <span>{it.site}</span>
                  {diff === 0 ? (
                    <span className="rounded-full bg-[var(--teal)] px-2 py-0.5 text-[10px] text-white">Menor</span>
                  ) : (
                    <span className="font-mono-num text-[10.5px] text-[var(--muted2)]">+{brl(diff)}</span>
                  )}
                </div>
                <p className="line-clamp-3 text-xs font-semibold text-[var(--text)]">{it.nome}</p>
                <div className="font-mono-num text-lg font-extrabold text-[var(--royal)]">{it.preco_texto}</div>
                {it.prazo_texto && (
                  <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-[11px] text-[var(--text2)]">
                    <div className="flex items-center justify-between">
                      <span>Frete: <strong>{it.frete_texto}</strong></span>
                      <span>Prazo: <strong>{it.prazo_texto}</strong></span>
                    </div>
                    {it.total_com_frete_texto && (
                      <div className="mt-0.5 font-bold text-[var(--royal)]">
                        Total com frete: {it.total_com_frete_texto}
                      </div>
                    )}
                  </div>
                )}
                <div className="flex flex-wrap gap-1">
                  {(it.specs || []).slice(0, 4).map((sp, j) => (
                    <span key={j} className="rounded-md bg-[var(--surface)] px-2 py-0.5 text-[10px] font-medium text-[var(--muted2)]">
                      {sp}
                    </span>
                  ))}
                </div>
                {it.link && (
                  <a
                    href={it.link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-auto inline-flex items-center justify-center gap-1 rounded-lg bg-[var(--royal)] px-3 py-1.5 text-xs font-bold text-white"
                  >
                    Ver na loja <ArrowRight className="h-3 w-3" />
                  </a>
                )}
              </div>
            );
          })}
        </div>
      </Modal>
    </PageMotion>
  );
}
