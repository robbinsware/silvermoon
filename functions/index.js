import { onDocumentCreated, onDocumentUpdated } from 'firebase-functions/v2/firestore';
import { defineSecret, defineString } from 'firebase-functions/params';
import nodemailer from 'nodemailer';

// Set once with:  firebase functions:secrets:set SMTP_USER   and   SMTP_PASS
// (Gmail address + a Gmail App Password). NOTIFY_EMAIL is a normal setting, see functions/.env.
const SMTP_USER = defineSecret('SMTP_USER');
const SMTP_PASS = defineSecret('SMTP_PASS');
const NOTIFY_EMAIL = defineString('NOTIFY_EMAIL', { default: 'jrobb24@gmail.com' });

const options = { document: 'bookings/{id}', secrets: [SMTP_USER, SMTP_PASS], maxInstances: 5 };

const esc = (s = '') =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const prettyDate = (date) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', {
    weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC',
  });

const prettyTime = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};

function render(heading, b) {
  const rows = [
    ['When', `${prettyDate(b.date)} at ${prettyTime(b.time)}`],
    ['Service', b.service],
    ['Vehicle', b.vehicle || '(not given)'],
    ['Notes', b.notes || '(none)'],
    ['Customer', b.name],
    ['Email', b.email],
    ['Phone', b.phone],
  ];
  const text = `${heading}\n\n${rows.map(([k, v]) => `${k}: ${v}`).join('\n')}\n`;
  const html =
    `<div style="font-family:Arial,sans-serif;max-width:520px"><h2 style="margin:0 0 12px">${esc(heading)}</h2>` +
    `<table cellpadding="6" style="border-collapse:collapse">${rows
      .map(([k, v]) => `<tr><td style="color:#555;vertical-align:top"><b>${esc(k)}</b></td><td>${esc(v)}</td></tr>`)
      .join('')}</table></div>`;
  return { text, html };
}

async function send(subject, heading, booking) {
  const transport = nodemailer.createTransport({
    service: 'gmail',
    auth: { user: SMTP_USER.value(), pass: SMTP_PASS.value() },
  });
  await transport.sendMail({
    from: `Silver Moon Auto <${SMTP_USER.value()}>`,
    to: NOTIFY_EMAIL.value(),
    replyTo: booking.email,
    subject,
    ...render(heading, booking),
  });
}

export const onBookingCreated = onDocumentCreated(options, async (event) => {
  const b = event.data?.data();
  if (!b) return;
  await send(`New appointment: ${prettyDate(b.date)} ${prettyTime(b.time)} - ${b.name}`, 'New appointment booked', b);
});

export const onBookingCancelled = onDocumentUpdated(options, async (event) => {
  const before = event.data?.before.data();
  const after = event.data?.after.data();
  if (!before || !after || before.status === 'cancelled' || after.status !== 'cancelled') return;
  await send(`Appointment cancelled: ${prettyDate(after.date)} ${prettyTime(after.time)} - ${after.name}`, 'Appointment cancelled', after);
});
