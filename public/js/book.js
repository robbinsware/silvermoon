import { $, clearMessage, fmtDate, fmtTime, h, initPage, showMessage } from './common.js';
import { db, fb } from './fb.js';
import { addDays, availability, freeBays, shopNow, slotId } from './schedule.js';

const { shop, schedule, configured } = await initPage();
const msg = $('#msg');

if (!configured) {
  $('#booking-ui').classList.add('hidden');
  showMessage(msg, 'Online booking is not open yet. Please call the shop to make an appointment.', 'error');
  await new Promise(() => {}); // stop here: nothing else on this page applies
}

$('#tz').textContent = shop.timezone.replace('_', ' ');
$('#service').replaceChildren(...shop.services.map((s) => h('option', { value: s }, s)));

let avail = null; // { days, today, maxDate }
let taken = new Map(); // "date HH:MM" -> Set(bay)
let month = null; // 'YYYY-MM'
let selectedDate = null;
let selectedTime = null;

const pad = (n) => String(n).padStart(2, '0');
const monthLabel = (m) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const shiftMonth = (m, n) => {
  const d = new Date(`${m}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
};

async function fetchRange(from, to) {
  const [slots, blockedSnap] = await Promise.all([
    fb.getDocs(fb.query(fb.collection(db, 'slots'), fb.where('date', '>=', from), fb.where('date', '<=', to))),
    fb.getDocs(fb.collection(db, 'blockedDates')),
  ]);
  taken = new Map();
  slots.forEach((d) => {
    const s = d.data();
    const key = `${s.date} ${s.time}`;
    if (!taken.has(key)) taken.set(key, new Set());
    taken.get(key).add(s.bay);
  });
  const blocked = new Set(blockedSnap.docs.map((d) => d.id));
  avail = availability({ from, to, schedule, blocked, taken, timezone: shop.timezone });
}

async function loadMonth() {
  const first = `${month}-01`;
  const lastDay = addDays(`${shiftMonth(month, 1)}-01`, -1);
  await fetchRange(first, lastDay);
  renderCalendar();
}

function renderCalendar() {
  $('#month-label').textContent = monthLabel(month);
  const startDow = new Date(`${month}-01T00:00:00Z`).getUTCDay();
  const daysInMonth = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5), 0)).getUTCDate();
  const cells = ['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d) => h('div', { class: 'cal-dow', 'aria-hidden': 'true' }, d));
  for (let i = 0; i < startDow; i++) cells.push(h('div'));
  for (let day = 1; day <= daysInMonth; day++) {
    const date = `${month}-${pad(day)}`;
    const open = avail.days[date];
    cells.push(
      h('button', {
        type: 'button',
        class: ['day', open && 'has-slots', date === selectedDate && 'selected', date === avail.today && 'today'].filter(Boolean).join(' '),
        disabled: !open,
        'aria-label': open ? `${fmtDate(date)}, ${open.length} openings` : `${fmtDate(date)}, no openings`,
        onclick: () => selectDate(date),
      }, day)
    );
  }
  $('#cal').replaceChildren(...cells);
  $('#prev').disabled = month <= avail.today.slice(0, 7);
  $('#next').disabled = month >= avail.maxDate.slice(0, 7);
}

function selectDate(date) {
  selectedDate = date;
  selectedTime = null;
  $('#details').classList.add('hidden');
  renderCalendar();
  $('#slot-area').classList.remove('hidden');
  $('#slot-day').textContent = fmtDate(date, { weekday: 'long', month: 'long', day: 'numeric' });
  $('#slots').replaceChildren(
    ...avail.days[date].map((t) =>
      h('button', { type: 'button', class: 'slot', onclick: (e) => selectTime(t, e.currentTarget) }, fmtTime(t))
    )
  );
}

function selectTime(time, btn) {
  selectedTime = time;
  document.querySelectorAll('.slot').forEach((b) => b.classList.toggle('selected', b === btn));
  $('#summary').textContent = `${fmtDate(selectedDate, { weekday: 'long', month: 'long', day: 'numeric' })} at ${fmtTime(time)}`;
  $('#details').classList.remove('hidden');
  $('#details').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

$('#prev').addEventListener('click', () => { month = shiftMonth(month, -1); loadMonth(); });
$('#next').addEventListener('click', () => { month = shiftMonth(month, 1); loadMonth(); });

/** Writes the public slot marker and the private booking in one atomic batch. */
async function tryBook(bay, data) {
  const id = slotId(data.date, data.time, bay);
  const batch = fb.writeBatch(db);
  batch.set(fb.doc(db, 'slots', id), { date: data.date, time: data.time, bay, createdAt: fb.serverTimestamp() });
  batch.set(fb.doc(db, 'bookings', id), {
    date: data.date, time: data.time, bay,
    name: data.name, email: data.email, phone: data.phone, service: data.service,
    vehicle: data.vehicle, notes: data.notes,
    status: 'booked', createdAt: fb.serverTimestamp(),
  });
  await batch.commit();
}

$('#details').addEventListener('submit', async (e) => {
  e.preventDefault();
  clearMessage(msg);
  const btn = $('#confirm');
  btn.disabled = true;
  const data = {
    date: selectedDate,
    time: selectedTime,
    name: $('#name').value.trim(),
    email: $('#email').value.trim(),
    phone: $('#phone').value.trim(),
    service: $('#service').value,
    vehicle: $('#vehicle').value.trim(),
    notes: $('#notes').value.trim(),
  };
  try {
    // Re-read the slot right before booking so the bay choice is current.
    await fetchRange(data.date, data.date);
    const bays = freeBays(data.date, data.time, schedule.bays, taken);
    let booked = false;
    for (const bay of bays) {
      try { await tryBook(bay, data); booked = true; break; }
      catch (err) { if (err.code !== 'permission-denied') throw err; }
    }
    if (!booked) throw Object.assign(new Error('taken'), { taken: true });

    showMessage(msg, `You're booked for ${fmtDate(data.date)} at ${fmtTime(data.time)}. We'll see you then! The shop has been notified.`, 'ok');
    $('#details').reset();
    $('#details').classList.add('hidden');
    $('#slot-area').classList.add('hidden');
    selectedDate = selectedTime = null;
  } catch (err) {
    console.error(err);
    showMessage(
      msg,
      err.taken
        ? 'Sorry, that time was just taken. Please pick another.'
        : 'Something went wrong and your appointment was not booked. Please try again or call the shop.'
    );
  } finally {
    btn.disabled = false;
    await loadMonth().catch(console.error);
    if (selectedDate && avail.days[selectedDate]) selectDate(selectedDate);
    else { $('#slot-area').classList.add('hidden'); $('#details').classList.add('hidden'); }
  }
});

// Start on the current month in shop time.
month = shopNow(shop.timezone).date.slice(0, 7);
await loadMonth();
// If this month has nothing left, start on the first month that does.
while (!Object.keys(avail.days).length && month < avail.maxDate.slice(0, 7)) {
  month = shiftMonth(month, 1);
  await loadMonth();
}
