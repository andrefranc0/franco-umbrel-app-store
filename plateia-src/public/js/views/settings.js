import { h, clear, icon, toast, spinner, actionBtn, modal, confirmDialog, select, date } from '../ui.js';
import { api, store } from '../api.js';
import { serviceBlock, field, DEFAULT_URLS } from './auth.js';

export async function renderSettings(view) {
  clear(view, spinner());
  const isAdmin = store.state.isAdmin;
  const me = await api('/api/account');

  const sections = [];
  if (isAdmin) {
    sections.push(await connectionsPanel());
    sections.push(usersPanel(me));
  }
  sections.push(accountPanel(me));

  clear(view,
    h('header', { class: 'page-head' }, h('div', {}, h('h1', { class: 'page-title' }, 'Ajustes'),
      h('p', { class: 'muted' }, isAdmin
        ? 'Conexões, usuários e sua conta. As chaves de API ficam guardadas só no servidor.'
        : 'Sua conta.'))),
    h('div', { class: isAdmin ? 'settings-grid' : 'settings-single' },
      h('div', { class: 'settings-col' }, sections[0]),
      isAdmin ? h('div', { class: 'settings-col' }, sections[1], sections[2]) : null));
}

async function connectionsPanel() {
  const cfg = await api('/api/settings');
  const blocks = ['sonarr', 'radarr', 'bazarr'].map(name => [name,
    serviceBlock(name, { url: cfg[name].url || DEFAULT_URLS[name], apiKey: cfg[name].apiKey }, { optional: false })]);
  const save = actionBtn([icon('check', 18), ' Salvar conexões'], 'btn-primary', async () => {
    const body = {};
    for (const [name, b] of blocks) body[name] = b.value();
    try {
      await api('/api/settings', { method: 'PUT', body });
      toast('Conexões salvas', 'success');
      setTimeout(() => location.reload(), 600);
    } catch (e) { toast(e.message, 'error'); }
  });
  return h('section', { class: 'panel' },
    h('h2', { class: 'panel-title' }, icon('server', 18), ' Conexões'),
    h('p', { class: 'muted small' }, 'No Umbrel, use os endereços internos dos containers (já sugeridos). Deixe a chave vazia para desativar um serviço.'),
    h('div', { class: 'form' }, blocks.map(([, b]) => b.el), save));
}

