/**
 * Thin fetch wrapper.
 * - Same-origin only; cookies are sent automatically (HttpOnly session cookie).
 * - Unsafe methods send the CSRF token read from the (non-HttpOnly) CSRF cookie.
 * - Errors are normalised from the API envelope {"error": {code, message, details}}.
 */
const BASE = '/api/v1';
const CSRF_COOKIE = 'xcore_csrftoken';
/** window event: the server no longer knows the session (AuthContext returns to the sign-in page) */
export const SESSION_ENDED = 'hub:session-ended';

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
    /** the X-Request-ID of the answer: finds the problem in the server log */
    public ref?: string | null,
  ) {
    super(message);
  }
}

function readCookie(name: string): string | null {
  const match = document.cookie.split('; ').find((c) => c.startsWith(`${name}=`));
  return match ? decodeURIComponent(match.split('=')[1]) : null;
}

const requestId = (res: Response) => res.headers.get('x-request-id');

type Query = Record<string, string | number | boolean | undefined | null>;

function buildUrl(path: string, query?: Query): string {
  const url = new URL(`${BASE}${path}`, window.location.origin);
  Object.entries(query ?? {}).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
  });
  return url.pathname + url.search;
}

/** fetch, with a clear error when there is no connection and a signal when the session has ended. */
async function send(url: string, init: RequestInit): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch (e) {
    if (init.signal?.aborted) throw e;
    throw new ApiError(0, 'offline', 'No connection to the server.');
  }
  if (res.status === 401 && !url.startsWith(`${BASE}/auth/`)) window.dispatchEvent(new Event(SESSION_ENDED));
  return res;
}

async function request<T>(
  method: string,
  path: string,
  body?: unknown,
  query?: Query,
  signal?: AbortSignal,
): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
    const token = readCookie(CSRF_COOKIE);
    if (token) headers['X-CSRFToken'] = token;
  }
  const res = await send(buildUrl(path, query), {
    method,
    headers,
    credentials: 'same-origin',
    signal,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 204) return undefined as T;
  const isJson = res.headers.get('content-type')?.includes('application/json');
  const data = isJson ? await res.json() : await res.text();
  if (!res.ok) {
    const err = (isJson && data?.error) || {};
    throw new ApiError(res.status, err.code ?? 'error', err.message ?? '', err.details, requestId(res));
  }
  return data as T;
}

/** How far a long action is. */
export interface Progress {
  step: string;
  /** of the whole action, 0 – 100 */
  percent?: number;
  done?: number;
  total?: number;
}
export type OnProgress = (p: Progress) => void;

const writeHeaders = (accept = 'application/json'): Record<string, string> => {
  const token = readCookie(CSRF_COOKIE);
  return { Accept: accept, ...(token ? { 'X-CSRFToken': token } : {}) };
};

/**
 * A long action that tells its progress: the server sends one JSON object per line while it works, the result last.
 * The connection may break on the way; the server then finishes by itself, and the message says so.
 */
async function follow<T>(path: string, body: unknown, onProgress: OnProgress, query?: Query): Promise<T> {
  const form = body instanceof FormData;
  const headers = { ...writeHeaders(), 'X-Progress': '1', ...(form ? {} : { 'Content-Type': 'application/json' }) };
  const res = await send(buildUrl(path, query), {
    method: 'POST',
    headers,
    credentials: 'same-origin',
    body: form ? body : JSON.stringify(body ?? {}),
  });
  if (!res.headers.get('content-type')?.includes('ndjson') || !res.body) {
    // refused before the work began
    const data = res.headers.get('content-type')?.includes('application/json') ? await res.json() : null;
    if (res.ok && data) return data as T;
    const err = data?.error ?? {};
    throw new ApiError(res.status, err.code ?? 'error', err.message ?? '', err.details, requestId(res));
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      text += decoder.decode(value, { stream: !done });
      const lines = text.split('\n');
      text = lines.pop() ?? '';
      for (const line of lines.filter(Boolean)) {
        const said = JSON.parse(line);
        if (said.error) {
          const { status, code, message, details } = said.error;
          throw new ApiError(status, code, message, details, requestId(res));
        }
        if ('result' in said) return said.result as T;
        onProgress(said as Progress);
      }
      if (done) break;
    }
  } catch (e) {
    if (e instanceof ApiError) throw e;
  }
  throw new ApiError(0, 'cut_off', 'The connection ended before the server was finished.');
}

