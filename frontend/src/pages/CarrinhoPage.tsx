import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeft, Bell, Image as ImageIcon, Minus, Plus, ShoppingCart, Trash2 } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { apiGet, apiPost } from '../lib/api';
import { brl } from '../lib/format';
import { AnimatedNumber, ListSkeleton, OT_EASE, OT_SPRING, PageHeader, PageMotion, StoreLogo } from '../components/MotionPrimitives';
import { useToast } from '../components/ToastContext';
import type { SessionInfo } from '../components/AppShell';

type CartItem = {
  id: number;
  quantidade: number;
  preco_unitario: number;
  subtotal: number;
  frete: number;
  nome_produto: string;
  termo_busca: string;
  fornecedor_nome: string;
  imagem: string;
  link: string;
};

type CartResponse = {
  orcamento: {
    id: number;
    numero: string;
    total: number;
    itens: CartItem[];
  } | null;
  empresarial_ativa: boolean;
  departamentos: { id: number; codigo: string; nome: string }[];
  centros_custo: {
    id: number;
    codigo: string;
    nome: string;
    departamento_id: number;
    departamento_codigo: string;
    limite_gasto: number;
  }[];
};

export function CarrinhoPage({
  sessionInfo,
  onRefreshSession,
}: {
  sessionInfo: SessionInfo;
  onRefreshSession: () => Promise<void>;
}) {
  const navigate = useNavigate();
  const { pushToast } = useToast();

  const [data, setData] = useState<CartResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [changedId, setChangedId] = useState<number | null>(null);
  const [monitorId, setMonitorId] = useState<number | null>(null);

  const [solicitante, setSolicitante] = useState(sessionInfo.operador_nome || sessionInfo.user?.nome || '');
  const [condicoes, setCondicoes] = useState('');
  const [observacoes, setObservacoes] = useState('');
  const [depId, setDepId] = useState('');
  const [ccId, setCcId] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const load = () => {
    apiGet<CartResponse>('/api/v1/carrinho')
      .then((d) => setData(d))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const centrosFiltrados = useMemo(
    () => (data?.centros_custo || []).filter((c) => !depId || String(c.departamento_id) === depId),
    [data, depId]
  );

  const updateQty = async (itemId: number, novaQtd: number) => {
    if (novaQtd < 1) return;
    const prevSnapshot = data;
    // UI otimista (Limite de Doherty < 400ms)
    setData((cur) => {
      if (!cur?.orcamento) return cur;
      const itens = cur.orcamento.itens.map((it) =>
        it.id === itemId ? { ...it, quantidade: novaQtd, subtotal: it.preco_unitario * novaQtd + it.frete } : it
      );
      const total = itens.reduce((acc, it) => acc + it.subtotal, 0);
      return { ...cur, orcamento: { ...cur.orcamento, itens, total } };
    });
    setChangedId(itemId);
    setTimeout(() => setChangedId((cur) => (cur === itemId ? null : cur)), 750);
    setBusyId(itemId);
    try {
      const res = await apiPost<CartResponse>(`/api/v1/carrinho/item/${itemId}/quantidade`, {
        quantidade: novaQtd,
      });
      setData((prev) => (prev ? { ...prev, orcamento: res.orcamento } : prev));
      await onRefreshSession();
    } catch (err) {
      setData(prevSnapshot);
      pushToast({ title: err instanceof Error ? err.message : 'Erro ao atualizar', type: 'erro' });
    } finally {
      setBusyId(null);
    }
  };

  const removerItem = async (itemId: number) => {
    setBusyId(itemId);
    try {
      const res = await apiPost<CartResponse>(`/api/v1/carrinho/item/${itemId}/remover`);
      setData((prev) => (prev ? { ...prev, orcamento: res.orcamento } : prev));
      await onRefreshSession();
      pushToast({ title: 'Item removido do carrinho', type: 'sucesso' });
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : 'Erro ao remover', type: 'erro' });
    } finally {
      setBusyId(null);
    }
  };

  const finalizar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    try {
      const res = await apiPost<{ ok: boolean; orcamento_id: number }>('/api/v1/carrinho/finalizar', {
        solicitante,
        condicoes_comerciais: condicoes,
        observacoes,
        departamento_id: depId || null,
        centro_custo_id: ccId || null,
      });
      await onRefreshSession();
      pushToast({ title: 'Orçamento enviado para aprovação', type: 'sucesso' });
      navigate(`/orcamento/${res.orcamento_id}`);
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Não foi possível finalizar',
        type: 'erro',
      });
      setSubmitting(false);
    }
  };

  const criarMonitor = async (e: React.FormEvent<HTMLFormElement>, item: CartItem) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    try {
      const res = await apiPost<{ ok: boolean; msg: string }>('/api/v1/monitoramentos', {
        termo_busca: item.termo_busca || item.nome_produto,
        nome_modelo: item.nome_produto,
        fornecedor: item.fornecedor_nome,
        link: item.link,
        preco_referencia: item.preco_unitario,
        gatilho_percentual: String(fd.get('gatilho_percentual') || ''),
        gatilho_valor: String(fd.get('gatilho_valor') || ''),
      });
      setMonitorId(null);
      pushToast({ title: res.msg || 'Monitoramento criado', type: 'sucesso' });
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : 'Erro ao monitorar', type: 'erro' });
    }
  };

  const orc = data?.orcamento;

  return (
    <PageMotion>
      <PageHeader
        icon={<ShoppingCart className="h-5 w-5" />}
        title="Carrinho de Orçamento"
        subtitle="Confira os itens selecionados e envie para aprovação."
        actions={
          <>
            <Link
              to="/fornecedores/"
              className="inline-flex h-10 items-center rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 text-xs font-semibold text-[var(--text2)] transition hover:border-[var(--royal)] hover:text-[var(--royal)]"
            >
              Fornecedores
            </Link>
            <Link
              to="/"
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 text-xs font-semibold text-[var(--text2)] transition hover:border-[var(--royal)] hover:text-[var(--royal)]"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Continuar pesquisando
            </Link>
          </>
        }
      />

      {loading ? (
        <ListSkeleton rows={3} />
      ) : !orc || !orc.itens.length ? (
        <div className="ot-card py-14 text-center text-sm text-[var(--muted2)]">
          Seu carrinho está vazio.
          <br />
          Pesquise um produto e clique em <strong>"Carrinho"</strong> nos resultados.
        </div>
      ) : (
        <>
          <div className="flex flex-col gap-3.5">
            <AnimatePresence>
              {orc.itens.map((item, idx) => (
                <motion.article
                  key={item.id}
                  layout
                  initial={{ opacity: 0, y: 16 }}
                  animate={{ opacity: busyId === item.id ? 0.65 : 1, y: 0 }}
                  exit={{ opacity: 0, x: -24, scale: 0.96 }}
                  transition={{ duration: 0.35, delay: idx * 0.04, ease: OT_EASE }}
                  whileHover={{ y: -2 }}
                  className={`ot-card relative flex flex-wrap items-center gap-4 p-5 transition-shadow hover:border-[var(--royal)] hover:shadow-[var(--shadow)] ${
                    monitorId === item.id ? 'z-30' : ''
                  } ${changedId === item.id ? 'ot-changed' : ''}`}
                >
                  <div className="grid h-24 w-24 shrink-0 place-items-center overflow-hidden rounded-xl border border-[var(--border)] bg-white p-2">
                    {item.imagem ? (
                      <img src={item.imagem} alt={item.nome_produto} className="max-h-full max-w-full object-contain" />
                    ) : (
                      <ImageIcon className="h-6 w-6 text-[var(--muted2)]" />
                    )}
                  </div>

                  <div className="min-w-[220px] flex-1">
                    <div className="text-[14.5px] font-bold leading-snug">{item.nome_produto}</div>
                    <div className="mt-1.5 flex items-center gap-2 text-xs text-[var(--muted2)]">
                      <StoreLogo name={item.fornecedor_nome} size="sm" />
                      <span>{item.fornecedor_nome}</span>
                    </div>

                    <div className="relative mt-2.5 inline-block">
                      <button
                        type="button"
                        onClick={() => setMonitorId((cur) => (cur === item.id ? null : item.id))}
                        className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-2.5 py-1 text-xs font-semibold text-[var(--text2)] hover:border-[var(--royal)] hover:text-[var(--royal)]"
                      >
                        <Bell className="h-3 w-3" /> Monitorar preço
                      </button>

                      <AnimatePresence>
                        {monitorId === item.id && (
                          <motion.form
                            initial={{ opacity: 0, scale: 0.92, y: -4 }}
                            animate={{ opacity: 1, scale: 1, y: 0 }}
                            exit={{ opacity: 0, scale: 0.94, y: -4 }}
                            transition={OT_SPRING}
                            onSubmit={(e) => void criarMonitor(e, item)}
                            className="absolute left-0 top-[calc(100%+6px)] z-40 w-64 origin-top-left rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3.5 shadow-[var(--shadow-lg)]"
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
                                const f = e.currentTarget.form;
                                if (f) (f.elements.namedItem('gatilho_valor') as HTMLInputElement).value = '';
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
                                const f = e.currentTarget.form;
                                if (f) (f.elements.namedItem('gatilho_percentual') as HTMLInputElement).value = '';
                              }}
                              className="ot-input h-9! py-1! text-xs!"
                            />
                            <button
                              type="submit"
                              className="mt-2.5 h-9 w-full cursor-pointer rounded-xl bg-[var(--royal)] text-xs font-bold text-white"
                            >
                              Salvar alerta
                            </button>
                          </motion.form>
                        )}
                      </AnimatePresence>
                    </div>
                  </div>

                  <div className="min-w-[130px] text-left sm:text-right">
                    <div className="font-mono-num text-lg font-bold text-[var(--teal)]">
                      <AnimatedNumber value={item.subtotal} currency />
                    </div>
                    <div className="font-mono-num text-xs text-[var(--muted2)]">
                      {brl(item.preco_unitario)} / un.
                    </div>
                  </div>

                  <div className="inline-flex items-center overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface2)]">
                    <motion.button
                      whileTap={{ scaleX: 1.08, scaleY: 0.9 }}
                      type="button"
                      disabled={busyId === item.id || item.quantidade <= 1}
                      onClick={() => void updateQty(item.id, item.quantidade - 1)}
                      aria-label="Diminuir"
                      className="grid h-10 w-10 cursor-pointer place-items-center text-[var(--text2)] transition hover:bg-[var(--ice)] hover:text-[var(--royal)] disabled:opacity-40"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </motion.button>
                    <span className="font-mono-num w-10 text-center text-sm font-bold">
                      {item.quantidade}
                    </span>
                    <motion.button
                      whileTap={{ scaleX: 1.08, scaleY: 0.9 }}
                      type="button"
                      disabled={busyId === item.id}
                      onClick={() => void updateQty(item.id, item.quantidade + 1)}
                      aria-label="Aumentar"
                      className="grid h-10 w-10 cursor-pointer place-items-center text-[var(--text2)] transition hover:bg-[var(--ice)] hover:text-[var(--royal)]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </motion.button>
                  </div>

                  <motion.button
                    whileTap={{ scale: 0.94 }}
                    type="button"
                    disabled={busyId === item.id}
                    onClick={() => void removerItem(item.id)}
                    className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-red-500/25 bg-[var(--danger-lt)] px-3 text-xs font-bold text-[var(--danger)] transition hover:bg-[var(--danger)] hover:text-white"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Remover
                  </motion.button>
                </motion.article>
              ))}
            </AnimatePresence>
          </div>

          <motion.div
            layout
            style={{ background: 'var(--brand-grad)' }}
            className="my-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl px-6 py-5 text-white shadow-[0_12px_30px_-8px_rgba(4,32,25,0.45)]"
          >
            <span className="flex items-center gap-2.5 text-sm font-bold">
              <ShoppingCart className="h-5 w-5" />
              Total do Orçamento · {orc.itens.length} item(ns)
            </span>
            <b className="font-mono-num text-2xl font-extrabold text-[#fbbf24]">
              <AnimatedNumber value={orc.total} currency />
            </b>
          </motion.div>

          <section className="ot-card p-6">
            <h2 className="text-base font-extrabold tracking-tight">Finalizar Orçamento</h2>
            <p className="mt-1 text-xs text-[var(--muted2)]">
              Informe os dados abaixo para registrar o orçamento e gerar o PDF.
            </p>
            <form onSubmit={finalizar} className="mt-5 flex flex-col gap-4">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-[var(--muted2)]">
                    Nome
                  </label>
                  <input
                    type="text"
                    value={solicitante}
                    onChange={(e) => setSolicitante(e.target.value)}
                    placeholder="Seu nome completo"
                    className="ot-input"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-[var(--muted2)]">
                    Condições comerciais
                  </label>
                  <input
                    type="text"
                    value={condicoes}
                    onChange={(e) => setCondicoes(e.target.value)}
                    placeholder="Ex: pagamento em 28 dias, frete incluso"
                    className="ot-input"
                  />
                </div>
              </div>

              {data?.empresarial_ativa && (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-[var(--muted2)]">
                      Departamento
                    </label>
                    <select
                      required
                      value={depId}
                      onChange={(e) => {
                        setDepId(e.target.value);
                        setCcId('');
                      }}
                      className="ot-input"
                    >
                      <option value="">Selecione</option>
                      {data.departamentos.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.codigo} — {d.nome}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-[var(--muted2)]">
                      Centro de custo
                    </label>
                    <select
                      required
                      value={ccId}
                      onChange={(e) => setCcId(e.target.value)}
                      className="ot-input"
                    >
                      <option value="">Selecione</option>
                      {centrosFiltrados.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.departamento_codigo} — {c.codigo} · {c.nome} (limite {brl(c.limite_gasto)})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              <div>
                <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-[var(--muted2)]">
                  Observações (opcional)
                </label>
                <textarea
                  rows={3}
                  value={observacoes}
                  onChange={(e) => setObservacoes(e.target.value)}
                  placeholder="Alguma observação especial?"
                  className="ot-input min-h-[84px] py-2.5!"
                />
              </div>

              <motion.button
                whileHover={{ y: -2 }}
                whileTap={{ scale: 0.98 }}
                disabled={submitting}
                type="submit"
                className="ot-brand-btn min-h-11 w-full cursor-pointer rounded-xl px-5 py-3 text-sm font-bold text-white transition disabled:opacity-70"
              >
                {submitting ? 'Finalizando…' : 'Finalizar Orçamento (gerar PDF)'}
              </motion.button>
            </form>
          </section>
        </>
      )}
    </PageMotion>
  );
}
