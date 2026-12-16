import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Check, Copy, Download, FileSpreadsheet, FileText, HelpCircle, Mail, Share2 } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { apiGet, apiPost } from '../lib/api';
import { brl, statusLabel } from '../lib/format';
import { ListSkeleton, Modal, OT_EASE, OT_SPRING, PageHeader, PageMotion } from '../components/MotionPrimitives';
import { useToast } from '../components/ToastContext';

type DetalheData = {
  orcamento: {
    id: number;
    numero: string;
    status: string;
    solicitante: string;
    criado_em: string;
    validade: string | null;
    expirado: boolean;
    total: number;
    condicoes_comerciais: string;
    observacoes: string;
    departamento: string | null;
    centro_custo: string | null;
    share_expira_em: string | null;
    itens: {
      id: number;
      nome_produto: string;
      fornecedor_nome: string;
      quantidade: number;
      preco_unitario: number;
      subtotal: number;
      frete: number;
      link: string;
    }[];
    historico: {
      id: number;
      status_de: string;
      status_para: string;
      criado_em: string;
      usuario_nome: string;
      comentario: string;
    }[];
  };
  empresarial_ativa: boolean;
  pode_decidir: boolean;
  pode_reabrir: boolean;
  pode_marcar_compra: boolean;
  pode_emitir_pedido: boolean;
  pode_ver_pedidos: boolean;
  pode_renovar: boolean;
  pode_gerenciar_link: boolean;
  pode_compartilhar: boolean;
  link_ativo: boolean;
  link_publico: string | null;
  whatsapp_url: string | null;
  link_dias: number;
  max_emails_hora: number;
  envios_email: { id: number; destinatario: string; criado_em: string; sucesso: boolean | null; erro: string }[];
  pedidos_compra: { id: number; numero: string; fornecedor_nome: string; status: string; total: number }[];
};

