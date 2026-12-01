// Shared helpers. Dynamic content is inserted with textContent / DOM nodes, never innerHTML.
import { db, fb } from './fb.js';
import { DEFAULT_SCHEDULE, DEFAULT_SHOP } from './schedule.js';

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v == null) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'text') el.textContent = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    el.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return el;
}

export const $ = (sel, root = document) => root.querySelector(sel);

export function fmtTime(hhmm) {
  const [hh, mm] = hhmm.split(':').map(Number);
  return `${((hh + 11) % 12) + 1}:${String(mm).padStart(2, '0')} ${hh < 12 ? 'AM' : 'PM'}`;
}

export function fmtDate(date, opts = { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { ...opts, timeZone: 'UTC' });
}

export function showMessage(el, text, kind = 'error') {
  el.className = `alert ${kind}`;
  el.textContent = text;
  el.classList.remove('hidden');
  el.scrollIntoView({ block: 'nearest' });
}

export function clearMessage(el) {
  el.classList.add('hidden');
  el.textContent = '';
}

export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Shop info and schedule from Firestore. `schedule` is null until the owner has saved hours once. */
export async function loadSettings() {
  const [shopSnap, schedSnap] = await Promise.all([
    fb.getDoc(fb.doc(db, 'settings', 'shop')),
    fb.getDoc(fb.doc(db, 'settings', 'schedule')),
  ]);
  return {
    shop: shopSnap.exists() ? { ...DEFAULT_SHOP, ...shopSnap.data() } : null,
    schedule: schedSnap.exists() ? { ...DEFAULT_SCHEDULE, ...schedSnap.data() } : null,
  };
}

/** Fills the shared header/footer. Returns { shop, schedule } (shop falls back to defaults for display). */
export async function initPage() {
  let settings = { shop: null, schedule: null };
  try { settings = await loadSettings(); } catch (err) { console.error(err); }
  const shop = settings.shop || DEFAULT_SHOP;

  document.title = document.title.replace('Silver Moon Auto', shop.name);
  const brand = $('#brand-name');
  if (brand) brand.textContent = shop.name;

  const nav = $('#nav');
  if (nav) {
    nav.replaceChildren(
      h('a', { href: '/' }, 'Home'),
      h('a', { href: '/book', class: location.pathname === '/book' ? 'btn small' : null }, 'Book an appointment')
    );
  }

  const footer = $('#footer-text');
  if (footer) {
    const bits = [`© ${new Date().getFullYear()} ${shop.name}`, shop.address, shop.phone].filter(Boolean);
    footer.replaceChildren(bits.join(' · '), ' · ', h('a', { href: '/admin' }, 'Owner login'));
  }
  return { shop, schedule: settings.schedule, configured: !!settings.schedule && !!settings.shop };
}
