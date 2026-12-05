// Controle de acesso por usuário.
// Cada usuário tem uma tag própria no Sonarr/Radarr (ex.: "plateia-joao").
// Usuários comuns só enxergam e mexem em itens com a tag deles; o admin vê tudo.

const KIND = { sonarr: 'series', radarr: 'movie' };
const EXT_ID = { sonarr: 'tvdbId', radarr: 'tmdbId' };

export class Forbidden extends Error {
  constructor(msg = 'Você não tem acesso a este item') { super(msg); this.status = 403; }
}

export function makeAccess({ client, getUsers }) {
  const tagCache = { sonarr: null, radarr: null };          // Map label -> id
  const listCache = { sonarr: null, radarr: null };         // { t, data }
  const LIST_TTL = 10000;

  // ---------- Tags ----------
  async function tags(service, refresh = false) {
    if (!tagCache[service] || refresh) {
      const list = await client.json(service, 'tag');
      tagCache[service] = new Map(list.map(t => [t.label.toLowerCase(), t.id]));
    }
    return tagCache[service];
  }

  async function tagId(service, label, create = false) {
    let map = await tags(service);
    if (!map.has(label)) map = await tags(service, true);
    if (!map.has(label) && create) {
      const t = await client.json(service, 'tag', { method: 'POST', body: { label } });
      map.set(t.label.toLowerCase(), t.id);
    }
    return map.get(label) ?? null;
  }

  // ---------- Biblioteca (cache curto) ----------
  async function library(service) {
    const c = listCache[service];
    if (c && Date.now() - c.t < LIST_TTL) return c.data;
    const data = await client.json(service, KIND[service]);
    listCache[service] = { t: Date.now(), data };
    return data;
  }
  const invalidate = service => { if (service) listCache[service] = null; else listCache.sonarr = listCache.radarr = null; };

  async function ownedIds(service, user) {
    const tid = await tagId(service, user.tag);
    if (tid == null) return new Set();
    return new Set((await library(service)).filter(i => i.tags?.includes(tid)).map(i => i.id));
  }

  async function ownedItem(service, id, user) {
    id = Number(id);
    if (!Number.isInteger(id) || id <= 0) throw new Forbidden();
    const tid = await tagId(service, user.tag);
    if (tid == null) throw new Forbidden();
    let item;
    try { item = await client.json(service, `${KIND[service]}/${id}`); } catch { throw new Forbidden(); }
    if (!item.tags?.includes(tid)) throw new Forbidden();
    return item;
  }

  async function assertEpisodes(ids, user) {
    ids = [].concat(ids || []).map(Number).filter(Boolean);
    if (!ids.length) throw new Forbidden();
    const eps = await Promise.all(ids.map(i => client.json('sonarr', `episode/${i}`).catch(() => null)));
    if (eps.some(e => !e)) throw new Forbidden();
    const owned = await ownedIds('sonarr', user);
    if (!eps.every(e => owned.has(e.seriesId))) throw new Forbidden();
    return eps;
  }

  // ---------- Donos (para o admin) ----------
  async function owners(service, id) {
    const item = await client.json(service, `${KIND[service]}/${id}`);
    const map = await tags(service, true);
    const byId = new Map([...map].map(([l, i]) => [i, l]));
    const labels = new Set((item.tags || []).map(t => byId.get(t)));
    return getUsers().filter(u => labels.has(u.tag)).map(u => u.id);
  }

  async function setOwners(service, id, userIds) {
    const item = await client.json(service, `${KIND[service]}/${id}`);
    const users = getUsers();
    const allUserTags = new Set(users.map(u => u.tag));
    const map = await tags(service, true);
    const byId = new Map([...map].map(([l, i]) => [i, l]));
    // Mantém tags que não são de usuários do Plateia
    const keep = (item.tags || []).filter(t => !allUserTags.has(byId.get(t)));
    const add = [];
    for (const u of users.filter(x => userIds.includes(x.id))) add.push(await tagId(service, u.tag, true));
    await client.json(service, `${KIND[service]}/${id}`, { method: 'PUT', body: { ...item, tags: [...new Set([...keep, ...add])] } });
    invalidate(service);
  }

  async function claim(service, item, user) {
    const tid = await tagId(service, user.tag, true);
    if (item.tags?.includes(tid)) return item;
    const updated = await client.json(service, `${KIND[service]}/${item.id}`, { method: 'PUT', body: { ...item, tags: [...(item.tags || []), tid] } });
    invalidate(service);
    return updated;
  }

  // ---------- Política para usuários comuns ----------
  // Devolve { json, status } quando trata a resposta, ou { forward: {query, body} } para repassar.
  async function handle({ service, method, path, query, body, user }) {
    const q = query; // URLSearchParams
    const fwd = (over = {}) => ({ forward: { query: over.query ?? q, body: 'body' in over ? over.body : body } });
    if (service === 'bazarr') return bazarr();

    const kind = KIND[service];
    const idKey = service === 'sonarr' ? 'seriesId' : 'movieId';
    const seg = path.split('/');

    // Somente leitura e sem dados de outros usuários
    if (method === 'GET' && ['system/status', 'qualityprofile', 'rootfolder', 'languageprofile', `${kind}/lookup`].includes(path)) return fwd();

    // Lista: só os itens do usuário
    if (path === kind && method === 'GET') {
      const owned = await ownedIds(service, user);
      return { json: (await library(service)).filter(i => owned.has(i.id)) };
    }

    // Adicionar (ou entrar na lista, se já existir no servidor)
    if (path === kind && method === 'POST') {
      const ext = EXT_ID[service];
      const existing = (await library(service)).find(i => body?.[ext] && i[ext] === body[ext]);
      if (existing) return { status: 201, json: await claim(service, existing, user) };
      const roots = (await client.json(service, 'rootfolder')).map(r => r.path);
      if (!roots.includes(body?.rootFolderPath)) throw new Forbidden('Pasta raiz inválida');
      const tid = await tagId(service, user.tag, true);
      const clean = { ...body, tags: [tid] };
      delete clean.path; delete clean.id;
      invalidate(service);
      return fwd({ body: clean });
    }

    // Item específico
    if (seg[0] === kind && seg.length === 2) {
      const item = await ownedItem(service, seg[1], user);
      if (method === 'GET') return { json: item };
      if (method === 'PUT') {
        const allowed = ['monitored', 'qualityProfileId', 'seasons', 'seriesType', 'seasonFolder', 'minimumAvailability'];
        const next = { ...item };
        for (const k of allowed) if (body && k in body) next[k] = body[k];
        if (Array.isArray(body?.seasons)) {
          // Só o "monitored" de cada temporada pode mudar
          next.seasons = item.seasons.map(s => ({ ...s, monitored: body.seasons.find(x => x.seasonNumber === s.seasonNumber)?.monitored ?? s.monitored }));
        }
        invalidate(service);
        return { json: await client.json(service, `${kind}/${item.id}`, { method: 'PUT', body: next }) };
      }
      if (method === 'DELETE') {
        // Usuário comum nunca apaga: só sai da lista dele
        const tid = await tagId(service, user.tag);
        await client.json(service, `${kind}/${item.id}`, { method: 'PUT', body: { ...item, tags: item.tags.filter(t => t !== tid) } });
        invalidate(service);
        return { json: { removedFromList: true } };
      }
      throw new Forbidden();
    }

    // Episódios
    if (service === 'sonarr' && path === 'episode' && method === 'GET') {
      await ownedItem('sonarr', q.get('seriesId'), user);
      return fwd();
    }
    if (service === 'sonarr' && path === 'episode/monitor' && method === 'PUT') {
      await assertEpisodes(body?.episodeIds, user);
      return fwd({ body: { episodeIds: body.episodeIds, monitored: Boolean(body.monitored) } });
    }
    if (service === 'sonarr' && path === 'episodefile' && method === 'GET') {
      await ownedItem('sonarr', q.get('seriesId'), user);
      return fwd();
    }

    // Fila
    if (path === 'queue/details' && method === 'GET') {
      await ownedItem(service, q.get(idKey), user);
      return fwd();
    }
    if ((path === 'queue' || path === 'queue/status') && method === 'GET') {
      const owned = await ownedIds(service, user);
      const all = await client.json(service, 'queue', { query: { page: 1, pageSize: 1000, ...(service === 'sonarr' ? { includeSeries: true, includeEpisode: true } : { includeMovie: true }) } });
      const records = (all.records || []).filter(r => owned.has(r[idKey]));
      if (path === 'queue/status') return { json: { totalCount: records.length } };
      return { json: { ...all, records, totalRecords: records.length } };
    }
    if (seg[0] === 'queue' && seg.length === 2 && method === 'DELETE') {
      const owned = await ownedIds(service, user);
      const all = await client.json(service, 'queue', { query: { page: 1, pageSize: 1000 } });
      const rec = (all.records || []).find(r => r.id === Number(seg[1]));
      if (!rec || !owned.has(rec[idKey])) throw new Forbidden();
      return fwd({ body: undefined });
    }

    // Comandos de busca
    if (path === 'command' && method === 'POST') {
      const name = body?.name;
      if (name === 'SeriesSearch' || name === 'SeasonSearch') {
        await ownedItem('sonarr', body.seriesId, user);
        return fwd({ body: name === 'SeriesSearch' ? { name, seriesId: body.seriesId } : { name, seriesId: body.seriesId, seasonNumber: body.seasonNumber } });
      }
      if (name === 'EpisodeSearch') { await assertEpisodes(body.episodeIds, user); return fwd({ body: { name, episodeIds: body.episodeIds } }); }
      if (name === 'MoviesSearch') {
        const ids = [].concat(body.movieIds || []);
        if (!ids.length) throw new Forbidden();
        for (const i of ids) await ownedItem('radarr', i, user);
        return fwd({ body: { name, movieIds: ids } });
      }
      throw new Forbidden('Comando não permitido');
    }

    // Busca interativa
    if (path === 'release' && method === 'GET') {
      if (service === 'sonarr') {
        if (q.get('episodeId')) await assertEpisodes([q.get('episodeId')], user);
        else await ownedItem('sonarr', q.get('seriesId'), user);
      } else await ownedItem('radarr', q.get('movieId'), user);
      return fwd();
    }
    // Só é possível baixar lançamentos que vieram de uma busca permitida acima
    // (o Sonarr/Radarr guarda os resultados pelo guid da busca).
    if (path === 'release' && method === 'POST') return fwd();

    // Calendário e histórico filtrados
    if (path === 'calendar' && method === 'GET') {
      const owned = await ownedIds(service, user);
      const data = await client.json(service, 'calendar', { query: q });
      return { json: data.filter(x => owned.has(service === 'sonarr' ? x.seriesId : x.id)) };
    }
    if (path === 'history' && method === 'GET') {
      const owned = await ownedIds(service, user);
      const qq = new URLSearchParams(q); const want = Number(q.get('pageSize') || 40); qq.set('pageSize', 500);
      const data = await client.json(service, 'history', { query: qq });
      const records = (data.records || []).filter(r => owned.has(r[idKey])).slice(0, want);
      return { json: { ...data, records, totalRecords: records.length } };
    }

    throw new Forbidden('Ação não permitida');

    // ---------- Bazarr ----------
    async function bazarr() {
      const sid = q.get('seriesid') ?? q.get('seriesid[]');
      const rid = q.get('radarrid') ?? q.get('radarrid[]');
      const eid = q.get('episodeid');
      if (method === 'GET' && path === 'system/status') return fwd();

      const checkEpisode = async () => {
        const [ep] = await assertEpisodes([eid], user);
        if (sid != null && Number(sid) !== ep.seriesId) throw new Forbidden();
      };
      if (path === 'episodes' && method === 'GET') { await ownedItem('sonarr', sid, user); return fwd(); }
      if (path === 'movies' && method === 'GET') { await ownedItem('radarr', rid, user); return fwd(); }
      if (path === 'episodes/subtitles' && method === 'PATCH') { await ownedItem('sonarr', sid, user); await checkEpisode(); return fwd(); }
      if (path === 'movies/subtitles' && method === 'PATCH') { await ownedItem('radarr', rid, user); return fwd(); }
      if (path === 'series' && method === 'PATCH') { await ownedItem('sonarr', sid, user); return fwd(); }
      if (path === 'movies' && method === 'PATCH') { await ownedItem('radarr', rid, user); return fwd(); }
      if (path === 'providers/episodes' && (method === 'GET' || method === 'POST')) { await checkEpisode(); return fwd(); }
      if (path === 'providers/movies' && (method === 'GET' || method === 'POST')) { await ownedItem('radarr', rid, user); return fwd(); }
      throw new Forbidden('Ação não permitida');
    }
  }

  return { handle, owners, setOwners, invalidate, tagId };
}
