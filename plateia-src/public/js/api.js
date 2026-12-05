// Cliente da API do Plateia (que repassa para Sonarr/Radarr).

export class ApiError extends Error {
  constructor(message, status, data) { super(message); this.status = status; this.data = data; }
}

export async function api(path, { method = 'GET', body, query } = {}) {
  let url = path;
  if (query) {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) {
      if (v === undefined || v === null) continue;
      if (Array.isArray(v)) v.forEach(x => qs.append(k, x)); else qs.set(k, v);
    }
    const s = qs.toString();
    if (s) url += (url.includes('?') ? '&' : '?') + s;
  }
  const res = await fetch(url, {
    method,
    credentials: 'same-origin',
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let data = null;
  const text = await res.text();
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (res.status === 401 && !path.startsWith('/api/login') && !path.startsWith('/api/account')) {
    window.dispatchEvent(new Event('plateia:unauthorized'));
  }
  if (!res.ok) throw new ApiError(errorMessage(data, res.status), res.status, data);
  return data;
}

// Sonarr/Radarr devolvem erros em formatos variados
function errorMessage(data, status) {
  if (!data) return `Erro ${status}`;
  if (typeof data === 'string') return data.slice(0, 200);
  if (data.error) return data.error;
  if (data.message) return data.message;
  if (Array.isArray(data) && data[0]?.errorMessage) return data.map(e => e.errorMessage).join(' • ');
  return `Erro ${status}`;
}

export const sonarr = (p, o) => api(`/api/sonarr/${p}`, o);
export const radarr = (p, o) => api(`/api/radarr/${p}`, o);
export const bazarr = (p, o) => api(`/api/bazarr/${p}`, o);
export const arr = service => (service === 'sonarr' ? sonarr : radarr);

// Estado global + caches simples
export const store = {
  state: null,
  cache: new Map(),
};

export async function cached(key, loader, ttl = 60000) {
  const hit = store.cache.get(key);
  if (hit && Date.now() - hit.t < ttl) return hit.v;
  const v = await loader();
  store.cache.set(key, { v, t: Date.now() });
  return v;
}

export function invalidate(prefix) {
  for (const k of store.cache.keys()) if (k.startsWith(prefix)) store.cache.delete(k);
}

export const library = {
  series: () => cached('sonarr:series', () => sonarr('series')),
  movies: () => cached('radarr:movies', () => radarr('movie')),
};

export const meta = {
  profiles: s => cached(`${s}:qualityprofile`, () => arr(s)('qualityprofile'), 300000),
  roots: s => cached(`${s}:rootfolder`, () => arr(s)('rootfolder'), 300000),
  status: s => cached(`${s}:status`, () => arr(s)('system/status'), 600000),
  languageProfiles: () => cached('sonarr:languageprofile', () => sonarr('languageprofile').catch(() => []), 600000),
};
