import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { db } from './db.js';
import { HttpError } from './util.js';

const scrypt = promisify(crypto.scrypt);
const SESSION_DAYS = 14;
const COOKIE = 'sm_session';

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(password, salt, 64);
  return `${salt.toString('hex')}:${hash.toString('hex')}`;
}

export async function verifyPassword(password, stored) {
  const [saltHex, hashHex] = stored.split(':');
  const expected = Buffer.from(hashHex, 'hex');
  const actual = await scrypt(password, Buffer.from(saltHex, 'hex'), expected.length);
  return crypto.timingSafeEqual(actual, expected);
}

// Used so a login for an unknown email costs the same as one for a real email.
export const DUMMY_HASH = await hashPassword('not-a-real-password');

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function cookieString(value, maxAgeSeconds) {
  const parts = [`${COOKIE}=${value}`, 'HttpOnly', 'SameSite=Lax', 'Path=/', `Max-Age=${maxAgeSeconds}`];
  if (process.env.NODE_ENV === 'production') parts.push('Secure');
  return parts.join('; ');
}

export function createSession(res, userId) {
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
  const token = crypto.randomBytes(32).toString('base64url');
  const expires = Date.now() + SESSION_DAYS * 86400_000;
  db.prepare('INSERT INTO sessions(token_hash, user_id, expires_at) VALUES(?,?,?)').run(sha(token), userId, expires);
  res.append('Set-Cookie', cookieString(token, SESSION_DAYS * 86400));
}

export function destroySession(req, res) {
  const token = parseCookies(req.headers.cookie)[COOKIE];
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha(token));
  res.append('Set-Cookie', cookieString('', 0));
}

export function loadUser(req, _res, next) {
  const token = parseCookies(req.headers.cookie)[COOKIE];
  req.user = null;
  if (token) {
    const row = db
      .prepare(
        `SELECT u.id, u.email, u.name, u.phone, u.role FROM sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ? AND s.expires_at > ?`
      )
      .get(sha(token), Date.now());
    if (row) req.user = row;
  }
  next();
}

export function requireAuth(req, _res, next) {
  if (!req.user) return next(new HttpError(401, 'Please log in.'));
  next();
}

export function requireOwner(req, _res, next) {
  if (!req.user) return next(new HttpError(401, 'Please log in.'));
  if (req.user.role !== 'owner') return next(new HttpError(403, 'Owner access only.'));
  next();
}

export async function ensureOwner() {
  const existing = db.prepare("SELECT id FROM users WHERE role = 'owner' LIMIT 1").get();
  if (existing) return;
  const email = (process.env.OWNER_EMAIL || process.env.NOTIFY_EMAIL || 'owner@example.com').toLowerCase();
  let password = process.env.OWNER_PASSWORD;
  let generated = false;
  if (!password) {
    password = crypto.randomBytes(9).toString('base64url');
    generated = true;
  }
  const hash = await hashPassword(password);
  db.prepare("INSERT INTO users(email, name, password_hash, role) VALUES(?, 'Shop Owner', ?, 'owner')").run(email, hash);
  console.log(`[setup] Owner account created: ${email}`);
  if (generated) console.log(`[setup] Temporary owner password (change it by setting OWNER_PASSWORD before first run): ${password}`);
}

// Simple in-memory limiter for login/register attempts.
const attempts = new Map();
export function rateLimit({ windowMs = 15 * 60_000, max = 20 } = {}) {
  return (req, _res, next) => {
    const key = req.ip;
    const now = Date.now();
    const rec = attempts.get(key);
    if (!rec || rec.reset < now) {
      attempts.set(key, { count: 1, reset: now + windowMs });
      return next();
    }
    rec.count += 1;
    if (rec.count > max) return next(new HttpError(429, 'Too many attempts. Please try again later.'));
    next();
  };
}
