import { $, api, clearMessage, fmtDate, fmtTime, h, initPage, showMessage } from './common.js';

const { config } = await initPage({ requireLogin: true });
const msg = $('#msg');
$('#tz').textContent = config.timezone.replace('_', ' ');
$('#service').replaceChildren(...config.services.map((s) => h('option', { value: s }, s)));

let avail = null; // { days, today, maxDate }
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

async function loadMonth() {
  const first = `${month}-01`;
  const last = `${shiftMonth(month, 1)}-01`;
  const lastDay = new Date(new Date(`${last}T00:00:00Z`).getTime() - 86400_000).toISOString().slice(0, 10);
  avail = await api(`/availability?from=${first}&to=${lastDay}`);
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

$('#details').addEventListener('submit', async (e) => {
  e.preventDefault();
  clearMessage(msg);
  const btn = $('#confirm');
  btn.disabled = true;
  try {
    await api('/appointments', {
      method: 'POST',
      body: { date: selectedDate, time: selectedTime, service: $('#service').value, vehicle: $('#vehicle').value, notes: $('#notes').value },
    });
    showMessage(msg, `You're booked for ${fmtDate(selectedDate)} at ${fmtTime(selectedTime)}. We'll see you then!`, 'ok');
    $('#details').reset();
    $('#details').classList.add('hidden');
    $('#slot-area').classList.add('hidden');
    selectedDate = selectedTime = null;
    await Promise.all([loadMonth(), loadMine()]);
  } catch (err) {
    showMessage(msg, err.message);
    await loadMonth(); // slot may have just been taken
    if (selectedDate && avail.days[selectedDate]) selectDate(selectedDate);
    else { $('#slot-area').classList.add('hidden'); $('#details').classList.add('hidden'); }
  } finally {
    btn.disabled = false;
  }
});

async function loadMine() {
  const { appointments } = await api('/appointments/mine');
  const upcoming = appointments.filter((a) => a.date >= avail.today);
  const box = $('#mine');
  if (!upcoming.length) {
    box.replaceChildren(h('p', { class: 'muted' }, 'No upcoming appointments yet.'));
    return;
  }
  box.replaceChildren(
    ...upcoming.map((a) =>
      h('div', { class: 'appt' },
        h('div', {},
          h('div', { class: 'when' }, `${fmtDate(a.date)} at ${fmtTime(a.time)}`),
          h('div', { class: 'muted small' }, [a.service, a.vehicle].filter(Boolean).join(' · ')),
          a.status !== 'booked' && h('span', { class: 'badge cancelled' }, 'Cancelled')
        ),
        a.status === 'booked' && h('button', {
          class: 'btn danger small',
          onclick: async () => {
            if (!confirm('Cancel this appointment?')) return;
            clearMessage(msg);
            try {
              await api(`/appointments/${a.id}/cancel`, { method: 'POST' });
              await Promise.all([loadMonth(), loadMine()]);
            } catch (err) { showMessage(msg, err.message); }
          },
        }, 'Cancel')
      )
    )
  );
}

// Start on the current month (the availability endpoint tells us today's date in shop time).
const first = await api('/availability');
month = first.today.slice(0, 7);
await loadMonth();
await loadMine();