export function OrcamentoDetalhePage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { pushToast } = useToast();

  const [data, setData] = useState<DetalheData | null>(null);
  const [loading, setLoading] = useState(true);
  const [copiado, setCopiado] = useState(false);
  const [comentario, setComentario] = useState('');
  const [emailDest, setEmailDest] = useState('');
  const [busy, setBusy] = useState(false);
  const [guiaAberto, setGuiaAberto] = useState(false);

  useEffect(() => {
    if (!id) return;
    apiGet<DetalheData>(`/api/v1/orcamento/${id}`)
      .then((d) => setData(d))
      .finally(() => setLoading(false));
  }, [id]);

  const acaoPost = async (url: string, body: Record<string, unknown> = {}) => {
    setBusy(true);
    try {
      const res = await apiPost<DetalheData & { msg?: string }>(url, body);
      setData(res);
      if (res.msg) pushToast({ title: res.msg, type: 'sucesso' });
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : 'Erro na operação', type: 'erro' });
    } finally {
      setBusy(false);
    }
  };

  if (loading || !data) {
    return (
      <PageMotion>
        <ListSkeleton rows={3} />
      </PageMotion>
    );
  }

  const { orcamento: o } = data;

  return (
    <PageMotion>
      <PageHeader
        icon={<FileText className="h-5 w-5" />}
        title={o.numero}
        subtitle={
          <span className="mt-1 inline-flex items-center rounded-full bg-[var(--ice)] px-3 py-0.5 text-xs font-bold text-[var(--royal)]">
            {statusLabel(o.status)}
          </span>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <motion.button
              whileHover={{ scale: 1.06 }}
              whileTap={{ scale: 0.94 }}
              transition={OT_SPRING}
              type="button"
              onClick={() => setGuiaAberto(true)}
              title="Como funciona este orçamento"
              aria-label="Como funciona este orçamento"
              className="grid h-10 w-10 cursor-pointer place-items-center rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--muted2)] shadow-[var(--shadow-sm)] transition hover:border-[var(--royal)] hover:bg-[var(--ice)] hover:text-[var(--royal)]"
            >
              <HelpCircle className="h-[18px] w-[18px]" />
            </motion.button>
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  const res = await apiPost<{ msg: string }>(`/api/v1/orcamento/${o.id}/clonar`);
                  pushToast({ title: res.msg, type: 'sucesso', linkTo: '/orcamento/carrinho', linkLabel: 'Abrir carrinho' });
                  navigate('/orcamento/carrinho');
                } catch (err) {
                  pushToast({ title: err instanceof Error ? err.message : 'Erro ao clonar', type: 'erro' });
                } finally {
                  setBusy(false);
                }
              }}
              className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-[var(--border2)] bg-[var(--surface)] px-3.5 text-xs font-bold text-[var(--text)] transition hover:border-[var(--royal)] hover:text-[var(--royal)]"
            >
              <Copy className="h-4 w-4" /> Clonar
            </button>
            <a
              href={`/orcamento/${o.id}/excel`}
              className="inline-flex h-10 items-center gap-2 rounded-xl border border-emerald-500/30 bg-[var(--teal-lt)] px-3.5 text-xs font-bold text-[var(--teal)] transition hover:bg-[var(--teal)] hover:text-white"
            >
              <FileSpreadsheet className="h-4 w-4" /> Excel
            </a>
            <a
              href={`/orcamento/pdf/${o.id}`}
              className="ot-brand-btn inline-flex h-10 items-center gap-2 rounded-xl px-4 text-xs font-bold text-white"
            >
              <Download className="h-4 w-4" /> Baixar PDF
            </a>
          </div>
        }
      />

      {o.expirado && (
        <div className="mb-5 rounded-xl border border-red-500/25 bg-[var(--danger-lt)] px-4 py-3 text-sm font-semibold text-[var(--danger)]">
          Orçamento expirado em {o.validade}.
        </div>
      )}

      <section className="ot-card mb-5 grid grid-cols-2 gap-4 p-5 sm:grid-cols-4">
        <div>
          <small className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--muted2)]">Solicitante</small>
          <strong className="mt-0.5 block text-sm">{o.solicitante}</strong>
        </div>
        <div>
          <small className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--muted2)]">Criado em</small>
          <strong className="mt-0.5 block text-sm">{o.criado_em}</strong>
        </div>
        <div>
          <small className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--muted2)]">Validade</small>
          <strong className="mt-0.5 block text-sm">{o.validade || 'Não definida'}</strong>
        </div>
        <div>
          <small className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--muted2)]">Total geral</small>
          <strong className="font-mono-num mt-0.5 block text-base text-[var(--teal)]">{brl(o.total)}</strong>
        </div>
        {data.empresarial_ativa && (
          <>
            <div>
              <small className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--muted2)]">Departamento</small>
              <strong className="mt-0.5 block text-sm">{o.departamento || 'Não informado'}</strong>
            </div>
            <div>
              <small className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--muted2)]">Centro de custo</small>
              <strong className="mt-0.5 block text-sm">{o.centro_custo || 'Não informado'}</strong>
            </div>
          </>
        )}
      </section>

      <section className="ot-card mb-5 p-6">
        <h2 className="mb-3 text-base font-extrabold">Itens e condições</h2>
        <div className="overflow-x-auto rounded-xl border border-[var(--border)]">
          <table className="w-full min-w-[600px] border-collapse text-left text-sm">
            <thead>
              <tr className="bg-[var(--surface2)] text-[11px] font-bold uppercase tracking-wider text-[var(--muted2)]">
                <th className="px-4 py-3">Produto</th>
                <th className="px-4 py-3">Fornecedor</th>
                <th className="px-4 py-3">Qtd.</th>
                <th className="px-4 py-3 text-right">Unitário</th>
                <th className="px-4 py-3 text-right">Subtotal</th>
                <th className="px-4 py-3 text-right">Frete</th>
              </tr>
            </thead>
            <tbody>
              {o.itens.map((it) => (
                <tr key={it.id} className="border-t border-[var(--border)]">
                  <td className="px-4 py-3 font-medium">
                    {it.link ? (
                      <a
                        href={it.link}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-semibold text-[var(--royal)] hover:underline"
                      >
                        {it.nome_produto}
                      </a>
                    ) : (
                      it.nome_produto
                    )}
                  </td>
                  <td className="px-4 py-3">{it.fornecedor_nome}</td>
                  <td className="font-mono-num px-4 py-3">{it.quantidade}</td>
                  <td className="font-mono-num px-4 py-3 text-right">{brl(it.preco_unitario)}</td>
                  <td className="font-mono-num px-4 py-3 text-right font-semibold">{brl(it.subtotal)}</td>
                  <td className="font-mono-num px-4 py-3 text-right">{brl(it.frete)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {(o.condicoes_comerciais || o.observacoes) && (
          <div className="mt-4 space-y-1 border-t border-dashed border-[var(--border)] pt-3 text-sm">
            {o.condicoes_comerciais && (
              <p>
                <strong>Condições comerciais:</strong> {o.condicoes_comerciais}
              </p>
            )}
            {o.observacoes && (
              <p>
                <strong>Observações:</strong> {o.observacoes}
              </p>
            )}
          </div>
        )}
      </section>

      {data.pode_ver_pedidos && (
        <section className="ot-card mb-5 p-6">
          <h2 className="mb-2 text-base font-extrabold">Pedidos de compra</h2>
          {data.pedidos_compra.length > 0 ? (
            <div className="divide-y divide-[var(--border)]">
              {data.pedidos_compra.map((p) => (
                <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                  <span>
                    <strong>{p.numero}</strong> · {p.fornecedor_nome} · {statusLabel(p.status)}
                  </span>
                  <Link
                    to={`/empresarial/pedidos/${p.id}`}
                    className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-1 text-xs font-semibold hover:border-[var(--royal)]"
                  >
                    Abrir pedido
                  </Link>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-[var(--muted2)]">Nenhum pedido emitido.</p>
          )}
          {(data.pode_emitir_pedido || o.status === 'aprovado') && (
            <Link
              to={`/empresarial/orcamentos/${o.id}/pedidos`}
              className="mt-3 inline-flex rounded-xl bg-[var(--royal)] px-4 py-2 text-xs font-bold text-white"
            >
              {data.pode_emitir_pedido ? 'Emitir pedidos por fornecedor' : 'Ver emissão de pedidos'}
            </Link>
          )}
        </section>
      )}

      {data.pode_gerenciar_link && data.pode_compartilhar && (
        <section className="ot-card mb-5 p-6">
          <h2 className="mb-2 flex items-center gap-2 text-base font-extrabold">
            <Share2 className="h-4 w-4 text-[var(--royal)]" /> Compartilhar orçamento
          </h2>
          {data.link_ativo && data.link_publico ? (
            <>
              <p className="break-all text-sm">
                <a
                  href={data.link_publico}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-[var(--royal)] underline"
                >
                  {data.link_publico}
                </a>
                <br />
                <span className="text-xs text-[var(--muted2)]">Válido até {o.share_expira_em}.</span>
              </p>
              <div className="mt-3.5 flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(data.link_publico || '');
                    setCopiado(true);
                    setTimeout(() => setCopiado(false), 1800);
                  }}
                  className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border px-3.5 text-xs font-semibold transition ${
                    copiado
                      ? 'border-[var(--teal)] bg-[var(--teal-lt)] text-[var(--teal)]'
                      : 'border-[var(--border)] bg-[var(--surface2)] text-[var(--text2)]'
                  }`}
                >
                  {copiado ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiado ? 'Copiado' : 'Copiar link'}
                </button>
                {data.whatsapp_url && (
                  <a
                    href={data.whatsapp_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex h-9 items-center rounded-xl bg-[var(--royal)] px-4 text-xs font-bold text-white"
                  >
                    Compartilhar no WhatsApp
                  </a>
                )}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void acaoPost(`/api/v1/orcamento/${o.id}/compartilhar`, { acao: 'regenerar' })}
                  className="inline-flex h-9 cursor-pointer items-center rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-3.5 text-xs font-semibold"
                >
                  Regenerar link
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void acaoPost(`/api/v1/orcamento/${o.id}/compartilhar`, { acao: 'revogar' })}
                  className="inline-flex h-9 cursor-pointer items-center rounded-xl border border-red-500/25 bg-[var(--danger-lt)] px-3.5 text-xs font-bold text-[var(--danger)]"
                >
                  Revogar link
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="text-sm text-[var(--muted2)]">
                Gere um link somente leitura, válido por {data.link_dias} dias.
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={() => void acaoPost(`/api/v1/orcamento/${o.id}/compartilhar`, { acao: 'gerar' })}
                className="mt-3 inline-flex h-10 cursor-pointer items-center rounded-xl bg-[var(--royal)] px-4 text-xs font-bold text-white"
              >
                Gerar link público
              </button>
            </>
          )}
        </section>
      )}

      {data.pode_gerenciar_link && (
        <section className="ot-card mb-5 p-6">
          <h2 className="mb-1 flex items-center gap-2 text-base font-extrabold">
            <Mail className="h-4 w-4 text-[var(--royal)]" /> Enviar PDF por e-mail
          </h2>
          <p className="mb-3 text-xs text-[var(--muted2)]">
            Até {data.max_emails_hora} envios por orçamento a cada hora.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void acaoPost(`/api/v1/orcamento/${o.id}/email`, { destinatario: emailDest });
              setEmailDest('');
            }}
            className="flex flex-wrap items-end gap-3"
          >
            <div className="min-w-[240px] flex-1">
              <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[var(--muted2)]">
                E-mail do destinatário
              </label>
              <input
                type="email"
                required
                value={emailDest}
                onChange={(e) => setEmailDest(e.target.value)}
                placeholder="exemplo@empresa.com"
                className="ot-input"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="h-[42px] cursor-pointer rounded-xl bg-[var(--royal)] px-5 text-xs font-bold text-white"
            >
              Enviar PDF
            </button>
          </form>
          {data.envios_email.length > 0 && (
            <div className="mt-4 divide-y divide-[var(--border)] text-xs">
              {data.envios_email.map((e) => (
                <div key={e.id} className="py-2">
                  <strong>{e.destinatario}</strong> · {e.criado_em} ·{' '}
                  {e.sucesso === null ? 'Em andamento' : e.sucesso ? 'Enviado' : `Falhou (${e.erro})`}
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {data.pode_decidir && (
        <section className="ot-card mb-5 p-6">
          <h2 className="mb-3 text-base font-extrabold">Decisão</h2>
          <textarea
            value={comentario}
            onChange={(e) => setComentario(e.target.value)}
            placeholder="Escreva o motivo da aprovação ou rejeição (obrigatório para reprovar)…"
            className="ot-input mb-3 min-h-[84px] py-2.5!"
          />
          <div className="flex flex-wrap gap-2.5">
            <motion.button
              whileTap={{ scale: 0.96 }}
              disabled={busy}
              type="button"
              onClick={() => void acaoPost(`/api/v1/orcamento/${o.id}/decisao`, { decisao: 'aprovado', comentario })}
              className="h-10 cursor-pointer rounded-xl bg-[var(--royal)] px-5 text-xs font-bold text-white"
            >
              Aprovar
            </motion.button>
            <motion.button
              whileTap={{ scale: 0.96 }}
              disabled={busy}
              type="button"
              onClick={() => void acaoPost(`/api/v1/orcamento/${o.id}/decisao`, { decisao: 'reprovado', comentario })}
              className="h-10 cursor-pointer rounded-xl border border-red-500/25 bg-[var(--danger-lt)] px-5 text-xs font-bold text-[var(--danger)] hover:bg-[var(--danger)] hover:text-white"
            >
              Reprovar
            </motion.button>
          </div>
        </section>
      )}

      <section className="ot-card mb-5 p-6">
        <h2 className="mb-3 text-base font-extrabold">Histórico do orçamento</h2>
        {o.historico.length > 0 ? (
          <div className="relative pl-6 before:absolute before:top-2 before:bottom-2 before:left-1.5 before:w-0.5 before:bg-[var(--border)]">
            {o.historico.map((ev, idx) => (
              <motion.div
                key={ev.id}
                initial={{ opacity: 0, x: -8 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.3, delay: idx * 0.05, ease: OT_EASE }}
                className="relative border-b border-dashed border-[var(--border)] py-2.5 last:border-b-0"
              >
                <span
                  className={`absolute top-4 -left-[22px] h-2.5 w-2.5 rounded-full border-2 border-[var(--royal)] ${
                    idx === 0 ? 'bg-[var(--royal)] ring-4 ring-emerald-500/25' : 'bg-[var(--surface)]'
                  }`}
                />
                <strong className="text-sm">
                  {statusLabel(ev.status_de)} → {statusLabel(ev.status_para)}
                </strong>
                <span className="text-xs text-[var(--muted2)]">
                  {' '}
                  · {ev.criado_em} · {ev.usuario_nome}
                </span>
                {ev.comentario && <p className="mt-1 text-xs text-[var(--text2)]">{ev.comentario}</p>}
              </motion.div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-[var(--muted2)]">Nenhuma alteração de status registrada.</p>
        )}
      </section>

      <div className="flex flex-wrap gap-2.5">
        {data.pode_reabrir && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void acaoPost(`/api/v1/orcamento/${o.id}/reabrir`)}
            className="h-10 cursor-pointer rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 text-xs font-semibold"
          >
            Reabrir orçamento
          </button>
        )}
        {data.pode_renovar && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void acaoPost(`/api/v1/orcamento/${o.id}/renovar-validade`)}
            className="h-10 cursor-pointer rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 text-xs font-semibold"
          >
            Renovar validade
          </button>
        )}
        {data.pode_marcar_compra && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void acaoPost(`/api/v1/orcamento/${o.id}/compra-realizada`)}
            className="h-10 cursor-pointer rounded-xl bg-[var(--royal)] px-4 text-xs font-bold text-white"
          >
            Marcar compra realizada
          </button>
        )}
      </div>

      <Modal open={guiaAberto} onClose={() => setGuiaAberto(false)} title="Fluxo do Orçamento">
        <div className="flex flex-col items-center gap-4 text-center">
          <div className="grid h-12 w-12 place-items-center rounded-2xl bg-[var(--ice)] text-[var(--royal)]">
            <FileText className="h-6 w-6" />
          </div>
          <div className="grid w-full grid-cols-1 gap-3 text-left sm:grid-cols-3">
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface2)] p-3.5">
              <h3 className="text-xs font-extrabold text-[var(--text)]">Aprovação</h3>
              <p className="mt-1 text-[11px] leading-relaxed text-[var(--muted2)]">
                Aprovadores podem aprovar ou reprovar diretamente abaixo com registro de auditoria.
              </p>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface2)] p-3.5">
              <h3 className="text-xs font-extrabold text-[var(--text)]">Compartilhamento</h3>
              <p className="mt-1 text-[11px] leading-relaxed text-[var(--muted2)]">
                Gere um link público temporário, envie por WhatsApp ou dispare o PDF por e-mail.
              </p>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface2)] p-3.5">
              <h3 className="text-xs font-extrabold text-[var(--text)]">Exportar ou Clonar</h3>
              <p className="mt-1 text-[11px] leading-relaxed text-[var(--muted2)]">
                Baixe em PDF ou Excel, ou clique em <strong>Clonar</strong> para montar uma nova versão no carrinho.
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