/** Upload a file that may be large: tells how much of it has arrived at the server. */
function uploadLarge<T>(path: string, form: FormData, onSent: (percent: number) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest(); // fetch does not tell the progress of an upload
    xhr.open('POST', buildUrl(path));
    Object.entries(writeHeaders()).forEach(([k, v]) => xhr.setRequestHeader(k, v));
    xhr.upload.onprogress = (e) => e.lengthComputable && onSent((e.loaded / e.total) * 100);
    xhr.upload.onload = () => onSent(100);
    xhr.onerror = () => reject(new ApiError(0, 'offline', 'No connection to the server.'));
    xhr.onload = () => {
      let data = null;
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        // an answer of the proxy, not of the application
      }
      if (xhr.status === 401) window.dispatchEvent(new Event(SESSION_ENDED));
      if (xhr.status >= 200 && xhr.status < 300) return resolve(data as T);
      const err = data?.error ?? {};
      reject(
        new ApiError(
          xhr.status,
          err.code ?? 'error',
          err.message ?? '',
          err.details,
          xhr.getResponseHeader('x-request-id'),
        ),
      );
    };
    xhr.send(form);
  });
}

/** Multipart upload; resolves with the JSON body whatever the status (callers read their own result shape). */
async function upload<T>(path: string, form: FormData, query?: Query): Promise<{ status: number; data: T }> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  const token = readCookie(CSRF_COOKIE);
  if (token) headers['X-CSRFToken'] = token;
  const res = await send(buildUrl(path, query), { method: 'POST', headers, credentials: 'same-origin', body: form });
  const isJson = res.headers.get('content-type')?.includes('application/json');
  const data = isJson ? await res.json() : null;
  // a refusal with a result of its own (rows to correct …) is for the caller; anything else is an error
  if (!res.ok && (data?.error || !data)) {
    const err = data?.error ?? {};
    throw new ApiError(res.status, err.code ?? 'error', err.message ?? '', err.details, requestId(res));
  }
  return { status: res.status, data: data as T };
}

/** POST JSON or a form and receive a file (e.g. a generated document); errors keep the API envelope. */
async function readFile(
  res: Response,
  onReceived?: (percent: number) => void,
): Promise<{ blob: Blob; filename: string }> {
  if (!res.ok) {
    const data = res.headers.get('content-type')?.includes('application/json') ? await res.json() : null;
    const err = data?.error ?? {};
    throw new ApiError(res.status, err.code ?? 'error', err.message ?? '', err.details, requestId(res));
  }
  const cd = res.headers.get('content-disposition') ?? '';
  const filename = /filename="?([^";]+)"?/.exec(cd)?.[1] ?? 'download';
  const size = res.headers.get('content-encoding') ? 0 : Number(res.headers.get('content-length'));
  if (!onReceived || !size || !res.body) return { blob: await res.blob(), filename };
  const reader = res.body.getReader();
  const parts: BlobPart[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    received += value.length;
    onReceived((received / size) * 100);
  }
  return { blob: new Blob(parts, { type: res.headers.get('content-type') ?? '' }), filename };
}

async function getFile(
  path: string,
  query?: Query,
  onReceived?: (percent: number) => void,
): Promise<{ blob: Blob; filename: string }> {
  const res = await send(buildUrl(path, query), { headers: { Accept: '*/*' }, credentials: 'same-origin' });
  return readFile(res, onReceived);
}

async function postFile(path: string, body: unknown): Promise<{ blob: Blob; filename: string }> {
  const headers: Record<string, string> = { Accept: '*/*' };
  const form = body instanceof FormData;
  if (!form) headers['Content-Type'] = 'application/json';
  const token = readCookie(CSRF_COOKIE);
  if (token) headers['X-CSRFToken'] = token;
  const res = await send(buildUrl(path), {
    method: 'POST',
    headers,
    credentials: 'same-origin',
    body: form ? body : JSON.stringify(body ?? {}),
  });
  return readFile(res);
}

