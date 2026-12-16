import React, { useEffect, useState } from 'react';
import { Building2, Download, FileText, PieChart, Users } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { apiGet, apiPost } from '../lib/api';
import { brl, statusLabel } from '../lib/format';
import { PageHeader, PageMotion } from '../components/MotionPrimitives';
import { useToast } from '../components/ToastContext';

export function UsuariosPage() {
  const { pushToast } = useToast();
  const [usuarios, setUsuarios] = useState<any[]>([]);
  const [departamentos, setDepartamentos] = useState<{ id: number; nome: string }[]>([]);
  const [empresarial, setEmpresarial] = useState(false);

  const load = () => {
    apiGet<any>('/api/v1/usuarios').then((d) => {
      setUsuarios(d.usuarios || []);
      setDepartamentos(d.departamentos || []);
      setEmpresarial(Boolean(d.empresarial_ativa));
    });
  };
  useEffect(() => load(), []);

  const criar = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    try {
      const res = await apiPost<{ msg: string }>('/api/v1/usuarios', Object.fromEntries(fd.entries()));
      form.reset();
      load();
      pushToast({ title: res.msg, type: 'sucesso' });
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : 'Erro ao criar usuário', type: 'erro' });
    }
  };

  return (
    <PageMotion>
      <PageHeader icon={<Users className="h-5 w-5" />} title="Gerenciar usuários" subtitle="Crie contas, ajuste papéis e controle o acesso ao sistema." />
      <section className="ot-card mb-6 p-6">
        <h2 className="mb-4 text-base font-extrabold">Criar usuário</h2>
        <form onSubmit={criar} className="grid grid-cols-1 items-end gap-3.5 sm:grid-cols-2 lg:grid-cols-5">
          <input name="nome" placeholder="Nome completo" required className="ot-input" />
          <input name="email" type="email" placeholder="exemplo@email.com" required className="ot-input" />
          <input name="senha" type="password" minLength={12} placeholder="Mínimo 12 caracteres" required className="ot-input" />
          <select name="papel" className="ot-input">
            <option value="usuario">Usuário</option>
            <option value="aprovador">Aprovador</option>
            {empresarial && <option value="comprador">Comprador</option>}
            <option value="admin">Administrador</option>
          </select>
          {empresarial && (
            <select name="departamento_id" className="ot-input">
              <option value="">Sem departamento</option>
              {departamentos.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.nome}
                </option>
              ))}
            </select>
          )}
          <button type="submit" className="h-[42px] cursor-pointer rounded-xl bg-[var(--royal)] px-5 text-xs font-bold text-white">
            Criar usuário
          </button>
        </form>
      </section>
      <section className="ot-card overflow-hidden">
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="bg-[var(--surface2)] text-[11px] font-bold uppercase text-[var(--muted2)]">
              <th className="px-4 py-3">Nome</th>
              <th className="px-4 py-3">E-mail</th>
              <th className="px-4 py-3">Papel</th>
              {empresarial && <th className="px-4 py-3">Departamento</th>}
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Ação</th>
            </tr>
          </thead>
          <tbody>
            {usuarios.map((u) => (
              <tr key={u.id} className="border-t border-[var(--border)]">
                <td className="px-4 py-3 font-bold">{u.nome}</td>
                <td className="px-4 py-3">{u.email}</td>
                <td className="px-4 py-3">{u.papel}</td>
                {empresarial && <td className="px-4 py-3">{u.departamento_nome || '—'}</td>}
                <td className="px-4 py-3">{u.ativo ? 'Ativo' : 'Desativado'}</td>
                <td className="px-4 py-3 text-right">
                  <button
                    type="button"
                    onClick={() => apiPost(`/api/v1/usuarios/${u.id}/ativo`).then(load)}
                    className="cursor-pointer rounded-lg border border-[var(--border)] px-3 py-1 text-xs font-semibold"
                  >
                    {u.ativo ? 'Desativar' : 'Ativar'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </PageMotion>
  );
}

export function EmpresarialEstruturaPage() {
  const { pushToast } = useToast();
  const [deps, setDeps] = useState<any[]>([]);
  const [centros, setCentros] = useState<any[]>([]);

  const load = () => {
    apiGet<any>('/api/v1/empresarial/estrutura').then((d) => {
      setDeps(d.departamentos || []);
      setCentros(d.centros || []);
    });
  };
  useEffect(() => load(), []);

  const enviar = async (e: React.FormEvent<HTMLFormElement>, acao: string) => {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    try {
      const res = await apiPost<{ msg: string }>('/api/v1/empresarial/estrutura', {
        ...Object.fromEntries(fd.entries()),
        acao,
      });
      form.reset();
      load();
      pushToast({ title: res.msg, type: 'sucesso' });
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : 'Erro ao salvar', type: 'erro' });
    }
  };

  return (
    <PageMotion>
      <PageHeader icon={<Building2 className="h-5 w-5" />} title="Estrutura empresarial" subtitle="Departamentos e centros de custo." />
      <section className="ot-card mb-6 p-6">
        <h2 className="mb-3 text-base font-extrabold">Novo departamento</h2>
        <form onSubmit={(e) => void enviar(e, 'departamento')} className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <input name="codigo" placeholder="Código" required className="ot-input" />
          <input name="nome" placeholder="Nome" required className="ot-input" />
          <button type="submit" className="h-[42px] cursor-pointer rounded-xl bg-[var(--royal)] px-5 text-xs font-bold text-white">
            Criar departamento
          </button>
        </form>
        <div className="divide-y divide-[var(--border)] text-sm">
          {deps.map((d) => (
            <div key={d.id} className="flex justify-between py-2.5">
              <span>
                <strong>{d.codigo}</strong> — {d.nome}
              </span>
            </div>
          ))}
        </div>
      </section>
      <section className="ot-card p-6">
        <h2 className="mb-3 text-base font-extrabold">Novo centro de custo</h2>
        <form onSubmit={(e) => void enviar(e, 'centro_custo')} className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-5">
          <select name="departamento_id" required className="ot-input">
            <option value="">Departamento</option>
            {deps.map((d) => (
              <option key={d.id} value={d.id}>
                {d.codigo} — {d.nome}
              </option>
            ))}
          </select>
          <input name="codigo" placeholder="Código" required className="ot-input" />
          <input name="nome" placeholder="Nome" required className="ot-input" />
          <input name="limite_gasto" placeholder="Limite (R$)" required className="ot-input" />
          <button type="submit" className="h-[42px] cursor-pointer rounded-xl bg-[var(--royal)] px-5 text-xs font-bold text-white">
            Criar centro
          </button>
        </form>
        <div className="divide-y divide-[var(--border)] text-sm">
          {centros.map((c) => (
            <div key={c.id} className="flex justify-between py-2.5">
              <span>
                {c.departamento_nome} · <strong>{c.codigo}</strong> — {c.nome}
              </span>
              <span className="font-mono-num font-bold">{brl(c.limite_gasto)}</span>
            </div>
          ))}
        </div>
      </section>
    </PageMotion>
  );
}

