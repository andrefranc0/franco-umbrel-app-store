import { h, clear, icon, toast, poster, imageUrl, spinner, emptyState, toggle, actionBtn, bytes, date, epCode, confirmDialog, modal, select } from '../ui.js';
import { sonarr, meta, invalidate, store } from '../api.js';
import { ownersPanel } from './owners.js';
import { itemMeta } from './add.js';
import { openReleases } from './releases.js';
import { bazarrOn, bazarrEpisodes, subtitleChips, openSubtitles, searchAllMissing } from './subtitles.js';

export async function renderSeries(view, id) {
  clear(view, spinner());
  let series, episodes, files, queue, profiles, subs = new Map();
  const expanded = new Set();
  let firstRender = true;

  async function loadAll() {
    [series, episodes, files, queue, profiles] = await Promise.all([
      sonarr(`series/${id}`),
      sonarr('episode', { query: { seriesId: id } }),
      sonarr('episodefile', { query: { seriesId: id } }).catch(() => []),
      sonarr('queue/details', { query: { seriesId: id } }).catch(() => []),
      meta.profiles('sonarr').catch(() => []),
    ]);
    if (bazarrOn()) subs = await bazarrEpisodes(id).catch(() => new Map());
  }

  try { await loadAll(); } catch (e) {
    return clear(view, emptyState('alert', 'Série não encontrada', e.message, h('a', { class: 'btn btn-ghost', href: '#/series' }, 'Voltar')));
  }

  const hero = h('div');
  const ownersEl = ownersPanel('sonarr', id);
  const isAdmin = store.state.isAdmin;
  const seasonsEl = h('div', { class: 'seasons' });
  clear(view, hero, h('section', { class: 'section' }, h('h2', { class: 'section-title' }, icon('list', 20), 'Temporadas e episódios'), seasonsEl));

  async function refresh() {
    try { await loadAll(); drawHero(); drawSeasons(); } catch (e) { toast(e.message, 'error'); }
  }

  const cmd = async (body, msg) => {
    try { await sonarr('command', { method: 'POST', body }); toast(msg, 'success'); }
    catch (e) { toast(e.message, 'error'); }
  };

  function drawHero() {
    const s = series.statistics || {};
    const fan = imageUrl(series, 'fanart', 'sonarr');
    const profile = profiles.find(p => p.id === series.qualityProfileId);
    const monBtn = actionBtn([icon(series.monitored ? 'bookmarkFill' : 'bookmark', 18), series.monitored ? ' Monitorada' : ' Não monitorada'],
      series.monitored ? 'btn-glass active-mon' : 'btn-glass', async () => {
        try {
          series = await sonarr(`series/${id}`, { method: 'PUT', body: { ...series, monitored: !series.monitored } });
          invalidate('sonarr:series'); drawHero();
        } catch (e) { toast(e.message, 'error'); }
      });
    const pct = s.episodeCount ? Math.round((s.episodeFileCount / s.episodeCount) * 100) : 0;

    clear(hero, h('div', { class: 'detail-hero' },
      h('div', { class: 'backdrop', style: fan ? { backgroundImage: `url("${fan}")` } : {} }),
      h('div', { class: 'detail-inner' },
        h('a', { class: 'back', href: '#/series' }, icon('back', 18), ' Séries'),
        h('div', { class: 'detail-grid' },
          poster(series, 'sonarr', 'poster-lg'),
          h('div', { class: 'detail-info' },
            h('h1', { class: 'detail-title' }, series.title),
            h('div', { class: 'meta-line' }, itemMeta(series, 'sonarr').map(x => h('span', {}, x))),
            h('div', { class: 'chips' },
              series.ratings?.value ? h('span', { class: 'chip chip-star' }, '★ ', series.ratings.value.toFixed(1)) : null,
              (series.genres || []).slice(0, 4).map(g => h('span', { class: 'chip' }, g))),
            series.overview ? overviewEl(series.overview) : null,
            h('div', { class: 'stats' },
              stat('Episódios', `${s.episodeFileCount || 0}/${s.episodeCount || 0}`, h('div', { class: `progress progress-inline ${pct >= 100 ? 'done' : ''}` }, h('i', { style: { width: `${pct}%` } }))),
              stat('No disco', bytes(s.sizeOnDisk)),
              stat('Qualidade', profile?.name || '—'),
              stat('Tipo', { standard: 'Padrão', anime: 'Anime', daily: 'Diário' }[series.seriesType] || series.seriesType)),
            h('div', { class: 'actions' },
              monBtn,
              actionBtn([icon('zap', 18), ' Buscar faltando'], 'btn-primary', () => cmd({ name: 'SeriesSearch', seriesId: id }, 'Busca da série iniciada')),
              bazarrOn() ? actionBtn([icon('sparkles', 18), ' Buscar legendas'], 'btn-glass', async () => {
                try { await searchAllMissing({ kind: 'series', seriesId: id }); toast('Bazarr buscou as legendas faltando', 'success'); refresh(); }
                catch (e) { toast(e.message, 'error'); }
              }) : null,
              h('button', { class: 'btn btn-glass', onclick: editSeries }, icon('edit', 18), ' Editar'),
              h('button', { class: 'btn btn-glass btn-danger-ghost', title: isAdmin ? 'Remover série' : 'Remover da minha lista', onclick: deleteSeries }, icon(isAdmin ? 'trash' : 'x', 18))),
            isAdmin ? h('div', { class: 'path mono', title: 'Pasta' }, series.path) : null,
            ownersEl)))));
  }

  function drawSeasons() {
    const seasons = [...(series.seasons || [])].sort((a, b) => (a.seasonNumber === 0) - (b.seasonNumber === 0) || b.seasonNumber - a.seasonNumber);
    if (firstRender) {
      const latest = seasons.find(x => x.seasonNumber > 0 && episodes.some(e => e.seasonNumber === x.seasonNumber));
      if (latest) expanded.add(latest.seasonNumber);
      firstRender = false;
    }
    if (!seasons.length) return clear(seasonsEl, emptyState('tv', 'Sem temporadas', 'O Sonarr ainda não tem informações de episódios.'));
    clear(seasonsEl, seasons.map(seasonCard));
  }

  function seasonCard(season) {
    const n = season.seasonNumber;
    const eps = episodes.filter(e => e.seasonNumber === n).sort((a, b) => b.episodeNumber - a.episodeNumber);
    const aired = eps.filter(e => e.airDateUtc && new Date(e.airDateUtc) < new Date());
    const have = eps.filter(e => e.hasFile).length;
    const total = season.statistics?.totalEpisodeCount ?? eps.length;
    const pct = total ? Math.round(have / total * 100) : 0;
    const isOpen = expanded.has(n);
    const body = h('div', { class: 'season-body' });

    const head = h('div', { class: 'season-head' },
      h('button', { class: 'season-toggle', 'aria-expanded': String(isOpen) },
        h('span', { class: 'chev' }, icon('chevron', 18)),
        h('div', { class: 'season-name' },
          h('strong', {}, n === 0 ? 'Especiais' : `Temporada ${n}`),
          h('span', { class: 'muted small' }, `${have}/${total} episódios`, season.statistics?.sizeOnDisk ? ` · ${bytes(season.statistics.sizeOnDisk)}` : '')),
        h('div', { class: `progress progress-season ${pct >= 100 ? 'done' : !season.monitored ? 'off' : ''}` }, h('i', { style: { width: `${pct}%` } }))),
      h('div', { class: 'season-actions' },
        toggle(season.monitored, async on => {
          const seasonsUpd = series.seasons.map(x => (x.seasonNumber === n ? { ...x, monitored: on } : x));
          try {
            series = await sonarr(`series/${id}`, { method: 'PUT', body: { ...series, seasons: seasonsUpd } });
            // Acompanha a temporada nos episódios
            const ids = eps.map(e => e.id);
            if (ids.length) await sonarr('episode/monitor', { method: 'PUT', body: { episodeIds: ids, monitored: on } });
            toast(on ? `Temporada ${n} monitorada` : `Temporada ${n} deixou de ser monitorada`, 'success');
            await refresh();
          } catch (e) { toast(e.message, 'error'); throw e; }
        }, 'Monitorar temporada'),
        actionBtn(icon('zap', 17), 'icon-btn', () => cmd({ name: 'SeasonSearch', seriesId: id, seasonNumber: n }, `Busca da temporada ${n} iniciada`), { title: 'Busca automática da temporada' }),
        h('button', { class: 'icon-btn', title: 'Busca interativa (pacote da temporada)', onclick: e => {
          e.stopPropagation();
          openReleases({ service: 'sonarr', query: { seriesId: id, seasonNumber: n }, title: series.title, subtitle: n === 0 ? 'Especiais' : `Temporada ${n}`, onGrab: () => setTimeout(refresh, 1500) });
        } }, icon('list', 17))));

    const card = h('div', { class: `season ${isOpen ? 'open' : ''} ${season.monitored ? '' : 'unmonitored'}` }, head, body);
    const fill = () => clear(body, eps.length ? eps.map(episodeRow) : h('p', { class: 'muted pad' }, 'Nenhum episódio.'));
    if (isOpen) fill();
    head.querySelector('.season-toggle').addEventListener('click', () => {
      const open = !card.classList.contains('open');
      card.classList.toggle('open', open);
      head.querySelector('.season-toggle').setAttribute('aria-expanded', String(open));
      if (open) { expanded.add(n); fill(); } else expanded.delete(n);
    });
    void aired;
    return card;
  }

  function episodeRow(ep) {
    const file = files.find(f => f.id === ep.episodeFileId);
    const q = queue.find(x => x.episodeId === ep.id);
    const airDate = ep.airDateUtc ? new Date(ep.airDateUtc) : null;
    const future = !airDate || airDate > new Date();
    let status;
    if (q) {
      const p = q.size ? Math.round((1 - q.sizeleft / q.size) * 100) : 0;
      status = h('span', { class: 'pill pill-info' }, icon('download', 12), ` ${q.status === 'downloading' ? `Baixando ${p}%` : traduzStatus(q)}`);
    } else if (ep.hasFile) {
      status = h('span', { class: 'pill pill-ok', title: file?.relativePath || '' }, icon('check', 12), ` ${file?.quality?.quality?.name || 'Baixado'}`);
    } else if (future) {
      status = h('span', { class: 'pill pill-muted' }, airDate ? `Estreia ${date(airDate)}` : 'Sem data');
    } else if (ep.monitored) {
      status = h('span', { class: 'pill pill-warn' }, 'Faltando');
    } else {
      status = h('span', { class: 'pill pill-muted' }, 'Não monitorado');
    }

    const subTarget = { kind: 'episode', seriesId: id, episodeId: ep.id };
    const chips = ep.hasFile && bazarrOn() ? subtitleChips(subs.get(ep.id), subTarget, refresh) : null;

    return h('div', { class: `ep ${ep.monitored ? '' : 'unmonitored'}` },
      toggle(ep.monitored, async on => {
        try {
          await sonarr('episode/monitor', { method: 'PUT', body: { episodeIds: [ep.id], monitored: on } });
          ep.monitored = on;
        } catch (e) { toast(e.message, 'error'); throw e; }
      }, 'Monitorar episódio'),
      h('span', { class: 'ep-num' }, ep.episodeNumber),
      h('div', { class: 'ep-main' },
        h('div', { class: 'ep-title' }, ep.title || 'A definir'),
        h('div', { class: 'ep-sub' }, epCode(ep.seasonNumber, ep.episodeNumber), airDate ? ` · ${date(airDate)}` : '', file ? ` · ${bytes(file.size)}` : '')),
      h('div', { class: 'ep-status' }, status, chips),
      h('div', { class: 'ep-actions' },
        actionBtn(icon('zap', 16), 'icon-btn', () => cmd({ name: 'EpisodeSearch', episodeIds: [ep.id] }, `Busca de ${epCode(ep.seasonNumber, ep.episodeNumber)} iniciada`), { title: 'Busca automática' }),
        h('button', { class: 'icon-btn', title: 'Escolher fonte (busca interativa)', onclick: () =>
          openReleases({ service: 'sonarr', query: { episodeId: ep.id }, title: series.title, subtitle: `${epCode(ep.seasonNumber, ep.episodeNumber)} · ${ep.title || ''}`, onGrab: () => setTimeout(refresh, 1500) }) }, icon('list', 16)),
        bazarrOn() && ep.hasFile ? h('button', { class: 'icon-btn', title: 'Legendas', onclick: () =>
          openSubtitles({ target: subTarget, title: series.title, subtitle: epCode(ep.seasonNumber, ep.episodeNumber), onChange: refresh }) }, h('span', { class: 'cc' }, 'CC')) : null));
  }

  async function editSeries() {
    const profSel = select(profiles.map(p => ({ value: p.id, label: p.name })), series.qualityProfileId);
    const typeSel = select([{ value: 'standard', label: 'Padrão' }, { value: 'anime', label: 'Anime' }, { value: 'daily', label: 'Diário' }], series.seriesType);
    const sf = h('input', { type: 'checkbox', checked: series.seasonFolder || undefined });
    const save = actionBtn('Salvar', 'btn-primary', async () => {
      try {
        series = await sonarr(`series/${id}`, { method: 'PUT', body: { ...series, qualityProfileId: Number(profSel.value), seriesType: typeSel.value, seasonFolder: sf.checked } });
        invalidate('sonarr:series'); toast('Série atualizada', 'success'); m.close(); drawHero();
      } catch (e) { toast(e.message, 'error'); }
    });
    const m = modal({
      title: 'Editar série',
      content: h('div', { class: 'form' },
        h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Perfil de qualidade'), profSel),
        h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Tipo da série'), typeSel),
        h('label', { class: 'check' }, sf, h('span', {}, 'Pastas por temporada'))),
      footer: [h('button', { class: 'btn btn-ghost', onclick: () => m.close() }, 'Cancelar'), save],
    });
  }

  async function deleteSeries() {
    if (!isAdmin) {
      const ok = await confirmDialog({ title: `Tirar “${series.title}” da sua lista?`, message: 'Os arquivos continuam no servidor. Você pode adicionar de novo quando quiser.', confirmText: 'Tirar da lista', danger: true });
      if (!ok) return;
      try { await sonarr(`series/${id}`, { method: 'DELETE' }); invalidate('sonarr:series'); toast('Removida da sua lista', 'success'); location.hash = '#/series'; }
      catch (e) { toast(e.message, 'error'); }
      return;
    }
    const del = h('input', { type: 'checkbox' });
    const ok = await confirmDialog({
      title: `Remover “${series.title}”?`,
      message: 'A série deixará de ser acompanhada pelo Sonarr.',
      extra: h('label', { class: 'check', style: { marginTop: '12px' } }, del, h('span', {}, 'Apagar também os arquivos do disco')),
      confirmText: 'Remover', danger: true,
    });
    if (!ok) return;
    try {
      await sonarr(`series/${id}`, { method: 'DELETE', query: { deleteFiles: del.checked, addImportListExclusion: false } });
      invalidate('sonarr:series'); toast('Série removida', 'success'); location.hash = '#/series';
    } catch (e) { toast(e.message, 'error'); }
  }

  drawHero();
  drawSeasons();

  // Atualiza o progresso dos downloads enquanto a página estiver aberta
  const timer = setInterval(async () => {
    if (!queue.length) return;
    try {
      queue = await sonarr('queue/details', { query: { seriesId: id } });
      if (!queue.length) refresh(); else drawSeasons();
    } catch { /* ignora */ }
  }, 10000);
  return () => clearInterval(timer);
}

export function stat(label, value, extra) {
  return h('div', { class: 'stat' }, h('span', { class: 'stat-label' }, label), h('strong', {}, value), extra || null);
}

export function overviewEl(text) {
  const p = h('p', { class: 'overview clamp-3' }, text);
  if (text.length > 220) {
    const more = h('button', { class: 'link-btn', onclick: () => { p.classList.toggle('clamp-3'); more.textContent = p.classList.contains('clamp-3') ? 'mais' : 'menos'; } }, 'mais');
    return h('div', {}, p, more);
  }
  return p;
}

export function traduzStatus(q) {
  const map = {
    queued: 'Na fila', paused: 'Pausado', downloading: 'Baixando', completed: 'Importando',
    delay: 'Aguardando', downloadClientUnavailable: 'Cliente indisponível', warning: 'Atenção', failed: 'Falhou',
  };
  if (q.trackedDownloadState === 'importPending') return 'Importação pendente';
  if (q.trackedDownloadState === 'importing') return 'Importando';
  if (q.trackedDownloadState === 'failedPending') return 'Falha pendente';
  return map[q.status] || q.status;
}
