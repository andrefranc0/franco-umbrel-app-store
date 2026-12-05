import { h, clear, icon, toast, poster, spinner, emptyState, bytes, epCode, confirmDialog, actionBtn, dateTime } from '../ui.js';
import { sonarr, radarr, store } from '../api.js';
import { traduzStatus } from './series.js';

const EVENTS = {
  grabbed: ['Enviado para download', 'info', 'download'],
  downloadFolderImported: ['Importado', 'ok', 'check'],
  downloadImported: ['Importado', 'ok', 'check'],
  downloadFailed: ['Falhou', 'bad', 'alert'],
  episodeFileDeleted: ['Arquivo apagado', 'muted', 'trash'],
  movieFileDeleted: ['Arquivo apagado', 'muted', 'trash'],
  episodeFileRenamed: ['Renomeado', 'muted', 'edit'],
  movieFileRenamed: ['Renomeado', 'muted', 'edit'],
  downloadIgnored: ['Ignorado', 'muted', 'x'],
};

export async function renderActivity(view) {
  const svc = store.state.services;
  let tab = sessionStorage.getItem('plateia:acttab') || 'queue';
  const content = h('div');
  const tabs = h('div', { class: 'segmented' },
    [['queue', 'Fila'], ['history', 'Histórico']].map(([v, l]) => h('button', { class: v === tab ? 'active' : '', 'data-v': v, onclick: () => {
      tab = v; sessionStorage.setItem('plateia:acttab', v);
      tabs.querySelectorAll('button').forEach(b => b.classList.toggle('active', b.dataset.v === v));
      clear(content, spinner()); load();
    } }, l)));

  clear(view,
    h('header', { class: 'page-head' },
      h('div', {}, h('h1', { class: 'page-title' }, 'Atividade'), h('p', { class: 'muted' }, 'Downloads em andamento e o que aconteceu recentemente.')),
      tabs),
    content);
  clear(content, spinner());

  async function load() {
    if (tab === 'queue') return loadQueue();
    return loadHistory();
  }

  async function loadQueue() {
    const [s, r] = await Promise.all([
      svc.sonarr ? sonarr('queue', { query: { page: 1, pageSize: 100, includeSeries: true, includeEpisode: true } }).catch(() => ({ records: [] })) : { records: [] },
      svc.radarr ? radarr('queue', { query: { page: 1, pageSize: 100, includeMovie: true } }).catch(() => ({ records: [] })) : { records: [] },
    ]);
    if (tab !== 'queue' || !content.isConnected) return;
    const items = [
      ...(s.records || []).map(x => ({ x, svc: 'sonarr' })),
      ...(r.records || []).map(x => ({ x, svc: 'radarr' })),
    ].sort((a, b) => (a.x.timeleft || 'z').localeCompare(b.x.timeleft || 'z'));
    if (!items.length) return clear(content, emptyState('download', 'Nada baixando agora', 'Quando algo for enviado para download, aparece aqui com o progresso.'));
    clear(content, h('div', { class: 'queue' }, items.map(queueItem)));
  }

  function queueItem({ x, svc: s }) {
    const media = s === 'sonarr' ? x.series : x.movie;
    const pct = x.size ? Math.max(0, Math.min(100, (1 - x.sizeleft / x.size) * 100)) : 0;
    const warn = x.trackedDownloadStatus === 'warning' || x.trackedDownloadStatus === 'error';
    const msgs = (x.statusMessages || []).flatMap(m => m.messages || []).filter(Boolean);
    const title = s === 'sonarr'
      ? `${media?.title || x.title}${x.episode ? ` — ${epCode(x.episode.seasonNumber, x.episode.episodeNumber)}` : ''}`
      : (media?.title || x.title);
    const href = media?.id ? `#/${s === 'sonarr' ? 'series' : 'filmes'}/${media.id}` : null;

    return h('div', { class: `q-item ${warn ? 'warn' : ''}` },
      h('a', { href: href || undefined, class: 'q-poster' }, poster(media || { title: x.title }, s)),
      h('div', { class: 'q-main' },
        h('div', { class: 'q-top' },
          h('a', { class: 'q-title', href: href || undefined }, title),
          h('span', { class: 'qpill q-hd' }, x.quality?.quality?.name || '?')),
        s === 'sonarr' && x.episode?.title ? h('div', { class: 'muted small' }, x.episode.title) : null,
        h('div', { class: 'rel-title muted small', title: x.title }, x.title),
        h('div', { class: `progress progress-lg ${warn ? 'warn' : ''}` }, h('i', { style: { width: `${pct.toFixed(1)}%` } })),
        h('div', { class: 'q-meta' },
          h('span', {}, `${pct.toFixed(1).replace('.', ',')}%`),
          h('span', {}, `${bytes(x.size - x.sizeleft)} de ${bytes(x.size)}`),
          x.timeleft ? h('span', {}, icon('clock', 13), ` ${fmtTimeleft(x.timeleft)}`) : null,
          h('span', { class: 'tag' }, traduzStatus(x)),
          x.downloadClient ? h('span', { class: 'muted' }, x.downloadClient) : null,
          x.indexer ? h('span', { class: 'muted' }, x.indexer) : null),
        msgs.length ? h('details', { class: 'rej' }, h('summary', {}, icon('alert', 13), ` ${msgs.length} aviso(s)`), h('ul', { class: 'rej-list' }, msgs.map(m => h('li', {}, m)))) : null),
      h('div', { class: 'q-act' },
        h('button', { class: 'icon-btn', title: 'Remover da fila', onclick: () => removeItem(x, s) }, icon('x'))));
  }

  async function removeItem(x, s) {
    const bl = h('input', { type: 'checkbox' });
    const ok = await confirmDialog({
      title: 'Remover da fila?',
      message: 'O download será cancelado e removido do cliente.',
      extra: h('label', { class: 'check', style: { marginTop: '12px' } }, bl, h('span', {}, 'Bloquear este lançamento (não baixar de novo)')),
      confirmText: 'Remover', danger: true,
    });
    if (!ok) return;
    try {
      await (s === 'sonarr' ? sonarr : radarr)(`queue/${x.id}`, { method: 'DELETE', query: { removeFromClient: true, blocklist: bl.checked } });
      toast('Removido da fila', 'success'); loadQueue();
    } catch (e) { toast(e.message, 'error'); }
  }

  async function loadHistory() {
    const q = { page: 1, pageSize: 40, sortKey: 'date', sortDirection: 'descending' };
    const [s, r] = await Promise.all([
      svc.sonarr ? sonarr('history', { query: { ...q, includeSeries: true, includeEpisode: true } }).catch(() => ({ records: [] })) : { records: [] },
      svc.radarr ? radarr('history', { query: { ...q, includeMovie: true } }).catch(() => ({ records: [] })) : { records: [] },
    ]);
    if (tab !== 'history' || !content.isConnected) return;
    const items = [
      ...(s.records || []).map(x => ({ x, svc: 'sonarr' })),
      ...(r.records || []).map(x => ({ x, svc: 'radarr' })),
    ].sort((a, b) => new Date(b.x.date) - new Date(a.x.date)).slice(0, 60);
    if (!items.length) return clear(content, emptyState('clock', 'Sem histórico ainda'));
    clear(content, h('div', { class: 'history' }, items.map(({ x, svc: sv }) => {
      const media = sv === 'sonarr' ? x.series : x.movie;
      const [label, kind, ic] = EVENTS[x.eventType] || [x.eventType, 'muted', 'info'];
      const href = media?.id ? `#/${sv === 'sonarr' ? 'series' : 'filmes'}/${media.id}` : undefined;
      return h('a', { class: 'h-item', href },
        h('span', { class: `h-ic h-${kind}` }, icon(ic, 16)),
        h('div', { class: 'ep-main' },
          h('div', { class: 'ep-title' }, media?.title || x.sourceTitle,
            sv === 'sonarr' && x.episode ? h('span', { class: 'muted' }, ` · ${epCode(x.episode.seasonNumber, x.episode.episodeNumber)}`) : null),
          h('div', { class: 'ep-sub', title: x.sourceTitle }, x.sourceTitle)),
        h('div', { class: 'h-right' },
          h('span', { class: `pill pill-${kind === 'bad' ? 'warn' : kind}` }, label),
          h('span', { class: 'muted small' }, dateTime(x.date))));
    })));
  }

  const refreshBtn = actionBtn(icon('refresh'), 'icon-btn', load, { title: 'Atualizar' });
  tabs.after(refreshBtn);
  const wrapRow = h('div', { class: 'row gap-sm' });
  tabs.replaceWith(wrapRow); wrapRow.append(tabs, refreshBtn);

  await load();
  const timer = setInterval(() => { if (tab === 'queue') loadQueue(); }, 5000);
  return () => clearInterval(timer);
}

function fmtTimeleft(t) {
  // formato "1.02:03:04" ou "02:03:04"
  const m = String(t).match(/^(?:(\d+)\.)?(\d+):(\d+):(\d+)/);
  if (!m) return t;
  const [, d, hh, mm] = m.map(Number);
  if (d) return `${d}d ${hh}h`;
  if (hh) return `${hh}h ${mm}min`;
  return `${mm || 1} min`;
}
