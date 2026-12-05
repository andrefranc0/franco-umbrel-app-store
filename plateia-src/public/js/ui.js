// Utilitários de interface: criação de elementos, ícones, toasts, modais e formatação.

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'html') el.innerHTML = v;
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

export function clear(el, ...children) { el.replaceChildren(); append(el, children); return el; }

// Ícones (traço 2px, estilo Lucide)
const P = {
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  tv: '<rect x="2" y="7" width="20" height="14" rx="2"/><path d="m17 2-5 5-5-5"/>',
  film: '<rect x="2" y="2" width="20" height="20" rx="2.5"/><path d="M7 2v20M17 2v20M2 12h20M2 7h5M2 17h5M17 17h5M17 7h5"/>',
  activity: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
  settings: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5M21 12H9"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  chevron: '<path d="m9 18 6-6-6-6"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  back: '<path d="m15 18-6-6 6-6"/>',
  bookmark: '<path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>',
  bookmarkFill: '<path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" fill="currentColor"/>',
  zap: '<path d="M13 2 3 14h9l-1 8 10-12h-9z"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  trash: '<path d="M3 6h18M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
  alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4M12 17h.01"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  refresh: '<path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/>',
  server: '<rect x="2" y="2" width="20" height="8" rx="2"/><rect x="2" y="14" width="20" height="8" rx="2"/><path d="M6 6h.01M6 18h.01"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1"/>',
  lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  sparkles: '<path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z"/>',
  arrowUp: '<path d="m18 15-6-6-6 6"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  hdd: '<path d="M22 12H2M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11zM6 16h.01M10 16h.01"/>',
  globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
  play: '<path d="m6 3 14 9-14 9z"/>',
  filter: '<path d="M22 3H2l8 9.46V19l4 2v-8.54z"/>',
};

export function icon(name, size = 18, cls = '') {
  const span = document.createElement('span');
  span.className = `ic ${cls}`;
  span.innerHTML = `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${P[name] || ''}</svg>`;
  return span;
}

// Toasts
export function toast(message, type = 'info', ms = 3800) {
  const box = document.getElementById('toasts');
  const t = h('div', { class: `toast toast-${type}` },
    icon(type === 'error' ? 'alert' : type === 'success' ? 'check' : 'info', 18),
    h('span', {}, message));
  box.append(t);
  requestAnimationFrame(() => t.classList.add('show'));
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, ms);
}

// Modal
export function modal({ title, content, wide = false, onClose, footer }) {
  const close = () => {
    overlay.classList.remove('show');
    document.removeEventListener('keydown', onKey);
    setTimeout(() => overlay.remove(), 200);
    document.body.classList.remove('no-scroll');
    onClose?.();
  };
  const onKey = e => { if (e.key === 'Escape') close(); };
  const body = h('div', { class: 'modal-body' }, content);
  const foot = footer ? h('div', { class: 'modal-foot' }, footer) : null;
  const box = h('div', { class: `modal ${wide ? 'modal-wide' : ''}`, role: 'dialog', 'aria-modal': 'true' },
    h('div', { class: 'modal-head' },
      h('h2', {}, title),
      h('button', { class: 'icon-btn', 'aria-label': 'Fechar', onclick: close }, icon('x'))),
    body, foot);
  const overlay = h('div', { class: 'overlay', onmousedown: e => { if (e.target === overlay) close(); } }, box);
  document.body.append(overlay);
  document.body.classList.add('no-scroll');
  document.addEventListener('keydown', onKey);
  requestAnimationFrame(() => overlay.classList.add('show'));
  return { close, body, foot, box };
}

export function confirmDialog({ title, message, confirmText = 'Confirmar', danger = false, extra }) {
  return new Promise(resolve => {
    let done = false;
    const finish = v => { if (!done) { done = true; resolve(v); m.close(); } };
    const m = modal({
      title,
      content: h('div', {}, h('p', { class: 'muted' }, message), extra || null),
      footer: [
        h('button', { class: 'btn btn-ghost', onclick: () => finish(false) }, 'Cancelar'),
        h('button', { class: `btn ${danger ? 'btn-danger' : 'btn-primary'}`, onclick: () => finish(true) }, confirmText),
      ],
      onClose: () => { if (!done) { done = true; resolve(false); } },
    });
  });
}

