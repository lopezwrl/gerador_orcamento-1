import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Check, Clock, ExternalLink, Loader2, XCircle } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { apiGet } from '../lib/api';
import { AnimatedNumber, OT_EASE, OT_SPRING, PageMotion, StoreLogo } from '../components/MotionPrimitives';
import { ParticleSphere } from '../components/ParticleSphere';

type LojaStatus = {
  status: string;
  count: number;
};

const LOJAS_META = [
  { key: 'mercadolivre', nome: 'Mercado Livre', logo: 'mercadolivre' },
  { key: 'kabum', nome: 'KaBuM', logo: 'kabum' },
  { key: 'amazon', nome: 'Amazon', logo: 'amazon' },
  { key: 'terabyte', nome: 'Terabyte', logo: 'terabyte' },
  { key: 'americanas', nome: 'Americanas', logo: 'americanas' },
  { key: 'ibyte', nome: 'iBytes', logo: 'ibytes' },
  { key: 'gshield', nome: 'Gshield', logo: 'gshield' },
  { key: 'aliexpress', nome: 'AliExpress', logo: 'aliexpress' },
  { key: 'fastshop', nome: 'Fast Shop', logo: 'fastshop' },
  { key: 'gigantec', nome: 'Gigantec', logo: 'gigantec' },
];

