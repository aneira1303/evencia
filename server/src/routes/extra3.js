import { Router } from 'express';
import { randomBytes, createHash } from 'crypto';
import { z } from 'zod';
import { Op, Sequelize } from 'sequelize';
import { User, Appointment, Event, Service, Task, Guest, Expense, Vendor, EventSession, GiftCard, Resource, ServiceQuestion, ApiKey, AppointmentNote, AuditLog,
  Notification, Organization, Availability, TimeOff, Holiday } from '../db.js';
import { requireAuth, requireRole, verifyToken } from '../auth.js';
import { crud } from '../lib/crud.js';
import { audit } from '../lib/audit.js';
import { notify, sendMail, mergePrefs, smsAvailable } from '../lib/notify.js';
import { TEMPLATES, VARIABLES } from '../lib/templates.js';
import { addClient } from '../lib/realtime.js';
import { dayStart, localDate, MIN } from '../lib/schedule.js';
import { newSecret } from '../lib/totp.js';

const r = Router(), M = ['owner', 'admin'], TEAM = ['owner', 'admin', 'staff'], manage = requireRole(...M), team = requireRole(...TEAM);
const sha = (s) => createHash('sha256').update(s).digest('hex');
const CLIENT = () => process.env.CLIENT_ORIGIN || 'http://localhost:5173';
const byEvent = (req) => (req.query.eventId ? { EventId: req.query.eventId } : {});
const eventCheck = async (req, d) => ((await Event.findOne({ where: { id: d.EventId, OrganizationId: req.user.orgId } })) ? null : 'Event not found.');

// =================== Notifications ===================
// Live stream (EventSource cannot send headers, so the token travels in the query string)
r.get('/notifications/stream', async (req, res) => {
  let p; try { p = verifyToken(String(req.query.token || '')); } catch { return res.status(401).end(); }
  const su = await User.findByPk(p.uid, { attributes: ['tokenVersion'] }); if (!su || (su.tokenVersion || 0) !== (p.tv || 0)) return res.status(401).end();
  const uid = p.uid;
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.flushHeaders(); res.write('retry: 5000\n\n'); addClient(uid, res);
  const hb = setInterval(() => res.write(': ping\n\n'), 25000); res.on('close', () => clearInterval(hb));
});
const mine = (req) => ({ OrganizationId: req.user.orgId, UserId: req.user.id });
r.post('/notifications/:id/read', requireAuth, async (req, res) => { await Notification.update({ read: true }, { where: { ...mine(req), id: req.params.id } }); res.json({ ok: true }); });
r.delete('/notifications/:id', requireAuth, async (req, res) => res.status((await Notification.destroy({ where: { ...mine(req), id: req.params.id } })) ? 204 : 404).end());
r.delete('/notifications', requireAuth, async (req, res) => { await Notification.destroy({ where: { ...mine(req), read: true } }); res.status(204).end(); });
r.post('/notifications/test', requireAuth, async (req, res) => { await notify(req.user.orgId, req.user.id, 'Test notification', 'If you can read this, notifications are working.', { type: 'system', link: '/notifications' }); res.json({ ok: true }); });

r.get('/notification-prefs', requireAuth, async (req, res) => {
  const u = await User.findByPk(req.user.id);
  res.json({ prefs: mergePrefs(u), quietStart: u.quietStart, quietEnd: u.quietEnd, phone: u.phone, notifyEmail: u.notifyEmail, smsAvailable: smsAvailable() });
});
r.put('/notification-prefs', requireAuth, async (req, res) => {
  const ch = z.object({ app: z.boolean(), email: z.boolean(), sms: z.boolean() });
  const b = z.object({ prefs: z.record(ch).optional(), quietStart: z.number().int().min(0).max(1439).nullable().optional(), quietEnd: z.number().int().min(0).max(1439).nullable().optional(),
    phone: z.string().max(40).optional(), notifyEmail: z.boolean().optional() }).parse(req.body);
  await (await User.findByPk(req.user.id)).update(b); res.json({ ok: true });
});
r.get('/notification-templates', requireAuth, manage, async (req, res) => res.json({ defaults: TEMPLATES, custom: (await Organization.findByPk(req.user.orgId)).templates || {}, variables: VARIABLES }));
r.put('/notification-templates', requireAuth, manage, async (req, res) => {
  const b = z.object({ key: z.enum(Object.keys(TEMPLATES)), title: z.string().min(1).max(150), body: z.string().min(1).max(1000) }).parse(req.body);
  const o = await Organization.findByPk(req.user.orgId); await o.update({ templates: { ...(o.templates || {}), [b.key]: { title: b.title, body: b.body } } });
  audit(req, 'update', 'Template', b.key); res.json({ ok: true });
});
r.delete('/notification-templates/:key', requireAuth, manage, async (req, res) => {
  const o = await Organization.findByPk(req.user.orgId), t = { ...(o.templates || {}) }; delete t[req.params.key]; await o.update({ templates: t }); res.status(204).end();
});

