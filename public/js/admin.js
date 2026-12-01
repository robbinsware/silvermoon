import { $, DAY_NAMES, clearMessage, fmtDate, fmtTime, h, initPage, showMessage } from './common.js';
import { auth, db, fb } from './fb.js';
import { DEFAULT_SCHEDULE, DEFAULT_SHOP, shopNow } from './schedule.js';

await initPage();
const msg = $('#msg');
const report = (fn) => async (...args) => {
  clearMessage(msg);
  try { await fn(...args); } catch (err) { console.error(err); showMessage(msg, friendly(err)); }
};
const friendly = (err) =>
  err.code === 'permission-denied' ? 'The database refused that change. Make sure you are signed in as the owner.' : err.message || 'Something went wrong.';

let shopTz = DEFAULT_SHOP.timezone;

// ---------- sign in ----------
const loginForm = $('#login-form');
const dash = $('#dashboard');
let started = false;

fb.onAuthStateChanged(auth, async (user) => {
  clearMessage(msg);
  if (!user) {
    loginForm.classList.remove('hidden');
    dash.classList.add('hidden');
    $('#signout-wrap').classList.add('hidden');
    return;
  }
  let isAdmin = false;
  let adminError = '';
  try { isAdmin = (await fb.getDoc(fb.doc(db, 'admins', user.uid))).exists(); }
  catch (err) { adminError = ` Database error: ${err.code || err.message}.`; console.error(err); }
  if (!isAdmin) {
    showMessage(msg, `${user.email} is signed in but is not set up as the owner. Its User UID is ${user.uid} - the document in the "admins" collection must have exactly this ID.${adminError} See the README (step "Make yourself the owner").`);
    loginForm.classList.add('hidden');
    dash.classList.add('hidden');
    $('#signout-wrap').classList.remove('hidden');
    return;
  }
  loginForm.classList.add('hidden');
  dash.classList.remove('hidden');
  $('#signout-wrap').classList.remove('hidden');
  if (!started) { started = true; await start(); }
});

loginForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  clearMessage(msg);
  try {
    await fb.signInWithEmailAndPassword(auth, $('#l-email').value.trim(), $('#l-pass').value);
  } catch (err) {
    showMessage(msg, 'Incorrect email or password.');
  }
});

$('#forgot').addEventListener('click', report(async () => {
  const email = $('#l-email').value.trim();
  if (!email) throw new Error('Enter your email above first, then click "Forgot password".');
  await fb.sendPasswordResetEmail(auth, email);
  showMessage(msg, 'If that email has an owner account, a reset link is on its way.', 'ok');
}));

$('#signout').addEventListener('click', () => fb.signOut(auth));

// ---------- tabs ----------
const panes = ['appts', 'hours', 'off', 'shop'];
document.querySelectorAll('#tabs .tab').forEach((tab) =>
  tab.addEventListener('click', () => {
    clearMessage(msg);
    panes.forEach((p) => $(`#pane-${p}`).classList.toggle('hidden', p !== tab.dataset.tab));
    document.querySelectorAll('#tabs .tab').forEach((t) => t.setAttribute('aria-selected', String(t === tab)));
  })
);

// ---------- appointments ----------
async function loadAppointments() {
  const today = shopNow(shopTz).date;
  const snap = await fb.getDocs(fb.query(fb.collection(db, 'bookings'), fb.where('date', '>=', today)));
  const showCancelled = $('#show-cancelled').checked;
  const rows = snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .filter((b) => showCancelled || b.status === 'booked')
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));

  const list = $('#appt-list');
  if (!rows.length) {
    list.replaceChildren(h('p', { class: 'muted' }, 'No upcoming appointments.'));
    return;
  }
  let lastDate = '';
  const nodes = [];
  for (const a of rows) {
    if (a.date !== lastDate) {
      lastDate = a.date;
      nodes.push(h('h3', {}, fmtDate(a.date, { weekday: 'long', month: 'long', day: 'numeric' })));
    }
    nodes.push(
      h('div', { class: 'appt' },
        h('div', {},
          h('div', { class: 'when' }, `${fmtTime(a.time)} – ${a.name}`, ' ', a.status !== 'booked' && h('span', { class: 'badge cancelled' }, 'Cancelled')),
          h('div', {}, [a.service, a.vehicle].filter(Boolean).join(' · ')),
          a.notes && h('div', { class: 'muted small' }, `Notes: ${a.notes}`),
          h('div', { class: 'muted small' }, [a.email, a.phone].filter(Boolean).join(' · '))
        ),
        a.status === 'booked' && h('button', {
          class: 'btn danger small',
          onclick: report(async () => {
            if (!confirm(`Cancel ${a.name}'s appointment?`)) return;
            const batch = fb.writeBatch(db);
            batch.update(fb.doc(db, 'bookings', a.id), { status: 'cancelled' });
            batch.delete(fb.doc(db, 'slots', a.id)); // frees the time for other customers
            await batch.commit();
            await loadAppointments();
          }),
        }, 'Cancel')
      )
    );
  }
  list.replaceChildren(...nodes);
}
$('#show-cancelled').addEventListener('change', report(loadAppointments));

// ---------- settings ----------
let settings; // { shop, schedule }
const order = [1, 2, 3, 4, 5, 6, 0];

