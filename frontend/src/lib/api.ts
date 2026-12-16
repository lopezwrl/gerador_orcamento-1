let runtimeCsrf = '';

export function setCsrfToken(token?: string): void {
  if (!token) return;
  runtimeCsrf = token;
  const meta = document.querySelector('meta[name="csrf-token"]');
  if (meta) meta.setAttribute('content', token);
}

export function getCsrfToken(): string {
  if (runtimeCsrf) return runtimeCsrf;
  const meta = document.querySelector('meta[name="csrf-token"]');
  return meta ? meta.getAttribute('content') || '' : '';
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function apiGet<T>(url: string): Promise<T> {
  const res = await fetch(url, {
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(data.error || data.msg || 'Falha ao carregar dados.', res.status);
  }
  return data as T;
}

export async function apiPost<T>(url: string, body: Record<string, unknown> = {}): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-CSRFToken': getCsrfToken(),
    },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    throw new ApiError(data.error || data.msg || 'Erro ao processar solicitação.', res.status);
  }
  return data as T;
}

export function submitFormDownload(
  action: string,
  fields: Record<string, string | string[]>
): void {
  const form = document.createElement('form');
  form.method = 'POST';
  form.action = action;
  form.style.display = 'none';

  const appendField = (name: string, value: string) => {
    const inp = document.createElement('input');
    inp.type = 'hidden';
    inp.name = name;
    inp.value = value;
    form.appendChild(inp);
  };

  appendField('csrf_token', getCsrfToken());
  Object.entries(fields).forEach(([key, val]) => {
    if (Array.isArray(val)) {
      val.forEach((v) => appendField(key, v));
    } else {
      appendField(key, val);
    }
  });

  document.body.appendChild(form);
  form.submit();
  setTimeout(() => form.remove(), 1000);
}
