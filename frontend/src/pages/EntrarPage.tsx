import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, Box, Eye, EyeOff, Lock, Mail, Moon, Sun, User } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { apiPost } from '../lib/api';
import { OT_EASE, OT_SPRING } from '../components/MotionPrimitives';
import type { SessionInfo } from '../components/AppShell';

const LOJAS = [
  'Mercado Livre',
  'KaBuM',
  'Amazon',
  'Terabyte',
  'Americanas',
  'iBytes',
  'Gshield',
  'AliExpress',
  'Fast Shop',
  'Gigantec',
];

const SERIES = [
  [0.4, 0.1, 1.1, 0.0, 0.05, 2.3, 1.3],
  [0.48, 0.09, 0.9, 1.7, 0.06, 2.9, 0.4],
  [0.34, 0.11, 1.3, 3.1, 0.05, 2.1, 2.2],
  [0.56, 0.08, 1.0, 0.9, 0.07, 2.6, 4.1],
  [0.44, 0.1, 0.8, 2.4, 0.05, 3.1, 5.0],
  [0.62, 0.09, 1.2, 4.2, 0.06, 2.4, 3.3],
  [0.38, 0.12, 0.95, 5.3, 0.04, 2.8, 1.9],
  [0.52, 0.1, 1.05, 1.2, 0.06, 2.2, 0.8],
];

function LivePriceChart() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [precoMin, setPrecoMin] = useState('R$ 2.180,00');

  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    const ctx = cv.getContext('2d');
    if (!ctx) return;

    let raf = 0;
    let w = 0;
    let h = 0;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = cv.clientWidth;
      h = cv.clientHeight;
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const valor = (i: number, x: number, t: number) => {
      const s = SERIES[i];
      const u = x * 0.014 + t * 0.55;
      let v = s[0] + s[1] * Math.sin(u * s[2] + s[3]) + s[4] * Math.sin(u * s[5] + s[6]);
      v = 0.5 + (v - 0.5) * 1.8;
      return Math.max(0.08, Math.min(0.92, v));
    };

    const envelope = (x: number, t: number) => {
      let m = 0;
      for (let i = 0; i < SERIES.length; i++) {
        const v = valor(i, x, t);
        if (v > m) m = v;
      }
      return m;
    };

    const start = performance.now();
    let lastLabel = 0;

    const frame = (now: number) => {
      const t = (now - start) / 1000;
      const revelar = Math.min(1, t / 0.85);
      ctx.clearRect(0, 0, w, h);

      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 5]);
      for (let g = 1; g <= 3; g++) {
        const gy = Math.round((h * g) / 4) + 0.5;
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(w, gy);
        ctx.stroke();
      }
      ctx.restore();

      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, w * revelar, h);
      ctx.clip();

      const yPx = (v: number) => 8 + v * (h - 16);
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';

      for (let i = 0; i < SERIES.length; i++) {
        ctx.beginPath();
        for (let x = 0; x <= w; x += 4) {
          const y = yPx(valor(i, x, t));
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = `rgba(110, 231, 183, ${0.22 + (i % 4) * 0.05})`;
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }

      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, 'rgba(245, 184, 0, 0.28)');
      grad.addColorStop(1, 'rgba(245, 184, 0, 0)');
      ctx.beginPath();
      for (let x = 0; x <= w; x += 4) {
        const y = yPx(envelope(x, t));
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.lineTo(w, h);
      ctx.lineTo(0, h);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();

      ctx.beginPath();
      for (let x = 0; x <= w; x += 4) {
        const y = yPx(envelope(x, t));
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2.4;
      ctx.stroke();
      ctx.restore();

      if (now - lastLabel > 220) {
        lastLabel = now;
        const val = envelope(w * 0.78, t);
        const preco = Math.round((3400 - val * 1300) / 10) * 10;
        setPrecoMin(
          preco.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2 })
        );
      }

      raf = requestAnimationFrame(frame);
    };

    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
    };
  }, []);

  return (
    <div className="w-full max-w-[460px] rounded-2xl border border-white/15 bg-[#041d16]/75 p-5 shadow-2xl backdrop-blur-md">
      <div className="mb-3 flex items-end justify-between gap-3">
        <div>
          <div className="text-[11px] font-semibold text-white/65">Menor preço agora</div>
          <div className="font-mono-num text-2xl font-extrabold text-[#fbbf24]">{precoMin}</div>
        </div>
        <span className="inline-flex items-center gap-2 rounded-full border border-emerald-400/35 bg-emerald-400/15 px-3 py-1 text-[11px] font-bold text-white">
          <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" />10 lojas ao vivo
        </span>
      </div>
      <canvas ref={canvasRef} className="block h-[148px] w-full" />
    </div>
  );
}

