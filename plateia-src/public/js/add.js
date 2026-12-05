import { h, icon, toast, modal, select, imageUrl, poster, runtime, bytes } from '../ui.js';
import { sonarr, radarr, meta, invalidate } from '../api.js';

const PREF_KEY = 'plateia:addPrefs';
const prefs = () => { try { return JSON.parse(localStorage.getItem(PREF_KEY)) || {}; } catch { return {}; } };
const savePrefs = p => localStorage.setItem(PREF_KEY, JSON.stringify({ ...prefs(), ...p }));

const MONITOR = [
  { value: 'all', label: 'Todos os episódios' },
  { value: 'future', label: 'Apenas episódios futuros' },
  { value: 'missing', label: 'Episódios que faltam' },
  { value: 'existing', label: 'Episódios já existentes' },
  { value: 'firstSeason', label: 'Primeira temporada' },
  { value: 'pilot', label: 'Apenas o piloto' },
  { value: 'none', label: 'Nenhum (escolho depois)' },
];
const SERIES_TYPE = [
  { value: 'standard', label: 'Padrão' },
  { value: 'anime', label: 'Anime' },
  { value: 'daily', label: 'Diário / talk show' },
];
const AVAILABILITY = [
  { value: 'announced', label: 'Anunciado' },
  { value: 'inCinemas', label: 'Nos cinemas' },
  { value: 'released', label: 'Lançado (digital/físico)' },
];

function rating(item) {
  const v = item.ratings?.value ?? item.ratings?.imdb?.value ?? item.ratings?.tmdb?.value;
  return v ? h('span', { class: 'chip chip-star' }, '★ ', Number(v).toFixed(1)) : null;
}

export function itemMeta(item, service) {
  const parts = [];
  if (item.year) parts.push(item.year);
  if (service === 'sonarr') {
    if (item.network) parts.push(item.network);
    if (item.seasonCount ?? item.statistics?.seasonCount) parts.push(`${item.seasonCount ?? item.statistics.seasonCount} temporada(s)`);
    if (item.status) parts.push(item.status === 'ended' ? 'Finalizada' : item.status === 'continuing' ? 'Em exibição' : item.status === 'upcoming' ? 'Em breve' : item.status);
  } else {
    if (item.runtime) parts.push(runtime(item.runtime));
    if (item.studio) parts.push(item.studio);
    if (item.certification) parts.push(item.certification);
  }
  return parts;
}

