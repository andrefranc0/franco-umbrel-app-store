// Comunicação com Sonarr / Radarr / Bazarr.

export const API_PREFIX = { sonarr: 'api/v3', radarr: 'api/v3', bazarr: 'api' };
export const LABEL = { sonarr: 'Sonarr', radarr: 'Radarr', bazarr: 'Bazarr' };

export function normalizeUrl(url) {
  url = String(url || '').trim().replace(/\/+$/, '');
  if (url && !/^https?:\/\//i.test(url)) url = 'http://' + url;
  return url;
}

// Requisição "crua" — devolve o Response do fetch
export async function rawFetch(svc, prefix, apiPath, { method = 'GET', body, query, timeout = 30000 } = {}) {
  const base = normalizeUrl(svc?.url);
  if (!base || !svc.apiKey) {
    const e = new Error('Serviço não configurado'); e.status = 503; throw e;
  }
  const url = new URL(`${base}/${prefix}/${String(apiPath).replace(/^\/+/, '')}`);
  if (query) {
    const entries = query instanceof URLSearchParams ? [...query.entries()] : Object.entries(query);
    for (const [k, v] of entries) {
      if (Array.isArray(v)) v.forEach(x => url.searchParams.append(k, x));
      else if (v !== undefined && v !== null) url.searchParams.append(k, v);
    }
  }
  return fetch(url, {
    method,
    headers: {
      'X-Api-Key': svc.apiKey,
      'Accept': 'application/json',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(timeout),
    redirect: 'manual',
  });
}

// Cliente JSON por serviço, lendo a configuração atual
export function makeClient(getConfig) {
  async function json(service, path, opts = {}) {
    const res = await rawFetch(getConfig()[service], API_PREFIX[service], path, opts);
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    if (!res.ok) {
      const msg = (data && (data.message || data.error || (Array.isArray(data) && data[0]?.errorMessage))) || `HTTP ${res.status}`;
      const e = new Error(msg); e.status = res.status; e.data = data; throw e;
    }
    return data;
  }
  return { json };
}
