import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'smauto-'));
process.env.DATA_DIR = dataDir;
process.env.OWNER_EMAIL = 'owner@test.local';
process.env.OWNER_PASSWORD = 'owner-password-1';
process.env.NOTIFY_EMAIL = 'notify@test.local';

const { createApp } = await import('../src/app.js');

let server;
let base;

// Tiny cookie-keeping client
function client() {
  let cookie = '';
  return async (method, url, body) => {
    const res = await fetch(base + url, {
      method,
      headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.getSetCookie?.() ?? [];
    for (const c of set) cookie = c.split(';')[0].endsWith('=') ? '' : c.split(';')[0];
    return { status: res.status, data: await res.json().catch(() => ({})) };
  };
}

before(async () => {
  const app = await createApp();
  await new Promise((r) => (server = app.listen(0, r)));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('owner login works and wrong password fails', async () => {
  const c = client();
  assert.equal((await c('POST', '/api/login', { email: 'owner@test.local', password: 'nope' })).status, 401);
  const ok = await c('POST', '/api/login', { email: 'owner@test.local', password: 'owner-password-1' });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.user.role, 'owner');
});

test('customers cannot reach owner endpoints; anonymous cannot book', async () => {
  const c = client();
  assert.equal((await c('POST', '/api/appointments', {})).status, 401);
  await c('POST', '/api/register', { name: 'Pat', email: 'pat@test.local', password: 'password123' });
  assert.equal((await c('GET', '/api/admin/appointments')).status, 403);
});

test('full booking flow, double-booking protection, cancel frees the slot', async () => {
  const owner = client();
  await owner('POST', '/api/login', { email: 'owner@test.local', password: 'owner-password-1' });
  // open every day so the test never depends on the weekday it runs
  const weekly = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, { start: '08:00', end: '12:00' }]));
  const saved = await owner('PUT', '/api/admin/settings', {
    schedule: { slotMinutes: 60, bays: 1, noticeHours: 0, daysAhead: 30, weekly },
  });
  assert.equal(saved.status, 200);

  const a = client();
  await a('POST', '/api/register', { name: 'Ann', email: 'ann@test.local', phone: '555-1111', password: 'password123' });
  const b = client();
  await b('POST', '/api/register', { name: 'Bob', email: 'bob@test.local', password: 'password123' });

  const avail = await a('GET', '/api/availability');
  const date = Object.keys(avail.data.days).sort().find((d) => d > avail.data.today);
  assert.ok(date, 'expected an open future day');
  const time = avail.data.days[date][0];

  const booking = { date, time, service: 'Oil change', vehicle: '2015 Civic', notes: 'Rattle' };
  const first = await a('POST', '/api/appointments', booking);
  assert.equal(first.status, 201);

  const second = await b('POST', '/api/appointments', booking);
  assert.equal(second.status, 409, 'same slot cannot be booked twice');

  const after = await b('GET', '/api/availability');
  assert.ok(!after.data.days[date].includes(time), 'booked slot is hidden');

  const list = await owner('GET', '/api/admin/appointments');
  assert.ok(list.data.appointments.some((x) => x.customer === 'Ann' && x.time === time));

  // Bob cannot cancel Ann's appointment
  assert.equal((await b('POST', `/api/appointments/${first.data.appointment.id}/cancel`)).status, 404);
  assert.equal((await a('POST', `/api/appointments/${first.data.appointment.id}/cancel`)).status, 200);
  const reopened = await b('GET', '/api/availability');
  assert.ok(reopened.data.days[date].includes(time), 'cancelled slot is open again');
});

test('blocked dates and bad input are rejected', async () => {
  const owner = client();
  await owner('POST', '/api/login', { email: 'owner@test.local', password: 'owner-password-1' });
  const c = client();
  await c('POST', '/api/register', { name: 'Cy', email: 'cy@test.local', password: 'password123' });
  const avail = await c('GET', '/api/availability');
  const date = Object.keys(avail.data.days).sort()[1];
  await owner('POST', '/api/admin/blocked', { date, reason: 'Holiday' });
  const after = await c('GET', '/api/availability');
  assert.ok(!after.data.days[date], 'blocked day has no slots');
  const bad = await c('POST', '/api/appointments', { date, time: '09:00', service: 'Oil change' });
  assert.equal(bad.status, 409);
  assert.equal((await c('POST', '/api/appointments', { date: 'x', time: 'y', service: 'Oil change' })).status, 400);
  assert.equal((await c('POST', '/api/appointments', { date, time: '09:00', service: 'Free car' })).status, 400);
});
