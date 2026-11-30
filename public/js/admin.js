import { $, DAY_NAMES, api, clearMessage, fmtDate, fmtTime, h, initPage, showMessage } from './common.js';

await initPage({ requireOwner: true });
const msg = $('#msg');
const report = (fn) => async (...args) => {
  clearMessage(msg);
  try { await fn(...args); } catch (err) { showMessage(msg, err.message); }
};

// ---- tabs ----
const panes = ['appts', 'hours', 'off', 'shop'];
document.querySelectorAll('#tabs .tab').forEach((tab) =>
  tab.addEventListener('click', () => {
    clearMessage(msg);
    panes.forEach((p) => $(`#pane-${p}`).classList.toggle('hidden', p !== tab.dataset.tab));
    document.querySelectorAll('#tabs .tab').forEach((t) => t.setAttribute('aria-selected', String(t === tab)));
  })
);

// ---- appointments ----
async function loadAppointments() {
  const { appointments } = await api(`/admin/appointments${$('#show-cancelled').checked ? '?cancelled=1' : ''}`);
  const list = $('#appt-list');
  if (!appointments.length) {
    list.replaceChildren(h('p', { class: 'muted' }, 'No upcoming appointments.'));
    return;
  }
  let lastDate = '';
  const nodes = [];
  for (const a of appointments) {
    if (a.date !== lastDate) {
      lastDate = a.date;
      nodes.push(h('h3', {}, fmtDate(a.date, { weekday: 'long', month: 'long', day: 'numeric' })));
    }
    nodes.push(
      h('div', { class: 'appt' },
        h('div', {},
          h('div', { class: 'when' }, `${fmtTime(a.time)} – ${a.customer}`, ' ', a.status !== 'booked' && h('span', { class: 'badge cancelled' }, 'Cancelled')),
          h('div', {}, [a.service, a.vehicle].filter(Boolean).join(' · ')),
          a.notes && h('div', { class: 'muted small' }, `Notes: ${a.notes}`),
          h('div', { class: 'muted small' }, [a.email, a.phone].filter(Boolean).join(' · '))
        ),
        a.status === 'booked' && h('button', {
          class: 'btn danger small',
          onclick: report(async () => {
            if (!confirm(`Cancel ${a.customer}'s appointment?`)) return;
            await api(`/admin/appointments/${a.id}/cancel`, { method: 'POST' });
            await loadAppointments();
          }),
        }, 'Cancel')
      )
    );
  }
  list.replaceChildren(...nodes);
}
$('#show-cancelled').addEventListener('change', report(loadAppointments));

// ---- settings ----
let settings;
const order = [1, 2, 3, 4, 5, 6, 0];

function renderSettings() {
  const { schedule, shop, services } = settings;
  $('#hours-rows').replaceChildren(
    ...order.map((d) => {
      const w = schedule.weekly[d];
      const cb = h('input', { type: 'checkbox', id: `open-${d}`, checked: !!w });
      const start = h('input', { type: 'time', id: `start-${d}`, value: w?.start || '08:00', 'aria-label': `${DAY_NAMES[d]} opens` });
      const end = h('input', { type: 'time', id: `end-${d}`, value: w?.end || '17:00', 'aria-label': `${DAY_NAMES[d]} closes` });
      const sync = () => { start.disabled = end.disabled = !cb.checked; };
      cb.addEventListener('change', sync);
      sync();
      return h('div', { class: 'hours-row' }, h('label', { for: `open-${d}` }, cb, DAY_NAMES[d]), start, end);
    })
  );
  for (const k of ['slotMinutes', 'bays', 'noticeHours', 'daysAhead']) $(`#${k}`).value = schedule[k];
  $('#shop-name').value = shop.name;
  $('#shop-tagline').value = shop.tagline || '';
  $('#shop-phone').value = shop.phone || '';
  $('#shop-address').value = shop.address || '';
  $('#services-text').value = services.join('\n');
}

async function loadSettings() {
  settings = await api('/admin/settings');
  renderSettings();
}

$('#save-hours').addEventListener('click', report(async () => {
  const weekly = {};
  for (let d = 0; d < 7; d++) {
    weekly[d] = $(`#open-${d}`).checked ? { start: $(`#start-${d}`).value, end: $(`#end-${d}`).value } : null;
  }
  const schedule = { weekly };
  for (const k of ['slotMinutes', 'bays', 'noticeHours', 'daysAhead']) schedule[k] = Number($(`#${k}`).value);
  settings = await api('/admin/settings', { method: 'PUT', body: { schedule } });
  renderSettings();
  showMessage(msg, 'Hours saved. Customers see the new availability right away.', 'ok');
}));

$('#save-shop').addEventListener('click', report(async () => {
  settings = await api('/admin/settings', {
    method: 'PUT',
    body: {
      shop: { name: $('#shop-name').value, tagline: $('#shop-tagline').value, phone: $('#shop-phone').value, address: $('#shop-address').value },
      services: $('#services-text').value.split('\n'),
    },
  });
  renderSettings();
  showMessage(msg, 'Shop info saved.', 'ok');
}));

// ---- days off ----
async function loadBlocked() {
  const { blocked } = await api('/admin/blocked');
  $('#off-list').replaceChildren(
    ...(blocked.length
      ? blocked.map((b) =>
          h('div', { class: 'appt' },
            h('div', {}, h('div', { class: 'when' }, fmtDate(b.date)), b.reason && h('div', { class: 'muted small' }, b.reason)),
            h('button', {
              class: 'btn secondary small',
              onclick: report(async () => { await api(`/admin/blocked/${b.date}`, { method: 'DELETE' }); await loadBlocked(); }),
            }, 'Remove')
          )
        )
      : [h('p', { class: 'muted' }, 'No days off scheduled.')])
  );
}

$('#off-form').addEventListener('submit', report(async (e) => {
  e.preventDefault();
  await api('/admin/blocked', { method: 'POST', body: { date: $('#off-date').value, reason: $('#off-reason').value } });
  $('#off-form').reset();
  await loadBlocked();
}));

await Promise.all([loadAppointments(), loadSettings(), loadBlocked()]);
