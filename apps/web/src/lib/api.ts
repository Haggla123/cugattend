import { getApiBaseUrl } from './env';
import { getStoredToken } from './auth';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function apiFetch<T>(
  path: string,
  init?: RequestInit & { tokenOverride?: string | null },
): Promise<T> {
  const base = getApiBaseUrl();
  const token = init?.tokenOverride !== undefined ? init.tokenOverride : getStoredToken();
  const headers = new Headers(init?.headers ?? {});
  if (!(init?.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(`${base}${path.startsWith('/') ? path : `/${path}`}`, {
    ...init,
    headers,
  });

  if (!res.ok) {
    const text = await res.text();
    let msg = `Request failed (${res.status})`;
    try {
      const parsed = JSON.parse(text) as { message?: string | string[] };
      if (Array.isArray(parsed.message)) msg = parsed.message.join(', ');
      else if (parsed.message) msg = parsed.message;
    } catch {
      if (text) msg = text;
    }
    throw new ApiError(res.status, msg);
  }

  const contentType = res.headers.get('content-type') ?? '';
  if (contentType.includes('application/json')) {
    return (await res.json()) as T;
  }
  return (await res.text()) as unknown as T;
}

export async function apiDownloadCsv(path: string, filename: string) {
  const base = getApiBaseUrl();
  const token = getStoredToken();
  const res = await fetch(`${base}${path.startsWith('/') ? path : `/${path}`}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) {
    throw new ApiError(res.status, 'Export failed');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export async function apiFetchSelfieDataUrl(attemptId: string): Promise<string> {
  const base = getApiBaseUrl();
  const token = getStoredToken();
  const res = await fetch(`${base}/attendance/attempts/${attemptId}/selfie`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) {
    throw new ApiError(res.status, 'Unable to load selfie evidence');
  }
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}
