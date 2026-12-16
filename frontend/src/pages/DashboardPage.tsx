import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowRight,
  Cpu,
  ExternalLink,
  Flame,
  HardDrive,
  Keyboard,
  Laptop,
  Loader2,
  Monitor,
  Mouse,
  RefreshCw,
  Search,
  ShoppingBag,
  Tag,
  X,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { apiGet, apiPost } from '../lib/api';
import { brl } from '../lib/format';
import { CardGridSkeleton, OT_EASE, OT_SPRING, PageHeader, PageMotion, StoreLogo } from '../components/MotionPrimitives';
import { useToast } from '../components/ToastContext';
import type { SessionInfo } from '../components/AppShell';

type Fonte = {
  id: string;
  nome: string;
  logo: string;
  modo: string;
  oficial: boolean;
  pausada: boolean;
  restante_seg: number;
};

type HistoricoItem = {
  id: number;
  produto: string;
  data: string;
  total: number;
  mais_barato_preco: string;
  mais_barato_site: string;
  economia: string;
};

type PromocaoItem = {
  termo: string;
  nome_produto: string;
  loja: string;
  preco: number;
  preco_medio: number;
  economia: number;
  desconto_pct: number;
  link: string;
  coletado_em: string;
};

const SUGESTOES = [
  { label: 'SSD NVMe 1TB', query: 'SSD NVMe 1TB', icon: HardDrive },
  { label: 'Memória RAM 16GB DDR4', query: 'Memória RAM 16GB DDR4', icon: Cpu },
  { label: 'Monitor 27" IPS', query: 'Monitor 27 IPS', icon: Monitor },
  { label: 'Notebook i7', query: 'Notebook i7 16GB', icon: Laptop },
  { label: 'Teclado Mecânico', query: 'Teclado Mecânico', icon: Keyboard },
  { label: 'Mouse Gamer', query: 'Mouse Gamer', icon: Mouse },
];

