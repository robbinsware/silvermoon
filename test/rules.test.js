// Security rules tests. Needs the Firestore emulator (Java + a download from Google), so run on your own machine:
//   npm run test:rules
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, serverTimestamp, setDoc, getDoc, updateDoc, deleteDoc, writeBatch } from 'firebase/firestore';

let env;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'silvermoon-rules-test',
    firestore: { rules: fs.readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 },
  });
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'settings/shop'), { name: 'Silver Moon Auto', services: ['Oil change', 'Diagnostics'] });
    await setDoc(doc(db, 'settings/schedule'), { bays: 1, slotMinutes: 60 });
    await setDoc(doc(db, 'admins/owner'), { ok: true });
    await setDoc(doc(db, 'blockedDates/2026-12-25'), { reason: 'Holiday' });
  });
});

after(() => env.cleanup());

const slot = (date, time, bay = 1) => ({ date, time, bay, createdAt: serverTimestamp() });
const booking = (date, time, bay = 1, over = {}) => ({
  date, time, bay, name: 'Ann', email: 'ann@example.com', phone: '555-1111', service: 'Oil change',
  vehicle: '2015 Civic', notes: '', status: 'booked', createdAt: serverTimestamp(), ...over,
});
const id = (date, time, bay = 1) => `${date}_${time.replace(':', '')}_${bay}`;

async function book(db, date, time, bay = 1, over = {}) {
  const b = writeBatch(db);
  b.set(doc(db, 'slots', id(date, time, bay)), slot(date, time, bay));
  b.set(doc(db, 'bookings', id(date, time, bay)), booking(date, time, bay, over));
  return b.commit();
}

test('an anonymous visitor can book an open slot', async () => {
  await assertSucceeds(book(env.unauthenticatedContext().firestore(), '2026-12-02', '09:00'));
});

test('the same slot cannot be booked twice', async () => {
  const db = env.unauthenticatedContext().firestore();
  await assertSucceeds(book(db, '2026-12-03', '09:00'));
  await assertFails(book(db, '2026-12-03', '09:00'));
});

test('a slot beyond the number of bays is refused', async () => {
  await assertFails(book(env.unauthenticatedContext().firestore(), '2026-12-04', '09:00', 2));
});

test('blocked dates cannot be booked', async () => {
  await assertFails(book(env.unauthenticatedContext().firestore(), '2026-12-25', '09:00'));
});

test('a slot without a matching booking (or the reverse) is refused', async () => {
  const db = env.unauthenticatedContext().firestore();
  await assertFails(setDoc(doc(db, 'slots', id('2026-12-08', '09:00')), slot('2026-12-08', '09:00')));
  await assertFails(setDoc(doc(db, 'bookings', id('2026-12-08', '10:00')), booking('2026-12-08', '10:00')));
});

test('bad booking data is refused', async () => {
  const db = env.unauthenticatedContext().firestore();
  await assertFails(book(db, '2026-12-09', '09:00', 1, { email: 'not-an-email' }));
  await assertFails(book(db, '2026-12-09', '10:00', 1, { service: 'Free car' }));
  await assertFails(book(db, '2026-12-09', '11:00', 1, { status: 'cancelled' }));
  await assertFails(book(db, '2026-12-09', '12:00', 1, { name: '' }));
  await assertFails(book(db, '2026-12-09', '13:00', 1, { admin: true }));
});

test('customers cannot read bookings but can read slots and settings', async () => {
  const db = env.unauthenticatedContext().firestore();
  await assertFails(getDoc(doc(db, 'bookings', id('2026-12-02', '09:00'))));
  await assertSucceeds(getDoc(doc(db, 'slots', id('2026-12-02', '09:00'))));
  await assertSucceeds(getDoc(doc(db, 'settings/shop')));
});

test('customers cannot edit or delete anything', async () => {
  const db = env.unauthenticatedContext().firestore();
  await assertFails(updateDoc(doc(db, 'bookings', id('2026-12-02', '09:00')), { status: 'cancelled' }));
  await assertFails(deleteDoc(doc(db, 'slots', id('2026-12-02', '09:00'))));
  await assertFails(setDoc(doc(db, 'settings/shop'), { name: 'Hacked' }));
  await assertFails(setDoc(doc(db, 'admins/mallory'), { ok: true }));
});

test('the owner can read, cancel and edit settings; a signed-in non-owner cannot', async () => {
  const owner = env.authenticatedContext('owner').firestore();
  await assertSucceeds(getDoc(doc(owner, 'bookings', id('2026-12-02', '09:00'))));
  const b = writeBatch(owner);
  b.update(doc(owner, 'bookings', id('2026-12-02', '09:00')), { status: 'cancelled' });
  b.delete(doc(owner, 'slots', id('2026-12-02', '09:00')));
  await assertSucceeds(b.commit());
  await assertSucceeds(setDoc(doc(owner, 'blockedDates/2026-12-31'), { reason: 'NYE' }));

  const other = env.authenticatedContext('someone').firestore();
  await assertFails(getDoc(doc(other, 'bookings', id('2026-12-03', '09:00'))));
  await assertFails(setDoc(doc(other, 'settings/shop'), { name: 'Hacked' }));
});
