import React, { useEffect, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { apiGet } from '../lib/api';
import { brl } from '../lib/format';
import { PageHeader, PageMotion } from '../components/MotionPrimitives';

type FilaItem = {
  id: number;
  numero: string;
  solicitante: string;
  total: number;
  enviado_em: string;
  dias_parado: number;
};

export function AprovacoesPage() {
  const [q, setQ] = useState('');
  const [desde, setDesde] = useState('');
  const [ate, setAte] = useState('');
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<FilaItem[]>([]);
  const [pages, setPages] = useState(1);
  const [loading, setLoading] = useState(true);

  const load = (p = page) => {
    setLoading(true);
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (desde) params.set('desde', desde);
    if (ate) params.set('ate', ate);
    params.set('page', String(p));
    apiGet<{ items: FilaItem[]; page: number; pages: number }>(`/api/v1/aprovacoes?${params}`)
      .then((d) => {
        setItems(d.items || []);
        setPage(d.page || 1);
        setPages(d.pages || 1);
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load(1);
  }, []);

  return (
    <PageMotion>
      <PageHeader
        icon={<CheckCircle2 className="h-5 w-5" />}
        title="Fila de aprovações"
        subtitle="Orçamentos aguardando uma decisão."
      />

      <section className="ot-card mb-5 p-6">
        <form
          onSubmit={(e: React.FormEvent) => {
            e.preventDefault();
            load(1);
          }}
          className="grid grid-cols-1 items-end gap-3.5 sm:grid-cols-2 lg:grid-cols-[1fr_180px_180px_auto]"
        >
          <div>
            <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-[var(--muted2)]">
              Busca
            </label>
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Número ou solicitante"
              className="ot-input"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-[var(--muted2)]">
              Criado de
            </label>
            <input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} className="ot-input" />
          </div>
          <div>
            <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-[var(--muted2)]">
              Criado até
            </label>
            <input type="date" value={ate} onChange={(e) => setAte(e.target.value)} className="ot-input" />
          </div>
          <button
            type="submit"
            className="h-[42px] cursor-pointer rounded-xl bg-[var(--royal)] px-5 text-xs font-bold text-white"
          >
            Filtrar
          </button>
        </form>
      </section>

      <section className="ot-card overflow-hidden">
        {loading ? (
          <div className="h-44 animate-pulse bg-[var(--surface2)]" />
        ) : items.length > 0 ? (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[600px] border-collapse text-left text-sm">
                <thead>
                  <tr className="bg-[var(--surface2)] text-[11px] font-bold uppercase tracking-wider text-[var(--muted2)]">
                    <th className="px-4 py-3">Número</th>
                    <th className="px-4 py-3">Solicitante</th>
                    <th className="px-4 py-3">Total</th>
                    <th className="px-4 py-3">Enviado em</th>
                    <th className="px-4 py-3">Dias parado</th>
                    <th className="px-4 py-3 text-right">Ação</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((o) => (
                    <tr key={o.id} className="border-t border-[var(--border)] hover:bg-[var(--ice)]/40">
                      <td className="px-4 py-3 font-mono-num font-bold">{o.numero}</td>
                      <td className="px-4 py-3">{o.solicitante}</td>
                      <td className="px-4 py-3 font-mono-num font-semibold">{brl(o.total)}</td>
                      <td className="px-4 py-3">{o.enviado_em}</td>
                      <td className="px-4 py-3">
                        <span className="rounded-full bg-[var(--ice)] px-2.5 py-0.5 text-xs font-bold text-[var(--royal)]">
                          {o.dias_parado}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Link
                          to={`/orcamento/${o.id}`}
                          className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-1.5 text-xs font-semibold hover:border-[var(--royal)] hover:text-[var(--royal)]"
                        >
                          Analisar
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {pages > 1 && (
              <div className="flex items-center justify-center gap-4 border-t border-[var(--border)] p-4 text-xs font-semibold">
                {page > 1 && (
                  <button type="button" onClick={() => load(page - 1)} className="cursor-pointer text-[var(--royal)]">
                    ‹ Anterior
                  </button>
                )}
                <span>
                  Página {page} de {pages}
                </span>
                {page < pages && (
                  <button type="button" onClick={() => load(page + 1)} className="cursor-pointer text-[var(--royal)]">
                    Próxima ›
                  </button>
                )}
              </div>
            )}
          </>
        ) : (
          <div className="py-12 text-center text-sm text-[var(--muted2)]">
            Não há orçamentos aguardando aprovação.
          </div>
        )}
      </section>
    </PageMotion>
  );
}
