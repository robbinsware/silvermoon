import { $, DAY_NAMES, fmtTime, h, initPage } from './common.js';

const { config } = await initPage();

$('#hero-title').textContent = config.shop.name;
if (config.shop.tagline) $('#hero-tagline').textContent = config.shop.tagline;

$('#services').replaceChildren(...config.services.map((s) => h('li', {}, s)));

const order = [1, 2, 3, 4, 5, 6, 0];
$('#hours').replaceChildren(
  ...order.map((d) => {
    const w = config.weekly[d];
    return h('tr', {}, h('td', {}, DAY_NAMES[d]), h('td', {}, w ? `${fmtTime(w.start)} - ${fmtTime(w.end)}` : 'Closed'));
  })
);

const contact = [config.shop.address, config.shop.phone].filter(Boolean);
if (contact.length) {
  $('#contact').classList.remove('muted');
  $('#contact').replaceChildren(...contact.flatMap((line, i) => (i ? [h('br'), line] : [line])));
}
