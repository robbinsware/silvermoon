import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SCHEDULE, addDays, availability, freeBays, shopNow, slotId, templateSlots } from '../public/js/schedule.js';

const TZ = 'America/Los_Angeles';
// Monday 2026-11-30, 10:30 in Los Angeles (18:30 UTC)
const AT = new Date('2026-11-30T18:30:00Z');
const sched = (over = {}) => ({ ...structuredClone(DEFAULT_SCHEDULE), noticeHours: 0, ...over });

test('shopNow uses the shop time zone, not UTC', () => {
  const n = shopNow(TZ, new Date('2026-12-01T03:00:00Z')); // still Nov 30 evening in LA
  assert.equal(n.date, '2026-11-30');
  assert.equal(n.minutes, 19 * 60);
});

test('slots follow weekly hours and slot length', () => {
  const now = shopNow(TZ, AT);
  const slots = templateSlots('2026-12-02', sched(), new Set(), now); // Wednesday 08:00-17:00
  assert.deepEqual(slots, ['08:00', '09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00']);
  assert.deepEqual(templateSlots('2026-12-05', sched(), new Set(), now), []); // Saturday closed
  assert.deepEqual(templateSlots('2026-12-06', sched(), new Set(), now), []); // Sunday closed
});

test('past times and minimum notice are removed today', () => {
  const now = shopNow(TZ, AT); // 10:30
  assert.deepEqual(templateSlots('2026-11-30', sched(), new Set(), now).slice(0, 2), ['11:00', '12:00']);
  const withNotice = templateSlots('2026-11-30', sched({ noticeHours: 3 }), new Set(), now);
  assert.equal(withNotice[0], '14:00'); // 10:30 + 3h = 13:30 -> next slot 14:00
});

test('blocked dates have no slots', () => {
  const now = shopNow(TZ, AT);
  assert.deepEqual(templateSlots('2026-12-02', sched(), new Set(['2026-12-02']), now), []);
});

test('availability hides full slots and respects bays', () => {
  const taken = new Map([['2026-12-02 09:00', new Set([1])]]);
  const one = availability({ from: '2026-12-02', to: '2026-12-02', schedule: sched(), blocked: new Set(), taken, timezone: TZ, at: AT });
  assert.ok(!one.days['2026-12-02'].includes('09:00'));
  const two = availability({ from: '2026-12-02', to: '2026-12-02', schedule: sched({ bays: 2 }), blocked: new Set(), taken, timezone: TZ, at: AT });
  assert.ok(two.days['2026-12-02'].includes('09:00'));
  assert.deepEqual(freeBays('2026-12-02', '09:00', 2, taken), [2]);
  assert.deepEqual(freeBays('2026-12-02', '09:00', 1, taken), []);
});

test('availability is clamped to today and the booking window', () => {
  const r = availability({ from: '2026-01-01', to: '2030-01-01', schedule: sched({ daysAhead: 7 }), blocked: new Set(), taken: new Map(), timezone: TZ, at: AT });
  const dates = Object.keys(r.days);
  assert.ok(dates.every((d) => d >= '2026-11-30' && d <= addDays('2026-11-30', 7)));
  assert.equal(r.today, '2026-11-30');
});

test('slot ids match what the security rules expect', () => {
  assert.equal(slotId('2026-12-02', '09:00', 1), '2026-12-02_0900_1');
});
