import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { BarChart3, DollarSign, HelpCircle, TrendingUp } from 'lucide-react';
import { apiGet } from '../lib/api';
import { brl } from '../lib/format';
import { CardGridSkeleton, Modal, OT_EASE, OT_SPRING, PageHeader, PageMotion, StatCard } from '../components/MotionPrimitives';

type RelatoriosResponse = {
  vazio: boolean;
  total_buscas?: number;
  economia_total?: number;
  economia_media?: number;
  datas?: string[];
  economia_acumulada?: number[];
  lojas_mais_baratas?: Record<string, number>;
  top_produtos?: { produto: string; vezes: number }[];
};

const PALETA = ['#059669', '#d97706', '#0d9488', '#34d399', '#4f46e5', '#f59e0b', '#526b61'];

export function RelatoriosPage() {
  const [dados, setDados] = useState<RelatoriosResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [guiaAberto, setGuiaAberto] = useState(false);

  useEffect(() => {
    apiGet<RelatoriosResponse>('/api/relatorios_dados')
      .then((d) => setDados(d))
      .catch(() => setDados({ vazio: true }))
      .finally(() => setLoading(false));
  }, []);

  const lojasEntries = Object.entries(dados?.lojas_mais_baratas || {});
  const totalLojasWins = lojasEntries.reduce((acc, [, v]) => acc + v, 0) || 1;
  const topProdutos = dados?.top_produtos || [];
  const maxProd = Math.max(1, ...topProdutos.map((p) => p.vezes));
  const serie = dados?.economia_acumulada || [];
  const maxEcon = Math.max(1, ...serie);

  return (
    <PageMotion>
      <PageHeader
        icon={<BarChart3 className="h-5 w-5" />}
        title="Relatórios Gerais"
        actions={
          <motion.button
            whileHover={{ scale: 1.06 }}
            whileTap={{ scale: 0.94 }}
            transition={OT_SPRING}
            type="button"
            onClick={() => setGuiaAberto(true)}
            title="Como os relatórios são calculados"
            aria-label="Como os relatórios são calculados"
            className="grid h-10 w-10 cursor-pointer place-items-center rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--muted2)] shadow-[var(--shadow-sm)] transition hover:border-[var(--royal)] hover:bg-[var(--ice)] hover:text-[var(--royal)]"
          >
            <HelpCircle className="h-[18px] w-[18px]" />
          </motion.button>
        }
      />

      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <StatCard icon={<BarChart3 className="h-5 w-5" />} label="Total de Cotações" value={dados?.total_buscas || 0} delay={0.04} />
        <StatCard
          icon={<DollarSign className="h-5 w-5" />}
          label="Economia Estimada"
          value={dados?.economia_total || 0}
          currency
          tone="amber"
          delay={0.09}
        />
      </div>

      {loading ? (
        <CardGridSkeleton cards={2} cols="lg:grid-cols-2" />
      ) : !dados || dados.vazio ? (
        <div className="ot-card border-dashed py-14 text-center">
          <div className="mx-auto mb-4 grid h-16 w-16 place-items-center rounded-2xl border border-[var(--border)] bg-[var(--surface2)] text-[var(--royal)]">
            <TrendingUp className="h-7 w-7" />
          </div>
          <h3 className="text-lg font-extrabold">Ainda não há dados suficientes</h3>
          <p className="mt-1 text-sm text-[var(--muted2)]">
            Realize pesquisas no Dashboard para que os gráficos sejam gerados.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <section className="ot-card p-6">
            <h2 className="mb-4 text-base font-extrabold tracking-tight">Loja Mais Barata (frequência)</h2>
            <div className="flex flex-col gap-3">
              {lojasEntries.map(([loja, qtd], idx) => {
                const pct = Math.round((qtd / totalLojasWins) * 100);
                return (
                  <div key={loja}>
                    <div className="mb-1 flex justify-between text-xs font-semibold">
                      <span>{loja}</span>
                      <span className="font-mono-num text-[var(--muted2)]">
                        {qtd}x ({pct}%)
                      </span>
                    </div>
                    <div className="h-2.5 overflow-hidden rounded-full bg-[var(--surface2)]">
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${pct}%` }}
                        transition={{ duration: 0.65, delay: idx * 0.06, ease: OT_EASE }}
                        className="h-full rounded-full"
                        style={{ backgroundColor: PALETA[idx % PALETA.length] }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="ot-card p-6">
            <h2 className="mb-4 text-base font-extrabold tracking-tight">Produtos Mais Pesquisados</h2>
            <div className="flex flex-col gap-3">
              {topProdutos.map((p, idx) => (
                <div key={p.produto}>
                  <div className="mb-1 flex justify-between text-xs font-semibold">
                    <span className="truncate capitalize">{p.produto}</span>
                    <span className="font-mono-num text-[var(--royal)]">{p.vezes}x</span>
                  </div>
                  <div className="h-2.5 overflow-hidden rounded-full bg-[var(--surface2)]">
                    <motion.div
                      initial={{ width: 0 }}
                      animate={{ width: `${(p.vezes / maxProd) * 100}%` }}
                      transition={{ duration: 0.65, delay: idx * 0.06, ease: OT_EASE }}
                      className="h-full rounded-full bg-[var(--royal)]"
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="ot-card p-6 lg:col-span-2">
            <h2 className="mb-4 text-base font-extrabold tracking-tight">Economia Acumulada ao Longo do Tempo</h2>
            {serie.length > 1 ? (
              <svg viewBox="0 0 640 190" className="h-48 w-full overflow-visible">
                <defs>
                  <linearGradient id="econArea" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#059669" stopOpacity="0.28" />
                    <stop offset="100%" stopColor="#059669" stopOpacity="0" />
                  </linearGradient>
                </defs>
                {(() => {
                  const pts = serie.map((v, i) => {
                    const x = (i / (serie.length - 1)) * 620 + 10;
                    const y = 168 - (v / maxEcon) * 145;
                    return `${x},${y}`;
                  });
                  const lineD = `M ${pts.join(' L ')}`;
                  const areaD = `${lineD} L 630,175 L 10,175 Z`;
                  return (
                    <>
                      <path d={areaD} fill="url(#econArea)" />
                      <motion.path
                        d={lineD}
                        fill="none"
                        stroke="#059669"
                        strokeWidth="3"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        initial={{ pathLength: 0 }}
                        animate={{ pathLength: 1 }}
                        transition={{ duration: 0.9, ease: OT_EASE }}
                      />
                      {serie.map((v, i) => {
                        const x = (i / (serie.length - 1)) * 620 + 10;
                        const y = 168 - (v / maxEcon) * 145;
                        return (
                          <circle key={i} cx={x} cy={y} r="4" fill="#059669" stroke="var(--surface)" strokeWidth="2">
                            <title>{`${dados.datas?.[i] || ''}: ${brl(v)}`}</title>
                          </circle>
                        );
                      })}
                    </>
                  );
                })()}
              </svg>
            ) : (
              <p className="text-sm text-[var(--muted2)]">
                Economia registrada na primeira cotação: <strong>{brl(serie[0] || 0)}</strong>.
              </p>
            )}
          </section>
        </div>
      )}

      <Modal open={guiaAberto} onClose={() => setGuiaAberto(false)} title="Como ler os Relatórios">
        <div className="flex flex-col items-center gap-4 text-center">
          <div className="grid h-12 w-12 place-items-center rounded-2xl bg-[var(--ice)] text-[var(--royal)]">
            <BarChart3 className="h-6 w-6" />
          </div>
          <div className="grid w-full grid-cols-1 gap-3 text-left sm:grid-cols-3">
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface2)] p-3.5">
              <h3 className="text-xs font-extrabold text-[var(--text)]">Economia Estimada</h3>
              <p className="mt-1 text-[11px] leading-relaxed text-[var(--muted2)]">
                Diferença entre a oferta mais barata e a referência mais cara em cada pesquisa.
              </p>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface2)] p-3.5">
              <h3 className="text-xs font-extrabold text-[var(--text)]">Loja Mais Barata</h3>
              <p className="mt-1 text-[11px] leading-relaxed text-[var(--muted2)]">
                Percentual de vezes que cada loja venceu com o menor preço.
              </p>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface2)] p-3.5">
              <h3 className="text-xs font-extrabold text-[var(--text)]">Curva Acumulada</h3>
              <p className="mt-1 text-[11px] leading-relaxed text-[var(--muted2)]">
                Soma progressiva da economia gerada ao longo das suas cotações.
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
