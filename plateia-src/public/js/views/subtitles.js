// Integração com o Bazarr: legendas existentes, faltando, busca automática e manual.
import { h, clear, icon, toast, modal, spinner, emptyState } from '../ui.js';
import { bazarr, store } from '../api.js';

export const bazarrOn = () => Boolean(store.state?.services?.bazarr);
const bool = v => (v === true || String(v).toLowerCase() === 'true');

function langLabel(s) {
  const base = (s.code2 || s.code3 || s.name || '?').toUpperCase();
  return base + (bool(s.forced) ? ' · forçada' : '') + (bool(s.hi) ? ' · SDH' : '');
}

// Carrega dados do Bazarr
export async function bazarrEpisodes(seriesId) {
  const r = await bazarr('episodes', { query: { 'seriesid[]': seriesId } });
  const map = new Map();
  for (const e of r?.data || []) map.set(e.sonarrEpisodeId, e);
  return map;
}

export async function bazarrMovie(radarrId) {
  const r = await bazarr('movies', { query: { 'radarrid[]': radarrId } });
  return r?.data?.[0] || null;
}

const subQuery = (target, s) => ({
  ...(target.kind === 'episode' ? { seriesid: target.seriesId, episodeid: target.episodeId } : { radarrid: target.radarrId }),
  language: s.code2, forced: bool(s.forced) ? 'True' : 'False', hi: bool(s.hi) ? 'True' : 'False',
});

export async function searchLanguage(target, s) {
  await bazarr(target.kind === 'episode' ? 'episodes/subtitles' : 'movies/subtitles', { method: 'PATCH', query: subQuery(target, s) });
}

export async function searchAllMissing(target) {
  if (target.kind === 'series') await bazarr('series', { method: 'PATCH', query: { seriesid: target.seriesId, action: 'search-missing' } });
  else await bazarr('movies', { method: 'PATCH', query: { radarrid: target.radarrId, action: 'search-missing' } });
}

// Chips compactos: verdes = já tem, laranja = faltando (clique busca)
export function subtitleChips(entry, target, onChange) {
  if (!entry) return null;
  const subs = (entry.subtitles || []).filter(s => s.path || s.code2);
  const missing = entry.missing_subtitles || [];
  if (!subs.length && !missing.length) return null;
  return h('span', { class: 'sub-chips' },
    subs.map(s => h('span', { class: 'sub ok', title: `Legenda ${s.name || ''} disponível` }, (s.code2 || '?').toUpperCase())),
    missing.map(s => {
      const b = h('button', { class: 'sub miss', title: `Faltando: ${s.name}. Clique para buscar.` }, (s.code2 || '?').toUpperCase(), icon('search', 11));
      b.addEventListener('click', async e => {
        e.stopPropagation();
        if (b.classList.contains('busy')) return;
        b.classList.add('busy');
        try {
          await searchLanguage(target, s);
          toast(`Busca de legenda (${s.name}) concluída`, 'success');
          onChange?.();
        } catch (err) { toast(err.message, 'error'); }
        finally { b.classList.remove('busy'); }
      });
      return b;
    }));
}

