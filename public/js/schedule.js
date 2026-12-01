// Pure scheduling logic (no Firebase, no DOM) so it can be unit tested.

export const DEFAULT_SHOP = {
  name: 'Silver Moon Auto',
  phone: '',
  address: '',
  tagline: 'Honest repairs. Fair prices.',
  timezone: 'America/Los_Angeles',
  services: ['Oil change', 'Brake inspection', 'Diagnostics', 'Tire rotation', 'General repair / other'],
};

export const DEFAULT_SCHEDULE = {
  slotMinutes: 60,
  bays: 1,
  noticeHours: 12,
  daysAhead: 60,
  // 0 = Sunday ... 6 = Saturday; null = closed
  weekly: {
    0: null,
    1: { start: '08:00', end: '17:00' },
    2: { start: '08:00', end: '17:00' },
    3: { start: '08:00', end: '17:00' },
    4: { start: '08:00', end: '17:00' },
    5: { start: '08:00', end: '17:00' },
    6: null,
  },
};

export const toMinutes = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));
export const fromMinutes = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

export const addDays = (date, n) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** The current time as wall-clock time in the shop's time zone. */
export function shopNow(timezone, at = new Date()) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    })
      .formatToParts(at)
      .map((x) => [x.type, x.value])
  );
  const minutes = Number(p.hour) * 60 + Number(p.minute);
  return {
    date: `${p.year}-${p.month}-${p.day}`,
    minutes,
    pseudo: Date.UTC(+p.year, +p.month - 1, +p.day, 0, minutes),
  };
}

/** Slot start times that fall inside the day's hours and respect notice, before bookings. */
export function templateSlots(date, schedule, blocked, now) {
  if (blocked.has(date)) return [];
  const window = schedule.weekly[new Date(`${date}T00:00:00Z`).getUTCDay()];
  if (!window) return [];
  const start = toMinutes(window.start);
  const end = toMinutes(window.end);
  const earliest = now.pseudo + schedule.noticeHours * 3600_000;
  const [y, m, d] = date.split('-').map(Number);
  const out = [];
  for (let t = start; t + schedule.slotMinutes <= end; t += schedule.slotMinutes) {
    if (Date.UTC(y, m - 1, d, 0, t) >= earliest) out.push(fromMinutes(t));
  }
  return out;
}

/**
 * Open times by date for from..to.
 * taken: Map of "YYYY-MM-DD HH:MM" -> Set of bay numbers already booked.
 * Returns { days: { date: [times] }, today, maxDate }.
 */
export function availability({ from, to, schedule, blocked, taken, timezone, at }) {
  const now = shopNow(timezone, at);
  const maxDate = addDays(now.date, schedule.daysAhead);
  if (from < now.date) from = now.date;
  if (to > maxDate) to = maxDate;
  const days = {};
  for (let date = from; date <= to; date = addDays(date, 1)) {
    const open = templateSlots(date, schedule, blocked, now).filter(
      (t) => (taken.get(`${date} ${t}`)?.size || 0) < schedule.bays
    );
    if (open.length) days[date] = open;
  }
  return { days, today: now.date, maxDate };
}

/** First bay number (1..bays) not already taken for that slot, or null. */
export function freeBays(date, time, bays, taken) {
  const used = taken.get(`${date} ${time}`) || new Set();
  const out = [];
  for (let b = 1; b <= bays; b++) if (!used.has(b)) out.push(b);
  return out;
}

export const slotId = (date, time, bay) => `${date}_${time.replace(':', '')}_${bay}`;
