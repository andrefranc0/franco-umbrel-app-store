import { h, clear, icon, poster, debounce, spinner, emptyState, dateShort, epCode } from '../ui.js';
import { sonarr, radarr, store, library } from '../api.js';
import { openAddModal } from './add.js';

const SS_KEY = 'plateia:discover';

export async function renderDiscover(view) {
  const svc = store.state.services;
  const saved = JSON.parse(sessionStorage.getItem(SS_KEY) || '{}');
  let scope = saved.scope || 'all';
  if (!svc.sonarr && scope === 'tv') scope = 'all';
  if (!svc.radarr && scope === 'movie') scope = 'all';

  const input = h('input', {
    class: 'search-input', type: 'search', placeholder: 'Busque uma série ou filme…',
    value: saved.q || '', autocomplete: 'off', enterkeyhint: 'search',
  });
  const seg = h('div', { class: 'segmented' },
    [['all', 'Tudo'], ['tv', 'Séries'], ['movie', 'Filmes']].map(([v, l]) => h('button', {
      class: v === scope ? 'active' : '', 'data-v': v,
      disabled: (v === 'tv' && !svc.sonarr) || (v === 'movie' && !svc.radarr) || undefined,
      onclick: () => { scope = v; seg.querySelectorAll('button').forEach(b => b.classList.toggle('active', b.dataset.v === v)); run(); },
    }, l)));
  const results = h('div', { class: 'results' });

  clear(view,
    h('section', { class: 'hero-search' },
      h('h1', { class: 'display' }, 'O que vamos assistir', h('span', { class: 'grad' }, '?')),
      h('p', { class: 'muted' }, 'Busque, adicione e acompanhe tudo do Sonarr e do Radarr em um só lugar.'),
      h('div', { class: 'search-box' }, icon('search', 22), input,
        h('button', { class: 'icon-btn clear-btn', 'aria-label': 'Limpar', onclick: () => { input.value = ''; run(); input.focus(); } }, icon('x'))),
      seg),
    results);

  let token = 0;
  async function run() {
    const q = input.value.trim();
    sessionStorage.setItem(SS_KEY, JSON.stringify({ q, scope }));
    view.querySelector('.search-box').classList.toggle('has-value', !!q);
    const my = ++token;
    if (q.length < 2) return renderHome(results);
    clear(results, spinner('Buscando…'));

    const wantTv = svc.sonarr && scope !== 'movie';
    const wantMovie = svc.radarr && scope !== 'tv';
    const [tv, mv, libS, libM] = await Promise.all([
      wantTv ? sonarr('series/lookup', { query: { term: q } }).catch(e => ({ error: e.message })) : null,
      wantMovie ? radarr('movie/lookup', { query: { term: q } }).catch(e => ({ error: e.message })) : null,
      wantTv ? library.series().catch(() => []) : [],
      wantMovie ? library.movies().catch(() => []) : [],
    ]);
    if (my !== token) return;

    const byTvdb = new Map(libS.map(s => [s.tvdbId, s]));
    const byTmdb = new Map(libM.map(m => [m.tmdbId, m]));
    clear(results);
    if (tv) results.append(resultSection('Séries', 'tv', tv, 'sonarr', it => byTvdb.get(it.tvdbId)));
    if (mv) results.append(resultSection('Filmes', 'film', mv, 'radarr', it => byTmdb.get(it.tmdbId)));
    if ((!tv || tv.length === 0) && (!mv || mv.length === 0) && !tv?.error && !mv?.error) {
      results.replaceChildren(emptyState('search', 'Nada encontrado', `Não achamos resultados para “${q}”. Tente outro nome ou o título original.`));
    }
  }

  function resultSection(title, ic, list, service, existing) {
    if (list.error) {
      return h('section', { class: 'section' }, h('h2', { class: 'section-title' }, icon(ic, 20), title),
        h('div', { class: 'notice notice-warn' }, icon('alert', 18), h('span', {}, list.error)));
    }
    if (!list.length) return h('div');
    return h('section', { class: 'section' },
      h('h2', { class: 'section-title' }, icon(ic, 20), title, h('span', { class: 'count' }, list.length)),
      h('div', { class: 'poster-grid' }, list.slice(0, 40).map(item => resultCard(item, service, existing(item)))));
  }

  function resultCard(item, service, inLib) {
    const detail = inLib ? `#/${service === 'sonarr' ? 'series' : 'filmes'}/${inLib.id}` : null;
    const card = h('article', { class: `card ${inLib ? 'in-lib' : ''}`, tabindex: 0 },
      h('div', { class: 'card-media' },
        poster(item, service),
        inLib ? h('span', { class: 'corner-badge ok' }, icon('check', 14), store.state.isAdmin ? ' Na biblioteca' : ' Na sua lista') : null,
        h('div', { class: 'card-hover' },
          inLib ? h('span', { class: 'btn btn-glass btn-sm' }, 'Abrir', icon('chevron', 16))
            : h('span', { class: 'btn btn-primary btn-sm' }, icon('plus', 16), ' Adicionar'))),
      h('div', { class: 'card-body' },
        h('h3', { class: 'card-title', title: item.title }, item.title),
        h('div', { class: 'card-sub' }, item.year || '—', service === 'sonarr' && item.network ? ` · ${item.network}` : '')));
    const open = () => {
      if (detail) location.hash = detail;
      else openAddModal(item, service, created => {
        if (created?.id) location.hash = `#/${service === 'sonarr' ? 'series' : 'filmes'}/${created.id}`;
      });
    };
    card.addEventListener('click', open);
    card.addEventListener('keydown', e => { if (e.key === 'Enter') open(); });
    return card;
  }

  input.addEventListener('input', debounce(run, 450));
  input.addEventListener('keydown', e => { if (e.key === 'Enter') run(); });
  run();
  if (!saved.q) setTimeout(() => input.focus(), 50);
}

