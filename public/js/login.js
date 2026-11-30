import { $, api, clearMessage, initPage, showMessage } from './common.js';

const { user } = await initPage();
const next = new URLSearchParams(location.search).get('next');
// Only allow same-site relative paths as a redirect target.
const dest = next && /^\/[A-Za-z0-9_\-/]*$/.test(next) ? next : null;
const go = (u) => { location.href = dest || (u.role === 'owner' ? '/admin' : '/book'); };

if (user) go(user);

const msg = $('#msg');
const forms = { login: $('#login-form'), register: $('#register-form') };
const tabs = { login: $('#tab-login'), register: $('#tab-register') };

function show(which) {
  clearMessage(msg);
  for (const k of Object.keys(forms)) {
    forms[k].classList.toggle('hidden', k !== which);
    tabs[k].setAttribute('aria-selected', String(k === which));
  }
}
tabs.login.addEventListener('click', () => show('login'));
tabs.register.addEventListener('click', () => show('register'));
if (location.hash === '#register') show('register');

async function submit(form, path, body) {
  clearMessage(msg);
  const btn = form.querySelector('button[type="submit"]');
  btn.disabled = true;
  try {
    const { user } = await api(path, { method: 'POST', body });
    go(user);
  } catch (err) {
    showMessage(msg, err.message);
    btn.disabled = false;
  }
}

forms.login.addEventListener('submit', (e) => {
  e.preventDefault();
  submit(forms.login, '/login', { email: $('#l-email').value, password: $('#l-pass').value });
});

forms.register.addEventListener('submit', (e) => {
  e.preventDefault();
  submit(forms.register, '/register', {
    name: $('#r-name').value,
    email: $('#r-email').value,
    phone: $('#r-phone').value,
    password: $('#r-pass').value,
  });
});