// Modal completo de legendas para um episódio ou filme
export function openSubtitles({ target, title, subtitle, onChange }) {
  const body = h('div', { class: 'subs-modal' }, spinner('Consultando o Bazarr…'));
  const m = modal({
    title: h('span', {}, 'Legendas', h('small', { class: 'modal-sub' }, [title, subtitle].filter(Boolean).join(' · '))),
    wide: true,
    content: body,
  });
  m.box.classList.add('modal-releases');

  async function load() {
    clear(body, spinner('Consultando o Bazarr…'));
    let entry;
    try {
      if (target.kind === 'episode') entry = (await bazarrEpisodes(target.seriesId)).get(target.episodeId);
      else entry = await bazarrMovie(target.radarrId);
    } catch (e) {
      return clear(body, emptyState('alert', 'Não foi possível falar com o Bazarr', e.message));
    }
    if (!entry) {
      return clear(body, emptyState('info', 'O Bazarr ainda não conhece este item',
        'Ele sincroniza com o Sonarr/Radarr periodicamente. Se o arquivo acabou de ser baixado, aguarde alguns minutos.'));
    }
    const subs = (entry.subtitles || []).filter(s => s.path || s.code2);
    const missing = entry.missing_subtitles || [];

    const manualArea = h('div', { class: 'manual-area' });
    const manualBtn = h('button', { class: 'btn btn-ghost' }, icon('list', 16), ' Busca manual nos provedores');
    manualBtn.addEventListener('click', () => manualSearch(manualArea, manualBtn));

    clear(body,
      h('div', { class: 'subs-grid' },
        h('div', { class: 'subs-col' },
          h('h4', {}, icon('check', 15), ' Disponíveis'),
          subs.length ? h('ul', { class: 'sub-list' }, subs.map(s => h('li', {},
            h('span', { class: 'sub ok' }, (s.code2 || '?').toUpperCase()),
            h('span', { class: 'sub-name' }, langLabel(s)),
            h('span', { class: 'sub-path', title: s.path || '' }, s.path ? s.path.split(/[\\/]/).pop() : 'embutida no arquivo'))))
            : h('p', { class: 'muted small' }, 'Nenhuma legenda ainda.')),
        h('div', { class: 'subs-col' },
          h('h4', {}, icon('alert', 15), ' Faltando (pelo perfil de idiomas)'),
          missing.length ? h('ul', { class: 'sub-list' }, missing.map(s => {
            const b = h('button', { class: 'btn btn-primary btn-sm' }, icon('zap', 14), ' Buscar');
            b.addEventListener('click', async () => {
              b.classList.add('busy');
              try {
                await searchLanguage(target, s);
                toast('Busca concluída', 'success');
                onChange?.(); load();
              } catch (e) { toast(e.message, 'error'); b.classList.remove('busy'); }
            });
            return h('li', {}, h('span', { class: 'sub miss' }, (s.code2 || '?').toUpperCase()), h('span', { class: 'sub-name' }, langLabel(s)), b);
          })) : h('p', { class: 'muted small' }, 'Nada faltando. 🎉'))),
      h('div', { class: 'row gap-sm wrap', style: { marginTop: '16px' } }, manualBtn,
        h('span', { class: 'muted small' }, 'Escolha você mesmo a legenda entre os resultados de todos os provedores.')),
      manualArea);
  }

  async function manualSearch(area, btn) {
    btn.classList.add('busy');
    clear(area, spinner('Buscando em todos os provedores… pode levar um tempinho.'));
    let results;
    try {
      const r = await bazarr(target.kind === 'episode' ? 'providers/episodes' : 'providers/movies',
        { query: target.kind === 'episode' ? { episodeid: target.episodeId } : { radarrid: target.radarrId } });
      results = r?.data || [];
    } catch (e) {
      btn.classList.remove('busy');
      return clear(area, h('div', { class: 'notice notice-warn' }, icon('alert', 18), h('span', {}, e.message)));
    }
    btn.classList.remove('busy');
    if (!results.length) return clear(area, emptyState('search', 'Nenhuma legenda encontrada', 'Os provedores não retornaram resultados.'));
    results.sort((a, b) => (b.score || 0) - (a.score || 0));
    const langs = [...new Set(results.map(r => r.language))];
    let lang = 'all';
    const listEl = h('div', { class: 'releases' });
    const sel = h('select', { class: 'input input-sm', onchange: e => { lang = e.target.value; draw(); } },
      h('option', { value: 'all' }, 'Todos os idiomas'), langs.map(l => h('option', { value: l }, String(l).toUpperCase())));
    const draw = () => clear(listEl, results.filter(r => lang === 'all' || r.language === lang).slice(0, 150).map(row));
    clear(area, h('div', { class: 'rel-toolbar' }, sel, h('span', { class: 'muted small' }, `${results.length} resultado(s)`)), listEl);
    draw();
  }

  function row(r) {
    const releases = Array.isArray(r.release_info) ? r.release_info : [r.release_info].filter(Boolean);
    const grab = h('button', { class: 'btn btn-primary btn-sm' }, icon('download', 16), h('span', { class: 'hide-sm' }, ' Baixar'));
    grab.addEventListener('click', async () => {
      if (grab.classList.contains('busy') || grab.classList.contains('done')) return;
      grab.classList.add('busy');
      try {
        await bazarr(target.kind === 'episode' ? 'providers/episodes' : 'providers/movies', {
          method: 'POST',
          query: {
            ...(target.kind === 'episode' ? { seriesid: target.seriesId, episodeid: target.episodeId } : { radarrid: target.radarrId }),
            hi: bool(r.hearing_impaired) ? 'True' : 'False',
            forced: bool(r.forced) ? 'True' : 'False',
            original_format: bool(r.original_format) ? 'True' : 'False',
            provider: r.provider,
            subtitle: r.subtitle,
          },
        });
        grab.classList.add('done');
        grab.replaceChildren(icon('check', 16), h('span', { class: 'hide-sm' }, ' Baixada'));
        toast('Legenda baixada', 'success');
        onChange?.();
      } catch (e) { toast(e.message, 'error'); }
      finally { grab.classList.remove('busy'); }
    });
    const score = Math.round(Number(r.score) || 0);
    return h('div', { class: 'rel' },
      h('div', { class: 'rel-q' },
        h('span', { class: 'qpill q-hd' }, String(r.language || '?').toUpperCase()),
        h('span', { class: `cf ${score >= 70 ? 'pos' : score < 40 ? 'neg' : ''}`, title: 'Pontuação do Bazarr' }, `${score}%`)),
      h('div', { class: 'rel-main' },
        h('div', { class: 'rel-title', title: releases.join('\n') }, releases[0] || '(sem nome)'),
        h('div', { class: 'rel-meta' },
          h('span', {}, icon('globe', 13), ' ', r.provider),
          r.uploader ? h('span', {}, icon('user', 13), ' ', r.uploader) : null,
          bool(r.hearing_impaired) ? h('span', { class: 'tag' }, 'SDH') : null,
          bool(r.forced) ? h('span', { class: 'tag' }, 'Forçada') : null,
          releases.length > 1 ? h('span', { class: 'tag' }, `+${releases.length - 1} versões`) : null,
          r.url ? h('a', { href: r.url, target: '_blank', rel: 'noopener noreferrer', class: 'link' }, 'detalhes') : null)),
      h('div', { class: 'rel-act' }, grab));
  }

  load();
}
