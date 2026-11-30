// Shared helpers. All dynamic content is inserted with textContent / DOM nodes, never innerHTML.

export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(`/api${path}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  });
  let data = {};
  try { data = await res.json(); } catch { /* empty body */ }
  if (!res.ok) {
    const err = new Error(data.error || 'Something went wrong.');
    err.status = res.status;
    throw err;
  }
  return data;
}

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

/** Fills the shared header/footer and returns { user, config }. */
export async function initPage({ requireLogin = false, requireOwner = false } = {}) {
  const [{ user }, config] = await Promise.all([api('/me'), api('/config')]);

  if ((requireLogin || requireOwner) && !user) {
    location.replace(`/login?next=${encodeURIComponent(location.pathname)}`);
    return new Promise(() => {});
  }
  if (requireOwner && user.role !== 'owner') {
    location.replace('/book');
    return new Promise(() => {});
  }

  document.title = document.title.replace('Silver Moon Auto', config.shop.name);
  const brandName = $('#brand-name');
  if (brandName) brandName.textContent = config.shop.name;

  const nav = $('#nav');
  if (nav) {
    nav.replaceChildren(
      ...[
        h('a', { href: '/' }, 'Home'),
        h('a', { href: '/book', class: location.pathname === '/book' ? 'active' : null }, 'Book'),
        user?.role === 'owner' && h('a', { href: '/admin', class: location.pathname === '/admin' ? 'active' : null }, 'Owner dashboard'),
        user
          ? h('button', {
              class: 'btn secondary small',
              onclick: async () => { await api('/logout', { method: 'POST' }); location.href = '/'; },
            }, `Log out (${user.name.split(' ')[0]})`)
          : h('a', { class: 'btn small', href: '/login' }, 'Log in'),
      ].filter(Boolean)
    );
  }

  const footer = $('#footer-text');
  if (footer) {
    const bits = [`© ${new Date().getFullYear()} ${config.shop.name}`, config.shop.address, config.shop.phone].filter(Boolean);
    footer.textContent = bits.join(' · ');
  }
  return { user, config };
}
