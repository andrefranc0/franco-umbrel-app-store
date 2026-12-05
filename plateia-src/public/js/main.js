import { h, clear, icon, toast } from './ui.js';
import { api, store, sonarr, radarr } from './api.js';
import { renderLogin, renderSetup } from './views/auth.js';
import { renderDiscover } from './views/discover.js';
import { renderLibrary } from './views/library.js';
import { renderSeries } from './views/series.js';
import { renderMovie } from './views/movie.js';
import { renderActivity } from './views/activity.js';
import { renderSettings } from './views/settings.js';

const root = document.getElementById('app');
let cleanup = null;
let shell = null;

const routes = [
  [/^\/?$/, () => renderDiscover],
  [/^\/descobrir$/, () => renderDiscover],
  [/^\/series$/, () => (el) => renderLibrary(el, 'sonarr')],
  [/^\/filmes$/, () => (el) => renderLibrary(el, 'radarr')],
  [/^\/series\/(\d+)$/, m => (el) => renderSeries(el, Number(m[1]))],
  [/^\/filmes\/(\d+)$/, m => (el) => renderMovie(el, Number(m[1]))],
  [/^\/atividade$/, () => renderActivity],
  [/^\/configuracoes$/, () => renderSettings],
];

export function navigate(path) {
  if (location.hash !== '#' + path) location.hash = path;
  else route();
}

async function boot() {
  try {
    store.state = await api('/api/state');
  } catch {
    clear(root, h('div', { class: 'auth-wrap' }, h('div', { class: 'auth-card' },
      h('h1', {}, 'Ops!'), h('p', { class: 'muted' }, 'Não foi possível falar com o servidor do Plateia.'))));
    return;
  }
  if (!store.state.setupDone) { shell = null; return renderSetup(root, boot); }
  if (!store.state.authenticated) { shell = null; return renderLogin(root, boot); }
  buildShell();
  route();
  pollQueueBadge();
}

const NAV = [
  { path: '/descobrir', label: 'Descobrir', ic: 'search', match: p => p === '/' || p === '/descobrir' },
  { path: '/series', label: 'Séries', ic: 'tv', match: p => p.startsWith('/series'), svc: 'sonarr' },
  { path: '/filmes', label: 'Filmes', ic: 'film', match: p => p.startsWith('/filmes'), svc: 'radarr' },
  { path: '/atividade', label: 'Atividade', ic: 'activity', match: p => p.startsWith('/atividade'), badge: true },
  { path: '/configuracoes', label: 'Ajustes', ic: 'settings', match: p => p.startsWith('/configuracoes') },
];

function buildShell() {
  const navItems = NAV.map(n => {
    const a = h('a', { href: '#' + n.path, class: 'nav-item', 'data-path': n.path },
      icon(n.ic, 20), h('span', {}, n.label),
      n.badge ? h('b', { class: 'badge', id: `badge-${n.path.slice(1)}` }) : null);
    if (n.svc && !store.state.services[n.svc]) a.classList.add('nav-disabled');
    return a;
  });
  const mobileItems = NAV.map(n => h('a', { href: '#' + n.path, class: 'tab-item', 'data-path': n.path },
    h('span', { class: 'tab-ic' }, icon(n.ic, 22), n.badge ? h('b', { class: 'badge badge-dot', id: 'badge-m' }) : null),
    h('span', {}, n.label)));

  const main = h('main', { class: 'main' });
  const logout = async () => { await api('/api/logout', { method: 'POST' }); location.hash = ''; boot(); };

  shell = { main, navItems, mobileItems };
  clear(root,
    h('div', { class: 'layout' },
      h('aside', { class: 'sidebar' },
        h('a', { class: 'brand', href: '#/descobrir' },
          h('img', { src: '/icon.svg', alt: '' }), h('span', {}, 'Plateia')),
        h('nav', { class: 'nav' }, navItems),
        h('div', { class: 'side-foot' },
          h('div', { class: 'user-chip' },
            h('div', { class: 'avatar' }, (store.state.user || '?')[0].toUpperCase()),
            h('div', { class: 'user-meta' }, h('strong', {}, store.state.user), h('span', {}, store.state.isAdmin ? 'Administrador' : 'Usuário'))),
          h('button', { class: 'icon-btn', title: 'Sair', onclick: logout }, icon('logout')))),
      main,
      h('nav', { class: 'tabbar' }, mobileItems)));
}

async function route() {
  if (!shell) return;
  const path = location.hash.replace(/^#/, '') || '/';
  for (const a of [...shell.navItems, ...shell.mobileItems]) {
    const n = NAV.find(x => x.path === a.dataset.path);
    a.classList.toggle('active', n.match(path));
  }
  if (typeof cleanup === 'function') { try { cleanup(); } catch { /* ignore */ } }
  cleanup = null;
  const found = routes.find(([re]) => re.test(path));
  const view = h('div', { class: 'view' });
  clear(shell.main, view);
  window.scrollTo({ top: 0 });
  if (!found) return renderDiscover(view);
  const fn = found[1](path.match(found[0]));
  try {
    cleanup = await fn(view);
  } catch (e) {
    console.error(e);
    clear(view, h('div', { class: 'empty' }, h('div', { class: 'empty-ic' }, icon('alert', 30)),
      h('h3', {}, 'Algo deu errado'), h('p', {}, e.message)));
  }
}

let badgeTimer;
async function pollQueueBadge() {
  clearTimeout(badgeTimer);
  if (!shell) return;
  const s = store.state.services;
  const counts = await Promise.all([
    s.sonarr ? sonarr('queue/status').then(r => r.totalCount || 0).catch(() => 0) : 0,
    s.radarr ? radarr('queue/status').then(r => r.totalCount || 0).catch(() => 0) : 0,
  ]);
  const total = counts[0] + counts[1];
  const b = document.getElementById('badge-atividade');
  const bm = document.getElementById('badge-m');
  if (b) { b.textContent = total || ''; b.classList.toggle('show', total > 0); }
  if (bm) bm.classList.toggle('show', total > 0);
  badgeTimer = setTimeout(pollQueueBadge, 20000);
}

window.addEventListener('hashchange', route);
window.addEventListener('plateia:unauthorized', () => {
  if (shell) { toast('Sua sessão expirou. Entre novamente.', 'error'); shell = null; boot(); }
});

boot();