function renderSettings() {
  const { schedule, shop } = settings;
  $('#hours-rows').replaceChildren(
    ...order.map((d) => {
      const w = schedule.weekly[d];
      const cb = h('input', { type: 'checkbox', id: `open-${d}`, checked: !!w });
      const start = h('input', { type: 'time', id: `start-${d}`, value: w?.start || '08:00', 'aria-label': `${DAY_NAMES[d]} opens` });
      const end = h('input', { type: 'time', id: `end-${d}`, value: w?.end || '17:00', 'aria-label': `${DAY_NAMES[d]} closes` });
      const sync = () => { start.disabled = end.disabled = !cb.checked; };
      cb.addEventListener('change', sync);
      sync();
      return h('div', { class: 'hours-row' }, h('label', { for: `open-${d}`, class: 'check' }, cb, DAY_NAMES[d]), start, end);
    })
  );
  for (const k of ['slotMinutes', 'bays', 'noticeHours', 'daysAhead']) $(`#${k}`).value = schedule[k];
  $('#shop-name').value = shop.name;
  $('#shop-tagline').value = shop.tagline || '';
  $('#shop-phone').value = shop.phone || '';
  $('#shop-address').value = shop.address || '';
  $('#shop-tz').value = shop.timezone;
  $('#services-text').value = shop.services.join('\n');
}

async function loadSettings() {
  const [s, sc] = await Promise.all([
    fb.getDoc(fb.doc(db, 'settings', 'shop')),
    fb.getDoc(fb.doc(db, 'settings', 'schedule')),
  ]);
  settings = {
    shop: { ...DEFAULT_SHOP, ...(s.exists() ? s.data() : {}) },
    schedule: { ...DEFAULT_SCHEDULE, ...(sc.exists() ? sc.data() : {}) },
  };
  shopTz = settings.shop.timezone;
  // First sign-in: save the defaults so the public booking page (and the database rules) can use them.
  if (!s.exists()) await fb.setDoc(fb.doc(db, 'settings', 'shop'), settings.shop);
  if (!sc.exists()) await fb.setDoc(fb.doc(db, 'settings', 'schedule'), settings.schedule);
  renderSettings();
}

const int = (id, label, min, max) => {
  const n = Number($(`#${id}`).value);
  if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${label} must be a whole number from ${min} to ${max}.`);
  return n;
};
const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));

$('#save-hours').addEventListener('click', report(async () => {
  const weekly = {};
  for (let d = 0; d < 7; d++) {
    if (!$(`#open-${d}`).checked) { weekly[d] = null; continue; }
    const start = $(`#start-${d}`).value;
    const end = $(`#end-${d}`).value;
    if (!start || !end || toMin(end) <= toMin(start)) throw new Error(`${DAY_NAMES[d]}: closing time must be after opening time.`);
    weekly[d] = { start, end };
  }
  const schedule = {
    slotMinutes: int('slotMinutes', 'Appointment length', 15, 480),
    bays: int('bays', 'Appointments per time slot', 1, 20),
    noticeHours: int('noticeHours', 'Minimum notice', 0, 720),
    daysAhead: int('daysAhead', 'Booking window', 1, 365),
    weekly,
  };
  await fb.setDoc(fb.doc(db, 'settings', 'schedule'), schedule);
  settings.schedule = schedule;
  showMessage(msg, 'Hours saved. Customers see the new availability right away.', 'ok');
}));

$('#save-shop').addEventListener('click', report(async () => {
  const services = [...new Set($('#services-text').value.split('\n').map((s) => s.trim()).filter(Boolean))];
  if (!services.length || services.length > 30 || services.some((s) => s.length > 100)) {
    throw new Error('Provide between 1 and 30 services, each under 100 characters.');
  }
  const timezone = $('#shop-tz').value.trim();
  try { new Intl.DateTimeFormat('en-US', { timeZone: timezone }); } catch { throw new Error('That time zone name is not valid (example: America/Los_Angeles).'); }
  const name = $('#shop-name').value.trim();
  if (!name) throw new Error('Shop name is required.');
  const shop = {
    name, services, timezone,
    tagline: $('#shop-tagline').value.trim(),
    phone: $('#shop-phone').value.trim(),
    address: $('#shop-address').value.trim(),
  };
  await fb.setDoc(fb.doc(db, 'settings', 'shop'), shop);
  settings.shop = shop;
  shopTz = timezone;
  showMessage(msg, 'Shop info saved.', 'ok');
}));

// ---------- days off ----------
async function loadBlocked() {
  const today = shopNow(shopTz).date;
  const snap = await fb.getDocs(fb.collection(db, 'blockedDates'));
  const rows = snap.docs.map((d) => ({ date: d.id, reason: d.data().reason || '' })).filter((b) => b.date >= today).sort((a, b) => a.date.localeCompare(b.date));
  $('#off-list').replaceChildren(
    ...(rows.length
      ? rows.map((b) =>
          h('div', { class: 'appt' },
            h('div', {}, h('div', { class: 'when' }, fmtDate(b.date)), b.reason && h('div', { class: 'muted small' }, b.reason)),
            h('button', {
              class: 'btn secondary small',
              onclick: report(async () => { await fb.deleteDoc(fb.doc(db, 'blockedDates', b.date)); await loadBlocked(); }),
            }, 'Remove')
          )
        )
      : [h('p', { class: 'muted' }, 'No days off scheduled.')])
  );
}

$('#off-form').addEventListener('submit', report(async (e) => {
  e.preventDefault();
  const date = $('#off-date').value;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Please choose a date.');
  await fb.setDoc(fb.doc(db, 'blockedDates', date), { reason: $('#off-reason').value.trim() });
  $('#off-form').reset();
  await loadBlocked();
}));

async function start() {
  await report(loadSettings)();
  await Promise.all([report(loadAppointments)(), report(loadBlocked)()]);
}
