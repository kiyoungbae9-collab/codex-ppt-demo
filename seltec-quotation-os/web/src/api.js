export class ApiError extends Error {
  constructor(status, body) {
    super(body?.error || `요청 실패 (${status})`);
    this.status = status;
    this.code = body?.code;
    this.details = body?.details;
  }
}

let onUnauthorized = () => {};
export const setUnauthorizedHandler = (fn) => (onUnauthorized = fn);

async function request(method, url, body, opts = {}) {
  const init = { method, headers: {}, credentials: 'same-origin' };
  if (body instanceof FormData) init.body = body;
  else if (body !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  const res = await fetch(url, init);
  if (opts.raw) {
    if (!res.ok) throw new ApiError(res.status, await res.json().catch(() => ({})));
    return res;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && !url.includes('/auth/')) onUnauthorized();
    throw new ApiError(res.status, data);
  }
  return data;
}

export const api = {
  get: (url) => request('GET', url),
  post: (url, body = {}) => request('POST', url, body),
  put: (url, body = {}) => request('PUT', url, body),
  del: (url) => request('DELETE', url),
  upload: (url, fields, file) => {
    const fd = new FormData();
    for (const [k, v] of Object.entries(fields || {})) if (v !== undefined && v !== null) fd.append(k, v);
    fd.append('file', file);
    return request('POST', url, fd);
  },
  blob: async (url, body) => {
    const res = await request(body === undefined ? 'GET' : 'POST', url, body, { raw: true });
    return res.blob();
  },
};

export const qs = (o) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o || {})) if (v !== undefined && v !== null && v !== '') p.set(k, v);
  const s = p.toString();
  return s ? `?${s}` : '';
};

// PDF·첨부파일 주소에 붙이는 서명 토큰 (iPhone 홈 화면 앱은 새 창에 로그인 쿠키를 넘기지 않음)
let fileToken = '';
export const setFileToken = (t) => (fileToken = t || '');
export const withFileToken = (url) => (fileToken ? `${url}${url.includes('?') ? '&' : '?'}t=${encodeURIComponent(fileToken)}` : url);
export const fileUrl = (id, download) => withFileToken(`/api/files/${id}${download ? '?download=1' : ''}`);
