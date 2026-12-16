import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, MotionConfig } from 'framer-motion';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { apiGet, setCsrfToken } from './lib/api';
import { AppShell, type SessionInfo } from './components/AppShell';
import { ToastProvider } from './components/ToastContext';
import { EntrarPage } from './pages/EntrarPage';
import { DashboardPage } from './pages/DashboardPage';
import { AguardandoPage } from './pages/AguardandoPage';
import { ResultadosPage } from './pages/ResultadosPage';
import { OrcamentosPage } from './pages/OrcamentosPage';
import { CarrinhoPage } from './pages/CarrinhoPage';
import { OrcamentoDetalhePage } from './pages/OrcamentoDetalhePage';
import { FornecedoresPage } from './pages/FornecedoresPage';
import { RelatoriosPage } from './pages/RelatoriosPage';
import { MonitoramentosPage } from './pages/MonitoramentosPage';
import { AprovacoesPage } from './pages/AprovacoesPage';
import {
  EmpresarialEstruturaPage,
  EmpresarialRelatoriosPage,
  PedidoDetalhePage,
  PedidosOrcamentoPage,
  UsuariosPage,
} from './pages/AdminPages';

function AppRoutes({
  sessionInfo,
  refreshSession,
  theme,
  toggleTheme,
}: {
  sessionInfo: SessionInfo;
  refreshSession: () => Promise<void>;
  theme: 'light' | 'dark';
  toggleTheme: () => void;
}) {
  const location = useLocation();
  const isEntryRoute = location.pathname === '/entrar' || location.pathname === '/login';

  if (!sessionInfo.authenticated && !isEntryRoute) {
    const dest = sessionInfo.require_login ? '/login' : '/entrar';
    const next = encodeURIComponent(`${location.pathname}${location.search}`);
    return <Navigate to={`${dest}?next=${next}`} replace />;
  }

  if (isEntryRoute) {
    return (
      <AnimatePresence mode="wait">
        <Routes location={location} key={location.pathname}>
          <Route
            path="/entrar"
            element={
              <EntrarPage
                sessionInfo={sessionInfo}
                onSuccess={refreshSession}
                theme={theme}
                onToggleTheme={toggleTheme}
              />
            }
          />
          <Route
            path="/login"
            element={
              <EntrarPage
                sessionInfo={sessionInfo}
                onSuccess={refreshSession}
                theme={theme}
                onToggleTheme={toggleTheme}
              />
            }
          />
        </Routes>
      </AnimatePresence>
    );
  }

  return (
    <AppShell
      sessionInfo={sessionInfo}
      onRefreshSession={refreshSession}
      theme={theme}
      onToggleTheme={toggleTheme}
    >
      <AnimatePresence mode="wait">
        <Routes location={location} key={location.pathname}>
          <Route path="/" element={<DashboardPage sessionInfo={sessionInfo} />} />
          <Route path="/aguardando/:jobId" element={<AguardandoPage theme={theme} />} />
          <Route
            path="/resultado/:jobId"
            element={<ResultadosPage mode="job" onRefreshSession={refreshSession} />}
          />
          <Route
            path="/rever/:indice"
            element={<ResultadosPage mode="rever" onRefreshSession={refreshSession} />}
          />
          <Route path="/orcamentos" element={<OrcamentosPage />} />
          <Route
            path="/orcamento/carrinho"
            element={<CarrinhoPage sessionInfo={sessionInfo} onRefreshSession={refreshSession} />}
          />
          <Route path="/orcamento/:id" element={<OrcamentoDetalhePage />} />
          <Route
            path="/fornecedores"
            element={<FornecedoresPage sessionInfo={sessionInfo} onRefreshSession={refreshSession} />}
          />
          <Route
            path="/fornecedores/"
            element={<FornecedoresPage sessionInfo={sessionInfo} onRefreshSession={refreshSession} />}
          />
          <Route path="/relatorios" element={<RelatoriosPage totalLojas={sessionInfo.total_lojas} />} />
          <Route path="/monitoramentos" element={<MonitoramentosPage onRefreshSession={refreshSession} />} />
          <Route path="/aprovacoes" element={<AprovacoesPage />} />
          <Route path="/usuarios" element={<UsuariosPage />} />
          <Route path="/empresarial/estrutura" element={<EmpresarialEstruturaPage />} />
          <Route path="/empresarial/relatorios" element={<EmpresarialRelatoriosPage />} />
          <Route path="/empresarial/orcamentos/:id/pedidos" element={<PedidosOrcamentoPage />} />
          <Route path="/empresarial/pedidos/:id" element={<PedidoDetalhePage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AnimatePresence>
    </AppShell>
  );
}

export function App() {
  const [sessionInfo, setSessionInfo] = useState<SessionInfo | null>(null);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      return localStorage.getItem('tema') === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  const refreshSession = useCallback(async () => {
    const d = await apiGet<SessionInfo>('/api/v1/session');
    if (d.csrf_token) setCsrfToken(d.csrf_token);
    setSessionInfo(d);
  }, []);

  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  const toggleTheme = useCallback(() => {
    setTheme((cur) => {
      const next = cur === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', next);
      try {
        localStorage.setItem('tema', next);
      } catch {}
      return next;
    });
  }, []);

  if (!sessionInfo) {
    return (
      <div className="grid min-h-screen place-items-center bg-[var(--bg)]">
        <div className="h-10 w-10 animate-spin rounded-full border-4 border-[var(--border)] border-t-[var(--royal)]" />
      </div>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <ToastProvider>
        <BrowserRouter>
          <AppRoutes
            sessionInfo={sessionInfo}
            refreshSession={refreshSession}
            theme={theme}
            toggleTheme={toggleTheme}
          />
        </BrowserRouter>
      </ToastProvider>
    </MotionConfig>
  );
}
export default App;