export function EmpresarialRelatoriosPage() {
  const [deps, setDeps] = useState<any[]>([]);
  const [centros, setCentros] = useState<any[]>([]);
  useEffect(() => {
    apiGet<any>('/api/v1/empresarial/relatorios').then((d) => {
      setDeps(d.departamentos || []);
      setCentros(d.centros || []);
    });
  }, []);

  return (
    <PageMotion>
      <PageHeader
        icon={<PieChart className="h-5 w-5" />}
        title="Relatórios empresariais"
        subtitle="Limite, realizado, comprometido e disponível."
        actions={
          <a
            href="/empresarial/relatorios.csv"
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-[var(--royal)] px-4 text-xs font-bold text-white"
          >
            <Download className="h-4 w-4" /> Exportar CSV
          </a>
        }
      />
      <section className="ot-card mb-6 overflow-x-auto p-6">
        <h2 className="mb-3 text-base font-extrabold">Departamentos</h2>
        <table className="w-full min-w-[600px] border-collapse text-left text-sm">
          <thead>
            <tr className="bg-[var(--surface2)] text-[11px] uppercase text-[var(--muted2)]">
              <th className="px-4 py-2.5">Departamento</th>
              <th className="px-4 py-2.5 text-right">Limite</th>
              <th className="px-4 py-2.5 text-right">Realizado</th>
              <th className="px-4 py-2.5 text-right">Comprometido</th>
              <th className="px-4 py-2.5 text-right">Disponível</th>
            </tr>
          </thead>
          <tbody>
            {deps.map((l) => (
              <tr key={l.id} className="border-t border-[var(--border)]">
                <td className="px-4 py-2.5">
                  {l.codigo} — {l.nome}
                </td>
                <td className="font-mono-num px-4 py-2.5 text-right">{brl(l.limite)}</td>
                <td className="font-mono-num px-4 py-2.5 text-right">{brl(l.realizado)}</td>
                <td className="font-mono-num px-4 py-2.5 text-right">{brl(l.comprometido)}</td>
                <td className={`font-mono-num px-4 py-2.5 text-right font-bold ${l.disponivel < 0 ? 'text-[var(--danger)]' : ''}`}>
                  {brl(l.disponivel)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section className="ot-card overflow-x-auto p-6">
        <h2 className="mb-3 text-base font-extrabold">Centros de custo</h2>
        <table className="w-full min-w-[600px] border-collapse text-left text-sm">
          <thead>
            <tr className="bg-[var(--surface2)] text-[11px] uppercase text-[var(--muted2)]">
              <th className="px-4 py-2.5">Departamento</th>
              <th className="px-4 py-2.5">Centro</th>
              <th className="px-4 py-2.5 text-right">Limite</th>
              <th className="px-4 py-2.5 text-right">Realizado</th>
              <th className="px-4 py-2.5 text-right">Comprometido</th>
              <th className="px-4 py-2.5 text-right">Disponível</th>
            </tr>
          </thead>
          <tbody>
            {centros.map((c) => (
              <tr key={c.id} className="border-t border-[var(--border)]">
                <td className="px-4 py-2.5">{c.departamento_nome}</td>
                <td className="px-4 py-2.5">
                  {c.codigo} — {c.nome}
                </td>
                <td className="font-mono-num px-4 py-2.5 text-right">{brl(c.limite)}</td>
                <td className="font-mono-num px-4 py-2.5 text-right">{brl(c.realizado)}</td>
                <td className="font-mono-num px-4 py-2.5 text-right">{brl(c.comprometido)}</td>
                <td className={`font-mono-num px-4 py-2.5 text-right font-bold ${c.disponivel < 0 ? 'text-[var(--danger)]' : ''}`}>
                  {brl(c.disponivel)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </PageMotion>
  );
}

export function PedidosOrcamentoPage() {
  const { id } = useParams<{ id: string }>();
  const { pushToast } = useToast();
  const [data, setData] = useState<any>(null);
  const load = () => {
    if (id) apiGet<any>(`/api/v1/empresarial/orcamentos/${id}/pedidos`).then(setData);
  };
  useEffect(() => load(), [id]);

  if (!data) return null;
  return (
    <PageMotion>
      <PageHeader
        icon={<FileText className="h-5 w-5" />}
        title={`Pedidos de compra · ${data.orcamento.numero}`}
        subtitle="Um pedido por fornecedor a partir do orçamento aprovado."
        actions={
          <Link to={`/orcamento/${data.orcamento.id}`} className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-xs font-semibold">
            Voltar ao orçamento
          </Link>
        }
      />
      {data.pode_emitir && (
        <section className="ot-card mb-5 p-6">
          <button
            type="button"
            onClick={() =>
              apiPost<any>(`/api/v1/empresarial/orcamentos/${id}/pedidos`).then((d) => {
                setData(d);
                pushToast({ title: 'Pedidos emitidos', type: 'sucesso' });
              })
            }
            className="h-10 cursor-pointer rounded-xl bg-[var(--royal)] px-5 text-xs font-bold text-white"
          >
            Emitir pedidos de compra
          </button>
        </section>
      )}
      <section className="ot-card overflow-hidden p-6">
        <div className="divide-y divide-[var(--border)]">
          {(data.pedidos || []).map((p: any) => (
            <div key={p.id} className="flex items-center justify-between py-3 text-sm">
              <span>
                <strong>{p.numero}</strong> · {p.fornecedor} · {statusLabel(p.status)}
              </span>
              <div className="flex items-center gap-3">
                <strong className="font-mono-num">{brl(p.total)}</strong>
                <Link to={`/empresarial/pedidos/${p.id}`} className="rounded-lg bg-[var(--ice)] px-3 py-1 text-xs font-bold text-[var(--royal)]">
                  Abrir
                </Link>
              </div>
            </div>
          ))}
        </div>
      </section>
    </PageMotion>
  );
}

export function PedidoDetalhePage() {
  const { id } = useParams<{ id: string }>();
  const { pushToast } = useToast();
  const [data, setData] = useState<any>(null);
  useEffect(() => {
    if (id) apiGet<any>(`/api/v1/empresarial/pedidos/${id}`).then(setData);
  }, [id]);
  if (!data) return null;
  const p = data.pedido;

  const atualizar = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const res = await apiPost<any>(`/api/v1/empresarial/pedidos/${id}`, Object.fromEntries(fd.entries()));
    setData(res);
    pushToast({ title: 'Pedido atualizado', type: 'sucesso' });
  };

  return (
    <PageMotion>
      <PageHeader
        icon={<FileText className="h-5 w-5" />}
        title={`Pedido ${p.numero}`}
        subtitle={`${p.fornecedor} · Orçamento ${p.orcamento_numero}`}
        actions={
          <a href={`/empresarial/pedidos/${p.id}/pdf`} className="inline-flex h-10 items-center gap-2 rounded-xl bg-[var(--royal)] px-4 text-xs font-bold text-white">
            <Download className="h-4 w-4" /> Baixar PDF
          </a>
        }
      />
      <section className="ot-card mb-5 p-6">
        <div className="divide-y divide-[var(--border)] text-sm">
          {p.itens.map((it: any) => (
            <div key={it.id} className="flex justify-between py-2.5">
              <span>
                {it.nome_produto} (x{it.quantidade})
              </span>
              <strong className="font-mono-num">{brl(it.subtotal)}</strong>
            </div>
          ))}
        </div>
        <div className="font-mono-num mt-4 text-right text-lg font-bold">Total: {brl(p.total)}</div>
      </section>
      {data.pode_atualizar && data.transicoes.length > 0 && (
        <section className="ot-card p-6">
          <h2 className="mb-3 text-base font-extrabold">Atualizar pedido</h2>
          <form onSubmit={atualizar} className="grid grid-cols-1 items-end gap-3 sm:grid-cols-4">
            <select name="status" className="ot-input">
              {data.transicoes.map((st: string) => (
                <option key={st} value={st}>
                  {statusLabel(st)}
                </option>
              ))}
            </select>
            <input name="data_entrega" type="date" defaultValue={p.data_entrega} className="ot-input" />
            <input name="nota_fiscal" defaultValue={p.nota_fiscal} placeholder="NF-e 12345" className="ot-input" />
            <button type="submit" className="h-[42px] cursor-pointer rounded-xl bg-[var(--royal)] px-4 text-xs font-bold text-white">
              Atualizar
            </button>
          </form>
        </section>
      )}
    </PageMotion>
  );
}
