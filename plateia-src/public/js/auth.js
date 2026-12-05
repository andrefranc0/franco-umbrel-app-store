import { h, clear, icon, toast } from '../ui.js';
import { api } from '../api.js';

export function field(label, input, hint) {
  return h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), input,
    hint ? h('span', { class: 'field-hint' }, hint) : null);
}

function authFrame(...content) {
  return h('div', { class: 'auth-wrap' },
    h('div', { class: 'auth-glow' }),
    h('div', { class: 'auth-card' },
      h('div', { class: 'auth-brand' }, h('img', { src: '/icon.svg', alt: '' }), h('span', {}, 'Plateia')),
      ...content));
}

export function renderLogin(root, done) {
  const user = h('input', { class: 'input', autocomplete: 'username', required: true, autofocus: true });
  const pass = h('input', { class: 'input', type: 'password', autocomplete: 'current-password', required: true });
  const err = h('div', { class: 'form-error' });
  const btn = h('button', { class: 'btn btn-primary btn-lg btn-block', type: 'submit' }, 'Entrar');
  const form = h('form', { class: 'form', onsubmit: async e => {
    e.preventDefault();
    err.textContent = '';
    btn.classList.add('busy');
    try {
      await api('/api/login', { method: 'POST', body: { username: user.value, password: pass.value } });
      done();
    } catch (ex) {
      err.textContent = ex.message;
      pass.select();
    } finally { btn.classList.remove('busy'); }
  } },
  field('Usuário', user), field('Senha', pass), err, btn);
  clear(root, authFrame(
    h('h1', {}, 'Bem-vindo de volta'),
    h('p', { class: 'muted' }, 'Entre para gerenciar suas séries e filmes.'),
    form));
  setTimeout(() => user.focus(), 50);
}

const SVC = {
  sonarr: { label: 'Sonarr', ic: 'tv', hint: 'No Sonarr: Settings → General → Security → API Key' },
  radarr: { label: 'Radarr', ic: 'film', hint: 'No Radarr: Settings → General → Security → API Key' },
  bazarr: { label: 'Bazarr', ic: 'sparkles', hint: 'No Bazarr: Settings → General → Security → API Key' },
};
export const DEFAULT_URLS = {
  sonarr: 'http://sonarr_server_1:8989',
  radarr: 'http://radarr_server_1:7878',
  bazarr: 'http://bazarr_server_1:6767',
};

export function serviceBlock(name, defaults, { optional = true } = {}) {
  const url = h('input', { class: 'input', placeholder: defaults.url, value: defaults.url });
  const key = h('input', { class: 'input mono', placeholder: '32 caracteres', autocomplete: 'off', spellcheck: 'false', value: defaults.apiKey || '' });
  const status = h('span', { class: 'test-status' });
  const test = h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onclick: async () => {
    status.className = 'test-status'; status.textContent = 'Testando…';
    const r = await api('/api/settings/test', { method: 'POST', body: { service: name, url: url.value, apiKey: key.value } }).catch(e => ({ ok: false, error: e.message }));
    status.className = `test-status ${r.ok ? 'ok' : 'bad'}`;
    status.textContent = r.ok ? `Conectado — ${r.appName} ${r.version}` : r.error;
  } }, 'Testar conexão');
  const { label, ic, hint } = SVC[name];
  const el = h('fieldset', { class: 'svc-block' },
    h('legend', {}, icon(ic, 16), ` ${label}`, optional ? h('em', {}, ' (opcional)') : null),
    field('Endereço', url),
    field('Chave de API', key, hint),
    h('div', { class: 'row gap-sm' }, test, status));
  return { el, value: () => ({ url: url.value, apiKey: key.value }) };
}

export function renderSetup(root, done) {
  const user = h('input', { class: 'input', autocomplete: 'username', value: 'admin', required: true });
  const pass = h('input', { class: 'input', type: 'password', autocomplete: 'new-password', required: true, minlength: 6 });
  const pass2 = h('input', { class: 'input', type: 'password', autocomplete: 'new-password', required: true });
  const so = serviceBlock('sonarr', { url: DEFAULT_URLS.sonarr });
  const ra = serviceBlock('radarr', { url: DEFAULT_URLS.radarr });
  const ba = serviceBlock('bazarr', { url: DEFAULT_URLS.bazarr });
  const err = h('div', { class: 'form-error' });
  const btn = h('button', { class: 'btn btn-primary btn-lg btn-block', type: 'submit' }, 'Concluir e entrar');

  const form = h('form', { class: 'form', onsubmit: async e => {
    e.preventDefault();
    err.textContent = '';
    if (pass.value !== pass2.value) { err.textContent = 'As senhas não conferem'; return; }
    btn.classList.add('busy');
    try {
      const sv = so.value(), rv = ra.value(), bv = ba.value();
      await api('/api/setup', { method: 'POST', body: {
        username: user.value, password: pass.value,
        sonarr: sv.apiKey ? sv : undefined, radarr: rv.apiKey ? rv : undefined, bazarr: bv.apiKey ? bv : undefined,
      } });
      toast('Tudo pronto! 🎬', 'success');
      done();
    } catch (ex) { err.textContent = ex.message; }
    finally { btn.classList.remove('busy'); }
  } },
  h('h3', { class: 'form-section' }, icon('user', 16), ' Sua conta'),
  field('Usuário', user),
  h('div', { class: 'grid-2' }, field('Senha', pass), field('Confirmar senha', pass2)),
  h('h3', { class: 'form-section' }, icon('server', 16), ' Conexões'),
  so.el, ra.el, ba.el, err, btn);

  clear(root, authFrame(
    h('h1', {}, 'Vamos começar'),
    h('p', { class: 'muted' }, 'Crie seu acesso e conecte o Sonarr, o Radarr e (se quiser) o Bazarr. Dá para mudar tudo depois em Ajustes.'),
    form));
}
