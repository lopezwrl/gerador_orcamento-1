import React, { useEffect, useMemo, useState } from 'react';
import { LayoutGroup, motion } from 'framer-motion';
import { CheckCircle2, FileText, Globe, Mail, Plus, Search, Store, XCircle } from 'lucide-react';
import { apiGet, apiPost } from '../lib/api';
import { CardGridSkeleton, Modal, OT_EASE, OT_SPRING, PageHeader, PageMotion, StatCard, StoreLogo } from '../components/MotionPrimitives';
import { useToast } from '../components/ToastContext';
import type { SessionInfo } from '../components/AppShell';

type FornecedorItem = {
  id: number;
  nome: string;
  tipo: 'online' | 'manual';
  site: string;
  contato: string;
  ativo: boolean;
  cotacoes_count: number;
  ultima_cotacao: string;
};

export function FornecedoresPage({
  sessionInfo,
  onRefreshSession,
}: {
  sessionInfo: SessionInfo;
  onRefreshSession: () => Promise<void>;
}) {
  const { pushToast } = useToast();
  const isAdmin = sessionInfo.user?.papel === 'admin';

  const [fornecedores, setFornecedores] = useState<FornecedorItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [tipoFiltro, setTipoFiltro] = useState('');
  const [statusFiltro, setStatusFiltro] = useState('');
  const [ordem, setOrdem] = useState('az');
  const [modoLista, setModoLista] = useState(false);

  const [dlgNovo, setDlgNovo] = useState(false);
  const [dlgCotacao, setDlgCotacao] = useState(false);
  const [editItem, setEditItem] = useState<FornecedorItem | null>(null);

  const load = () => {
    apiGet<{ fornecedores: FornecedorItem[] }>('/api/v1/fornecedores')
      .then((d) => setFornecedores(d.fornecedores || []))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const ativos = useMemo(() => fornecedores.filter((f) => f.ativo), [fornecedores]);
  const totalCotacoes = useMemo(
    () => fornecedores.reduce((acc, f) => acc + f.cotacoes_count, 0),
    [fornecedores]
  );

  const visiveis = useMemo(() => {
    const termo = q.trim().toLowerCase();
    return fornecedores
      .filter((f) => {
        const matchQ = !termo || `${f.nome} ${f.site} ${f.contato}`.toLowerCase().includes(termo);
        const matchTipo = !tipoFiltro || f.tipo === tipoFiltro;
        const matchSt =
          !statusFiltro || (statusFiltro === 'ativo' && f.ativo) || (statusFiltro === 'inativo' && !f.ativo);
        return matchQ && matchTipo && matchSt;
      })
      .sort((a, b) => {
        if (ordem === 'za') return b.nome.localeCompare(a.nome);
        if (ordem === 'cot') return b.cotacoes_count - a.cotacoes_count;
        return a.nome.localeCompare(b.nome);
      });
  }, [fornecedores, q, tipoFiltro, statusFiltro, ordem]);

  const criarFornecedor = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    try {
      const res = await apiPost<{ msg: string }>('/api/v1/fornecedores', {
        nome: fd.get('nome'),
        tipo: fd.get('tipo'),
        site: fd.get('site'),
        contato: fd.get('contato'),
      });
      setDlgNovo(false);
      load();
      pushToast({ title: res.msg, type: 'sucesso' });
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : 'Erro ao cadastrar', type: 'erro' });
    }
  };

  const salvarEdicao = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!editItem) return;
    const fd = new FormData(e.currentTarget);
    try {
      const res = await apiPost<{ msg: string }>(`/api/v1/fornecedores/${editItem.id}/editar`, {
        nome: fd.get('nome'),
        tipo: fd.get('tipo'),
        site: fd.get('site'),
        contato: fd.get('contato'),
      });
      setEditItem(null);
      load();
      pushToast({ title: res.msg, type: 'sucesso' });
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : 'Erro ao salvar', type: 'erro' });
    }
  };

  const alternarAtivo = async (id: number) => {
    try {
      const res = await apiPost<{ msg: string }>(`/api/v1/fornecedores/${id}/ativo`);
      setEditItem(null);
      load();
      pushToast({ title: res.msg, type: 'sucesso' });
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : 'Erro ao atualizar', type: 'erro' });
    }
  };

  const lancarCotacaoManual = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    try {
      const res = await apiPost<{ msg: string }>('/api/v1/fornecedores/cotacao-manual', {
        fornecedor_id: fd.get('fornecedor_id'),
        produto_busca: fd.get('produto_busca'),
        nome: fd.get('nome'),
        preco: fd.get('preco'),
        quantidade: fd.get('quantidade'),
        frete: fd.get('frete'),
        prazo_entrega: fd.get('prazo_entrega'),
        forma_pagamento: fd.get('forma_pagamento'),
        link: fd.get('link'),
      });
      setDlgCotacao(false);
      await onRefreshSession();
      load();
      pushToast({
        title: res.msg,
        type: 'sucesso',
        linkTo: '/orcamento/carrinho',
        linkLabel: 'Ver carrinho',
      });
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : 'Erro ao lançar cotação', type: 'erro' });
    }
  };

  return (
    <PageMotion>
      <PageHeader
        icon={<Store className="h-5 w-5" />}
        title="Fornecedores"
        subtitle="Gerencie fornecedores online/manuais e lance cotações diretas no carrinho."
        actions={
          <>
            <LayoutGroup id="forn-vt">
              <div className="inline-flex rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1">
                {[
                  { id: 'grade', label: 'Grade', active: !modoLista },
                  { id: 'lista', label: 'Lista', active: modoLista },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setModoLista(opt.id === 'lista')}
                    className={`relative z-10 cursor-pointer rounded-lg px-3.5 py-1.5 text-xs font-semibold ${
                      opt.active ? 'text-[var(--royal)]' : 'text-[var(--muted)]'
                    }`}
                  >
                    {opt.active && (
                      <motion.span
                        layoutId="forn-vt-pill"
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
              whileTap={{ scale: 0.96 }}
              type="button"
              onClick={() => setDlgCotacao(true)}
              className="h-10 cursor-pointer rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 text-xs font-semibold text-[var(--text2)] transition hover:border-[var(--royal)] hover:text-[var(--royal)]"
            >
              Cotação manual
            </motion.button>

            {isAdmin && (
              <motion.button
                whileTap={{ scale: 0.96 }}
                type="button"
                onClick={() => setDlgNovo(true)}
                className="ot-brand-btn inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-xl px-4 text-xs font-bold text-white"
              >
                <Plus className="h-4 w-4" /> Novo Fornecedor
              </motion.button>
            )}
          </>
        }
      />

      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard icon={<Store className="h-5 w-5" />} label="Total de fornecedores" value={fornecedores.length} delay={0.04} />
        <StatCard icon={<CheckCircle2 className="h-5 w-5" />} label="Ativos" value={ativos.length} tone="teal" delay={0.08} />
        <StatCard icon={<XCircle className="h-5 w-5" />} label="Inativos" value={fornecedores.length - ativos.length} tone="danger" delay={0.12} />
        <StatCard icon={<FileText className="h-5 w-5" />} label="Cotações registradas" value={totalCotacoes} tone="amber" delay={0.16} />
      </div>

      <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_165px_165px_200px]">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar fornecedor…"
            className="ot-input bg-[var(--surface)]! pl-10!"
          />
        </div>
        <select value={tipoFiltro} onChange={(e) => setTipoFiltro(e.target.value)} className="ot-input bg-[var(--surface)]!">
          <option value="">Todos os tipos</option>
          <option value="online">Online</option>
          <option value="manual">Manual</option>
        </select>
        <select value={statusFiltro} onChange={(e) => setStatusFiltro(e.target.value)} className="ot-input bg-[var(--surface)]!">
          <option value="">Todos os status</option>
          <option value="ativo">Ativos</option>
          <option value="inativo">Inativos</option>
        </select>
        <select value={ordem} onChange={(e) => setOrdem(e.target.value)} className="ot-input bg-[var(--surface)]!">
          <option value="az">Ordenar: Nome (A-Z)</option>
          <option value="za">Ordenar: Nome (Z-A)</option>
          <option value="cot">Ordenar: Mais cotações</option>
        </select>
      </div>

      {loading ? (
        <CardGridSkeleton cards={6} />
      ) : visiveis.length > 0 ? (
        <div className={`grid gap-4 ${modoLista ? 'grid-cols-1' : 'grid-cols-1 md:grid-cols-2 lg:grid-cols-3'}`}>
          {visiveis.map((f, idx) => (
            <motion.article
              key={f.id}
              layout
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, delay: Math.min(idx * 0.035, 0.25), ease: OT_EASE }}
              whileHover={{ y: -3 }}
              className={`ot-card flex gap-4 p-5 transition-shadow hover:border-[var(--royal)] hover:shadow-[var(--shadow)] ${
                modoLista ? 'flex-row flex-wrap items-center justify-between' : 'flex-col'
              }`}
            >
              <div className="flex items-center gap-3.5">
                <StoreLogo name={f.nome} />
                <div>
                  <h3 className="text-[15px] font-extrabold">
                    {f.nome}
                    <span
                      className={`ml-2 rounded-full px-2.5 py-0.5 text-[10.5px] font-bold ${
                        f.ativo
                          ? 'bg-[var(--teal-lt)] text-[var(--teal)]'
                          : 'bg-[var(--danger-lt)] text-[var(--danger)]'
                      }`}
                    >
                      {f.ativo ? 'Ativo' : 'Inativo'}
                    </span>
                  </h3>
                  <small className="text-xs text-[var(--muted2)]">
                    {f.tipo === 'online' ? 'Loja online' : 'Fornecedor manual'}
                  </small>
                </div>
              </div>

              <div className="flex flex-col gap-1 text-xs text-[var(--text2)]">
                {f.site && (
                  <span className="flex items-center gap-1.5 break-all">
                    <Globe className="h-3.5 w-3.5 shrink-0 text-[var(--muted)]" /> {f.site}
                  </span>
                )}
                {f.contato && (
                  <span className="flex items-center gap-1.5 break-all">
                    <Mail className="h-3.5 w-3.5 shrink-0 text-[var(--muted)]" /> {f.contato}
                  </span>
                )}
                {!f.site && !f.contato && <span className="text-[var(--muted)]">Sem site ou contato cadastrado</span>}
              </div>

              <div className={`flex items-center justify-between gap-4 ${modoLista ? '' : 'border-t border-[var(--border)] pt-3.5'}`}>
                <div className="flex gap-4">
                  <div>
                    <b className="font-mono-num block text-sm">{f.cotacoes_count}</b>
                    <span className="text-[11px] text-[var(--muted2)]">Cotações</span>
                  </div>
                  <div>
                    <b className="font-mono-num block text-sm">{f.ultima_cotacao}</b>
                    <span className="text-[11px] text-[var(--muted2)]">Última</span>
                  </div>
                </div>
                {isAdmin &&
                  (f.ativo ? (
                    <button
                      type="button"
                      onClick={() => setEditItem(f)}
                      className="h-8 cursor-pointer rounded-lg bg-[var(--royal)] px-3 text-xs font-bold text-white"
                    >
                      Editar
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void alternarAtivo(f.id)}
                      className="h-8 cursor-pointer rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 text-xs font-semibold"
                    >
                      Reativar
                    </button>
                  ))}
              </div>
            </motion.article>
          ))}
        </div>
      ) : (
        <div className="ot-card py-12 text-center text-sm text-[var(--muted2)]">
          Nenhum fornecedor encontrado com esses filtros.
        </div>
      )}

      <Modal open={dlgNovo} onClose={() => setDlgNovo(false)} title="Novo fornecedor">
        <form onSubmit={criarFornecedor} className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-[11px] font-bold uppercase text-[var(--muted2)]">Nome *</label>
            <input name="nome" required className="ot-input" />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-bold uppercase text-[var(--muted2)]">Tipo</label>
            <select name="tipo" className="ot-input">
              <option value="manual">Manual (telefone, loja física)</option>
              <option value="online">Online</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-bold uppercase text-[var(--muted2)]">Site</label>
            <input name="site" placeholder="https://…" className="ot-input" />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-bold uppercase text-[var(--muted2)]">Contato</label>
            <input name="contato" placeholder="telefone / e-mail" className="ot-input" />
          </div>
          <div className="flex justify-end gap-2 sm:col-span-2 mt-2">
            <button type="button" onClick={() => setDlgNovo(false)} className="h-10 cursor-pointer rounded-xl border border-[var(--border)] px-4 text-xs font-semibold">
              Cancelar
            </button>
            <button type="submit" className="h-10 cursor-pointer rounded-xl bg-[var(--royal)] px-5 text-xs font-bold text-white">
              Cadastrar
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(editItem)} onClose={() => setEditItem(null)} title="Editar fornecedor">
        {editItem && (
          <>
            <form onSubmit={salvarEdicao} className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase text-[var(--muted2)]">Nome</label>
                <input name="nome" defaultValue={editItem.nome} required className="ot-input" />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase text-[var(--muted2)]">Tipo</label>
                <select name="tipo" defaultValue={editItem.tipo} className="ot-input">
                  <option value="manual">Manual</option>
                  <option value="online">Online</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase text-[var(--muted2)]">Site</label>
                <input name="site" defaultValue={editItem.site} className="ot-input" />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase text-[var(--muted2)]">Contato</label>
                <input name="contato" defaultValue={editItem.contato} className="ot-input" />
              </div>
              <div className="mt-2 flex justify-between gap-2 sm:col-span-2">
                <button
                  type="button"
                  onClick={() => void alternarAtivo(editItem.id)}
                  className="h-10 cursor-pointer rounded-xl border border-red-500/25 bg-[var(--danger-lt)] px-4 text-xs font-bold text-[var(--danger)]"
                >
                  Desativar
                </button>
                <div className="flex gap-2">
                  <button type="button" onClick={() => setEditItem(null)} className="h-10 cursor-pointer rounded-xl border border-[var(--border)] px-4 text-xs font-semibold">
                    Fechar
                  </button>
                  <button type="submit" className="h-10 cursor-pointer rounded-xl bg-[var(--royal)] px-5 text-xs font-bold text-white">
                    Salvar
                  </button>
                </div>
              </div>
            </form>
          </>
        )}
      </Modal>

      <Modal open={dlgCotacao} onClose={() => setDlgCotacao(false)} title="Lançar cotação manual">
        {ativos.length > 0 ? (
          <form onSubmit={lancarCotacaoManual} className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase text-[var(--muted2)]">Fornecedor *</label>
              <select name="fornecedor_id" required className="ot-input">
                {ativos.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.nome}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase text-[var(--muted2)]">Produto *</label>
              <input name="produto_busca" required placeholder="ex: memória ram 16gb" className="ot-input" />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase text-[var(--muted2)]">Descrição</label>
              <input name="nome" placeholder="nome exato oferecido" className="ot-input" />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase text-[var(--muted2)]">Preço unitário (R$) *</label>
              <input name="preco" required inputMode="decimal" placeholder="1.234,56" className="ot-input" />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase text-[var(--muted2)]">Quantidade</label>
              <input name="quantidade" type="number" min="1" defaultValue="1" className="ot-input" />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase text-[var(--muted2)]">Frete (R$)</label>
              <input name="frete" inputMode="decimal" className="ot-input" />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase text-[var(--muted2)]">Prazo</label>
              <input name="prazo_entrega" placeholder="ex: 5 dias úteis" className="ot-input" />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase text-[var(--muted2)]">Pagamento</label>
              <input name="forma_pagamento" placeholder="ex: Pix / 12x" className="ot-input" />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-[11px] font-bold uppercase text-[var(--muted2)]">Link</label>
              <input name="link" placeholder="https://…" className="ot-input" />
            </div>
            <div className="mt-2 flex justify-end gap-2 sm:col-span-2">
              <button type="button" onClick={() => setDlgCotacao(false)} className="h-10 cursor-pointer rounded-xl border border-[var(--border)] px-4 text-xs font-semibold">
                Cancelar
              </button>
              <button type="submit" className="h-10 cursor-pointer rounded-xl bg-[var(--royal)] px-5 text-xs font-bold text-white">
                Adicionar ao orçamento
              </button>
            </div>
          </form>
        ) : (
          <p className="text-sm text-[var(--muted2)]">Cadastre um fornecedor ativo para lançar cotações.</p>
        )}
      </Modal>
    </PageMotion>
  );
}
