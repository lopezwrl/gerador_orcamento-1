import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, LayoutGroup, motion } from 'framer-motion';
import {
  Bell,
  Box,
  Building2,
  CheckCircle2,
  ClipboardList,
  Home,
  LogOut,
  Menu,
  Moon,
  PieChart,
  Search,
  Shield,
  ShoppingCart,
  Sun,
  TrendingUp,
  User,
  Users,
  X,
} from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { apiPost } from '../lib/api';
import { OT_EASE, OT_SPRING } from './MotionPrimitives';

export type SessionInfo = {
  require_login: boolean;
  authenticated: boolean;
  operador_nome: string;
  user: {
    id: number;
    nome: string;
    email: string;
    papel: string;
    departamento_id: number | null;
    departamento_nome: string | null;
  } | null;
  carrinho_count: number;
  alertas_nao_lidos: number;
  empresarial_ativa: boolean;
  total_lojas: number;
  csrf_token?: string;
};

type NavItem = {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  match: (path: string) => boolean;
  badge?: number;
  badgeAlert?: boolean;
  group: 'main' | 'mgmt';
};

export function AppShell({
  sessionInfo,
  onRefreshSession,
  theme,
  onToggleTheme,
  children,
}: {
  sessionInfo: SessionInfo;
  onRefreshSession: () => Promise<void>;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  children: React.ReactNode;
}) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [hovered, setHovered] = useState<string | null>(null);
  const [cornerOpen, setCornerOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState('');
  const cornerRef = useRef<HTMLDivElement | null>(null);
  const paletteInputRef = useRef<HTMLInputElement | null>(null);
  const papel = sessionInfo.user?.papel || 'usuario';
  const isFocusRoute =
    pathname.startsWith('/aguardando/') ||
    pathname.startsWith('/resultado/') ||
    pathname.startsWith('/rever/');

  useEffect(() => {
    setCornerOpen(false);
    setHovered(null);
    setPaletteOpen(false);
  }, [pathname]);

  useEffect(() => {
    const onGlobalKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
        setPaletteQuery('');
      } else if (e.key === 'Escape') {
        setPaletteOpen(false);
      }
    };
    window.addEventListener('keydown', onGlobalKey);
    return () => window.removeEventListener('keydown', onGlobalKey);
  }, []);

  useEffect(() => {
    if (paletteOpen) {
      requestAnimationFrame(() => paletteInputRef.current?.focus());
    }
  }, [paletteOpen]);

  useEffect(() => {
    if (!cornerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCornerOpen(false);
    };
    const onOutside = (e: PointerEvent) => {
      if (cornerRef.current && !cornerRef.current.contains(e.target as Node)) {
        setCornerOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onOutside);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onOutside);
    };
  }, [cornerOpen]);

  const items: NavItem[] = [
    {
      to: '/',
      label: 'Dashboard',
      icon: Home,
      match: (p) => p === '/',
      group: 'main',
    },
    {
      to: '/orcamentos',
      label: 'Orçamentos',
      icon: ClipboardList,
      match: (p) => p === '/orcamentos' || (p.startsWith('/orcamento/') && p !== '/orcamento/carrinho'),
      group: 'main',
    },
    {
      to: '/relatorios',
      label: 'Relatórios',
      icon: TrendingUp,
      match: (p) => p === '/relatorios',
      group: 'main',
    },
    {
      to: '/fornecedores/',
      label: 'Fornecedores',
      icon: Users,
      match: (p) => p.startsWith('/fornecedores'),
      group: 'main',
    },
    {
      to: '/orcamento/carrinho',
      label: 'Carrinho',
      icon: ShoppingCart,
      match: (p) => p === '/orcamento/carrinho',
      badge: sessionInfo.carrinho_count,
      group: 'main',
    },
  ];

  if (papel === 'admin' || papel === 'aprovador') {
    items.push({
      to: '/aprovacoes',
      label: 'Aprovações',
      icon: CheckCircle2,
      match: (p) => p.startsWith('/aprovacoes'),
      group: 'mgmt',
    });
  }

  items.push({
    to: '/monitoramentos',
    label: 'Alertas',
    icon: Bell,
    match: (p) => p.startsWith('/monitoramentos'),
    badge: sessionInfo.alertas_nao_lidos,
    badgeAlert: true,
    group: 'mgmt',
  });

  if (sessionInfo.require_login && papel === 'admin') {
    items.push({
      to: '/usuarios',
      label: 'Usuários',
      icon: Shield,
      match: (p) => p.startsWith('/usuarios'),
      group: 'mgmt',
    });
  }

  if (sessionInfo.empresarial_ativa && papel === 'admin') {
    items.push({
      to: '/empresarial/estrutura',
      label: 'Estrutura',
      icon: Building2,
      match: (p) => p.startsWith('/empresarial/estrutura'),
      group: 'mgmt',
    });
  }

  if (sessionInfo.empresarial_ativa && (papel === 'admin' || papel === 'comprador')) {
    items.push({
      to: '/empresarial/relatorios',
      label: 'Empresarial',
      icon: PieChart,
      match: (p) => p.startsWith('/empresarial/relatorios'),
      group: 'mgmt',
    });
  }

  const mainItems = items.filter((i) => i.group === 'main');
  const mgmtItems = items.filter((i) => i.group === 'mgmt');

  const handleLogout = async () => {
    await apiPost('/api/v1/logout');
    await onRefreshSession();
    navigate(sessionInfo.require_login ? '/login' : '/entrar?trocar=1');
  };

  const renderDockGroup = (group: NavItem[], mobile = false) =>
    group.map((item) => {
      const Icon = item.icon;
      const isActive = item.match(pathname);
      const isHighlighted = hovered === item.to || (!hovered && isActive);
      const isExpanded = isActive || hovered === item.to;

      return (
        <motion.div key={item.to} layout transition={OT_SPRING} className="relative">
          <Link
            to={item.to}
            aria-label={item.label}
            onMouseEnter={() => setHovered(item.to)}
            onFocus={() => setHovered(item.to)}
            className={`relative z-10 flex h-10 items-center rounded-xl px-2.5 text-[12.5px] font-semibold transition-colors ${
              isActive || hovered === item.to ? 'text-white' : 'text-white/75 hover:text-white'
            }`}
          >
            {isHighlighted && (
              <motion.span
                layoutId={mobile ? 'dock-pill-mobile' : 'dock-pill-desktop'}
                transition={{ type: 'spring', stiffness: 400, damping: 32 }}
                className="absolute inset-0 -z-10 rounded-xl bg-white/22 shadow-[inset_0_1px_0_rgba(255,255,255,0.3)]"
              />
            )}
            <motion.span
              whileHover={{ scale: 1.15, y: -1 }}
              whileTap={{ scaleX: 1.08, scaleY: 0.88 }}
              transition={OT_SPRING}
              className="grid h-5 w-5 shrink-0 place-items-center"
            >
              <Icon className="h-[18px] w-[18px]" />
            </motion.span>

            <AnimatePresence initial={false}>
              {isExpanded && (
                <motion.span
                  initial={{ width: 0, opacity: 0, marginLeft: 0 }}
                  animate={{ width: 'auto', opacity: 1, marginLeft: 8 }}
                  exit={{ width: 0, opacity: 0, marginLeft: 0 }}
                  transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                  className="overflow-hidden whitespace-nowrap"
                >
                  {item.label}
                </motion.span>
              )}
            </AnimatePresence>

            {Boolean(item.badge) && (
              <motion.span
                key={item.badge}
                initial={{ scale: 0.6 }}
                animate={{ scale: 1 }}
                transition={OT_SPRING}
                className={`ml-1.5 rounded-full px-1.5 py-0.5 font-mono-num text-[10px] font-extrabold leading-none ${
                  item.badgeAlert ? 'bg-amber-400 text-[#042019]' : 'bg-white text-[#042019]'
                }`}
              >
                {item.badge}
              </motion.span>
            )}
          </Link>
        </motion.div>
      );
    });

  const headerBg = 'var(--brand-grad)';

  const totalNotifs = (sessionInfo.carrinho_count || 0) + (sessionInfo.alertas_nao_lidos || 0);

  return (
    <div className="flex min-h-screen flex-col">
      <AnimatePresence mode="wait" initial={false}>
        {isFocusRoute ? (
          <motion.div
            key="minimal-corner-nav"
            initial={{ opacity: 0, x: -12, scale: 0.94 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: -10, scale: 0.94 }}
            transition={{ duration: 0.25, ease: OT_EASE }}
            className="pointer-events-none sticky top-3 z-40 flex items-start justify-start px-4 md:px-7"
          >
            <div ref={cornerRef} className="pointer-events-auto relative">
              <div
                style={{ background: headerBg }}
                className="flex items-center gap-1 rounded-2xl border border-white/18 p-1 text-white shadow-[0_10px_28px_-8px_rgba(4,32,25,0.48)] backdrop-blur-md"
              >
                <Link
                  to="/"
                  title="Voltar ao início"
                  aria-label="Início"
                  className="grid h-8 w-8 place-items-center rounded-xl bg-white/15 text-white transition hover:bg-white/25"
                >
                  <Box className="h-4 w-4" />
                </Link>

                <button
                  type="button"
                  onClick={() => setCornerOpen((v) => !v)}
                  aria-expanded={cornerOpen}
                  aria-label={cornerOpen ? 'Fechar menu' : 'Abrir menu'}
                  className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-xl px-2.5 text-xs font-bold text-white/90 transition hover:bg-white/15 hover:text-white"
                >
                  {cornerOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
                  <span className="hidden sm:inline">Menu</span>
                  {totalNotifs > 0 && (
                    <span className="font-mono-num rounded-full bg-white px-1.5 py-0.5 text-[10px] font-extrabold leading-none text-[#042019]">
                      {totalNotifs}
                    </span>
                  )}
                </button>
              </div>

              <AnimatePresence>
                {cornerOpen && (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.94, y: -6 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.94, y: -6 }}
                    transition={OT_SPRING}
                    className="absolute top-[calc(100%+8px)] left-0 w-60 origin-top-left rounded-2xl border border-[var(--border)] bg-[var(--surface)]/95 p-2 text-[var(--text)] shadow-[var(--shadow-lg)] backdrop-blur-md"
                  >
                    <div className="flex flex-col gap-0.5">
                      {items.map((item) => {
                        const Icon = item.icon;
                        const active = item.match(pathname);
                        return (
                          <Link
                            key={item.to}
                            to={item.to}
                            onClick={() => setCornerOpen(false)}
                            className={`flex items-center justify-between rounded-xl px-3 py-2 text-xs font-semibold transition ${
                              active
                                ? 'bg-[var(--ice)] text-[var(--royal)]'
                                : 'text-[var(--text2)] hover:bg-[var(--surface2)]'
                            }`}
                          >
                            <span className="flex items-center gap-2.5">
                              <Icon className="h-4 w-4 shrink-0" />
                              {item.label}
                            </span>
                            {Boolean(item.badge) && (
                              <span
                                className={`font-mono-num rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none ${
                                  item.badgeAlert ? 'bg-red-500 text-white' : 'bg-[var(--royal)] text-white'
                                }`}
                              >
                                {item.badge}
                              </span>
                            )}
                          </Link>
                        );
                      })}
                    </div>

                    <div className="mt-2 flex items-center justify-between gap-2 border-t border-[var(--border)] pt-2">
                      {!sessionInfo.require_login ? (
                        <button
                          type="button"
                          onClick={() => {
                            setCornerOpen(false);
                            navigate('/entrar?trocar=1');
                          }}
                          className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded-xl bg-[var(--surface2)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--text2)] hover:text-[var(--royal)]"
                        >
                          <User className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">{sessionInfo.operador_nome || 'Operador'}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={handleLogout}
                          className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-red-600/10 px-2.5 py-1.5 text-[11px] font-semibold text-red-600 hover:bg-red-600/20"
                        >
                          <LogOut className="h-3.5 w-3.5" /> Sair
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={onToggleTheme}
                        aria-label={theme === 'dark' ? 'Mudar para tema claro' : 'Mudar para tema escuro'}
                        className="grid h-8 w-8 shrink-0 cursor-pointer place-items-center rounded-xl border border-[var(--border)] bg-[var(--surface2)] text-[var(--text2)] hover:text-[var(--royal)]"
                      >
                        {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </motion.div>
        ) : (
          <motion.header
            key="full-center-nav"
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.25, ease: OT_EASE }}
            className="sticky top-3 z-40 px-4 md:px-7"
          >
            <div
              className="mx-auto grid max-w-[1360px] grid-cols-[1fr_auto] items-center gap-4 rounded-2xl border border-white/15 px-4 py-2.5 text-white shadow-[0_12px_32px_-10px_rgba(4,32,25,0.45)] lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]"
              style={{ background: headerBg }}
            >
              <Link to="/" className="flex items-center gap-2.5 justify-self-start text-white no-underline">
                <span className="grid h-9 w-9 place-items-center rounded-xl bg-white/15">
                  <Box className="h-5 w-5" />
                </span>
                <span className="flex flex-col leading-tight">
                  <b className="text-[15px] font-extrabold tracking-wider">ORÇATECH</b>
                  <small className="hidden text-[10px] font-medium text-white/75 sm:block">
                    Gestão de Cotações
                  </small>
                </span>
              </Link>

              <LayoutGroup id="desktop-dock">
                <nav
                  aria-label="Menu principal"
                  onMouseLeave={() => setHovered(null)}
                  className="hidden items-center gap-1 justify-self-center rounded-2xl border border-white/15 bg-white/10 p-1 backdrop-blur-md lg:flex"
                >
                  {renderDockGroup(mainItems)}
                  <span className="mx-1 h-5 w-px bg-white/20" aria-hidden="true" />
                  {renderDockGroup(mgmtItems)}
                </nav>
              </LayoutGroup>

              <div className="flex items-center gap-2 justify-self-end">
                <motion.button
                  whileHover={{ y: -1 }}
                  whileTap={{ scale: 0.95 }}
                  type="button"
                  onClick={() => {
                    setPaletteQuery('');
                    setPaletteOpen(true);
                  }}
                  title="Busca rápida (Ctrl+K)"
                  aria-label="Abrir busca rápida"
                  className="hidden h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-2.5 text-xs font-semibold text-white/90 transition hover:bg-white/20 sm:inline-flex"
                >
                  <Search className="h-3.5 w-3.5" />
                  <kbd className="font-mono-num text-[10px] opacity-80">Ctrl+K</kbd>
                </motion.button>

                {!sessionInfo.require_login && (
                  <motion.button
                    whileHover={{ y: -1 }}
                    whileTap={{ scale: 0.95 }}
                    type="button"
                    onClick={() => navigate('/entrar?trocar=1')}
                    title="Operador atual (auditoria) · clique para trocar"
                    className="flex h-9 max-w-[165px] cursor-pointer items-center gap-2 rounded-xl border border-white/20 bg-white/15 px-3 text-xs font-semibold text-white transition hover:bg-white/25"
                  >
                    <User className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{sessionInfo.operador_nome || 'Operador'}</span>
                  </motion.button>
                )}

                <motion.button
                  whileHover={{ y: -1 }}
                  whileTap={{ scaleX: 1.08, scaleY: 0.9 }}
                  type="button"
                  onClick={onToggleTheme}
                  aria-label={theme === 'dark' ? 'Mudar para tema claro' : 'Mudar para tema escuro'}
                  className="grid h-9 w-9 cursor-pointer place-items-center rounded-xl border border-white/20 bg-white/15 text-white transition hover:bg-white/25"
                >
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.span
                      key={theme}
                      initial={{ rotate: -140, scale: 0.5, opacity: 0 }}
                      animate={{ rotate: 0, scale: 1, opacity: 1 }}
                      exit={{ rotate: 140, scale: 0.5, opacity: 0 }}
                      transition={{ duration: 0.25 }}
                    >
                      {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                    </motion.span>
                  </AnimatePresence>
                </motion.button>

                {sessionInfo.require_login && sessionInfo.authenticated && (
                  <motion.button
                    whileHover={{ y: -1 }}
                    whileTap={{ scale: 0.94 }}
                    type="button"
                    onClick={handleLogout}
                    className="flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-white/20 bg-red-600/85 px-3 text-xs font-semibold text-white transition hover:bg-red-600"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Sair
                  </motion.button>
                )}
              </div>
            </div>
          </motion.header>
        )}
      </AnimatePresence>

      <main
        className={`mx-auto w-full max-w-[1360px] flex-1 px-4 md:px-7 ${
          isFocusRoute ? 'pt-4 pb-12' : 'pt-6 pb-24 lg:pb-14'
        }`}
      >
        {children}
      </main>

      {!isFocusRoute && (
        <LayoutGroup id="mobile-dock">
          <nav
            aria-label="Menu móvel"
            className="fixed inset-x-3 bottom-3 z-40 flex snap-x snap-mandatory items-center gap-1 overflow-x-auto rounded-2xl border border-white/20 bg-[#042019]/95 p-1.5 shadow-[0_14px_36px_rgba(4,32,25,0.5)] backdrop-blur-md lg:hidden [&>*]:snap-start"
          >
            {renderDockGroup(items, true)}
          </nav>
        </LayoutGroup>
      )}

      <AnimatePresence>
        {paletteOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={() => setPaletteOpen(false)}
            className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/55 p-4 pt-20 backdrop-blur-sm"
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label="Busca rápida"
              initial={{ opacity: 0, scale: 0.95, y: -10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: -8 }}
              transition={OT_SPRING}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-lg origin-top overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] shadow-[var(--shadow-lg)]"
            >
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const termo = paletteQuery.trim();
                  if (!termo) return;
                  setPaletteOpen(false);
                  const res = await apiPost<{ ok: boolean; job_id: string }>('/api/v1/buscar', {
                    produto: termo,
                    solicitante: sessionInfo.operador_nome || sessionInfo.user?.nome || '',
                  });
                  navigate(`/aguardando/${res.job_id}`);
                }}
                className="flex items-center gap-2.5 border-b border-[var(--border)] px-4 py-3"
              >
                <Search className="h-4 w-4 text-[var(--royal)]" />
                <input
                  ref={paletteInputRef}
                  type="text"
                  value={paletteQuery}
                  onChange={(e) => setPaletteQuery(e.target.value)}
                  placeholder="Buscar produto agora (Enter) ou escolher aba…"
                  className="min-w-0 flex-1 bg-transparent text-sm text-[var(--text)] outline-none"
                />
                <button
                  type="button"
                  onClick={() => setPaletteOpen(false)}
                  aria-label="Fechar busca rápida"
                  className="rounded-md bg-[var(--surface2)] px-2 py-0.5 text-[10px] font-bold text-[var(--muted)]"
                >
                  ESC
                </button>
              </form>
              <div className="max-h-72 overflow-y-auto p-2">
                {items
                  .filter((it) => !paletteQuery.trim() || it.label.toLowerCase().includes(paletteQuery.toLowerCase()))
                  .map((it) => {
                    const Icon = it.icon;
                    return (
                      <Link
                        key={it.to}
                        to={it.to}
                        onClick={() => setPaletteOpen(false)}
                        className="flex items-center justify-between rounded-xl px-3 py-2 text-xs font-semibold text-[var(--text2)] hover:bg-[var(--ice)] hover:text-[var(--royal)]"
                      >
                        <span className="flex items-center gap-2.5">
                          <Icon className="h-4 w-4" />
                          Ir para {it.label}
                        </span>
                        <span className="text-[10px] text-[var(--muted)]">{it.to}</span>
                      </Link>
                    );
                  })}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
