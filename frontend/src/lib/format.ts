export function brl(valor: number | string | null | undefined): string {
  const n = Number(valor || 0);
  if (!Number.isFinite(n)) return 'R$ 0,00';
  return n.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function storeLogoUrl(nome?: string): string {
  let slug = (nome || '')
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/!/g, '')
    .replace(/\./g, '');
  if (slug === 'ibyte') slug = 'ibytes';
  if (!slug) return '';
  if (slug === 'makerhero') {
    return `/static/logos/${slug}.svg`;
  }
  if (slug === 'gigantec') {
    return `/static/logos/${slug}.jpg`;
  }
  return `/static/logos/${slug}.png`;
}

export function statusLabel(status: string): string {
  const map: Record<string, string> = {
    rascunho: 'Rascunho',
    em_cotacao: 'Em cotação',
    aguardando_aprovacao: 'Aguardando aprovação',
    aprovado: 'Aprovado',
    reprovado: 'Reprovado',
    compra_realizada: 'Compra realizada',
    emitido: 'Emitido',
    enviado: 'Enviado',
    recebido: 'Recebido',
    cancelado: 'Cancelado',
  };
  return map[status] || status.replace(/_/g, ' ');
}
