import nodemailer from 'nodemailer';
import { Notification, User, Organization } from '../db.js';
import { push } from './realtime.js';

const tx = process.env.SMTP_HOST ? nodemailer.createTransport({
  host: process.env.SMTP_HOST, port: +(process.env.SMTP_PORT || 587),
  auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
}) : null;

// Which channels each kind of notification uses by default. Users override this in their preferences.
export const DEFAULTS = {
  booking: { app: true, email: true, sms: false }, reminder: { app: true, email: true, sms: true }, followup: { app: true, email: true, sms: false },
  waitlist: { app: true, email: true, sms: false }, announcement: { app: true, email: true, sms: false }, digest: { app: true, email: true, sms: false },
  system: { app: true, email: false, sms: false }, agenda: { app: true, email: false, sms: false },
};
export const mergePrefs = (u) => Object.fromEntries(Object.entries(DEFAULTS).map(([k, v]) => [k, { ...v, ...(u.notifyPrefs?.[k] || {}) }]));
export const smsAvailable = () => !!(process.env.TWILIO_SID && process.env.TWILIO_TOKEN && process.env.TWILIO_FROM);

export async function sendMail(to, subject, text) {
  if (!tx) return console.log(`[mail] to=${to} | ${subject}\n${text}\n`);
  try { await tx.sendMail({ from: process.env.MAIL_FROM || 'Evencia <no-reply@evencia.local>', to, subject, text: `${text}\n\n— Evencia · Every event. A beautiful experience.` }); }
  catch (e) { console.error('mail failed:', e.message); }
}

// SMS through Twilio's REST API (set TWILIO_SID, TWILIO_TOKEN, TWILIO_FROM). Without them it prints to the console.
export async function sendSms(to, body) {
  if (!smsAvailable()) return console.log(`[sms] to=${to} | ${body}`);
  try {
    const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${process.env.TWILIO_SID}/Messages.json`, {
      method: 'POST', headers: { Authorization: 'Basic ' + Buffer.from(`${process.env.TWILIO_SID}:${process.env.TWILIO_TOKEN}`).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ To: to, From: process.env.TWILIO_FROM, Body: body.slice(0, 600) }) });
    if (!r.ok) console.error('sms failed:', r.status);
  } catch (e) { console.error('sms failed:', e.message); }
}

const inQuiet = (u, off) => {
  if (u.quietStart == null || u.quietEnd == null || u.quietStart === u.quietEnd) return false;
  const d = new Date(Date.now() + off * 60000), m = d.getUTCHours() * 60 + d.getUTCMinutes();
  return u.quietStart < u.quietEnd ? m >= u.quietStart && m < u.quietEnd : m >= u.quietStart || m < u.quietEnd;
};

// Delivers one notification through the user's chosen channels. In-app is pushed live; email/SMS pause during quiet hours.
export async function notify(orgId, userId, title, body, opts = {}) {
  try {
    const type = opts.type || 'booking', u = await User.findByPk(userId); if (!u) return;
    const p = mergePrefs(u)[type] || DEFAULTS.system;
    if (p.app) { const n = await Notification.create({ OrganizationId: orgId, UserId: userId, title, body, type, link: opts.link || null }); push(userId, { kind: 'notification', notification: n }); }
    const org = await Organization.findByPk(orgId);
    if (inQuiet(u, org?.utcOffsetMin || 0)) return;
    if (p.email && u.notifyEmail) await sendMail(u.email, title, body);
    if (p.sms && u.phone) await sendSms(u.phone, `${title}: ${body}`);
  } catch (e) { console.error('notify failed:', e.message); }
}
