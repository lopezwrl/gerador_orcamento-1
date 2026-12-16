import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Bell, ExternalLink, FileText, RefreshCw, Tag, TrendingDown } from 'lucide-react';
import { Link } from 'react-router-dom';
import { apiGet, apiPost } from '../lib/api';
import { brl } from '../lib/format';
import { OT_EASE, PageHeader, PageMotion, StatCard } from '../components/MotionPrimitives';
import { useToast } from '../components/ToastContext';

type GraficoSerie = {
  labels: string[];
  minimos: number[];
  medias: number[];
};

type MonitoramentoItem = {
  id: number;
  nome_modelo: string;
  busca: string;
  fornecedor: string;
  preco_referencia: number;
  gatilho_percentual: number | null;
  gatilho_valor: number | null;
  ativo: boolean;
  link: string;
  ultimo_check: string | null;
  grafico?: GraficoSerie;
};

type PromocaoItem = {
  termo: string;
  nome_produto: string;
  loja: string;
  preco: number;
  preco_medio: number;
  desconto_pct: number;
  link: string;
};

type AlertaItem = {
  id: number;
  nome_modelo: string;
  fornecedor: string;
  link: string;
  preco_anterior: number;
  preco_novo: number;
  reducao: number;
  lido: boolean;
  criado_em: string;
};

