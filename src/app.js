import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db, getSettings, saveSetting, tx } from './db.js';
import {
  DUMMY_HASH, createSession, destroySession, ensureOwner, hashPassword,
  loadUser, rateLimit, requireAuth, requireOwner, verifyPassword,
} from './auth.js';
import { HttpError, isEmail, isTime, isValidDate, str, toMinutes, wrap } from './util.js';
import { SHOP_TZ, addDays, getAvailability, isSlotOpen, shopNow } from './schedule.js';
import { sendBookingEmails, sendCancellationEmail } from './mailer.js';

const publicDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const MAX_ACTIVE_PER_CUSTOMER = 3;

export async function createApp() {
  await ensureOwner();
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use((_req, res, next) => {
    res.set({
      'Content-Security-Policy':
        "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
    });
    next();
  });
  app.use(express.json({ limit: '20kb' }));
  app.use(loadUser);
  app.use(express.static(publicDir, { extensions: ['html'] }));

  const api = express.Router();
  app.use('/api', api);
  api.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  const publicUser = (u) => ({ id: u.id, name: u.name, email: u.email, phone: u.phone, role: u.role });

  // ---------- public ----------
  api.get('/config', (_req, res) => {
    const { shop, services, schedule } = getSettings();
    res.json({ shop, services, timezone: SHOP_TZ, weekly: schedule.weekly, slotMinutes: schedule.slotMinutes });
  });

  api.get('/availability', (req, res) => {
    const today = shopNow().date;
    const from = isValidDate(req.query.from) ? req.query.from : today;
    let to = isValidDate(req.query.to) ? req.query.to : addDays(from, 30);
    if (to > addDays(from, 62)) to = addDays(from, 62);
    res.json(getAvailability(from, to));
  });

  // ---------- accounts ----------
  const authLimit = rateLimit();

  api.post('/register', authLimit, wrap(async (req, res) => {
    const name = str(req.body.name, { field: 'Name', max: 80 });
    const email = str(req.body.email, { field: 'Email', max: 254 }).toLowerCase();
    const phone = str(req.body.phone, { field: 'Phone', max: 30, required: false });
    const password = typeof req.body.password === 'string' ? req.body.password : '';
    if (!isEmail(email)) throw new HttpError(400, 'Please enter a valid email address.');
    if (password.length < 8 || password.length > 200) throw new HttpError(400, 'Password must be at least 8 characters.');
    if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) {
      throw new HttpError(409, 'An account with that email already exists. Try logging in.');
    }
    const hash = await hashPassword(password);
    const { lastInsertRowid } = db
      .prepare("INSERT INTO users(email, name, phone, password_hash, role) VALUES(?,?,?,?, 'customer')")
      .run(email, name, phone, hash);
    createSession(res, Number(lastInsertRowid));
    res.status(201).json({ user: { id: Number(lastInsertRowid), name, email, phone, role: 'customer' } });
  }));

  api.post('/login', authLimit, wrap(async (req, res) => {
    const email = str(req.body.email, { field: 'Email', max: 254 }).toLowerCase();
    const password = typeof req.body.password === 'string' ? req.body.password : '';
    const row = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    const ok = await verifyPassword(password, row ? row.password_hash : DUMMY_HASH);
    if (!row || !ok) throw new HttpError(401, 'Incorrect email or password.');
    createSession(res, row.id);
    res.json({ user: publicUser(row) });
  }));

  api.post('/logout', (req, res) => {
    destroySession(req, res);
    res.json({ ok: true });
  });

  api.get('/me', (req, res) => res.json({ user: req.user ? publicUser(req.user) : null }));

  // ---------- customer appointments ----------
  api.post('/appointments', requireAuth, wrap(async (req, res) => {
    const { services } = getSettings();
    const date = req.body.date;
    const time = req.body.time;
    if (!isValidDate(date) || !isTime(time)) throw new HttpError(400, 'Please choose a date and time.');
    const service = str(req.body.service, { field: 'Service', max: 100 });
    if (!services.includes(service)) throw new HttpError(400, 'Please choose a service from the list.');
    const vehicle = str(req.body.vehicle, { field: 'Vehicle', max: 120, required: false });
    const notes = str(req.body.notes, { field: 'Notes', max: 1000, required: false });
    const duration = getSettings().schedule.slotMinutes;

    const appt = tx(() => {
      const today = shopNow().date;
      const active = db
        .prepare("SELECT COUNT(*) AS n FROM appointments WHERE user_id = ? AND status = 'booked' AND date >= ?")
        .get(req.user.id, today).n;
      if (active >= MAX_ACTIVE_PER_CUSTOMER) {
        throw new HttpError(400, `You can have up to ${MAX_ACTIVE_PER_CUSTOMER} upcoming appointments. Please cancel one or call the shop.`);
      }
      if (!isSlotOpen(date, time)) throw new HttpError(409, 'Sorry, that time is no longer available. Please pick another.');
      if (db.prepare("SELECT 1 FROM appointments WHERE user_id = ? AND date = ? AND time = ? AND status = 'booked'").get(req.user.id, date, time)) {
        throw new HttpError(409, 'You already have an appointment at that time.');
      }
      const { lastInsertRowid } = db
        .prepare('INSERT INTO appointments(user_id, date, time, duration, service, vehicle, notes) VALUES(?,?,?,?,?,?,?)')
        .run(req.user.id, date, time, duration, service, vehicle, notes);
      return { id: Number(lastInsertRowid), date, time, duration, service, vehicle, notes, status: 'booked' };
    });

    // Email is best-effort: the booking stands even if mail delivery fails.
    sendBookingEmails(appt, req.user);
    res.status(201).json({ appointment: appt });
  }));

  api.get('/appointments/mine', requireAuth, (req, res) => {
    const rows = db
      .prepare(
        `SELECT id, date, time, duration, service, vehicle, notes, status FROM appointments
         WHERE user_id = ? AND date >= ? ORDER BY date, time`
      )
      .all(req.user.id, addDays(shopNow().date, -30));
    res.json({ appointments: rows });
  });

  api.post('/appointments/:id/cancel', requireAuth, wrap(async (req, res) => {
    const appt = db.prepare('SELECT * FROM appointments WHERE id = ? AND user_id = ?').get(Number(req.params.id), req.user.id);
    if (!appt) throw new HttpError(404, 'Appointment not found.');
    if (appt.status !== 'booked') throw new HttpError(400, 'That appointment is already cancelled.');
    db.prepare("UPDATE appointments SET status = 'cancelled' WHERE id = ?").run(appt.id);
    sendCancellationEmail(appt, req.user, 'Customer');
    res.json({ ok: true });
  }));

  // ---------- owner ----------
  const admin = express.Router();
  api.use('/admin', requireOwner, admin);

  admin.get('/appointments', (req, res) => {
    const today = shopNow().date;
    const from = isValidDate(req.query.from) ? req.query.from : today;
    const includeCancelled = req.query.cancelled === '1';
    const rows = db
      .prepare(
        `SELECT a.id, a.date, a.time, a.duration, a.service, a.vehicle, a.notes, a.status,
                u.name AS customer, u.email, u.phone
         FROM appointments a JOIN users u ON u.id = a.user_id
         WHERE a.date >= ? ${includeCancelled ? '' : "AND a.status = 'booked'"}
         ORDER BY a.date, a.time`
      )
      .all(from);
    res.json({ appointments: rows, today });
  });

  admin.post('/appointments/:id/cancel', wrap(async (req, res) => {
    const appt = db.prepare('SELECT * FROM appointments WHERE id = ?').get(Number(req.params.id));
    if (!appt) throw new HttpError(404, 'Appointment not found.');
    if (appt.status !== 'booked') throw new HttpError(400, 'That appointment is already cancelled.');
    db.prepare("UPDATE appointments SET status = 'cancelled' WHERE id = ?").run(appt.id);
    const customer = db.prepare('SELECT name, email, phone FROM users WHERE id = ?').get(appt.user_id);
    sendCancellationEmail(appt, customer, 'Shop');
    res.json({ ok: true });
  }));

  admin.get('/settings', (_req, res) => res.json(getSettings()));

  admin.put('/settings', (req, res) => {
    const body = req.body || {};
    if (body.shop) {
      saveSetting('shop', {
        name: str(body.shop.name, { field: 'Shop name', max: 80 }),
        phone: str(body.shop.phone, { field: 'Phone', max: 30, required: false }),
        address: str(body.shop.address, { field: 'Address', max: 200, required: false }),
        tagline: str(body.shop.tagline, { field: 'Tagline', max: 120, required: false }),
      });
    }
    if (body.services) {
      if (!Array.isArray(body.services)) throw new HttpError(400, 'Services must be a list.');
      const services = [...new Set(body.services.map((s) => String(s).trim()).filter(Boolean))];
      if (!services.length || services.length > 30 || services.some((s) => s.length > 100)) {
        throw new HttpError(400, 'Provide between 1 and 30 services, each under 100 characters.');
      }
      saveSetting('services', services);
    }
    if (body.schedule) {
      const s = body.schedule;
      const int = (v, min, max, label) => {
        const n = Number(v);
        if (!Number.isInteger(n) || n < min || n > max) throw new HttpError(400, `${label} must be between ${min} and ${max}.`);
        return n;
      };
      const weekly = {};
      for (let d = 0; d < 7; d++) {
        const w = s.weekly?.[d];
        if (!w) { weekly[d] = null; continue; }
        if (!isTime(w.start) || !isTime(w.end) || toMinutes(w.end) <= toMinutes(w.start)) {
          throw new HttpError(400, 'Each open day needs a start time earlier than its end time.');
        }
        weekly[d] = { start: w.start, end: w.end };
      }
      saveSetting('schedule', {
        slotMinutes: int(s.slotMinutes, 15, 480, 'Appointment length'),
        bays: int(s.bays, 1, 20, 'Appointments per time slot'),
        noticeHours: int(s.noticeHours, 0, 720, 'Minimum notice'),
        daysAhead: int(s.daysAhead, 1, 365, 'Booking window'),
        weekly,
      });
    }
    res.json(getSettings());
  });

  admin.get('/blocked', (_req, res) => {
    res.json({ blocked: db.prepare('SELECT date, reason FROM blocked_dates WHERE date >= ? ORDER BY date').all(shopNow().date) });
  });

  admin.post('/blocked', (req, res) => {
    if (!isValidDate(req.body.date)) throw new HttpError(400, 'Please choose a valid date.');
    const reason = str(req.body.reason, { field: 'Reason', max: 120, required: false });
    db.prepare('INSERT INTO blocked_dates(date, reason) VALUES(?,?) ON CONFLICT(date) DO UPDATE SET reason = excluded.reason').run(req.body.date, reason);
    res.status(201).json({ ok: true });
  });

  admin.delete('/blocked/:date', (req, res) => {
    db.prepare('DELETE FROM blocked_dates WHERE date = ?').run(req.params.date);
    res.json({ ok: true });
  });

  // ---------- errors ----------
  api.use((_req, _res, next) => next(new HttpError(404, 'Not found.')));
  app.use((err, _req, res, _next) => {
    if (err.type === 'entity.parse.failed') err = new HttpError(400, 'Invalid request.');
    if (err.status && err.status < 500) return res.status(err.status).json({ error: err.message });
    console.error(err);
    res.status(500).json({ error: 'Something went wrong. Please try again.' });
  });

  return app;
}
