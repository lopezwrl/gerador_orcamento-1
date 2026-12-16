import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  Calendar,
  ClipboardList,
  Clock,
  Copy,
  Download,
  Eye,
  HelpCircle,
  PlusCircle,
  Search,
  ShieldCheck,
  TrendingUp,
  X,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { apiGet, apiPost } from '../lib/api';
import { brl, statusLabel } from '../lib/format';
import { CardGridSkeleton, Modal, OT_EASE, OT_SPRING, PageHeader, PageMotion, StatCard } from '../components/MotionPrimitives';
import { useToast } from '../components/ToastContext';

type HistoricoEntry = {
  id: number;
  produto: string;
  data: string;
  total: number;
  mais_barato_preco: string;
  mais_barato_site: string;
  mais_barato_nome: string;
  premium_preco: string;
  premium_site: string;
  premium_nome: string;
  economia: string;
};

type JobAtivo = {
  id: string;
  produto: string;
  solicitante: string;
  status: string;
  produtos_encontrados: number;
};

type OrcamentoSalvo = {
  id: number;
  numero: string;
  solicitante: string;
  status: string;
  total: number;
  itens_count: number;
  criado_em: string;
};

type AuditoriaItem = {
  id: number;
  orcamento_id: number;
  orcamento_numero: string;
  operador: string;
  status_anterior: string;
  status_novo: string;
  comentario: string;
  criado_em: string;
};

