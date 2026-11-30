import nodemailer from 'nodemailer';
import { escapeHtml } from './util.js';

let transport;

function getTransport() {
  if (transport) return transport;
  if (process.env.SMTP_HOST) {
    transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: process.env.SMTP_SECURE === 'true',
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
    });
  } else {
    // No SMTP configured: print emails to the console so development still works.
    transport = nodemailer.createTransport({ streamTransport: true, newline: 'unix', buffer: true });
  }
  return transport;
}

export const notifyAddress = () => process.env.NOTIFY_EMAIL || 'jrobb24@gmail.com';

export async function sendMail({ to, subject, text, html, replyTo }) {
  const from = process.env.MAIL_FROM || process.env.SMTP_USER || 'Silver Moon Auto <no-reply@silvermoonauto.local>';
  try {
    const info = await getTransport().sendMail({ from, to, subject, text, html, replyTo });
    if (!process.env.SMTP_HOST) {
      console.log(`[email:not-sent, SMTP not configured] To: ${to} | Subject: ${subject}\n${text}\n`);
    }
    return { ok: true, info };
  } catch (err) {
    console.error('[email] failed to send:', err.message);
    return { ok: false, error: err.message };
  }
}

const prettyDate = (date) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', {
    weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC',
  });

const prettyTime = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};

function detailRows(appt, user) {
  return [
    ['When', `${prettyDate(appt.date)} at ${prettyTime(appt.time)}`],
    ['Service', appt.service],
    ['Vehicle', appt.vehicle || '(not given)'],
    ['Notes', appt.notes || '(none)'],
    ['Customer', user.name],
    ['Email', user.email],
    ['Phone', user.phone || '(not given)'],
  ];
}

function render(heading, rows) {
  const text = `${heading}\n\n${rows.map(([k, v]) => `${k}: ${v}`).join('\n')}\n`;
  const html = `<div style="font-family:Arial,sans-serif;max-width:520px">
<h2 style="margin:0 0 12px">${escapeHtml(heading)}</h2>
<table cellpadding="6" style="border-collapse:collapse">${rows
    .map(([k, v]) => `<tr><td style="color:#555;vertical-align:top"><b>${escapeHtml(k)}</b></td><td>${escapeHtml(v)}</td></tr>`)
    .join('')}</table></div>`;
  return { text, html };
}

export function sendBookingEmails(appt, user) {
  const rows = detailRows(appt, user);
  const shopMail = render('New appointment booked', rows);
  const jobs = [
    sendMail({
      to: notifyAddress(),
      subject: `New appointment: ${prettyDate(appt.date)} ${prettyTime(appt.time)} - ${user.name}`,
      replyTo: user.email,
      ...shopMail,
    }),
  ];
  if (process.env.SEND_CUSTOMER_CONFIRMATION === 'true') {
    const custMail = render('Your appointment is confirmed', rows.slice(0, 4));
    jobs.push(sendMail({ to: user.email, subject: 'Your Silver Moon Auto appointment', ...custMail }));
  }
  return Promise.all(jobs);
}

export function sendCancellationEmail(appt, user, cancelledBy) {
  const rows = [['Cancelled by', cancelledBy], ...detailRows(appt, user)];
  return sendMail({
    to: notifyAddress(),
    subject: `Appointment cancelled: ${prettyDate(appt.date)} ${prettyTime(appt.time)} - ${user.name}`,
    ...render('Appointment cancelled', rows),
  });
}