export function EntrarPage({
  sessionInfo,
  onSuccess,
  theme,
  onToggleTheme,
}: {
  sessionInfo: SessionInfo;
  onSuccess: () => Promise<void>;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const modoEntrada = !sessionInfo.require_login;

  const [nome, setNome] = useState(sessionInfo.operador_nome || '');
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [mostrarSenha, setMostrarSenha] = useState(false);
  const [loading, setLoading] = useState(false);
  const [erro, setErro] = useState('');
  const [recentes, setRecentes] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem('ot:operadores') || '[]').slice(0, 4);
    } catch {
      return [];
    }
  });

  const submit = async (overrideNome?: string) => {
    setErro('');
    setLoading(true);
    try {
      if (modoEntrada) {
        const valor = (overrideNome ?? nome).trim();
        const res = await apiPost<{ ok: boolean; next: string }>('/api/v1/entrar', {
          nome: valor,
          next: params.get('next') || '/',
        });
        try {
          const updated = [valor, ...recentes.filter((n) => n !== valor)].slice(0, 5);
          localStorage.setItem('ot:operadores', JSON.stringify(updated));
          setRecentes(updated);
        } catch {}
        await onSuccess();
        navigate(res.next || '/');
      } else {
        const res = await apiPost<{ ok: boolean; next: string }>('/api/v1/login', {
          email,
          senha,
          next: params.get('next') || '/',
        });
        await onSuccess();
        navigate(res.next || '/');
      }
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível entrar.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="grid min-h-screen grid-cols-1 lg:grid-cols-[1.05fr_1fr]">
      <aside
        style={{ background: 'var(--brand-grad)' }}
        className="relative flex flex-col justify-between overflow-hidden px-8 py-10 text-white shadow-xl lg:px-14"
      >
        <div
          className="pointer-events-none absolute inset-0 opacity-20"
          style={{
            backgroundImage:
              'linear-gradient(rgba(255,255,255,0.18) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.18) 1px, transparent 1px)',
            backgroundSize: '40px 40px',
          }}
        />
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, ease: OT_EASE }}
          className="relative z-10 flex items-center gap-3"
        >
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-white/15">
            <Box className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-lg font-extrabold tracking-widest">ORÇATECH</h2>
            <p className="text-xs text-white/75">Gestão de Cotações</p>
          </div>
        </motion.div>

        <div className="relative z-10 my-8 flex flex-col gap-7">
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.08, ease: OT_EASE }}
            className="hidden sm:block"
          >
            <LivePriceChart />
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.16, ease: OT_EASE }}
            className="max-w-[460px]"
          >
            <h1 className="text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl">
              Todas as lojas, um só orçamento.
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-white/75">
              Compare preços em 10 lojas de tecnologia, monte o carrinho com vários fornecedores e gere o PDF pronto para aprovação.
            </p>
          </motion.div>

          <div className="hidden max-w-[500px] flex-wrap gap-2 sm:flex">
            {LOJAS.map((loja, i) => (
              <motion.span
                key={loja}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.35, delay: 0.2 + i * 0.04, ease: OT_EASE }}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-semibold text-white/85"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                {loja}
              </motion.span>
            ))}
          </div>
        </div>

        <div className="relative z-10 text-[11px] text-white/45">
          OrçaTech v2.0 · <span className="font-semibold text-white/70">ORÇATECH</span>
        </div>
      </aside>

      <main className="relative flex items-center justify-center px-6 py-12">
        <motion.button
          whileHover={{ y: -2 }}
          whileTap={{ scale: 0.92 }}
          type="button"
          onClick={onToggleTheme}
          aria-label="Alternar tema"
          className="absolute top-6 right-6 grid h-10 w-10 cursor-pointer place-items-center rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] shadow-[var(--shadow-sm)]"
        >
          {theme === 'dark' ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4" />}
        </motion.button>

        <motion.div
          initial={{ opacity: 0, y: 20, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.45, delay: 0.1, ease: OT_EASE }}
          className="w-full max-w-[430px] rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-8 shadow-[var(--shadow-lg)]"
        >
          <h2 className="text-2xl font-extrabold tracking-tight text-[var(--text)]">
            {modoEntrada ? 'Entrar no OrçaTech' : 'Bem-vindo de volta'}
          </h2>
          <p className="mt-2 text-[13.5px] text-[var(--muted2)]">
            {modoEntrada
              ? 'Informe seu nome para registrar a autoria das cotações e aprovações.'
              : 'Entre com sua conta para continuar.'}
          </p>

          {erro && (
            <motion.div
              initial={{ opacity: 0, x: -8 }}
              animate={{ opacity: 1, x: [0, -5, 5, 0] }}
              transition={{ duration: 0.3 }}
              className="mt-5 rounded-xl border border-red-500/25 bg-[var(--danger-lt)] px-3.5 py-2.5 text-xs font-semibold text-[var(--danger)]"
            >
              {erro}
            </motion.div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
            className="mt-6 flex flex-col gap-4"
          >
            {modoEntrada ? (
              <>
                <div>
                  <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-[var(--muted2)]">
                    Seu nome (auditoria)
                  </label>
                  <div className="relative">
                    <User className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
                    <input
                      type="text"
                      value={nome}
                      onChange={(e) => setNome(e.target.value)}
                      placeholder="Ex: Maria Silva"
                      required
                      autoFocus
                      className="ot-input pl-10!"
                    />
                  </div>
                </div>
                {recentes.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {recentes.map((r) => (
                      <motion.button
                        key={r}
                        type="button"
                        whileHover={{ y: -2 }}
                        whileTap={{ scale: 0.94 }}
                        transition={OT_SPRING}
                        onClick={() => {
                          setNome(r);
                          void submit(r);
                        }}
                        className="cursor-pointer rounded-full border border-[var(--border)] bg-[var(--surface2)] px-3 py-1 text-xs font-semibold text-[var(--text2)] transition hover:border-[var(--royal)] hover:bg-[var(--ice)] hover:text-[var(--royal)]"
                      >
                        {r}
                      </motion.button>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <>
                <div>
                  <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-[var(--muted2)]">
                    E-mail
                  </label>
                  <div className="relative">
                    <Mail className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="voce@empresa.com.br"
                      required
                      autoFocus
                      className="ot-input pl-10!"
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-[var(--muted2)]">
                    Senha
                  </label>
                  <div className="relative">
                    <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
                    <input
                      type={mostrarSenha ? 'text' : 'password'}
                      value={senha}
                      onChange={(e) => setSenha(e.target.value)}
                      placeholder="Digite sua senha"
                      required
                      className="ot-input pr-11! pl-10!"
                    />
                    <button
                      type="button"
                      onClick={() => setMostrarSenha((s) => !s)}
                      className="absolute top-1/2 right-2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-lg text-[var(--muted)] hover:bg-[var(--surface3)] hover:text-[var(--royal)]"
                    >
                      {mostrarSenha ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
              </>
            )}

            <motion.button
              whileHover={{ y: -2 }}
              whileTap={{ scale: 0.97 }}
              transition={OT_SPRING}
              disabled={loading}
              type="submit"
              className="ot-brand-btn group mt-2 flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm font-bold text-white transition disabled:opacity-70"
            >
              <span>{loading ? 'Entrando…' : modoEntrada ? 'Acessar sistema' : 'Entrar'}</span>
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
            </motion.button>
          </form>

          <div className="mt-6 border-t border-dashed border-[var(--border)] pt-4 text-center text-xs text-[var(--muted2)]">
            {modoEntrada
              ? 'Sem senha ou cadastro: seu nome fica vinculado às cotações desta sessão.'
              : 'Não tem acesso? Peça a um administrador para criar sua conta.'}
          </div>
        </motion.div>
      </main>
    </div>
  );
}