// Tela inicial (sem busca): próximos episódios, lançamentos e recentes
async function renderHome(results) {
  const svc = store.state.services;
  if (!svc.sonarr && !svc.radarr) {
    return clear(results, emptyState('server', 'Nenhum serviço conectado', 'Conecte o Sonarr e/ou o Radarr em Ajustes para começar.',
      h('a', { class: 'btn btn-primary', href: '#/configuracoes' }, 'Ir para Ajustes')));
  }
  clear(results, spinner());
  const now = new Date();
  const in7 = new Date(Date.now() + 7 * 864e5);
  const in90 = new Date(Date.now() + 90 * 864e5);
  const [eps, movies, libS, libM] = await Promise.all([
    svc.sonarr ? sonarr('calendar', { query: { start: now.toISOString(), end: in7.toISOString(), includeSeries: true } }).catch(() => []) : [],
    svc.radarr ? radarr('calendar', { query: { start: now.toISOString(), end: in90.toISOString() } }).catch(() => []) : [],
    svc.sonarr ? library.series().catch(() => []) : [],
    svc.radarr ? library.movies().catch(() => []) : [],
  ]);
  if (!results.isConnected) return;
  clear(results);

  if (eps.length) {
    results.append(h('section', { class: 'section' },
      h('h2', { class: 'section-title' }, icon('calendar', 20), 'Próximos episódios', h('span', { class: 'count' }, '7 dias')),
      h('div', { class: 'rail' }, eps.slice(0, 30).map(ep => {
        const s = ep.series || libS.find(x => x.id === ep.seriesId) || {};
        return h('a', { class: 'rail-card', href: `#/series/${ep.seriesId}` },
          poster(s, 'sonarr'),
          h('div', { class: 'rail-info' },
            h('strong', {}, s.title),
            h('span', {}, `${epCode(ep.seasonNumber, ep.episodeNumber)} · ${ep.title || 'A definir'}`),
            h('span', { class: 'rail-date' }, icon('clock', 13), ' ', relDay(ep.airDateUtc))));
      }))));
  }

  const upcoming = movies
    .map(m => ({ m, d: nextMovieDate(m) }))
    .filter(x => x.d && x.d >= now)
    .sort((a, b) => a.d - b.d);
  if (upcoming.length) {
    results.append(h('section', { class: 'section' },
      h('h2', { class: 'section-title' }, icon('film', 20), 'Lançamentos de filmes', h('span', { class: 'count' }, '90 dias')),
      h('div', { class: 'rail' }, upcoming.slice(0, 20).map(({ m, d }) => h('a', { class: 'rail-card', href: `#/filmes/${m.id}` },
        poster(m, 'radarr'),
        h('div', { class: 'rail-info' }, h('strong', {}, m.title),
          h('span', {}, m.digitalRelease && new Date(m.digitalRelease).getTime() === d.getTime() ? 'Digital' : m.physicalRelease && new Date(m.physicalRelease).getTime() === d.getTime() ? 'Físico' : 'Cinemas'),
          h('span', { class: 'rail-date' }, icon('clock', 13), ' ', dateShort(d))))))));
  }

  const recent = [
    ...libS.map(x => ({ x, s: 'sonarr' })),
    ...libM.map(x => ({ x, s: 'radarr' })),
  ].filter(r => r.x.added).sort((a, b) => new Date(b.x.added) - new Date(a.x.added)).slice(0, 18);
  if (recent.length) {
    results.append(h('section', { class: 'section' },
      h('h2', { class: 'section-title' }, icon('sparkles', 20), store.state.isAdmin ? 'Adicionados recentemente' : 'Na sua lista'),
      h('div', { class: 'poster-grid' }, recent.map(({ x, s }) => h('a', {
        class: 'card', href: `#/${s === 'sonarr' ? 'series' : 'filmes'}/${x.id}`,
      },
      h('div', { class: 'card-media' }, poster(x, s),
        h('span', { class: 'corner-badge' }, icon(s === 'sonarr' ? 'tv' : 'film', 13), s === 'sonarr' ? ' Série' : ' Filme')),
      h('div', { class: 'card-body' }, h('h3', { class: 'card-title' }, x.title), h('div', { class: 'card-sub' }, x.year || '')))))));
  }

  if (!results.children.length) {
    results.append(emptyState('sparkles', store.state.isAdmin ? 'Sua biblioteca está vazia' : 'Sua lista está vazia', 'Use a busca acima para adicionar a primeira série ou filme.'));
  }
}

function nextMovieDate(m) {
  const now = Date.now();
  const ds = [m.inCinemas, m.digitalRelease, m.physicalRelease].filter(Boolean).map(d => new Date(d)).filter(d => d.getTime() >= now - 864e5);
  ds.sort((a, b) => a - b);
  return ds[0] || null;
}

function relDay(d) {
  const date = new Date(d);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const diff = Math.round((new Date(date).setHours(0, 0, 0, 0) - today) / 864e5);
  const time = date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  if (diff === 0) return `Hoje, ${time}`;
  if (diff === 1) return `Amanhã, ${time}`;
  return `${date.toLocaleDateString('pt-BR', { weekday: 'long' }).replace('-feira', '')}, ${time}`;
}
