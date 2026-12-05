// Painel do administrador: quem tem acesso a uma série/filme.
import { h, clear, icon, toast, modal, actionBtn } from '../ui.js';
import { api, store } from '../api.js';

export function ownersPanel(service, id) {
  if (!store.state?.isAdmin) return null;
  const chips = h('div', { class: 'owner-chips' }, h('span', { class: 'muted small' }, 'Carregando…'));
  const panel = h('div', { class: 'owners' },
    h('span', { class: 'owners-label' }, icon('users', 15), ' Acesso'),
    chips,
    h('button', { class: 'btn btn-glass btn-sm', onclick: () => manage() }, 'Gerenciar'));

  let users = [], owners = [];
  async function load() {
    try {
      [users, { userIds: owners }] = await Promise.all([api('/api/users'), api(`/api/owners/${service}/${id}`)]);
      draw();
    } catch (e) { clear(chips, h('span', { class: 'muted small' }, e.message)); }
  }
  function draw() {
    const list = users.filter(u => owners.includes(u.id));
    clear(chips, list.length
      ? list.map(u => h('span', { class: 'owner-chip' }, h('i', { class: 'mini-avatar' }, u.username[0].toUpperCase()), u.username))
      : h('span', { class: 'muted small' }, 'Só administradores'));
  }

  function manage() {
    const regular = users.filter(u => u.role !== 'admin');
    const boxes = regular.map(u => {
      const cb = h('input', { type: 'checkbox', value: u.id, checked: owners.includes(u.id) || undefined });
      return h('label', { class: 'check owner-row' }, cb,
        h('i', { class: 'mini-avatar' }, u.username[0].toUpperCase()), h('span', {}, u.username));
    });
    const save = actionBtn('Salvar', 'btn-primary', async () => {
      const ids = boxes.map(b => b.querySelector('input')).filter(i => i.checked).map(i => Number(i.value));
      // Preserva administradores que eventualmente tenham a tag
      const keepAdmins = owners.filter(o => users.find(u => u.id === o)?.role === 'admin');
      try {
        const r = await api(`/api/owners/${service}/${id}`, { method: 'PUT', body: { userIds: [...ids, ...keepAdmins] } });
        owners = r.userIds; draw(); m.close(); toast('Acesso atualizado', 'success');
      } catch (e) { toast(e.message, 'error'); }
    });
    const m = modal({
      title: 'Quem pode ver este item',
      content: regular.length
        ? h('div', { class: 'form' },
          h('p', { class: 'muted small' }, 'Marque os usuários que devem ter este item na lista deles. Administradores sempre veem tudo.'),
          h('div', { class: 'owner-list' }, boxes))
        : h('div', { class: 'form' }, h('p', { class: 'muted' }, 'Ainda não há usuários comuns.'),
          h('a', { class: 'btn btn-ghost', href: '#/configuracoes', onclick: () => m.close() }, icon('plus', 16), ' Criar usuário em Ajustes')),
      footer: regular.length ? [h('button', { class: 'btn btn-ghost', onclick: () => m.close() }, 'Cancelar'), save] : null,
    });
  }

  load();
  return panel;
}