export function OrcamentosPage() {
  const navigate = useNavigate();
  const { pushToast } = useToast();
  const [orcamentos, setOrcamentos] = useState<HistoricoEntry[]>([]);
  const [jobsAtivos, setJobsAtivos] = useState<JobAtivo[]>([]);
  const [salvos, setSalvos] = useState<OrcamentoSalvo[]>([]);
  const [auditoria, setAuditoria] = useState<AuditoriaItem[]>([]);
  const [filtro, setFiltro] = useState('');
  const [loading, setLoading] = useState(true);
  const [guiaAberto, setGuiaAberto] = useState(false);

  useEffect(() => {
    apiGet<{
      orcamentos: HistoricoEntry[];
      jobs_ativos: JobAtivo[];
      orcamentos_salvos: OrcamentoSalvo[];
      auditoria_recente?: AuditoriaItem[];
    }>('/api/v1/orcamentos')
      .then((d) => {
        setOrcamentos(d.orcamentos || []);
        setJobsAtivos(d.jobs_ativos || []);
        setSalvos(d.orcamentos_salvos || []);
        setAuditoria(d.auditoria_recente || []);
      })
      .finally(() => setLoading(false));
  }, []);

  const clonarOrcamento = async (id: number) => {
    try {
      const res = await apiPost<{ msg: string }>(`/api/v1/orcamento/${id}/clonar`);
      pushToast({ title: res.msg, type: 'sucesso', linkTo: '/orcamento/carrinho', linkLabel: 'Ir ao carrinho' });
      navigate('/orcamento/carrinho');
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : 'Erro ao clonar', type: 'erro' });
    }
  };

  const filtrados = useMemo(() => {
    const t = filtro.trim().toLowerCase();
    if (!t) return orcamentos;
    return orcamentos.filter((o) =>
      `${o.produto} ${o.mais_barato_site} ${o.premium_site} ${o.data}`.toLowerCase().includes(t)
    );
  }, [orcamentos, filtro]);

  return (
    <PageMotion>
      <PageHeader
        icon={<ClipboardList className="h-5 w-5" />}
        title="Histórico de Orçamentos"
        actions={
          <>
            <motion.button
              whileHover={{ scale: 1.06 }}
              whileTap={{ scale: 0.94 }}
              transition={OT_SPRING}
              type="button"
              onClick={() => setGuiaAberto(true)}
              title="Como funcionam os orçamentos"
              aria-label="Como funcionam os orçamentos"
              className="grid h-10 w-10 cursor-pointer place-items-center rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--muted2)] shadow-[var(--shadow-sm)] transition hover:border-[var(--royal)] hover:bg-[var(--ice)] hover:text-[var(--royal)]"
            >
              <HelpCircle className="h-[18px] w-[18px]" />
            </motion.button>
            <Link
              to="/"
              className="ot-brand-btn inline-flex h-10 items-center gap-2 rounded-xl px-4 text-xs font-bold text-white transition"
            >
              <PlusCircle className="h-4 w-4" />
              Nova Cotação
            </Link>
          </>
        }
      />

      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <StatCard
          icon={<ClipboardList className="h-5 w-5" />}
          label="Cotações Realizadas"
          value={orcamentos.length}
          delay={0.04}
        />
        <StatCard
          icon={<Clock className="h-5 w-5" />}
          label="Buscas em Andamento"
          value={jobsAtivos.length}
          tone="amber"
          delay={0.09}
        />
      </div>

      {jobsAtivos.length > 0 && (
        <motion.section
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          className="ot-card mb-6 border-l-4 border-l-[var(--amber)] p-5"
        >
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold">
              <span className="h-2.5 w-2.5 animate-ping rounded-full bg-[var(--amber)]" />
              Buscas Ativas em Andamento
            </div>
            <span className="rounded-full bg-[var(--surface2)] px-2.5 py-0.5 text-xs font-bold text-[var(--text2)]">
              {jobsAtivos.length} ativa(s)
            </span>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {jobsAtivos.map((job) => (
              <div
                key={job.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-4 py-3"
              >
                <div>
                  <h4 className="text-sm font-bold">{job.produto}</h4>
                  <p className="text-xs text-[var(--muted2)]">
                    {job.status} · {job.produtos_encontrados} produto(s) coletado(s)
                  </p>
                </div>
                <Link
                  to={`/aguardando/${job.id}`}
                  className="inline-flex items-center gap-1 rounded-lg bg-[var(--ice)] px-3 py-1.5 text-xs font-bold text-[var(--royal)]"
                >
                  Acompanhar <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            ))}
          </div>
        </motion.section>
      )}

      {salvos.length > 0 && (
        <motion.section
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.08, ease: OT_EASE }}
          className="ot-card mb-6 p-5"
        >
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-extrabold tracking-tight">Orçamentos Formalizados</h2>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {salvos.slice(0, 6).map((o, i) => (
              <motion.div
                key={o.id}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.35, delay: i * 0.04 }}
                whileHover={{ y: -2 }}
                className="flex flex-col gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface2)] p-4 transition hover:border-[var(--royal)] hover:shadow-[var(--shadow-sm)]"
              >
                <Link to={`/orcamento/${o.id}`} className="flex flex-col gap-2 text-[var(--text)] no-underline">
                  <div className="flex items-center justify-between gap-2">
                    <strong className="font-mono-num text-xs font-bold text-[var(--royal)]">{o.numero}</strong>
                    <span className="rounded-full bg-[var(--ice)] px-2.5 py-0.5 text-[10.5px] font-bold text-[var(--royal)]">
                      {statusLabel(o.status)}
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-xs text-[var(--muted2)]">
                      {o.solicitante} · {o.itens_count} item(ns)
                    </span>
                    <strong className="font-mono-num text-sm font-bold text-[var(--teal)]">
                      {brl(o.total)}
                    </strong>
                  </div>
                </Link>
                <div className="flex items-center justify-end gap-2 border-t border-dashed border-[var(--border)] pt-2">
                  <button
                    type="button"
                    onClick={() => void clonarOrcamento(o.id)}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text2)] hover:border-[var(--royal)] hover:text-[var(--royal)]"
                  >
                    <Copy className="h-3 w-3" /> Clonar
                  </button>
                  <a
                    href={`/orcamento/${o.id}/excel`}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-[var(--teal-lt)] px-2.5 py-1 text-[11px] font-semibold text-[var(--teal)]"
                  >
                    Excel
                  </a>
                </div>
              </motion.div>
            ))}
          </div>
        </motion.section>
      )}

      {loading ? (
        <CardGridSkeleton cards={6} />
      ) : orcamentos.length > 0 ? (
        <>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="relative min-w-[260px] flex-1 max-w-md">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
              <input
                type="text"
                value={filtro}
                onChange={(e) => setFiltro(e.target.value)}
                placeholder="Filtrar por produto, loja ou data…"
                className="ot-input bg-[var(--surface)]! pr-10! pl-10!"
              />
              {filtro && (
                <button
                  type="button"
                  onClick={() => setFiltro('')}
                  className="absolute top-1/2 right-2.5 grid h-6 w-6 -translate-y-1/2 rounded-full bg-[var(--surface2)] place-items-center text-[var(--muted)]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <span className="text-xs font-semibold text-[var(--muted2)]">
              Mostrando {filtrados.length} de {orcamentos.length} cotação(ões)
            </span>
          </div>

          <motion.section
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.42, ease: OT_EASE }}
            className="ot-card overflow-hidden"
          >
            <div className="overflow-x-auto">
              <table className="w-full min-w-[700px] border-collapse text-left">
                <thead>
                  <tr className="bg-[var(--surface2)] text-[11px] font-bold uppercase tracking-wider text-[var(--muted2)]">
                    <th className="px-4 py-3">Cotação / Data</th>
                    <th className="px-4 py-3">Produtos</th>
                    <th className="px-4 py-3">Mais Barato</th>
                    <th className="px-4 py-3">Opção Premium</th>
                    <th className="px-4 py-3">Economia</th>
                    <th className="px-4 py-3 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {filtrados.map((orc, idx) => (
                    <motion.tr
                      key={`${orc.id}-${orc.produto}`}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.25, delay: Math.min(idx * 0.03, 0.24) }}
                      className="border-t border-[var(--border)] transition-colors hover:bg-[var(--ice)]/40"
                    >
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-2 text-sm font-bold text-[var(--text)]">
                          <Search className="h-3.5 w-3.5 text-[var(--royal)]" />
                          {orc.produto}
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5 text-xs text-[var(--muted)]">
                          <Calendar className="h-3 w-3" /> {orc.data}
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <span className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1 text-xs font-semibold">
                          <strong>{orc.total}</strong> itens
                        </span>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="font-mono-num text-sm font-bold text-[var(--teal)]">
                          {orc.mais_barato_preco}
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5 text-xs text-[var(--muted)]">
                          <span className="rounded bg-[var(--surface3)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--text2)]">
                            {orc.mais_barato_site}
                          </span>
                          <span className="max-w-[180px] truncate">{orc.mais_barato_nome}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="font-mono-num text-sm font-bold text-[var(--muted2)]">
                          {orc.premium_preco}
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5 text-xs text-[var(--muted)]">
                          <span className="rounded bg-[var(--surface3)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--text2)]">
                            {orc.premium_site}
                          </span>
                          <span className="max-w-[180px] truncate">{orc.premium_nome}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/25 bg-[var(--teal-lt)] px-2.5 py-1 font-mono-num text-xs font-bold text-[var(--teal)]">
                          <TrendingUp className="h-3.5 w-3.5" /> {orc.economia}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <div className="inline-flex items-center gap-2">
                          <Link
                            to={`/rever/${orc.id}`}
                            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-1.5 text-xs font-semibold text-[var(--text2)] transition hover:border-[var(--royal)] hover:text-[var(--royal)]"
                          >
                            <Eye className="h-3.5 w-3.5" /> Rever
                          </Link>
                          <a
                            href={`/gerar_pdf_historico/${orc.id}`}
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-[var(--teal-lt)] px-3 py-1.5 text-xs font-semibold text-[var(--teal)] transition hover:bg-[var(--teal)] hover:text-white"
                          >
                            <Download className="h-3.5 w-3.5" /> PDF
                          </a>
                        </div>
                      </td>
                    </motion.tr>
                  ))}
                </tbody>
              </table>
            </div>
          </motion.section>
        </>
      ) : (
        <div className="ot-card border-dashed py-14 text-center">
          <div className="mx-auto mb-4 grid h-16 w-16 place-items-center rounded-2xl border border-[var(--border)] bg-[var(--surface2)] text-[var(--royal)]">
            <ClipboardList className="h-7 w-7" />
          </div>
          <h3 className="text-lg font-extrabold">Nenhum orçamento encontrado</h3>
          <p className="mx-auto mt-1 max-w-md text-sm text-[var(--muted2)]">
            Pesquise um produto no Dashboard para comparar lojas e salvar seus orçamentos.
          </p>
          <Link
            to="/"
            className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[var(--royal)] px-5 py-2.5 text-xs font-bold text-white"
          >
            Fazer Primeira Cotação
          </Link>
        </div>
      )}
      {auditoria.length > 0 && (
        <section className="ot-card mt-6 p-5">
          <h2 className="mb-3 flex items-center gap-2 text-base font-extrabold tracking-tight">
            <ShieldCheck className="h-4 w-4 text-[var(--royal)]" />
            Trilha de Auditoria por Operador
          </h2>
          <div className="divide-y divide-[var(--border)]">
            {auditoria.slice(0, 10).map((ev) => (
              <div key={ev.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <strong className="text-[var(--text)]">{ev.operador}</strong>
                  <Link to={`/orcamento/${ev.orcamento_id}`} className="font-mono-num font-bold text-[var(--royal)] hover:underline">
                    {ev.orcamento_numero}
                  </Link>
                  <span className="text-[var(--muted2)]">
                    {statusLabel(ev.status_anterior)} → {statusLabel(ev.status_novo)}
                  </span>
                  {ev.comentario && <span className="text-[var(--muted)]">· {ev.comentario}</span>}
                </div>
                <span className="font-mono-num text-[11px] text-[var(--muted)]">{ev.criado_em}</span>
              </div>
            ))}
          </div>
        </section>
      )}
      <Modal open={guiaAberto} onClose={() => setGuiaAberto(false)} title="Como funcionam os Orçamentos">
        <div className="flex flex-col items-center gap-4 text-center">
          <div className="grid h-12 w-12 place-items-center rounded-2xl bg-[var(--ice)] text-[var(--royal)]">
            <ClipboardList className="h-6 w-6" />
          </div>
          <div className="grid w-full grid-cols-1 gap-3 text-left sm:grid-cols-3">
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface2)] p-3.5">
              <h3 className="text-xs font-extrabold text-[var(--text)]">Orçamentos Formalizados</h3>
              <p className="mt-1 text-[11px] leading-relaxed text-[var(--muted2)]">
                Pedidos montados no carrinho, com fluxo de aprovação, clone rápido e exportação em Excel/PDF.
              </p>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface2)] p-3.5">
              <h3 className="text-xs font-extrabold text-[var(--text)]">Histórico de Cotações</h3>
              <p className="mt-1 text-[11px] leading-relaxed text-[var(--muted2)]">
                Cada busca salva automaticamente a oferta mais barata, a opção premium e a economia.
              </p>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface2)] p-3.5">
              <h3 className="text-xs font-extrabold text-[var(--text)]">Rever ou PDF</h3>
              <p className="mt-1 text-[11px] leading-relaxed text-[var(--muted2)]">
                Clique em <strong>Rever</strong> para reabrir os cards da pesquisa ou baixe o comparativo em PDF.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setGuiaAberto(false)}
            className="ot-brand-btn h-10 cursor-pointer rounded-xl px-6 text-xs font-bold text-white"
          >
            Entendi
          </button>
        </div>
      </Modal>
    </PageMotion>
  );
}