function usersPanel(me) {
  const list = h('div', { class: 'user-list' }, spinner());
  const panel = h('section', { class: 'panel' },
    h('div', { class: 'panel-head' },
      h('h2', { class: 'panel-title' }, icon('users', 18), ' Usuários'),
      h('button', { class: 'btn btn-primary btn-sm', onclick: () => createUser() }, icon('plus', 16), ' Novo usuário')),
    h('p', { class: 'muted small' }, 'Cada usuário vê só o que ele mesmo adicionou (ou o que você liberar na página do item). Administradores veem tudo.'),
    list);

  async function load() {
    try {
      const users = await api('/api/users');
      clear(list, users.map(u => h('div', { class: 'user-row' },
        h('div', { class: 'avatar avatar-sm' }, u.username[0].toUpperCase()),
        h('div', { class: 'user-row-main' },
          h('strong', {}, u.username, u.id === me.id ? h('span', { class: 'muted' }, ' (você)') : null),
          h('span', { class: 'muted small' }, `Tag: ${u.tag} · desde ${date(u.createdAt)}`)),
        h('span', { class: `pill ${u.role === 'admin' ? 'pill-info' : 'pill-muted'}` }, u.role === 'admin' ? 'Admin' : 'Usuário'),
        u.id !== me.id ? h('div', { class: 'row' },
          h('button', { class: 'icon-btn', title: 'Editar', onclick: () => editUser(u) }, icon('edit', 16)),
          h('button', { class: 'icon-btn', title: 'Excluir', onclick: () => removeUser(u) }, icon('trash', 16))) : h('span', { class: 'user-row-pad' }))));
    } catch (e) { clear(list, h('p', { class: 'form-error' }, e.message)); }
  }

  function createUser() {
    const name = h('input', { class: 'input', autocomplete: 'off' });
    const pass = h('input', { class: 'input', type: 'password', autocomplete: 'new-password' });
    const role = select([{ value: 'user', label: 'Usuário — vê só a própria lista' }, { value: 'admin', label: 'Administrador — vê e gerencia tudo' }], 'user');
    const save = actionBtn('Criar usuário', 'btn-primary', async () => {
      try {
        await api('/api/users', { method: 'POST', body: { username: name.value, password: pass.value, role: role.value } });
        toast('Usuário criado', 'success'); m.close(); load();
      } catch (e) { toast(e.message, 'error'); }
    });
    const m = modal({
      title: 'Novo usuário',
      content: h('div', { class: 'form' }, field('Nome de usuário', name), field('Senha inicial', pass, 'Mínimo de 6 caracteres. A pessoa pode trocar depois em Ajustes.'), field('Tipo de acesso', role)),
      footer: [h('button', { class: 'btn btn-ghost', onclick: () => m.close() }, 'Cancelar'), save],
    });
    setTimeout(() => name.focus(), 50);
  }

  function editUser(u) {
    const pass = h('input', { class: 'input', type: 'password', autocomplete: 'new-password', placeholder: 'Deixe vazio para manter' });
    const role = select([{ value: 'user', label: 'Usuário' }, { value: 'admin', label: 'Administrador' }], u.role);
    const save = actionBtn('Salvar', 'btn-primary', async () => {
      try {
        await api(`/api/users/${u.id}`, { method: 'PUT', body: { role: role.value, password: pass.value || undefined } });
        toast('Usuário atualizado', 'success'); m.close(); load();
      } catch (e) { toast(e.message, 'error'); }
    });
    const m = modal({
      title: `Editar ${u.username}`,
      content: h('div', { class: 'form' }, field('Tipo de acesso', role), field('Nova senha', pass, 'Trocar a senha desconecta a pessoa de todos os aparelhos.')),
      footer: [h('button', { class: 'btn btn-ghost', onclick: () => m.close() }, 'Cancelar'), save],
    });
  }

  async function removeUser(u) {
    const ok = await confirmDialog({
      title: `Excluir ${u.username}?`,
      message: 'A pessoa perde o acesso. Nada é apagado do Sonarr/Radarr: os itens continuam lá, com a tag dela.',
      confirmText: 'Excluir', danger: true,
    });
    if (!ok) return;
    try { await api(`/api/users/${u.id}`, { method: 'DELETE' }); toast('Usuário excluído', 'success'); load(); }
    catch (e) { toast(e.message, 'error'); }
  }

  load();
  return panel;
}

function accountPanel(me) {
  const user = h('input', { class: 'input', value: me.username, autocomplete: 'username' });
  const cur = h('input', { class: 'input', type: 'password', autocomplete: 'current-password' });
  const nw = h('input', { class: 'input', type: 'password', autocomplete: 'new-password', placeholder: 'Deixe vazio para manter' });
  const save = actionBtn('Atualizar conta', 'btn-primary', async () => {
    try {
      await api('/api/account', { method: 'PUT', body: { username: user.value, currentPassword: cur.value, newPassword: nw.value || undefined } });
      cur.value = ''; nw.value = '';
      toast('Conta atualizada', 'success');
    } catch (e) { toast(e.message, 'error'); }
  });
  return h('section', { class: 'panel' },
    h('h2', { class: 'panel-title' }, icon('lock', 18), ' Minha conta'),
    h('div', { class: 'form' }, field('Usuário', user), field('Senha atual', cur), field('Nova senha', nw), save),
    h('div', { class: 'about' },
      h('img', { src: '/icon.svg', alt: '' }),
      h('div', {}, h('strong', {}, 'Plateia'), h('span', { class: 'muted small' }, 'Front-end para Sonarr, Radarr e Bazarr'))));
}
