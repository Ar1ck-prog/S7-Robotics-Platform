import { tr } from '@/lib/i18n';
/**
 * Fetch wrapper: access token lives in memory only; the refresh token is an httpOnly cookie.
 * On 401 we refresh once (single-flight) and retry.
 */
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

let accessToken: string | null = null;
let refreshing: Promise<boolean> | null = null;
let onSessionLost: (() => void) | null = null;

export const getAccessToken = () => accessToken;
export const setAccessToken = (t: string | null) => {
  accessToken = t;
};
export const setSessionLostHandler = (fn: () => void) => {
  onSessionLost = fn;
};

export async function refreshSession(): Promise<{ accessToken: string; user: unknown } | null> {
  const res = await fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' });
  if (!res.ok) return null;
  const data = await res.json();
  accessToken = data.accessToken;
  return data;
}

function refreshOnce() {
  if (!refreshing) {
    refreshing = refreshSession()
      .then((r) => !!r)
      .finally(() => {
        setTimeout(() => (refreshing = null), 0);
      });
  }
  return refreshing;
}

type Query = Record<string, string | number | boolean | null | undefined | string[]>;

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  query?: Query;
  form?: FormData;
  signal?: AbortSignal;
  /** return Response instead of JSON (files) */
  raw?: boolean;
}

function buildUrl(path: string, query?: Query) {
  const url = new URL(`/api${path}`, window.location.origin);
  if (query) {
    for (const [k, v] of Object.entries(query)) {
      if (v === undefined || v === null || v === '') continue;
      if (Array.isArray(v)) v.forEach((x) => url.searchParams.append(k, x));
      else url.searchParams.set(k, String(v));
    }
  }
  return url.pathname + url.search;
}

/** The server speaks Russian; known messages are translated here (also «field: message» lines). */
function serverText(line: string) {
  const whole = tr(line);
  if (whole !== line) return whole;
  const i = line.indexOf(': ');
  return i > 0 ? `${line.slice(0, i)}: ${tr(line.slice(i + 2))}` : line;
}

function messageFrom(data: unknown, status: number) {
  const m = (data as { message?: unknown })?.message;
  if (Array.isArray(m)) return m.map((x) => serverText(String(x))).join('\n');
  if (typeof m === 'string') return m.split('\n').map(serverText).join('\n');
  if (status === 0) return tr('Нет соединения с сервером');
  if (status >= 500) return tr('Ошибка сервера. Попробуйте ещё раз.');
  return tr('Что-то пошло не так');
}

export async function api<T = unknown>(path: string, opts: RequestOptions = {}, retried = false): Promise<T> {
  const headers: Record<string, string> = {};
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  let body: BodyInit | undefined;
  if (opts.form) body = opts.form;
  else if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }
  let res: Response;
  try {
    res = await fetch(buildUrl(path, opts.query), {
      method: opts.method ?? (body ? 'POST' : 'GET'),
      headers,
      body,
      credentials: 'include',
      signal: opts.signal,
    });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new ApiError(0, tr('Нет соединения с сервером'));
  }

  if (res.status === 401 && !retried && !path.startsWith('/auth/login') && !path.startsWith('/auth/refresh')) {
    if (await refreshOnce()) return api<T>(path, opts, true);
    accessToken = null;
    onSessionLost?.();
  }
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new ApiError(res.status, messageFrom(data, res.status), data);
  }
  if (opts.raw) return res as unknown as T;
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

/** Download a file with auth (exports, contract PDFs). */
export async function download(path: string, filename: string, query?: Query) {
  const res = await api<Response>(path, { raw: true, query });
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

/** Multipart upload with progress (fetch has no upload progress). Retries once after a token refresh. */
export function uploadWithProgress<T>(path: string, form: FormData, onProgress?: (pct: number) => void, retried = false): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api${path}`);
    xhr.withCredentials = true;
    if (accessToken) xhr.setRequestHeader('Authorization', `Bearer ${accessToken}`);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(Math.round((e.loaded / e.total) * 100));
    xhr.onerror = () => reject(new ApiError(0, tr('Нет соединения с сервером')));
    xhr.onload = async () => {
      if (xhr.status === 401 && !retried && (await refreshOnce())) {
        uploadWithProgress<T>(path, form, onProgress, true).then(resolve, reject);
        return;
      }
      let data: unknown = null;
      try {
        data = xhr.responseText ? JSON.parse(xhr.responseText) : null;
      } catch {
        /* not json */
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(data as T);
      else reject(new ApiError(xhr.status, messageFrom(data, xhr.status), data));
    };
    xhr.send(form);
  });
}
