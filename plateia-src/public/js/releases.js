// Busca interativa: lista os lançamentos encontrados nos indexadores e deixa escolher qual baixar.
import { h, clear, icon, toast, modal, bytes, age, spinner, emptyState, confirmDialog } from '../ui.js';
import { arr } from '../api.js';

const SORTS = [
  ['weight', 'Recomendado'],
  ['seeders', 'Mais seeders'],
  ['size-desc', 'Maior tamanho'],
  ['size-asc', 'Menor tamanho'],
  ['age', 'Mais recente'],
  ['quality', 'Melhor qualidade'],
];

const rejText = r => (typeof r === 'string' ? r : r?.message || r?.reason || JSON.stringify(r));

export function openReleases({ service, query, title, subtitle, onGrab }) {
  const st = { sort: 'weight', hideRejected: false, protocol: 'all', quality: 'all', text: '' };
  const list = h('div', { class: 'releases' }, spinner('Consultando indexadores… isso pode levar até um minuto.'));
  const summary = h('div', { class: 'rel-summary muted' });
  const toolbar = h('div', { class: 'rel-toolbar' });

  const m = modal({
    title: h('span', {}, 'Escolher fonte', h('small', { class: 'modal-sub' }, [title, subtitle].filter(Boolean).join(' · '))),
    wide: true,
    content: h('div', {}, toolbar, summary, list),
  });
  m.box.classList.add('modal-releases');

  let releases = [];
  const call = arr(service);

  call('release', { query }).then(data => {
    releases = Array.isArray(data) ? data : [];
    buildToolbar();
    draw();
  }).catch(e => {
    clear(list, emptyState('alert', 'Falha na busca', e.message));
  });

  function buildToolbar() {
    const qualities = [...new Set(releases.map(r => r.quality?.quality?.name).filter(Boolean))];
    const text = h('input', { class: 'input input-sm input-search', type: 'search', placeholder: 'Filtrar por nome, grupo, indexador…', oninput: e => { st.text = e.target.value; draw(); } });
    const sort = h('select', { class: 'input input-sm', onchange: e => { st.sort = e.target.value; draw(); } },
      SORTS.map(([v, l]) => h('option', { value: v }, l)));
    const qual = h('select', { class: 'input input-sm', onchange: e => { st.quality = e.target.value; draw(); } },
      h('option', { value: 'all' }, 'Todas as qualidades'), qualities.map(q => h('option', { value: q }, q)));
    const hasBoth = releases.some(r => r.protocol === 'torrent') && releases.some(r => r.protocol === 'usenet');
    const proto = hasBoth ? h('select', { class: 'input input-sm', onchange: e => { st.protocol = e.target.value; draw(); } },
      h('option', { value: 'all' }, 'Torrent + Usenet'), h('option', { value: 'torrent' }, 'Só torrent'), h('option', { value: 'usenet' }, 'Só usenet')) : null;
    const hide = h('label', { class: 'check check-sm' },
      h('input', { type: 'checkbox', onchange: e => { st.hideRejected = e.target.checked; draw(); } }), h('span', {}, 'Ocultar rejeitados'));
    clear(toolbar, text, sort, qual, proto, hide);
  }

  function sorted(arrIn) {
    const a = [...arrIn];
    const cmp = {
      weight: (x, y) => (x.releaseWeight ?? 0) - (y.releaseWeight ?? 0),
      seeders: (x, y) => (y.seeders ?? -1) - (x.seeders ?? -1),
      'size-desc': (x, y) => y.size - x.size,
      'size-asc': (x, y) => x.size - y.size,
      age: (x, y) => (x.ageMinutes ?? x.ageHours * 60 ?? 0) - (y.ageMinutes ?? y.ageHours * 60 ?? 0),
      quality: (x, y) => (y.qualityWeight ?? 0) - (x.qualityWeight ?? 0),
    }[st.sort];
    a.sort(cmp);
    // Aprovados sempre antes dos rejeitados na ordem recomendada
    if (st.sort === 'weight') a.sort((x, y) => Number(!!x.rejected) - Number(!!y.rejected));
    return a;
  }

  function draw() {
    const t = st.text.trim().toLowerCase();
    const shown = sorted(releases.filter(r =>
      (!st.hideRejected || !r.rejected) &&
      (st.protocol === 'all' || r.protocol === st.protocol) &&
      (st.quality === 'all' || r.quality?.quality?.name === st.quality) &&
      (!t || `${r.title} ${r.indexer} ${r.releaseGroup || ''}`.toLowerCase().includes(t))));
    const approved = releases.filter(r => !r.rejected).length;
    summary.textContent = releases.length
      ? `${releases.length} resultado(s) · ${approved} aprovado(s) pelo seu perfil · mostrando ${shown.length}`
      : '';
    if (!releases.length) return clear(list, emptyState('search', 'Nenhum lançamento encontrado', 'Os indexadores não retornaram resultados. Tente mais tarde ou verifique o Prowlarr/indexadores.'));
    if (!shown.length) return clear(list, emptyState('filter', 'Nada com esses filtros'));
    clear(list, shown.slice(0, 300).map(row));
  }

  function row(r) {
    const q = r.quality?.quality?.name || '?';
    const res = r.quality?.quality?.resolution;
    const langs = (r.languages || []).map(l => l.name).filter(n => n && n !== 'Unknown');
    const rejections = (r.rejections || []).map(rejText);
    const isTorrent = r.protocol === 'torrent';
    const health = isTorrent ? (r.seeders ?? 0) : null;

    const rejBox = rejections.length ? h('ul', { class: 'rej-list' }, rejections.map(x => h('li', {}, x))) : null;
    const grab = h('button', { class: `btn btn-sm ${r.rejected ? 'btn-ghost' : 'btn-primary'}`, title: 'Baixar este' }, icon('download', 16), h('span', { class: 'hide-sm' }, ' Baixar'));
    grab.addEventListener('click', async () => {
      if (grab.classList.contains('busy') || grab.classList.contains('done')) return;
      if (r.rejected) {
        const ok = await confirmDialog({
          title: 'Baixar mesmo assim?',
          message: 'Este lançamento não atende às regras do seu perfil:',
          extra: h('ul', { class: 'rej-list' }, rejections.map(x => h('li', {}, x))),
          confirmText: 'Baixar mesmo assim',
        });
        if (!ok) return;
      }
      grab.classList.add('busy');
      try {
        await call('release', { method: 'POST', body: r });
        grab.classList.add('done');
        grab.replaceChildren(icon('check', 16), h('span', { class: 'hide-sm' }, ' Enviado'));
        toast('Enviado para o cliente de download', 'success');
        onGrab?.(r);
      } catch (e) {
        toast(e.message, 'error', 6000);
      } finally { grab.classList.remove('busy'); }
    });

    return h('div', { class: `rel ${r.rejected ? 'rejected' : ''}` },
      h('div', { class: 'rel-q' },
        h('span', { class: `qpill q-${qualityTier(res, q)}` }, q),
        r.customFormatScore ? h('span', { class: `cf ${r.customFormatScore > 0 ? 'pos' : 'neg'}`, title: 'Pontuação de formatos personalizados' }, (r.customFormatScore > 0 ? '+' : '') + r.customFormatScore) : null),
      h('div', { class: 'rel-main' },
        h('div', { class: 'rel-title', title: r.title }, r.title),
        h('div', { class: 'rel-meta' },
          h('span', { title: 'Indexador' }, icon('globe', 13), ' ', r.indexer),
          h('span', {}, icon('hdd', 13), ' ', bytes(r.size)),
          h('span', {}, icon('clock', 13), ' ', age(r.ageHours)),
          isTorrent
            ? h('span', { class: `health ${health >= 20 ? 'good' : health >= 3 ? 'mid' : 'bad'}`, title: 'Seeders / leechers' }, icon('arrowUp', 13), ` ${r.seeders ?? '?'} / ${r.leechers ?? '?'}`)
            : h('span', { class: 'tag' }, 'Usenet'),
          langs.length ? h('span', {}, langs.slice(0, 3).join(', ')) : null,
          r.fullSeason ? h('span', { class: 'tag tag-accent' }, 'Temporada completa') : null,
          r.releaseGroup ? h('span', { class: 'tag' }, r.releaseGroup) : null,
          r.infoUrl ? h('a', { href: r.infoUrl, target: '_blank', rel: 'noopener noreferrer', class: 'link', onclick: e => e.stopPropagation() }, 'detalhes') : null),
        rejBox ? h('details', { class: 'rej' }, h('summary', {}, icon('alert', 13), ` ${rejections.length} motivo(s) de rejeição`), rejBox) : null),
      h('div', { class: 'rel-act' }, grab));
  }
}

function qualityTier(res, name) {
  const r = res || parseInt(String(name).match(/(\d{3,4})p/)?.[1] || 0, 10);
  if (/remux/i.test(name) || r >= 2160) return 'uhd';
  if (r >= 1080) return 'fhd';
  if (r >= 720) return 'hd';
  return 'sd';
}