export function AguardandoPage({ theme }: { theme: 'light' | 'dark' }) {
  const { jobId } = useParams<{ jobId: string }>();
  const navigate = useNavigate();

  const [produto, setProduto] = useState('Carregando…');
  const [lojas, setLojas] = useState<Record<string, LojaStatus>>({});
  const [jobStatus, setJobStatus] = useState('running');
  const [segundos, setSegundos] = useState(0);
  const [erroFatal, setErroFatal] = useState('');

  useEffect(() => {
    const tm = setInterval(() => setSegundos((s) => s + 1), 1000);
    return () => clearInterval(tm);
  }, []);

  useEffect(() => {
    if (!jobId) return;
    let cancelado = false;
    let fonte: EventSource | null = null;
    let pollTimer: number | null = null;

    apiGet<{ produto: string; status: string; lojas: Record<string, LojaStatus> }>(
      `/api/v1/aguardando/${jobId}`
    )
      .then((d) => {
        if (cancelado) return;
        setProduto(d.produto);
        setLojas(d.lojas || {});
        setJobStatus(d.status);
        if (d.status === 'done') {
          navigate(`/resultado/${jobId}`, { replace: true });
        }
      })
      .catch(() => {
        if (!cancelado) setErroFatal('Pesquisa não encontrada ou expirada.');
      });

    const aplicar = (data: { status: string; lojas?: Record<string, LojaStatus> }) => {
      if (cancelado) return;
      if (data.status === 'not_found') {
        setErroFatal('Pesquisa não encontrada.');
        return;
      }
      if (data.lojas) setLojas(data.lojas);
      setJobStatus(data.status);
      if (data.status === 'done') {
        fonte?.close();
        setTimeout(() => {
          if (!cancelado) navigate(`/resultado/${jobId}`, { replace: true });
        }, 700);
      } else if (data.status === 'error') {
        fonte?.close();
        setErroFatal('Erro durante a coleta de preços.');
      }
    };

    const checarPolling = async () => {
      if (cancelado) return;
      try {
        const res = await fetch(`/progresso/${jobId}`, { credentials: 'same-origin' });
        const d = await res.json();
        aplicar(d);
        if (d.status !== 'done' && d.status !== 'error' && !cancelado) {
          pollTimer = window.setTimeout(checarPolling, 1800);
        }
      } catch {
        if (!cancelado) pollTimer = window.setTimeout(checarPolling, 2000);
      }
    };

    try {
      fonte = new EventSource(`/stream/${jobId}`);
      let sseOk = false;
      fonte.onmessage = (ev) => {
        sseOk = true;
        aplicar(JSON.parse(ev.data));
      };
      fonte.onerror = () => {
        fonte?.close();
        if (!cancelado) pollTimer = window.setTimeout(checarPolling, 900);
      };
      window.setTimeout(() => {
        if (!sseOk && !cancelado) {
          fonte?.close();
          void checarPolling();
        }
      }, 3800);
    } catch {
      void checarPolling();
    }

    return () => {
      cancelado = true;
      fonte?.close();
      if (pollTimer) clearTimeout(pollTimer);
    };
  }, [jobId, navigate]);

  const concluidas = useMemo(() => {
    if (jobStatus === 'done') return LOJAS_META.length;
    return LOJAS_META.filter((l) => {
      const st = lojas[l.key]?.status;
      return st && ['done', 'error', 'blocked', 'not_applicable', 'no_relevant'].includes(st);
    }).length;
  }, [lojas, jobStatus]);

  const pct = Math.round((concluidas / LOJAS_META.length) * 100);
  const faseTexto =
    pct === 100
      ? 'Concluído! Abrindo comparativo com a melhor oferta…'
      : pct >= 70
      ? 'Normalizando preços, descontos e especificações…'
      : pct > 0
      ? 'Coletando ofertas em paralelo nas lojas…'
      : 'Conectando aos fornecedores integrados…';

  return (
    <PageMotion>
      <div className="mx-auto flex max-w-3xl flex-col items-center py-4">
        <motion.div
          initial={{ opacity: 0, scale: 0.85 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={OT_SPRING}
          className="mb-6"
        >
          <ParticleSphere theme={theme} />
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.08, ease: OT_EASE }}
          className="mb-7 text-center"
        >
          <span className="text-[11px] font-extrabold uppercase tracking-[0.22em] text-[var(--royal)]">
            Buscando o melhor preço para
          </span>
          <h1 className="mt-2 break-words text-2xl font-extrabold tracking-tight text-[var(--text)] sm:text-3xl">
            "{produto}"
          </h1>
          {erroFatal ? (
            <p className="mt-2 text-sm font-semibold text-[var(--danger)]">
              {erroFatal}{' '}
              <Link to="/" className="underline">
                Voltar ao início
              </Link>
            </p>
          ) : (
            <p className="mt-2 text-sm text-[var(--muted)]">
              Consultando todas as lojas em paralelo · mova o cursor sobre a esfera para direcionar o giro
            </p>
          )}
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.42, delay: 0.14, ease: OT_EASE }}
          className="ot-card mb-6 w-full p-5"
        >
          <div className="mb-2.5 flex items-center justify-between text-xs">
            <span className="font-semibold text-[var(--muted)]">
              Lojas concluídas:{' '}
              <strong className="font-mono-num text-[var(--text)]">{concluidas}</strong> /{' '}
              <strong className="font-mono-num text-[var(--text)]">{LOJAS_META.length}</strong>
            </span>
            <span className="font-mono-num text-base font-extrabold text-[var(--royal)]">
              <AnimatedNumber value={pct} suffix="%" />
            </span>
          </div>
          <div className="h-3 w-full overflow-hidden rounded-full border border-[var(--border)] bg-[var(--surface2)] p-0.5">
            <motion.div
              initial={{ width: '0%' }}
              animate={{ width: `${pct}%` }}
              transition={{ duration: 0.65, ease: OT_EASE }}
              className="relative h-full overflow-hidden rounded-full bg-gradient-to-r from-[var(--royal-deep)] via-[var(--royal)] to-[var(--gold-bright)]"
            />
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--muted)]">
            <span className="font-semibold text-[var(--text2)]">{faseTexto}</span>
            <span className="inline-flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5" />
              Pesquisando há <strong className="font-mono-num text-[var(--text)]">{segundos}s</strong>
            </span>
          </div>
        </motion.div>

        <div className="grid w-full grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {LOJAS_META.map((loja, idx) => {
            const info = lojas[loja.key] || { status: 'pending', count: 0 };
            const st = jobStatus === 'done' && info.status === 'running' ? 'done' : info.status;
            const isRunning = st === 'running';
            const isDone = st === 'done';
            const isErr = st === 'error' || st === 'erro' || st === 'blocked';

            return (
              <motion.div
                key={loja.key}
                layout
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.36, delay: 0.04 * idx, ease: OT_EASE }}
                whileHover={{ y: -2 }}
                className={`relative overflow-hidden rounded-xl border p-3.5 shadow-[var(--shadow-sm)] transition-colors ${
                  isDone
                    ? 'border-emerald-500/30 bg-[var(--teal-lt)]/50'
                    : isRunning
                    ? 'border-emerald-500/40 bg-[var(--ice)]'
                    : isErr
                    ? 'border-red-500/30 bg-[var(--danger-lt)]/60'
                    : 'border-[var(--border)] bg-[var(--surface)]'
                }`}
              >
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <StoreLogo name={loja.nome} logoSlug={loja.logo} size="sm" />
                  {isRunning ? (
                    <Loader2 className="h-4 w-4 animate-spin text-[var(--royal)]" />
                  ) : isDone ? (
                    <Check className="h-4 w-4 text-[var(--teal)]" />
                  ) : isErr ? (
                    <XCircle className="h-4 w-4 text-[var(--danger)]" />
                  ) : (
                    <span className="h-2 w-2 rounded-full bg-[var(--border2)]" />
                  )}
                </div>

                <div className="text-xs font-bold text-[var(--text)]">{loja.nome}</div>
                <div className="mt-1 flex items-center justify-between gap-1 text-[11px] font-semibold">
                  <span
                    className={
                      isDone
                        ? 'text-[var(--teal)]'
                        : isRunning
                        ? 'text-[var(--royal)]'
                        : isErr
                        ? 'text-[var(--danger)]'
                        : 'text-[var(--muted)]'
                    }
                  >
                    {isRunning
                      ? 'Buscando…'
                      : isDone
                      ? 'Concluído'
                      : st === 'blocked'
                      ? 'Bloqueado'
                      : isErr
                      ? 'Erro'
                      : st === 'not_applicable'
                      ? 'Não atende'
                      : st === 'no_relevant'
                      ? 'Sem relevância'
                      : 'Aguardando…'}
                  </span>
                  {isDone && info.count > 0 && (
                    <span className="font-mono-num rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-[var(--teal)]">
                      {info.count} {info.count === 1 ? 'item' : 'itens'}
                    </span>
                  )}
                </div>
                {st === 'blocked' && loja.key === 'amazon' && (
                  <a
                    href={`https://www.amazon.com.br/s?k=${encodeURIComponent(produto)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-bold text-[var(--danger)] underline"
                  >
                    Abrir busca <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </motion.div>
            );
          })}
        </div>
      </div>
    </PageMotion>
  );
}
