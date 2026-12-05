import { h, clear, icon, poster, spinner, emptyState, bytes } from '../ui.js';
import { library, store, invalidate } from '../api.js';

const FILTERS = {
  sonarr: [
    ['all', 'Todas'], ['monitored', 'Monitoradas'], ['missing', 'Faltando episódios'], ['complete', 'Completas'], ['continuing', 'Em exibição'],
  ],
  radarr: [
    ['all', 'Todos'], ['monitored', 'Monitorados'], ['missing', 'Faltando'], ['downloaded', 'Baixados'], ['unmonitored', 'Não monitorados'],
  ],
};
const SORTS = [['title', 'Título'], ['added', 'Adicionados recentemente'], ['year', 'Ano'], ['size', 'Tamanho em disco']];

export async function renderLibrary(view, service) {
  const isTv = service === 'sonarr';
  const label = isTv ? 'Séries' : 'Filmes';
  if (!store.state.services[service]) {
    return clear(view, emptyState('server', `${isTv ? 'Sonarr' : 'Radarr'} não conectado`, 'Configure a conexão em Ajustes.',
      h('a', { class: 'btn btn-primary', href: '#/configuracoes' }, 'Ir para Ajustes')));
  }
  const key = `plateia:lib:${service}`;
  const st = { filter: 'all', sort: 'title', q: '', ...JSON.parse(sessionStorage.getItem(key) || '{}') };
  const persist = () => sessionStorage.setItem(key, JSON.stringify(st));

  const grid = h('div', { class: 'poster-grid' });
  const countEl = h('span', { class: 'count' });
  const q = h('input', { class: 'input input-search', type: 'search', placeholder: `Filtrar ${label.toLowerCase()}…`, value: st.q });
  const chips = h('div', { class: 'chip-row' }, FILTERS[service].map(([v, l]) =>
    h('button', { class: `chip-btn ${st.filter === v ? 'active' : ''}`, 'data-v': v, onclick: () => {
      st.filter = v; chips.querySelectorAll('button').forEach(b => b.classList.toggle('active', b.dataset.v === v)); draw();
    } }, l)));
  const sortSel = h('select', { class: 'input input-sm', onchange: e => { st.sort = e.target.value; draw(); } },
    SORTS.map(([v, l]) => h('option', { value: v, selected: v === st.sort || undefined }, l)));
  const refresh = h('button', { class: 'icon-btn', title: 'Atualizar', onclick: () => { invalidate(isTv ? 'sonarr:series' : 'radarr:movies'); load(); } }, icon('refresh'));

  clear(view,
    h('header', { class: 'page-head' },
      h('div', {}, h('h1', { class: 'page-title' }, label, countEl),
        h('p', { class: 'muted' }, store.state.isAdmin
          ? (isTv ? 'Tudo o que o Sonarr está acompanhando.' : 'Tudo o que o Radarr está acompanhando.')
          : (isTv ? 'As séries da sua lista.' : 'Os filmes da sua lista.'))),
      h('div', { class: 'row gap-sm' }, refresh, h('a', { class: 'btn btn-primary', href: '#/descobrir' }, icon('plus', 18), ' Adicionar'))),
    h('div', { class: 'toolbar' }, q, chips, sortSel),
    grid);

  let items = [];
  q.addEventListener('input', () => { st.q = q.value; draw(); });

  async function load() {
    clear(grid, spinner());
    try {
      items = await (isTv ? library.series() : library.movies());
      draw();
    } catch (e) {
      clear(grid, emptyState('alert', 'Não foi possível carregar', e.message));
    }
  }

  function matches(it) {
    const s = it.statistics || {};
    switch (st.filter) {
      case 'monitored': return it.monitored;
      case 'unmonitored': return !it.monitored;
      case 'missing': return isTv ? it.monitored && (s.episodeCount || 0) > (s.episodeFileCount || 0) : it.monitored && !it.hasFile;
      case 'complete': return (s.episodeCount || 0) > 0 && s.episodeFileCount >= s.episodeCount;
      case 'continuing': return it.status === 'continuing';
      case 'downloaded': return it.hasFile;
      default: return true;
    }
  }

  function draw() {
    persist();
    const term = st.q.trim().toLowerCase();
    let list = items.filter(it => matches(it) && (!term || it.title.toLowerCase().includes(term) || (it.originalTitle || '').toLowerCase().includes(term)));
    const sizeOf = it => it.statistics?.sizeOnDisk ?? it.sizeOnDisk ?? 0;
    list.sort({
      title: (a, b) => (a.sortTitle || a.title).localeCompare(b.sortTitle || b.title, 'pt-BR'),
      added: (a, b) => new Date(b.added) - new Date(a.added),
      year: (a, b) => (b.year || 0) - (a.year || 0),
      size: (a, b) => sizeOf(b) - sizeOf(a),
    }[st.sort]);
    countEl.textContent = items.length;
    if (!items.length) {
      return clear(grid, emptyState(isTv ? 'tv' : 'film', `Nenhum${isTv ? 'a série' : ' filme'} ${store.state.isAdmin ? 'ainda' : 'na sua lista'}`, 'Comece adicionando pela busca.',
        h('a', { class: 'btn btn-primary', href: '#/descobrir' }, icon('search', 18), ' Buscar')));
    }
    if (!list.length) return clear(grid, emptyState('filter', 'Nada com esse filtro', 'Tente outro filtro ou termo.'));
    clear(grid, list.map(it => card(it)));
  }

  function card(it) {
    const s = it.statistics || {};
    let badge, progress = null;
    if (isTv) {
      const total = s.episodeCount || 0, have = s.episodeFileCount || 0;
      const pct = total ? Math.round(have / total * 100) : 0;
      progress = h('div', { class: `progress ${pct >= 100 ? 'done' : !it.monitored ? 'off' : ''}` }, h('i', { style: { width: `${pct}%` } }));
      badge = h('span', { class: 'card-sub' }, `${have}/${total} episódios`, it.statistics?.sizeOnDisk ? ` · ${bytes(s.sizeOnDisk)}` : '');
    } else {
      const state = it.hasFile ? ['ok', 'Baixado'] : !it.monitored ? ['off', 'Não monitorado'] : it.isAvailable === false ? ['soon', 'Não lançado'] : ['warn', 'Faltando'];
      badge = h('span', { class: 'card-sub' }, h('i', { class: `dot dot-${state[0]}` }), state[1], it.year ? ` · ${it.year}` : '');
    }
    return h('a', { class: `card ${it.monitored ? '' : 'unmonitored'}`, href: `#/${isTv ? 'series' : 'filmes'}/${it.id}` },
      h('div', { class: 'card-media' }, poster(it, service),
        !it.monitored ? h('span', { class: 'corner-badge muted-badge' }, icon('bookmark', 13)) : null,
        progress),
      h('div', { class: 'card-body' }, h('h3', { class: 'card-title', title: it.title }, it.title), badge));
  }

  load();
}