export function DashboardPage({ sessionInfo }: { sessionInfo: SessionInfo }) {
  const navigate = useNavigate();
  const { pushToast } = useToast();
  const inputRef = useRef<HTMLInputElement | null>(null);

  const [produto, setProduto] = useState('');
  const [solicitante, setSolicitante] = useState(sessionInfo.operador_nome || sessionInfo.user?.nome || '');
  const [submitting, setSubmitting] = useState(false);
  const [pulseInput, setPulseInput] = useState(false);
  const [fontes, setFontes] = useState<Fonte[]>([]);
  const [historico, setHistorico] = useState<HistoricoItem[]>([]);
  const [promocoes, setPromocoes] = useState<PromocaoItem[]>([]);
  const [loadingDash, setLoadingDash] = useState(true);
  const [atualizandoRadar, setAtualizandoRadar] = useState(false);

  useEffect(() => {
    apiGet<{ fontes: Fonte[]; historico: HistoricoItem[]; promocoes?: PromocaoItem[] }>('/api/v1/dashboard')
      .then((d) => {
        setFontes(d.fontes);
        setHistorico(d.historico);
        setPromocoes(d.promocoes || []);
      })
      .catch(() => {})
      .finally(() => setLoadingDash(false));
  }, []);

  const atualizarRadar = async () => {
    if (atualizandoRadar) return;
    setAtualizandoRadar(true);
    try {
      const res = await apiPost<{ ok: boolean; promocoes: PromocaoItem[] }>('/api/v1/promocoes/atualizar', {});
      setPromocoes(res.promocoes || []);
      pushToast({ title: 'Radar atualizado', detail: 'Melhores ofertas do dia recarregadas.', type: 'sucesso' });
    } catch {
      pushToast({ title: 'Não foi possível atualizar o radar agora', type: 'erro' });
    } finally {
      setAtualizandoRadar(false);
    }
  };

  const preencher = (texto: string) => {
    setProduto(texto);
    setPulseInput(false);
    requestAnimationFrame(() => {
      setPulseInput(true);
      inputRef.current?.focus();
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!produto.trim() || submitting) return;
    setSubmitting(true);
    try {
      const res = await apiPost<{ ok: boolean; job_id: string }>('/api/v1/buscar', {
        produto: produto.trim(),
        solicitante: solicitante.trim(),
      });
      navigate(`/aguardando/${res.job_id}`);
    } catch (err) {
      pushToast({
        title: 'Erro ao iniciar pesquisa',
        detail: err instanceof Error ? err.message : undefined,
        type: 'erro',
      });
      setSubmitting(false);
    }
  };

  return (
    <PageMotion>
      <PageHeader
        icon={<Search className="h-5 w-5" />}
        title="Dashboard de Cotações"
        subtitle={`Pesquise em ${fontes.length || sessionInfo.total_lojas} lojas integradas em uma única consulta.`}
      />

      <motion.section
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.44, ease: OT_EASE }}
        className="ot-card mb-6 border-emerald-600/20 p-6 shadow-[var(--shadow)]"
      >
        <form onSubmit={handleSubmit} className="grid grid-cols-1 items-end gap-4 lg:grid-cols-[2fr_1fr_auto]">
          <div>
            <label htmlFor="produto" className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-[var(--muted2)]">
              Nome do Produto ou Item
            </label>
            <div className="relative">
              <input
                ref={inputRef}
                id="produto"
                type="text"
                value={produto}
                onChange={(e) => setProduto(e.target.value)}
                placeholder="Ex: Notebook Gamer, SSD NVMe 1TB, Teclado Mecânico…"
                required
                className={`ot-input pr-10! transition-shadow ${
                  pulseInput ? 'ot-changed ring-4 ring-amber-500/25 border-[var(--royal)]!' : ''
                }`}
              />
              {produto && (
                <button
                  type="button"
                  onClick={() => {
                    setProduto('');
                    inputRef.current?.focus();
                  }}
                  aria-label="Limpar busca"
                  className="absolute top-1/2 right-2.5 grid h-6 w-6 -translate-y-1/2 cursor-pointer place-items-center rounded-full bg-[var(--surface3)] text-[var(--muted)] transition hover:bg-[var(--ice)] hover:text-[var(--royal)]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          <div>
            <label htmlFor="solicitante" className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-[var(--muted2)]">
              Nome do Solicitante
            </label>
            <input
              id="solicitante"
              type="text"
              value={solicitante}
              onChange={(e) => setSolicitante(e.target.value)}
              placeholder="Ex: Maria Silva"
              className="ot-input"
            />
          </div>

          <motion.button
            whileHover={{ y: -2 }}
            whileTap={{ scaleX: 1.02, scaleY: 0.96 }}
            transition={OT_SPRING}
            disabled={submitting}
            type="submit"
            className="ot-brand-btn group flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl px-6 py-3 text-sm font-bold text-white transition disabled:opacity-75"
          >
            <AnimatePresence mode="popLayout" initial={false}>
              {submitting ? (
                <motion.span
                  key="loading"
                  initial={{ opacity: 0, scale: 0.8 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.8 }}
                  className="inline-flex items-center gap-2"
                >
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Iniciando…</span>
                </motion.span>
              ) : (
                <motion.span
                  key="idle"
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.9 }}
                  className="inline-flex items-center gap-2"
                >
                  <Search className="h-4 w-4" />
                  <span>Buscar Preços</span>
                  <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                </motion.span>
              )}
            </AnimatePresence>
          </motion.button>
        </form>

        <div className="mt-5 flex flex-wrap items-center gap-2.5 border-t border-dashed border-[var(--border)] pt-4">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]">
            <Flame className="h-3.5 w-3.5 text-[var(--amber)]" />
            Sugestões Frequentes:
          </span>
          <div className="flex flex-nowrap gap-2 overflow-x-auto pb-1 snap-x snap-mandatory sm:flex-wrap sm:overflow-visible sm:pb-0">
            {SUGESTOES.map((s, idx) => {
              const Icon = s.icon;
              return (
                <motion.button
                  key={s.query}
                  type="button"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.35, delay: 0.05 * idx, ease: OT_EASE }}
                  whileHover={{ y: -2, scale: 1.02 }}
                  whileTap={{ scale: 0.95 }}
                  onClick={() => preencher(s.query)}
                  className="group inline-flex min-h-9 shrink-0 snap-start cursor-pointer items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface2)] px-3.5 py-1.5 text-xs font-semibold text-[var(--text2)] transition-colors hover:border-[var(--royal)] hover:bg-[var(--ice)] hover:text-[var(--royal)]"
                >
                  <Icon className="h-3.5 w-3.5 transition-transform group-hover:-rotate-6 group-hover:scale-110" />
                  {s.label}
                </motion.button>
              );
            })}
          </div>
        </div>
      </motion.section>

      {loadingDash && <CardGridSkeleton cards={4} cols="lg:grid-cols-4" />}

      {!loadingDash && historico.length > 0 && (
        <motion.section
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.48, delay: 0.08, ease: OT_EASE }}
          className="ot-card mb-6 p-6"
        >
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-extrabold tracking-tight">Cotações Recentes</h2>
              <p className="text-xs text-[var(--muted2)]">Retome rapidamente os últimos comparativos gerados.</p>
            </div>
            <Link
              to="/orcamentos"
              className="group inline-flex items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold text-[var(--text2)] transition hover:border-[var(--royal)] hover:text-[var(--royal)]"
            >
              Ver histórico
              <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-1" />
            </Link>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {historico.slice(0, 4).map((item, idx) => (
              <motion.div
                key={`${item.id}-${item.produto}`}
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.4, delay: 0.06 * idx, ease: OT_EASE }}
                whileHover={{ y: -3 }}
              >
                <Link
                  to={`/rever/${item.id}`}
                  className="group flex h-full flex-col justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface2)] p-4 text-[var(--text)] no-underline transition hover:border-[var(--royal)] hover:shadow-[var(--shadow)]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <strong className="line-clamp-2 text-sm font-bold leading-snug">{item.produto}</strong>
                    <ArrowRight className="h-4 w-4 shrink-0 text-[var(--royal)] transition-transform group-hover:translate-x-1" />
                  </div>
                  <div className="flex items-center justify-between gap-2 text-xs text-[var(--muted)]">
                    <span>{item.data} · {item.total} ofertas</span>
                    <span className="font-mono-num font-bold text-[var(--teal)]">{item.mais_barato_preco}</span>
                  </div>
                </Link>
              </motion.div>
            ))}
          </div>
        </motion.section>
      )}

      {promocoes.length > 0 && (
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, delay: 0.06, ease: OT_EASE }}
          className="ot-card mb-6 p-6"
        >
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-base font-extrabold tracking-tight">
                <Tag className="h-4 w-4 text-[var(--teal)]" />
                Radar de Promoções Hoje
              </h2>
              <p className="text-xs text-[var(--muted2)]">
                Menores preços coletados abaixo da média recente em hardware e periféricos.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void atualizarRadar()}
              disabled={atualizandoRadar}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-xl border border-emerald-500/25 bg-[var(--teal-lt)] px-3 text-xs font-bold text-[var(--teal)] transition hover:bg-[var(--teal)] hover:text-white disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${atualizandoRadar ? 'animate-spin' : ''}`} />
              {atualizandoRadar ? 'Consultando lojas…' : 'Atualizar Radar'}
            </button>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {promocoes.slice(0, 6).map((pr, idx) => (
              <div
                key={`${pr.termo}-${pr.loja}-${idx}`}
                className="flex flex-col justify-between gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface2)] p-4 transition hover:border-emerald-500/40"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="rounded-full bg-[var(--ice)] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[var(--royal)]">
                    {pr.termo}
                  </span>
                  {pr.desconto_pct > 0 && (
                    <span className="font-mono-num rounded-full bg-[var(--teal)] px-2 py-0.5 text-[10.5px] font-extrabold text-white">
                      −{pr.desconto_pct}%
                    </span>
                  )}
                </div>
                <p className="line-clamp-2 text-xs font-bold text-[var(--text)]">{pr.nome_produto}</p>
                <div className="flex items-baseline justify-between gap-2 border-t border-dashed border-[var(--border)] pt-2">
                  <div>
                    <div className="font-mono-num text-base font-extrabold text-[var(--teal)]">{brl(pr.preco)}</div>
                    <div className="text-[11px] text-[var(--muted)]">{pr.loja}</div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => preencher(pr.termo)}
                      className="cursor-pointer rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text2)] hover:border-[var(--royal)] hover:text-[var(--royal)]"
                    >
                      Cotar
                    </button>
                    {pr.link && (
                      <a
                        href={pr.link}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg bg-[var(--royal)] px-2.5 py-1 text-[11px] font-bold text-white"
                      >
                        Ver <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </motion.section>
      )}

      <motion.section
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, delay: 0.14, ease: OT_EASE }}
        className="ot-card p-6"
      >
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-extrabold tracking-tight">Lojas Integradas</h2>
            <p className="text-xs text-[var(--muted2)]">Comparamos preços em paralelo nestas lojas de tecnologia.</p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/25 bg-[var(--ice)] px-3.5 py-1.5 text-xs font-bold text-[var(--royal)]">
            <ShoppingBag className="h-3.5 w-3.5" />
            <strong>{fontes.length}</strong> fontes integradas
          </span>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-5">
          {fontes.map((f, idx) => (
            <motion.div
              key={f.id}
              initial={{ opacity: 0, y: 14, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: 0.38, delay: 0.04 * idx, ease: OT_EASE }}
              whileHover={{ y: -4, transition: { duration: 0.2 } }}
              title={`${f.nome} · ${f.modo}`}
              className="group relative flex flex-col items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-4 text-center transition hover:border-[var(--royal)] hover:shadow-[var(--shadow)]"
            >
              <span
                className={`absolute top-2.5 right-2.5 h-2 w-2 rounded-full ${
                  f.pausada
                    ? 'bg-[var(--amber)]'
                    : f.oficial
                    ? 'animate-pulse bg-[var(--teal)]'
                    : 'bg-[var(--royal)]'
                }`}
              />
              <div className="transition-transform duration-200 group-hover:scale-105">
                <StoreLogo name={f.nome} logoSlug={f.logo} />
              </div>
              <span className="text-xs font-bold text-[var(--text)]">{f.nome}</span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                  f.pausada
                    ? 'bg-[var(--amber-lt)] text-[var(--amber)]'
                    : f.oficial
                    ? 'bg-[var(--teal-lt)] text-[var(--teal)]'
                    : 'bg-[var(--surface3)] text-[var(--muted2)]'
                }`}
              >
                {f.pausada ? `Pausa ${Math.floor(f.restante_seg / 60) + 1}m` : f.modo}
              </span>
            </motion.div>
          ))}
        </div>
      </motion.section>
    </PageMotion>
  );
}