/** A form that creates or changes something; errors are thrown like those of the other calls. */
async function sendForm<T>(method: 'POST' | 'PATCH', path: string, form: FormData): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  const token = readCookie(CSRF_COOKIE);
  if (token) headers['X-CSRFToken'] = token;
  const res = await send(buildUrl(path), { method, headers, credentials: 'same-origin', body: form });
  const isJson = res.headers.get('content-type')?.includes('application/json');
  const data = isJson ? await res.json() : null;
  if (!res.ok) {
    const err = data?.error ?? {};
    throw new ApiError(res.status, err.code ?? 'error', err.message ?? '', err.details, requestId(res));
  }
  return data as T;
}

export const api = {
  sendForm,
  upload,
  uploadLarge,
  follow,
  getFile,
  postFile,
  get: <T>(path: string, query?: Query, signal?: AbortSignal) => request<T>('GET', path, undefined, query, signal),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, body ?? {}),
  put: <T>(path: string, body: unknown) => request<T>('PUT', path, body),
  patch: <T>(path: string, body: unknown) => request<T>('PATCH', path, body),
  del: <T>(path: string) => request<T>('DELETE', path),
  url: buildUrl,
};

/** "sub_job_family" → "Sub job family" */
const fieldName = (key: string) => {
  const t = key
    .replace(/_(id|input|payload)$/, '')
    .replace(/_/g, ' ')
    .trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
};

/** Validation messages of the API as "Field: message" (only texts; lists of records have their own display). */
function fieldMessages(details: unknown, said: string): string[] {
  if (!details || typeof details !== 'object' || Array.isArray(details)) return [];
  return Object.entries(details as Record<string, unknown>).flatMap(([k, v]) => {
    const texts = (Array.isArray(v) ? v : [v]).filter((x): x is string => typeof x === 'string' && !said.includes(x));
    if (!texts.length) return [];
    return [`${k === 'non_field_errors' ? '' : `${fieldName(k)}: `}${texts.join(' ')}`];
  });
}

/** texts of the framework that say little to a user */
const GENERIC =
  /^(|error|not found\.?|no .+ matches the given query\.?|you do not have permission to perform this action\.?)$/i;

/** An error in plain words: what happened and what to do next. */
export function errorText(e: unknown): string {
  if (!(e instanceof ApiError)) return e instanceof Error && e.message ? e.message : 'Something went wrong. Try again.';
  const said = e.message.trim();
  const again = 'Try again; if it keeps happening, contact your administrator';
  if (e.code === 'cut_off')
    return 'The connection was lost while the server was working. It finishes the work by itself: reload this page in a minute and look at the result before you try again.';
  if (e.status === 0) return 'The server cannot be reached. Check your internet or VPN connection, then try again.';
  if (e.status === 401) return 'Your session has ended. Sign in again to continue.';
  if (e.status === 403 && /csrf/i.test(said)) return 'This page has been open for too long. Reload it and try again.';
  if (e.status === 403 && GENERIC.test(said))
    return 'You don’t have permission to do this. Ask your administrator if you need access.';
  if (e.status === 404 && GENERIC.test(said))
    return 'This item was not found. Someone may have removed it: reload the page to see the latest.';
  if (e.status === 413) return 'The file is too large to upload.';
  if (e.status === 429) {
    const wait = /(\d+) second/.exec(said)?.[1];
    return `Too many attempts in a short time. Wait ${wait ? `${wait} seconds` : 'a minute'} and try again.`;
  }
  if ([502, 503, 504].includes(e.status)) return 'The service is busy or restarting. Try again in a minute.';
  if (e.status >= 500)
    return `Something went wrong on our side. ${again}${e.ref ? ` and mention reference ${e.ref.slice(0, 8)}` : ''}.`;
  const fields = fieldMessages(e.details, said);
  return [said || (fields.length ? '' : `The request was not accepted. ${again}.`), fields.join(' · ')]
    .filter(Boolean)
    .join(' ');
}
