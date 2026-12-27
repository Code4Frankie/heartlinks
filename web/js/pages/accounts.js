import { $, api, button, el, run } from '../core.js';
import { start } from '../member.js';

let me;
let members = [];

function row(m) {
  const tr = el('tr');
  const act = el('div', '', 'row');
  const change = (path, body, done) => async () => { await api(path, 'POST', body()); await load(); return done; };
  const name = m.firstName ?? 'No profile';
  if (m.canManage) {
    const suspended = m.status === 'suspended';
    act.append(button(suspended ? 'Restore' : 'Suspend', change(`/mod/members/${m.id}`, () => ({ suspend: !suspended }), `${name} is ${suspended ? 'restored' : 'suspended'}.`), 'alt'));
  }
  const role = el('td', m.role);
  if (me.role === 'admin' && m.id !== me.id) {
    const pick = el('select');
    pick.setAttribute('aria-label', `Role for ${name}`);
    pick.append(...['member', 'moderator', 'admin'].map((r) => el('option', r)));
    pick.value = m.role;
    const save = button('Save role', change(`/admin/members/${m.id}/role`, () => ({ role: pick.value }), `Role saved for ${name}.`), 'alt');
    save.hidden = true;
    pick.addEventListener('change', () => { save.hidden = pick.value === m.role; });
    const box = el('div', '', 'row');
    box.append(pick, save);
    role.replaceChildren(box);
  }
  const actions = el('td');
  actions.append(act);
  tr.append(el('td', name), el('td', String(m.age)), el('td', m.emailConfirmed || m.status === 'not verified' ? m.status : `${m.status}, email not confirmed`), role, el('td', m.id, 'quiet'), actions);
  return tr;
}
function draw() {
  const words = $('find').value.trim().toLowerCase();
  $('rows').replaceChildren(...members.filter((m) => `${m.firstName ?? ''} ${m.status} ${m.role} ${m.id}`.toLowerCase().includes(words)).map(row));
}
async function load() {
  ({ members } = await api('/mod/members'));
  draw();
}

run($('sign-out'), async () => {
  ({ me } = await start());
  if (me.role === 'member') return location.replace('/404.html');
  await load();
  $('find').addEventListener('input', draw);
  return '';
});