// =================== Calendar subscription feed ===================
r.get('/calendar-link', requireAuth, async (req, res) => {
  const u = await User.findByPk(req.user.id); if (!u.calendarToken) await u.update({ calendarToken: randomBytes(18).toString('hex') });
  res.json({ url: `${process.env.API_ORIGIN || `${req.protocol}://${req.get('host')}`}/api/calendar/${u.calendarToken}.ics` });
});
r.post('/calendar-link/rotate', requireAuth, async (req, res) => { await (await User.findByPk(req.user.id)).update({ calendarToken: randomBytes(18).toString('hex') }); res.json({ ok: true }); });
r.get('/calendar/:file', async (req, res) => {
  const u = await User.findOne({ where: { calendarToken: req.params.file.replace(/\.ics$/, '') } });
  if (!u) return res.status(404).end();
  const rows = await Appointment.findAll({ where: { OrganizationId: u.OrganizationId, [u.role === 'customer' ? 'customerId' : 'staffId']: u.id, status: { [Op.ne]: 'cancelled' }, startsAt: { [Op.gte]: new Date(Date.now() - 30 * 864e5) } },
    include: [Service, { model: User, as: 'staff', attributes: ['name'] }, { model: User, as: 'customer', attributes: ['name'] }], limit: 1000 });
  const f = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, ''), esc = (s) => String(s).replace(/[,;\\]/g, '\\$&').replace(/\n/g, '\\n');
  res.type('text/calendar').send(['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Evencia//EN', 'X-WR-CALNAME:Evencia bookings',
    ...rows.flatMap((a) => ['BEGIN:VEVENT', `UID:${a.id}@evencia`, `DTSTAMP:${f(new Date())}`, `DTSTART:${f(a.startsAt)}`, `DTEND:${f(a.endsAt)}`,
      `SUMMARY:${esc(`${a.Service.name} (${u.role === 'customer' ? a.staff.name : a.customer.name})`)}`, `STATUS:${a.status === 'pending' ? 'TENTATIVE' : 'CONFIRMED'}`, 'END:VEVENT']), 'END:VCALENDAR'].join('\r\n'));
});

// =================== Catalog: rooms, intake questions, gift cards, vendors, run of show ===================
crud(r, '/resources', Resource, z.object({ name: z.string().min(2).max(80), kind: z.string().max(30).optional(), capacity: z.coerce.number().int().min(1).optional(), active: z.boolean().optional() }), { order: [['name', 'ASC']] });
crud(r, '/questions', ServiceQuestion, z.object({ ServiceId: z.string(), label: z.string().min(2).max(200), kind: z.enum(['text', 'yesno', 'choice']).default('text'), options: z.string().max(500).optional(), required: z.boolean().optional() }),
  { order: [['createdAt', 'ASC']], check: async (req, d) => ((await Service.findOne({ where: { id: d.ServiceId, OrganizationId: req.user.orgId } })) ? null : 'Service not found.') });
crud(r, '/giftcards', GiftCard, z.object({ code: z.string().min(3).max(30).transform((s) => s.toUpperCase()).optional(), initialValue: z.coerce.number().min(1), balance: z.coerce.number().min(0).optional(),
  expiresAt: z.coerce.date().nullable().optional(), active: z.boolean().optional(), note: z.string().max(200).optional() }), { read: M, write: M });
r.post('/giftcards/validate', requireAuth, async (req, res) => {
  const { code } = z.object({ code: z.string() }).parse(req.body);
  const g = await GiftCard.findOne({ where: { OrganizationId: req.user.orgId, code: code.toUpperCase(), active: true } });
  res.json(g && (!g.expiresAt || g.expiresAt > new Date()) && Number(g.balance) > 0 ? { valid: true, balance: Number(g.balance) } : { valid: false });
});
crud(r, '/vendors', Vendor, z.object({ name: z.string().min(2).max(120), category: z.string().max(60).optional(), phone: z.string().max(40).optional(), email: z.string().max(200).optional(), notes: z.string().max(2000).optional() }),
  { read: M, write: M, order: [['name', 'ASC']] });
crud(r, '/sessions', EventSession, z.object({ EventId: z.string(), title: z.string().min(1).max(150), startsAt: z.coerce.date(), endsAt: z.coerce.date().nullable().optional(), location: z.string().max(120).optional(), notes: z.string().max(1000).optional() }),
  { read: TEAM, write: TEAM, order: [['startsAt', 'ASC']], where: byEvent, check: eventCheck });

// =================== Events: invitations and cloning ===================
r.post('/events/:id/invite-guests', requireAuth, team, async (req, res) => {
  const ev = await Event.findOne({ where: { id: req.params.id, OrganizationId: req.user.orgId } }); if (!ev) return res.status(404).json({ error: 'Not found.' });
  const guests = await Guest.findAll({ where: { EventId: ev.id, OrganizationId: req.user.orgId, status: 'invited' } }); let sent = 0;
  for (const g of guests) {
    if (!g.email) continue; if (!g.rsvpToken) await g.update({ rsvpToken: randomBytes(12).toString('hex') });
    await sendMail(g.email, `You are invited: ${ev.name}`, `Hi ${g.name},\n\nYou are invited to ${ev.name}${ev.venue ? ` at ${ev.venue}` : ''}.\nPlease let us know if you can come:\n${CLIENT()}/rsvp/${g.rsvpToken}`); sent++;
  }
  audit(req, 'invite-guests', 'Event', ev.id, { sent }); res.json({ sent });
});
r.post('/events/:id/clone', requireAuth, manage, async (req, res) => {
  const b = z.object({ startsAt: z.coerce.date().optional() }).parse(req.body), OrganizationId = req.user.orgId;
  const src = await Event.findOne({ where: { id: req.params.id, OrganizationId } }); if (!src) return res.status(404).json({ error: 'Not found.' });
  const shift = b.startsAt && src.startsAt ? b.startsAt - src.startsAt : null;
  const copy = await Event.create({ name: `${src.name} (copy)`, venue: src.venue, description: src.description, budget: src.budget, capacity: src.capacity, status: 'planning',
    startsAt: b.startsAt || null, endsAt: shift != null && src.endsAt ? new Date(+src.endsAt + shift) : null, OrganizationId });
  await Task.bulkCreate((await Task.findAll({ where: { EventId: src.id, OrganizationId } })).map((t) => ({ title: t.title, EventId: copy.id, OrganizationId })));
  if (shift != null) await EventSession.bulkCreate((await EventSession.findAll({ where: { EventId: src.id, OrganizationId } })).map((s) => ({ title: s.title, location: s.location, notes: s.notes,
    startsAt: new Date(+s.startsAt + shift), endsAt: s.endsAt ? new Date(+s.endsAt + shift) : null, EventId: copy.id, OrganizationId })));
  audit(req, 'clone', 'Event', copy.id); res.status(201).json(copy);
});

// =================== Team, reports ===================
r.put('/team/:id/commission', requireAuth, manage, async (req, res) => {
  const { commissionPct } = z.object({ commissionPct: z.coerce.number().min(0).max(100) }).parse(req.body);
  const u = await User.findOne({ where: { id: req.params.id, OrganizationId: req.user.orgId, role: TEAM } }); if (!u) return res.status(404).json({ error: 'Not found.' });
  await u.update({ commissionPct }); audit(req, 'commission', 'User', u.id, { commissionPct }); res.json({ ok: true });
});
r.get('/reports/staff', requireAuth, manage, async (req, res) => {
  const OrganizationId = req.user.orgId, from = new Date(req.query.from || Date.now() - 30 * 864e5), to = new Date(req.query.to || Date.now());
  const org = await Organization.findByPk(OrganizationId), off = org.utcOffsetMin;
  const [staff, appts, offs, hols] = await Promise.all([
    User.findAll({ where: { OrganizationId, role: TEAM }, attributes: ['id', 'name', 'commissionPct'], include: [Availability] }),
    Appointment.findAll({ where: { OrganizationId, status: { [Op.notIn]: ['cancelled', 'noshow'] }, startsAt: { [Op.gte]: from, [Op.lt]: to } }, attributes: ['staffId', 'startsAt', 'endsAt', 'amount', 'paymentStatus'] }),
    TimeOff.findAll({ where: { OrganizationId, startsAt: { [Op.lt]: to }, endsAt: { [Op.gt]: from } } }), Holiday.findAll({ where: { OrganizationId } })]);
  const closed = new Set(hols.map((h) => h.date)), days = [];
  for (let d = localDate(from, off), n = 0; n < 92 && dayStart(d, off) < to; n++, d = new Date(Date.parse(`${d}T00:00:00Z`) + 864e5).toISOString().slice(0, 10)) days.push(d);
  res.json(staff.map((s) => {
    let avail = 0;
    for (const d of days) {
      if (closed.has(d)) continue; const s0 = dayStart(d, off), wd = new Date(`${d}T00:00:00Z`).getUTCDay();
      for (const w of s.Availabilities.filter((x) => x.weekday === wd)) {
        const ws = +s0 + w.startMin * MIN, we = +s0 + w.endMin * MIN; avail += (we - ws) / MIN;
        for (const o of offs.filter((x) => x.staffId === s.id)) avail -= Math.max(0, Math.min(we, +o.endsAt) - Math.max(ws, +o.startsAt)) / MIN;
      }
    }
    const mine = appts.filter((a) => a.staffId === s.id), booked = mine.reduce((n, a) => n + (a.endsAt - a.startsAt) / MIN, 0);
    const paid = mine.filter((a) => a.paymentStatus === 'paid').reduce((n, a) => n + Number(a.amount), 0);
    return { id: s.id, name: s.name, bookings: mine.length, bookedHours: +(booked / 60).toFixed(1), availableHours: +(Math.max(avail, 0) / 60).toFixed(1),
      utilization: avail > 0 ? Math.min(100, Math.round((booked / avail) * 100)) : 0, revenuePaid: paid, commissionPct: Number(s.commissionPct), commission: +(paid * Number(s.commissionPct) / 100).toFixed(2) };
  }));
});
r.get('/reports/customers', requireAuth, manage, async (req, res) => {
  const OrganizationId = req.user.orgId;
  const rows = await Appointment.findAll({ where: { OrganizationId, status: { [Op.notIn]: ['cancelled', 'noshow'] } }, attributes: ['customerId', 'amount', 'paymentStatus'] }), by = {};
  for (const a of rows) { const c = (by[a.customerId] ||= { visits: 0, paid: 0 }); c.visits++; if (a.paymentStatus === 'paid') c.paid += Number(a.amount); }
  const ids = Object.keys(by), payers = ids.filter((i) => by[i].paid > 0), top = [...ids].sort((a, b) => by[b].paid - by[a].paid).slice(0, 5);
  const names = Object.fromEntries((await User.findAll({ where: { id: top }, attributes: ['id', 'name'] })).map((u) => [u.id, u.name]));
  res.json({ customers: ids.length, repeatRate: ids.length ? Math.round((ids.filter((i) => by[i].visits >= 2).length / ids.length) * 100) : 0,
    avgLifetimeValue: payers.length ? +(payers.reduce((n, i) => n + by[i].paid, 0) / payers.length).toFixed(2) : 0, topCustomers: top.map((i) => ({ name: names[i], visits: by[i].visits, paid: by[i].paid })) });
});

// =================== Booking collaboration, search ===================
const apptFor = async (req) => {
  const a = await Appointment.findOne({ where: { id: req.params.id, OrganizationId: req.user.orgId } });
  return a && (req.user.role !== 'staff' || a.staffId === req.user.id) ? a : null;
};
r.get('/appointments/:id/notes', requireAuth, team, async (req, res) => {
  if (!(await apptFor(req))) return res.status(404).json({ error: 'Not found.' });
  res.json(await AppointmentNote.findAll({ where: { AppointmentId: req.params.id, OrganizationId: req.user.orgId }, order: [['createdAt', 'ASC']], include: [{ model: User, as: 'author', attributes: ['name'] }] }));
});
r.post('/appointments/:id/notes', requireAuth, team, async (req, res) => {
  const { text } = z.object({ text: z.string().min(1).max(2000) }).parse(req.body);
  if (!(await apptFor(req))) return res.status(404).json({ error: 'Not found.' });
  res.status(201).json(await AppointmentNote.create({ text, AppointmentId: req.params.id, authorId: req.user.id, OrganizationId: req.user.orgId }));
});
r.get('/appointments/:id/history', requireAuth, team, async (req, res) => {
  if (!(await apptFor(req))) return res.status(404).json({ error: 'Not found.' });
  res.json(await AuditLog.findAll({ where: { OrganizationId: req.user.orgId, entity: 'Appointment', entityId: req.params.id }, order: [['createdAt', 'DESC']], include: [{ model: User, attributes: ['name'] }] }));
});
r.get('/search', requireAuth, team, async (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase(), OrganizationId = req.user.orgId; if (q.length < 2) return res.json({ customers: [], events: [], services: [] });
  const like = (col) => Sequelize.where(Sequelize.fn('lower', Sequelize.col(col)), { [Op.like]: `%${q}%` });
  const [customers, events, services] = await Promise.all([
    User.findAll({ where: { OrganizationId, role: 'customer', [Op.or]: [like('name'), like('email')] }, limit: 5, attributes: ['id', 'name', 'email'] }),
    Event.findAll({ where: { OrganizationId, [Op.or]: [like('name'), like('venue')] }, limit: 5, attributes: ['id', 'name', 'venue'] }),
    Service.findAll({ where: { OrganizationId, [Op.or]: [like('name'), like('category')] }, limit: 5, attributes: ['id', 'name', 'category'] })]);
  res.json({ customers, events, services });
});

// =================== Payments: Stripe Checkout link ===================
r.post('/appointments/:id/pay-link', requireAuth, async (req, res) => {
  const key = process.env.STRIPE_SECRET_KEY; if (!key) return res.status(501).json({ error: 'Online payments are not set up. Add STRIPE_SECRET_KEY on the server.' });
  const a = await Appointment.findOne({ where: { id: req.params.id, OrganizationId: req.user.orgId }, include: [Service] });
  const ok = a && (['owner', 'admin'].includes(req.user.role) || a.staffId === req.user.id || a.customerId === req.user.id);
  if (!ok) return res.status(404).json({ error: 'Not found.' });
  const org = await Organization.findByPk(req.user.orgId), due = Number(a.amount) - Number(a.giftApplied || 0);
  if (a.paymentStatus === 'paid' || due <= 0) return res.status(400).json({ error: 'Nothing to pay for this booking.' });
  const body = new URLSearchParams({ mode: 'payment', success_url: `${CLIENT()}/?paid=1`, cancel_url: `${CLIENT()}/`, 'line_items[0][quantity]': '1',
    'line_items[0][price_data][currency]': org.currency.toLowerCase(), 'line_items[0][price_data][unit_amount]': String(Math.round(due * 100)),
    'line_items[0][price_data][product_data][name]': a.Service.name, 'metadata[appointmentId]': a.id, 'metadata[orgId]': org.id });
  const out = await fetch('https://api.stripe.com/v1/checkout/sessions', { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/x-www-form-urlencoded' }, body }).then((x) => x.json()).catch(() => ({}));
  if (!out.url) return res.status(502).json({ error: out.error?.message || 'The payment provider did not respond.' });
  res.json({ url: out.url });
});

// =================== API keys ===================
r.get('/api-keys', requireAuth, manage, async (req, res) => res.json(await ApiKey.findAll({ where: { OrganizationId: req.user.orgId }, attributes: ['id', 'name', 'prefix', 'lastUsedAt', 'createdAt'], order: [['createdAt', 'DESC']] })));
r.post('/api-keys', requireAuth, manage, async (req, res) => {
  const { name } = z.object({ name: z.string().min(2).max(60) }).parse(req.body), raw = 'evc_' + randomBytes(24).toString('hex');
  await ApiKey.create({ name, prefix: raw.slice(0, 8), keyHash: sha(raw), OrganizationId: req.user.orgId }); audit(req, 'create', 'ApiKey', null, { name });
  res.status(201).json({ key: raw }); // shown once, only the hash is stored
});
r.delete('/api-keys/:id', requireAuth, manage, async (req, res) => res.status((await ApiKey.destroy({ where: { id: req.params.id, OrganizationId: req.user.orgId } })) ? 204 : 404).end());

export default r;
