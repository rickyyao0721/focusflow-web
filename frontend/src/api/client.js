const TOKEN_KEY = 'focusflow_token';

export const getToken = () => localStorage.getItem(TOKEN_KEY);
export const setToken = (t) => (t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY));

export class ApiError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

let onUnauthorized = () => {};
export const setUnauthorizedHandler = (fn) => { onUnauthorized = fn; };

export async function api(method, path, { body, form, raw } = {}) {
  const headers = {};
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload;
  if (form) payload = form;
  else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(path, { method, headers, body: payload });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', '無法連線到伺服器，請檢查網路後重試');
  }
  if (raw && res.ok) return res;
  let json = null;
  try { json = await res.json(); } catch { /* ignore */ }
  if (!res.ok || !json?.success) {
    const e = json?.error ?? {};
    if (res.status === 401 && token && ['INVALID_TOKEN', 'AUTH_REQUIRED'].includes(e.code)) onUnauthorized();
    throw new ApiError(res.status, e.code ?? 'UNKNOWN', e.message ?? '發生未知錯誤', e);
  }
  return json.data;
}

export const get = (p) => api('GET', p);
export const post = (p, body) => api('POST', p, { body });
export const patch = (p, body) => api('PATCH', p, { body });
export const del = (p) => api('DELETE', p);
export const authedUrl = (path) => `${path}${path.includes('?') ? '&' : '?'}access_token=${encodeURIComponent(getToken() ?? '')}`;
export async function fetchBlobUrl(path) {
  const res = await api('GET', path, { raw: true });
  return URL.createObjectURL(await res.blob());
}
