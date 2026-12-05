import { h, clear, icon, toast, poster, imageUrl, spinner, emptyState, actionBtn, bytes, date, confirmDialog, modal, select } from '../ui.js';
import { radarr, meta, invalidate, store } from '../api.js';
import { ownersPanel } from './owners.js';
import { itemMeta } from './add.js';
import { openReleases } from './releases.js';
import { stat, overviewEl, traduzStatus } from './series.js';
import { bazarrOn, bazarrMovie, subtitleChips, openSubtitles, searchAllMissing } from './subtitles.js';

const AVAIL = [
  { value: 'announced', label: 'Anunciado' },
  { value: 'inCinemas', label: 'Nos cinemas' },
  { value: 'released', label: 'Lançado' },
];

export async function renderMovie(view, id) {
  clear(view, spinner());
  let movie, queue, profiles, sub = null;

  async function loadAll() {
    [movie, queue, profiles] = await Promise.all([
      radarr(`movie/${id}`),
      radarr('queue/details', { query: { movieId: id } }).catch(() => []),
      meta.profiles('radarr').catch(() => []),
    ]);
    if (bazarrOn() && movie.hasFile) sub = await bazarrMovie(id).catch(() => null);
  }
  try { await loadAll(); } catch (e) {
    return clear(view, emptyState('alert', 'Filme não encontrado', e.message, h('a', { class: 'btn btn-ghost', href: '#/filmes' }, 'Voltar')));
  }

  const root = h('div');
  const ownersEl = ownersPanel('radarr', id);
  const isAdmin = store.state.isAdmin;
  clear(view, root);
  const refresh = async () => { try { await loadAll(); draw(); } catch (e) { toast(e.message, 'error'); } };
  const subTarget = { kind: 'movie', radarrId: id };

  function draw() {
    const fan = imageUrl(movie, 'fanart', 'radarr');
    const profile = profiles.find(p => p.id === movie.qualityProfileId);
    const f = movie.movieFile;
    const q = queue[0];
    const rating = movie.ratings?.imdb?.value || movie.ratings?.tmdb?.value;

    let statusPill;
    if (q) {
      const p = q.size ? Math.round((1 - q.sizeleft / q.size) * 100) : 0;
      statusPill = h('span', { class: 'pill pill-info' }, icon('download', 12), ` ${q.status === 'downloading' ? `Baixando ${p}%` : traduzStatus(q)}`);
    } else if (movie.hasFile) statusPill = h('span', { class: 'pill pill-ok' }, icon('check', 12), ' Baixado');
    else if (!movie.monitored) statusPill = h('span', { class: 'pill pill-muted' }, 'Não monitorado');
    else if (movie.isAvailable === false) statusPill = h('span', { class: 'pill pill-muted' }, 'Ainda não lançado');
    else statusPill = h('span', { class: 'pill pill-warn' }, 'Faltando');

    const monBtn = actionBtn([icon(movie.monitored ? 'bookmarkFill' : 'bookmark', 18), movie.monitored ? ' Monitorado' : ' Não monitorado'],
      movie.monitored ? 'btn-glass active-mon' : 'btn-glass', async () => {
        try {
          movie = await radarr(`movie/${id}`, { method: 'PUT', body: { ...movie, monitored: !movie.monitored } });
          invalidate('radarr:movies'); draw();
        } catch (e) { toast(e.message, 'error'); }
      });

    const subsChips = bazarrOn() && movie.hasFile ? subtitleChips(sub, subTarget, refresh) : null;

    clear(root,
      h('div', { class: 'detail-hero' },
        h('div', { class: 'backdrop', style: fan ? { backgroundImage: `url("${fan}")` } : {} }),
        h('div', { class: 'detail-inner' },
          h('a', { class: 'back', href: '#/filmes' }, icon('back', 18), ' Filmes'),
          h('div', { class: 'detail-grid' },
            poster(movie, 'radarr', 'poster-lg'),
            h('div', { class: 'detail-info' },
              h('h1', { class: 'detail-title' }, movie.title),
              movie.originalTitle && movie.originalTitle !== movie.title ? h('div', { class: 'muted' }, movie.originalTitle) : null,
              h('div', { class: 'meta-line' }, itemMeta(movie, 'radarr').map(x => h('span', {}, x))),
              h('div', { class: 'chips' }, statusPill,
                rating ? h('span', { class: 'chip chip-star' }, '★ ', Number(rating).toFixed(1)) : null,
                (movie.genres || []).slice(0, 4).map(g => h('span', { class: 'chip' }, g))),
              movie.overview ? overviewEl(movie.overview) : null,
              h('div', { class: 'stats' },
                stat('Qualidade', profile?.name || '—'),
                stat('Disponibilidade', AVAIL.find(a => a.value === movie.minimumAvailability)?.label || movie.minimumAvailability),
                movie.inCinemas ? stat('Cinemas', date(movie.inCinemas)) : null,
                movie.digitalRelease ? stat('Digital', date(movie.digitalRelease)) : null,
                stat('No disco', bytes(movie.sizeOnDisk))),
              h('div', { class: 'actions' },
                monBtn,
                actionBtn([icon('zap', 18), ' Busca automática'], 'btn-primary', async () => {
                  try { await radarr('command', { method: 'POST', body: { name: 'MoviesSearch', movieIds: [id] } }); toast('Busca iniciada', 'success'); }
                  catch (e) { toast(e.message, 'error'); }
                }),
                h('button', { class: 'btn btn-glass', onclick: () => openReleases({
                  service: 'radarr', query: { movieId: id }, title: movie.title, subtitle: movie.year, onGrab: () => setTimeout(refresh, 1500),
                }) }, icon('list', 18), ' Escolher fonte'),
                h('button', { class: 'btn btn-glass', onclick: editMovie }, icon('edit', 18), ' Editar'),
                h('button', { class: 'btn btn-glass btn-danger-ghost', title: isAdmin ? 'Remover filme' : 'Remover da minha lista', onclick: deleteMovie }, icon(isAdmin ? 'trash' : 'x', 18))),
              isAdmin ? h('div', { class: 'path mono' }, movie.path) : null,
              ownersEl)))),

      h('section', { class: 'section' },
        h('h2', { class: 'section-title' }, icon('hdd', 20), 'Arquivo'),
        f ? h('div', { class: 'panel file-panel' },
          h('div', { class: 'file-row' },
            h('span', { class: 'qpill q-fhd' }, f.quality?.quality?.name || '?'),
            h('div', { class: 'ep-main' },
              h('div', { class: 'ep-title mono small' }, f.relativePath),
              h('div', { class: 'ep-sub' }, [
                bytes(f.size),
                f.mediaInfo?.videoCodec,
                f.mediaInfo?.resolution,
                f.mediaInfo?.audioCodec && `${f.mediaInfo.audioCodec} ${f.mediaInfo.audioChannels || ''}`.trim(),
                f.mediaInfo?.audioLanguages && `Áudio: ${f.mediaInfo.audioLanguages}`,
                f.mediaInfo?.subtitles && `Legendas embutidas: ${f.mediaInfo.subtitles}`,
                `Adicionado ${date(f.dateAdded)}`,
              ].filter(Boolean).join(' · ')))),
          bazarrOn() ? h('div', { class: 'file-subs' },
            h('span', { class: 'muted small' }, 'Legendas (Bazarr):'),
            subsChips || h('span', { class: 'muted small' }, sub ? 'nenhuma configurada' : 'ainda não sincronizado'),
            h('span', { class: 'grow' }),
            actionBtn([icon('sparkles', 16), ' Buscar faltando'], 'btn-ghost btn-sm', async () => {
              try { await searchAllMissing(subTarget); toast('Bazarr buscou as legendas faltando', 'success'); refresh(); }
              catch (e) { toast(e.message, 'error'); }
            }),
            h('button', { class: 'btn btn-ghost btn-sm', onclick: () => openSubtitles({ target: subTarget, title: movie.title, subtitle: movie.year, onChange: refresh }) },
              h('span', { class: 'cc' }, 'CC'), ' Gerenciar')) : null)
          : h('div', { class: 'panel muted pad' }, q ? 'Download em andamento — acompanhe em Atividade.' : 'Nenhum arquivo ainda. Use “Busca automática” ou “Escolher fonte”.')));
  }

  async function editMovie() {
    const profSel = select(profiles.map(p => ({ value: p.id, label: p.name })), movie.qualityProfileId);
    const availSel = select(AVAIL, movie.minimumAvailability);
    const save = actionBtn('Salvar', 'btn-primary', async () => {
      try {
        movie = await radarr(`movie/${id}`, { method: 'PUT', body: { ...movie, qualityProfileId: Number(profSel.value), minimumAvailability: availSel.value } });
        invalidate('radarr:movies'); toast('Filme atualizado', 'success'); m.close(); draw();
      } catch (e) { toast(e.message, 'error'); }
    });
    const m = modal({
      title: 'Editar filme',
      content: h('div', { class: 'form' },
        h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Perfil de qualidade'), profSel),
        h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Disponibilidade mínima'), availSel)),
      footer: [h('button', { class: 'btn btn-ghost', onclick: () => m.close() }, 'Cancelar'), save],
    });
  }

  async function deleteMovie() {
    if (!isAdmin) {
      const ok = await confirmDialog({ title: `Tirar “${movie.title}” da sua lista?`, message: 'O arquivo continua no servidor. Você pode adicionar de novo quando quiser.', confirmText: 'Tirar da lista', danger: true });
      if (!ok) return;
      try { await radarr(`movie/${id}`, { method: 'DELETE' }); invalidate('radarr:movies'); toast('Removido da sua lista', 'success'); location.hash = '#/filmes'; }
      catch (e) { toast(e.message, 'error'); }
      return;
    }
    const del = h('input', { type: 'checkbox' });
    const ok = await confirmDialog({
      title: `Remover “${movie.title}”?`,
      message: 'O filme deixará de ser acompanhado pelo Radarr.',
      extra: h('label', { class: 'check', style: { marginTop: '12px' } }, del, h('span', {}, 'Apagar também o arquivo do disco')),
      confirmText: 'Remover', danger: true,
    });
    if (!ok) return;
    try {
      await radarr(`movie/${id}`, { method: 'DELETE', query: { deleteFiles: del.checked, addImportExclusion: false } });
      invalidate('radarr:movies'); toast('Filme removido', 'success'); location.hash = '#/filmes';
    } catch (e) { toast(e.message, 'error'); }
  }

  draw();
  const timer = setInterval(async () => {
    if (!queue.length) return;
    try {
      queue = await radarr('queue/details', { query: { movieId: id } });
      if (!queue.length) refresh(); else draw();
    } catch { /* ignora */ }
  }, 10000);
  return () => clearInterval(timer);
}
