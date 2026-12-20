const TOKEN_KEY = 'code0.token';

export const tokenStore = {
  get() {
    try {
      return localStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  },
  set(t) {
    try {
      if (t) localStorage.setItem(TOKEN_KEY, t);
      else localStorage.removeItem(TOKEN_KEY);
    } catch {
      /* storage unavailable */
    }
  },
};

let onUnauthorized = () => {};
export const setUnauthorizedHandler = (fn) => (onUnauthorized = fn);

export async function request(method, url, body) {
  const token = tokenStore.get();
  const res = await fetch(`/api${url}`, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* empty body */
  }
  if (res.status === 401 && !url.startsWith('/auth/')) onUnauthorized();
  if (!res.ok) throw new Error(data?.error || `Request failed (${res.status})`);
  return data;
}

export async function download(url) {
  const token = tokenStore.get();
  const res = await fetch(`/api${url}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) {
    const j = await res.json().catch(() => ({}));
    throw new Error(j.error || `Download failed (${res.status})`);
  }
  const name = (res.headers.get('content-disposition') || '').match(/filename="([^"]+)"/)?.[1] || 'download.txt';
  const blob = await res.blob();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function saveText(name, text, type = 'text/plain') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

const q = (o) => {
  const s = new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== ''));
  return s.toString() ? `?${s}` : '';
};

export const api = {
  health: () => request('GET', '/health'),
  register: (b) => request('POST', '/auth/register', b),
  login: (b) => request('POST', '/auth/login', b),
  demo: () => request('POST', '/auth/demo'),
  me: () => request('GET', '/auth/me'),
  updateMe: (b) => request('PATCH', '/auth/me', b),
  changePassword: (b) => request('POST', '/auth/password', b),

  repos: (params = {}) => request('GET', `/repos${q(params)}`),
  repo: (id) => request('GET', `/repos/${id}`),
  addLocal: (path, name) => request('POST', '/repos/local', { path, name }),
  addGithub: (url, ref) => request('POST', '/repos/github', { url, ref }),
  addSample: () => request('POST', '/repos/sample'),
  renameRepo: (id, name) => request('PATCH', `/repos/${id}`, { name }),
  activate: (id) => request('POST', `/repos/${id}/activate`),
  reindex: (id) => request('POST', `/repos/${id}/reindex`),
  removeRepo: (id) => request('DELETE', `/repos/${id}`),
  history: (id) => request('GET', `/repos/${id}/history`),
  freshness: (id) => request('GET', `/repos/${id}/freshness`),
  overview: (id) => request('GET', `/repos/${id}/overview`),
  issues: (id, severity) => request('GET', `/repos/${id}/issues${q({ severity })}`),
  onboarding: (id, ai) => request('GET', `/repos/${id}/onboarding${q({ ai: ai ? 1 : '' })}`),
  architecture: (id) => request('GET', `/repos/${id}/architecture`),
  jobs: (active) => request('GET', `/jobs${q({ active: active ? 1 : '' })}`),
  job: (id) => request('GET', `/jobs/${id}`),

  tree: (id) => request('GET', `/repos/${id}/tree`),
  file: (id, path) => request('GET', `/repos/${id}/file${q({ path })}`),
  search: (id, query, type) => request('GET', `/repos/${id}/search${q({ q: query, type })}`),
  symbol: (id, symbolId) => request('GET', `/repos/${id}/symbols/${symbolId}`),
  source: (id, c) => request('GET', `/repos/${id}/source${q({ file: c.file, start: c.startLine, end: c.endLine, fileHash: c.fileHash, rangeHash: c.rangeHash })}`),
  moduleGraph: (id, level, limit) => request('GET', `/repos/${id}/graph/modules${q({ level, limit })}`),
  callGraph: (id, symbolId, depth) => request('GET', `/repos/${id}/graph/calls/${symbolId}${q({ depth })}`),
  explain: (id, body) => request('POST', `/repos/${id}/explain`, body),

  conversations: (params = {}) => request('GET', `/conversations${q(params)}`),
  createConversation: (repoId) => request('POST', '/conversations', { repoId }),
  conversation: (id) => request('GET', `/conversations/${id}`),
  renameConversation: (id, title) => request('PATCH', `/conversations/${id}`, { title }),
  deleteConversation: (id) => request('DELETE', `/conversations/${id}`),
  send: (id, content, engine) => request('POST', `/conversations/${id}/messages`, { content, engine }),

  verify: (repoId, text, label) => request('POST', '/trust/verify', { repoId, text, label }),
  verifications: (repoId) => request('GET', `/trust/verifications${q({ repoId })}`),
  verification: (id) => request('GET', `/trust/verifications/${id}`),
  trustAnswers: (repoId) => request('GET', `/trust/answers${q({ repoId })}`),
  probe: (id, count, engine) => request('POST', `/repos/${id}/probe`, { count, engine }),
  probes: (id) => request('GET', `/repos/${id}/probes`),

  dashboard: () => request('GET', '/dashboard'),
  metrics: (repoId) => request('GET', `/metrics${q({ repoId })}`),
  activities: () => request('GET', '/activities'),
  settings: () => request('GET', '/settings'),
  saveSettings: (b) => request('PUT', '/settings', b),
  testAi: () => request('POST', '/settings/test-ai'),
  testGithub: () => request('POST', '/settings/test-github'),
};
