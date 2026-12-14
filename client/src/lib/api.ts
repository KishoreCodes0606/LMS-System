export interface ApiError {
  error: string;
  details?: unknown;
}

const TOKEN_KEY = 'smartlearn.token';

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null): void {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

const LOGIN_PATH = '/auth/login';

/** A short, user-safe message for the status, used when the body has no message. */
function messageForStatus(status: number, path: string): string {
  if (status === 401) {
    return path === LOGIN_PATH
      ? 'Invalid email or password.'
      : 'Your session has expired. Please sign in again.';
  }
  if (status === 403) return 'You do not have permission for this action.';
  if (status === 404) return 'The requested record was not found.';
  if (status >= 500) return 'The server had a problem. Please try again later.';
  return `Request failed (${status})`;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  const token = getToken();
  if (token) headers.set('authorization', `Bearer ${token}`);
  if (init.body && !(init.body instanceof FormData) && !headers.has('content-type')) {
    headers.set('content-type', 'application/json');
  }
  let res: Response;
  try {
    res = await fetch(`/api${path}`, { ...init, headers });
  } catch {
    // The API is down or the proxy cannot reach it.
    throw new Error('Unable to connect to the server. Please try again later.');
  }
  if (!res.ok) {
    if (res.status === 401 && path !== LOGIN_PATH) {
      setToken(null);
      window.dispatchEvent(new Event('smartlearn:logout'));
    }
    const type = res.headers.get('content-type') ?? '';
    let message = messageForStatus(res.status, path);
    if (!type.includes('application/json')) {
      // A proxy or gateway error (for example the API is not running).
      if (res.status >= 500) message = 'Unable to connect to the server. Please try again later.';
    } else {
      try {
        const data = (await res.json()) as ApiError;
        if (typeof data?.error === 'string' && data.error) message = data.error;
      } catch {
        /* malformed body */
      }
    }
    throw new Error(message);
  }
  if (res.status === 204) return undefined as T;
  const type = res.headers.get('content-type') ?? '';
  if (!type.includes('application/json')) return (await res.text()) as T;
  return (await res.json()) as T;
}

export const api = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, body?: unknown) =>
    request<T>(path, {
      method: 'POST',
      body: body instanceof FormData ? body : body === undefined ? undefined : JSON.stringify(body),
    }),
  put: <T>(path: string, body?: unknown) => request<T>(path, { method: 'PUT', body: JSON.stringify(body) }),
  patch: <T>(path: string, body?: unknown) => request<T>(path, { method: 'PATCH', body: JSON.stringify(body) }),
  del: <T>(path: string) => request<T>(path, { method: 'DELETE' }),
  download: async (path: string, filename: string) => {
    const token = getToken();
    const res = await fetch(`/api${path}`, { headers: token ? { authorization: `Bearer ${token}` } : {} });
    if (!res.ok) throw new Error('Download failed');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  },
};