export function spinner(label) {
  return h('div', { class: 'loading' }, h('div', { class: 'spin' }), label ? h('span', {}, label) : null);
}

export function emptyState(ic, title, text, action) {
  return h('div', { class: 'empty' },
    h('div', { class: 'empty-ic' }, icon(ic, 30)),
    h('h3', {}, title), text ? h('p', {}, text) : null, action || null);
}

export function toggle(checked, onChange, label) {
  const input = h('input', { type: 'checkbox', checked: checked || undefined });
  const el = h('label', { class: 'switch', title: label || '' }, input, h('span', { class: 'slider' }));
  input.addEventListener('change', async () => {
    input.disabled = true;
    try { await onChange(input.checked); }
    catch { input.checked = !input.checked; }
    finally { input.disabled = false; }
  });
  return el;
}

export function select(options, value, attrs = {}) {
  return h('select', { class: 'input', ...attrs },
    options.map(o => h('option', { value: o.value, selected: String(o.value) === String(value) || undefined }, o.label)));
}

// Botão com estado de carregamento
export function actionBtn(content, cls, fn, attrs = {}) {
  const b = h('button', { class: `btn ${cls}`, ...attrs }, content);
  b.addEventListener('click', async e => {
    e.stopPropagation();
    if (b.classList.contains('busy')) return;
    b.classList.add('busy');
    try { await fn(b); } finally { b.classList.remove('busy'); }
  });
  return b;
}

// Formatação
export function bytes(n) {
  if (!n) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(u.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  return `${(n / 1024 ** i).toFixed(i >= 3 ? 2 : i ? 1 : 0).replace('.', ',')} ${u[i]}`;
}

export function age(hours) {
  if (hours == null) return '—';
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))} min`;
  if (hours < 48) return `${Math.round(hours)} h`;
  const d = Math.round(hours / 24);
  if (d < 60) return `${d} dias`;
  const m = Math.round(d / 30);
  return m < 24 ? `${m} meses` : `${Math.round(d / 365)} anos`;
}

const dtf = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' });
const dtfShort = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short' });
const wdf = new Intl.DateTimeFormat('pt-BR', { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
export const date = d => (d ? dtf.format(new Date(d)).replace(/ de /g, ' ').replace('.', '') : '—');
export const dateShort = d => (d ? dtfShort.format(new Date(d)).replace(/ de /g, ' ').replace('.', '') : '—');
export const dateTime = d => (d ? wdf.format(new Date(d)) : '—');

export function runtime(min) {
  if (!min) return null;
  const hh = Math.floor(min / 60), mm = min % 60;
  return hh ? `${hh}h ${String(mm).padStart(2, '0')}min` : `${mm} min`;
}

export const pad = n => String(n).padStart(2, '0');
export const epCode = (s, e) => `S${pad(s)}E${pad(e)}`;

export function debounce(fn, ms) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

// Imagens: usa a URL remota (TMDB/TVDB) ou o MediaCover local via proxy
export function imageUrl(item, type, service, small = false) {
  const img = item?.images?.find(i => i.coverType === type);
  if (!img) return null;
  if (img.url && img.url.includes('MediaCover')) {
    let u = img.url;
    if (small && type === 'poster') u = u.replace(/poster\.(jpg|png)/, 'poster-500.$1');
    if (small && type === 'fanart') u = u.replace(/fanart\.(jpg|png)/, 'fanart-360.$1');
    return `/img/${service}${u.startsWith('/') ? '' : '/'}${u}`;
  }
  return img.remoteUrl || img.url || null;
}

export function poster(item, service, cls = '') {
  const src = imageUrl(item, 'poster', service, true);
  const ph = h('div', { class: 'poster-ph' }, h('span', {}, item?.title || ''));
  const wrap = h('div', { class: `poster ${cls}` }, ph);
  if (src) {
    const img = h('img', { src, alt: '', loading: 'lazy', decoding: 'async' });
    img.addEventListener('load', () => { wrap.classList.add('loaded'); });
    img.addEventListener('error', () => {
      // Se o tamanho reduzido falhar, tenta o original / remoto
      const fallback = item.images?.find(i => i.coverType === 'poster')?.remoteUrl;
      if (fallback && img.src !== fallback) img.src = fallback; else img.remove();
    });
    wrap.append(img);
  }
  return wrap;
}
