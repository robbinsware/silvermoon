import { $, DAY_NAMES, fmtTime, h, initPage } from './common.js';
import { DEFAULT_SCHEDULE } from './schedule.js';

const { shop, schedule } = await initPage();
const weekly = (schedule || DEFAULT_SCHEDULE).weekly;

$('#hero-title').textContent = shop.name;
if (shop.tagline) $('#hero-tagline').textContent = shop.tagline;

$('#services').replaceChildren(...shop.services.map((s) => h('li', {}, s)));

const order = [1, 2, 3, 4, 5, 6, 0];
$('#hours').replaceChildren(
  ...order.map((d) => {
    const w = weekly[d];
    return h('tr', {}, h('td', {}, DAY_NAMES[d]), h('td', {}, w ? `${fmtTime(w.start)} - ${fmtTime(w.end)}` : 'Closed'));
  })
);

const contact = [shop.address, shop.phone].filter(Boolean);
if (contact.length) {
  $('#contact').classList.remove('muted');
  $('#contact').replaceChildren(...contact.flatMap((line, i) => (i ? [h('br'), line] : [line])));
}