export async function openAddModal(item, service, onAdded) {
  const isTv = service === 'sonarr';
  const p = prefs()[service] || {};
  const backdrop = imageUrl(item, 'fanart', service);

  const header = h('div', { class: 'add-hero', style: backdrop ? { backgroundImage: `url("${backdrop}")` } : {} },
    h('div', { class: 'add-hero-inner' },
      poster(item, service, 'poster-sm'),
      h('div', {},
        h('h2', { class: 'add-title' }, item.title),
        h('div', { class: 'meta-line' }, itemMeta(item, service).map(x => h('span', {}, x))),
        h('div', { class: 'chips' }, rating(item), (item.genres || []).slice(0, 3).map(g => h('span', { class: 'chip' }, g))))));

  const form = h('div', { class: 'add-form' }, h('div', { class: 'loading-inline' }, 'Carregando opções…'));
  const overview = item.overview ? h('p', { class: 'overview clamp-4' }, item.overview) : null;

  const addBtn = h('button', { class: 'btn btn-primary', disabled: true }, icon('plus', 18), ` Adicionar ${isTv ? 'série' : 'filme'}`);
  const m = modal({
    title: isTv ? 'Adicionar série' : 'Adicionar filme',
    content: h('div', {}, header, overview, form),
    footer: [h('button', { class: 'btn btn-ghost', onclick: () => m.close() }, 'Cancelar'), addBtn],
  });
  m.box.classList.add('modal-add');

  let profiles, roots, status;
  try {
    [profiles, roots, status] = await Promise.all([meta.profiles(service), meta.roots(service), meta.status(service)]);
  } catch (e) {
    form.replaceChildren(h('div', { class: 'form-error' }, e.message));
    return;
  }
  if (!roots.length) {
    form.replaceChildren(h('div', { class: 'notice notice-warn' }, icon('alert', 18),
      h('span', {}, `Nenhuma pasta raiz configurada no ${isTv ? 'Sonarr' : 'Radarr'}. Adicione uma em Settings → Media Management.`)));
    return;
  }

  const profileSel = select(profiles.map(x => ({ value: x.id, label: x.name })),
    profiles.some(x => x.id === p.qualityProfileId) ? p.qualityProfileId : profiles[0]?.id);
  const rootSel = select(roots.map(r => ({ value: r.path, label: `${r.path}${r.freeSpace != null ? ` — ${bytes(r.freeSpace)} livres` : ''}` })),
    roots.some(r => r.path === p.rootFolderPath) ? p.rootFolderPath : roots[0]?.path);
  const searchNow = h('input', { type: 'checkbox', checked: p.search !== false || undefined });

  let extra = [];
  let monitorSel, typeSel, seasonFolder, availSel;
  if (isTv) {
    monitorSel = select(MONITOR, p.monitor || 'all');
    typeSel = select(SERIES_TYPE, item.seriesType || (item.genres?.includes('Anime') ? 'anime' : 'standard'));
    seasonFolder = h('input', { type: 'checkbox', checked: p.seasonFolder !== false || undefined });
    extra = [
      h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Monitorar'), monitorSel),
      h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Tipo da série'), typeSel),
    ];
  } else {
    availSel = select(AVAILABILITY, p.minimumAvailability || 'released');
    extra = [h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Disponibilidade mínima'), availSel)];
  }

  form.replaceChildren(
    h('div', { class: 'grid-2' },
      h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Perfil de qualidade'), profileSel),
      ...extra.slice(0, 1)),
    h('div', { class: 'grid-2' },
      h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Pasta raiz'), rootSel),
      ...extra.slice(1)),
    h('div', { class: 'checks' },
      h('label', { class: 'check' }, searchNow, h('span', {}, isTv ? 'Buscar episódios faltando agora' : 'Buscar o filme agora')),
      isTv ? h('label', { class: 'check' }, seasonFolder, h('span', {}, 'Separar em pastas por temporada')) : null));
  addBtn.disabled = false;

  addBtn.addEventListener('click', async () => {
    addBtn.classList.add('busy');
    const common = {
      qualityProfileId: Number(profileSel.value),
      rootFolderPath: rootSel.value,
      monitored: true,
    };
    try {
      let created;
      if (isTv) {
        const body = {
          ...item, ...common,
          seriesType: typeSel.value,
          seasonFolder: seasonFolder.checked,
          addOptions: {
            monitor: monitorSel.value,
            searchForMissingEpisodes: searchNow.checked,
            searchForCutoffUnmetEpisodes: false,
          },
        };
        if (String(status.version).startsWith('3')) {
          const lp = await meta.languageProfiles();
          if (lp[0]) body.languageProfileId = lp[0].id;
        }
        created = await sonarr('series', { method: 'POST', body });
        savePrefs({ sonarr: { qualityProfileId: common.qualityProfileId, rootFolderPath: common.rootFolderPath, monitor: monitorSel.value, seasonFolder: seasonFolder.checked, search: searchNow.checked } });
        invalidate('sonarr:series');
      } else {
        const body = {
          ...item, ...common,
          minimumAvailability: availSel.value,
          addOptions: { searchForMovie: searchNow.checked, monitor: 'movieOnly' },
        };
        created = await radarr('movie', { method: 'POST', body });
        savePrefs({ radarr: { qualityProfileId: common.qualityProfileId, rootFolderPath: common.rootFolderPath, minimumAvailability: availSel.value, search: searchNow.checked } });
        invalidate('radarr:movies');
      }
      const already = created && (isTv ? created.statistics?.episodeFileCount > 0 : created.hasFile);
      toast(already ? `${item.title} já estava no servidor e entrou na sua lista` : `${item.title} adicionado${searchNow.checked ? ' — busca iniciada' : ''}`, 'success');
      m.close();
      onAdded?.(created);
    } catch (e) {
      toast(e.message, 'error', 6000);
    } finally { addBtn.classList.remove('busy'); }
  });
}
