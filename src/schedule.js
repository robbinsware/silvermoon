import { db, getSettings } from './db.js';
import { fromMinutes, toMinutes } from './util.js';

export const SHOP_TZ = process.env.SHOP_TIMEZONE || 'America/Los_Angeles';

// "Now" expressed in shop-local wall-clock time.
export function shopNow() {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: SHOP_TZ,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(new Date())
      .map((p) => [p.type, p.value])
  );
  const date = `${parts.year}-${parts.month}-${parts.day}`;
  const minutes = Number(parts.hour) * 60 + Number(parts.minute);
  return { date, minutes, pseudo: Date.UTC(+parts.year, +parts.month - 1, +parts.day, 0, minutes) };
}

export const addDays = (date, n) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

const dayOfWeek = (date) => new Date(`${date}T00:00:00Z`).getUTCDay();

// All open slot start times for a date, before subtracting bookings.
function templateSlots(date, schedule, blocked, now) {
  if (blocked.has(date)) return [];
  const window = schedule.weekly[dayOfWeek(date)];
  if (!window) return [];
  const start = toMinutes(window.start);
  const end = toMinutes(window.end);
  const earliest = now.pseudo + schedule.noticeHours * 3600_000;
  const [y, m, d] = date.split('-').map(Number);
  const slots = [];
  for (let t = start; t + schedule.slotMinutes <= end; t += schedule.slotMinutes) {
    if (Date.UTC(y, m - 1, d, 0, t) >= earliest) slots.push(fromMinutes(t));
  }
  return slots;
}

function blockedSet() {
  return new Set(db.prepare('SELECT date FROM blocked_dates').all().map((r) => r.date));
}

/** Open slots with remaining capacity, keyed by date, for from..to inclusive. */
export function getAvailability(from, to) {
  const { schedule } = getSettings();
  const now = shopNow();
  const maxDate = addDays(now.date, schedule.daysAhead);
  if (from < now.date) from = now.date;
  if (to > maxDate) to = maxDate;

  const blocked = blockedSet();
  const booked = new Map();
  for (const r of db
    .prepare(
      "SELECT date, time, COUNT(*) AS n FROM appointments WHERE status = 'booked' AND date BETWEEN ? AND ? GROUP BY date, time"
    )
    .all(from, to)) {
    booked.set(`${r.date} ${r.time}`, r.n);
  }

  const days = {};
  for (let date = from; date <= to; date = addDays(date, 1)) {
    const open = templateSlots(date, schedule, blocked, now).filter(
      (t) => (booked.get(`${date} ${t}`) || 0) < schedule.bays
    );
    if (open.length) days[date] = open;
  }
  return { days, today: now.date, maxDate, slotMinutes: schedule.slotMinutes };
}

/** Must run inside a transaction so capacity can't be oversold. */
export function isSlotOpen(date, time) {
  const { schedule } = getSettings();
  const slots = templateSlots(date, schedule, blockedSet(), shopNow());
  if (!slots.includes(time)) return false;
  const n = db
    .prepare("SELECT COUNT(*) AS n FROM appointments WHERE status = 'booked' AND date = ? AND time = ?")
    .get(date, time).n;
  return n < schedule.bays;
}
