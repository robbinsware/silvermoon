import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

const dir = process.env.DATA_DIR || path.join(process.cwd(), 'data');
fs.mkdirSync(dir, { recursive: true });

export const db = new DatabaseSync(path.join(dir, 'silvermoon.db'));

db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  phone TEXT,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'customer',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS blocked_dates (
  date TEXT PRIMARY KEY,
  reason TEXT
);

CREATE TABLE IF NOT EXISTS appointments (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  date TEXT NOT NULL,
  time TEXT NOT NULL,
  duration INTEGER NOT NULL,
  service TEXT NOT NULL,
  vehicle TEXT,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'booked',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_appt_slot ON appointments(date, time, status);
`);

export const DEFAULT_SETTINGS = {
  shop: {
    name: 'Silver Moon Auto',
    phone: '',
    address: '',
    tagline: 'Honest repairs. Fair prices.',
  },
  services: [
    'Oil change',
    'Brake inspection',
    'Diagnostics',
    'Tire rotation',
    'General repair / other',
  ],
  schedule: {
    slotMinutes: 60,
    bays: 1,
    noticeHours: 12,
    daysAhead: 60,
    // 0 = Sunday ... 6 = Saturday. null = closed.
    weekly: {
      0: null,
      1: { start: '08:00', end: '17:00' },
      2: { start: '08:00', end: '17:00' },
      3: { start: '08:00', end: '17:00' },
      4: { start: '08:00', end: '17:00' },
      5: { start: '08:00', end: '17:00' },
      6: null,
    },
  },
};

export function getSettings() {
  const out = structuredClone(DEFAULT_SETTINGS);
  for (const row of db.prepare('SELECT key, value FROM settings').all()) {
    if (row.key in out) out[row.key] = JSON.parse(row.value);
  }
  return out;
}

export function saveSetting(key, value) {
  db.prepare(
    'INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  ).run(key, JSON.stringify(value));
}

export function tx(fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