export function MonitoramentosPage({ onRefreshSession }: { onRefreshSession: () => Promise<void> }) {
  const { pushToast } = useToast();
  const [monitoramentos, setMonitoramentos] = useState<MonitoramentoItem[]>([]);
  const [alertas, setAlertas] = useState<AlertaItem[]>([]);
  const [promocoes, setPromocoes] = useState<PromocaoItem[]>([]);
  const [limite, setLimite] = useState(50);
  const [loading, setLoading] = useState(true);
  const [verificando, setVerificando] = useState(false);

  const load = () => {
    Promise.all([
      apiGet<{ limite: number; monitoramentos: MonitoramentoItem[]; alertas: AlertaItem[] }>(
        '/api/v1/monitoramentos'
      ),
      apiGet<{ promocoes: PromocaoItem[] }>('/api/v1/promocoes'),
    ])
      .then(([d, p]) => {
        setLimite(d.limite);
        setMonitoramentos(d.monitoramentos || []);
        setAlertas(d.alertas || []);
        setPromocoes(p.promocoes || []);
      })
      .finally(() => setLoading(false));
  };

  const verificarAgora = async () => {
    if (verificando) return;
    setVerificando(true);
    try {
      const res = await apiPost<{ ok: boolean; msg: string }>('/api/v1/monitoramentos/verificar');
      pushToast({ title: 'Verificação concluída', detail: res.msg, type: 'sucesso' });
      load();
      await onRefreshSession();
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : 'Erro ao verificar preços', type: 'erro' });
    } finally {
      setVerificando(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const ativos = monitoramentos.filter((m) => m.ativo).length;
  const naoLidos = alertas.filter((a) => !a.lido).length;

  const marcarLido = async (id: number) => {
    await apiPost(`/api/v1/monitoramentos/alertas/${id}/ler`);
    setAlertas((prev) => prev.map((a) => (a.id === id ? { ...a, lido: true } : a)));
    await onRefreshSession();
  };

  const desativar = async (id: number) => {
    const res = await apiPost<{ msg: string }>(`/api/v1/monitoramentos/${id}/desativar`);
    setMonitoramentos((prev) => prev.map((m) => (m.id === id ? { ...m, ativo: false } : m)));
    pushToast({ title: res.msg, type: 'sucesso' });
  };

  return (
    <PageMotion>
      <PageHeader
        icon={<Bell className="h-5 w-5" />}
        title="Monitoramentos de preço"
        subtitle="Acompanhe quedas de preço e receba alertas automáticos dos produtos monitorados."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void verificarAgora()}
              disabled={verificando}
              className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-[var(--teal-lt)] px-4 text-xs font-bold text-[var(--teal)] transition hover:bg-[var(--teal)] hover:text-white disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${verificando ? 'animate-spin' : ''}`} />
              {verificando ? 'Verificando lojas…' : 'Verificar preços agora'}
            </button>
            <Link
              to="/"
              className="ot-brand-btn inline-flex h-10 items-center rounded-xl px-4 text-xs font-bold text-white"
            >
              Nova busca
            </Link>
          </div>
        }
      />

      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard
          icon={<Bell className="h-5 w-5" />}
          label="Monitoramentos ativos"
          textValue={`${ativos} / ${limite}`}
          desc="Limite simultâneo da sua conta"
          delay={0.04}
        />
        <StatCard
          icon={<TrendingDown className="h-5 w-5" />}
          label="Alertas não lidos"
          value={naoLidos}
          tone={naoLidos > 0 ? 'teal' : 'amber'}
          desc="Quedas detectadas aguardando leitura"
          delay={0.09}
        />
        <StatCard
          icon={<FileText className="h-5 w-5" />}
          label="Total de alertas"
          value={alertas.length}
          tone="purple"
          desc="Últimos 100 registros"
          delay={0.14}
        />
      </div>

      <section className="ot-card mb-6 p-6">
        <h2 className="mb-1 text-base font-extrabold">Alertas de queda de preço</h2>
        <p className="mb-4 text-xs text-[var(--muted2)]">
          Sempre que um produto monitorado atingir seu gatilho, o alerta aparece aqui.
        </p>
        {loading ? (
          <div className="h-28 animate-pulse rounded-xl bg-[var(--surface2)]" />
        ) : alertas.length > 0 ? (
          <div className="flex flex-col gap-2.5">
            {alertas.map((a, idx) => (
              <motion.div
                key={a.id}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.3, delay: idx * 0.04, ease: OT_EASE }}
                className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 ${
                  !a.lido
                    ? 'border-emerald-500/40 bg-[var(--teal-lt)]/60'
                    : 'border-[var(--border)] bg-[var(--surface2)]'
                }`}
              >
                <div className="min-w-[240px] flex-1">
                  <div className="flex items-center gap-2 font-bold">
                    {a.nome_modelo}
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10.5px] font-bold ${
                        !a.lido
                          ? 'bg-[var(--teal)] text-white'
                          : 'bg-[var(--ice)] text-[var(--royal)]'
                      }`}
                    >
                      {!a.lido ? 'Novo' : 'Lido'}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2.5 text-xs text-[var(--muted2)]">
                    <span>{a.fornecedor}</span>
                    <span className="line-through text-[var(--muted)]">{brl(a.preco_anterior)}</span>
                    <span>→</span>
                    <span className="font-mono-num font-bold text-[var(--teal)]">{brl(a.preco_novo)}</span>
                    <span className="rounded-full bg-[var(--teal-lt)] px-2 py-0.5 font-mono-num font-bold text-[var(--teal)]">
                      −{brl(a.reducao)}
                    </span>
                    <span>{a.criado_em}</span>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {a.link && (
                    <a
                      href={a.link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--ice)] px-3 text-xs font-bold text-[var(--royal)]"
                    >
                      Ver oferta <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                  {!a.lido && (
                    <button
                      type="button"
                      onClick={() => void marcarLido(a.id)}
                      className="h-8 cursor-pointer rounded-lg bg-[var(--teal)] px-3 text-xs font-bold text-white"
                    >
                      Marcar como lido
                    </button>
                  )}
                </div>
              </motion.div>
            ))}
          </div>
        ) : (
          <div className="py-8 text-center text-sm text-[var(--muted2)]">
            Nenhum alerta disparado até o momento.
          </div>
        )}
      </section>

      <section className="ot-card p-6">
        <h2 className="mb-1 text-base font-extrabold">Produtos monitorados</h2>
        <p className="mb-4 text-xs text-[var(--muted2)]">
          Clique em <strong>Monitorar</strong> em qualquer oferta nos resultados ou no carrinho para acompanhar quedas.
        </p>
        <div className="overflow-x-auto rounded-xl border border-[var(--border)]">
          <table className="w-full min-w-[660px] border-collapse text-left text-sm">
            <thead>
              <tr className="bg-[var(--surface2)] text-[11px] font-bold uppercase tracking-wider text-[var(--muted2)]">
                <th className="px-4 py-3">Produto</th>
                <th className="px-4 py-3">Loja</th>
                <th className="px-4 py-3">Tendência</th>
                <th className="px-4 py-3 text-right">Preço ref.</th>
                <th className="px-4 py-3">Gatilho</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Última checagem</th>
                <th className="px-4 py-3 text-right">Ações</th>
              </tr>
            </thead>
            <tbody>
              {monitoramentos.length > 0 ? (
                monitoramentos.map((m) => (
                  <tr key={m.id} className="border-t border-[var(--border)]">
                    <td className="px-4 py-3">
                      <strong>{m.nome_modelo}</strong>
                      {m.busca && <div className="text-xs text-[var(--muted2)]">Busca: {m.busca}</div>}
                    </td>
                    <td className="px-4 py-3">{m.fornecedor}</td>
                    <td className="px-4 py-3">
                      <MiniSparkline valores={m.grafico?.minimos || []} />
                    </td>
                    <td className="font-mono-num px-4 py-3 text-right">{brl(m.preco_referencia)}</td>
                    <td className="px-4 py-3">
                      <span className="rounded-full bg-[var(--ice)] px-2.5 py-0.5 text-xs font-bold text-[var(--royal)]">
                        {m.gatilho_percentual !== null
                          ? `Queda ≥ ${m.gatilho_percentual.toFixed(2).replace('.', ',')}%`
                          : `Queda ≥ ${brl(m.gatilho_valor)}`}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                          m.ativo
                            ? 'bg-[var(--teal-lt)] text-[var(--teal)]'
                            : 'bg-[var(--danger-lt)] text-[var(--danger)]'
                        }`}
                      >
                        {m.ativo ? 'Ativo' : 'Inativo'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-[var(--muted2)]">
                      {m.ultimo_check || 'Aguardando'}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex gap-2">
                        {m.link && (
                          <a
                            href={m.link}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="rounded-lg border border-[var(--border)] px-2.5 py-1 text-xs font-semibold"
                          >
                            Abrir
                          </a>
                        )}
                        {m.ativo && (
                          <button
                            type="button"
                            onClick={() => void desativar(m.id)}
                            className="cursor-pointer rounded-lg border border-red-500/25 bg-[var(--danger-lt)] px-2.5 py-1 text-xs font-bold text-[var(--danger)]"
                          >
                            Desativar
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-sm text-[var(--muted2)]">
                    Você ainda não possui produtos monitorados.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {promocoes.length > 0 && (
        <section className="ot-card mt-6 p-6">
          <h2 className="mb-1 flex items-center gap-2 text-base font-extrabold">
            <Tag className="h-4 w-4 text-[var(--teal)]" /> Melhores ofertas e promoções detectadas hoje
          </h2>
          <p className="mb-4 text-xs text-[var(--muted2)]">
            Itens das últimas buscas com preço atual abaixo da média entre lojas.
          </p>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {promocoes.slice(0, 6).map((p, i) => (
              <div key={`${p.termo}-${i}`} className="rounded-xl border border-[var(--border)] bg-[var(--surface2)] p-3.5">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-bold uppercase tracking-wider text-[var(--royal)]">{p.termo}</span>
                  {p.desconto_pct > 0 && (
                    <span className="font-mono-num rounded-full bg-[var(--teal)] px-2 py-0.5 font-bold text-white">
                      −{p.desconto_pct}%
                    </span>
                  )}
                </div>
                <p className="mt-1 line-clamp-2 text-xs font-semibold text-[var(--text)]">{p.nome_produto}</p>
                <div className="mt-2 flex items-center justify-between gap-2">
                  <div>
                    <span className="font-mono-num text-sm font-extrabold text-[var(--teal)]">{brl(p.preco)}</span>
                    <span className="ml-2 text-[11px] text-[var(--muted)]">{p.loja}</span>
                  </div>
                  {p.link && (
                    <a
                      href={p.link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg bg-[var(--ice)] px-2.5 py-1 text-[11px] font-bold text-[var(--royal)]"
                    >
                      Abrir <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </PageMotion>
  );
}

function MiniSparkline({ valores }: { valores: number[] }) {
  if (valores.length < 2) {
    return <span className="text-[11px] text-[var(--muted)]">Coletando série</span>;
  }
  const min = Math.min(...valores);
  const max = Math.max(...valores);
  const span = max - min || 1;
  const w = 96;
  const h = 26;
  const pts = valores
    .map((v, i) => {
      const x = (i / (valores.length - 1)) * w;
      const y = h - 3 - ((v - min) / span) * (h - 6);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  const caiu = valores[valores.length - 1] <= valores[0];
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true" className="overflow-visible">
      <polyline
        fill="none"
        stroke={caiu ? 'var(--teal)' : 'var(--amber)'}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={pts}
      />
    </svg>
  );
}
