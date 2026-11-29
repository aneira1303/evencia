import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { randomBytes } from 'crypto';
import { z } from 'zod';
import { sequelize, Organization, Service, User, ServiceAddon, ServiceQuestion, Appointment, Review, Guest, Event, Resource, Quote } from '../db.js';
import { slotsFor, nextSlots, validateSlot, resourceBusy, fmtLocal } from '../lib/schedule.js';
import { createBookings, createBookingsAny, announceBooking, notifyWaitlist, restorePackage } from '../lib/booking.js';
import { notify } from '../lib/notify.js';
import { emit } from '../lib/webhooks.js';

// Public API: booking page, embed widget, magic-link booking management, event RSVP. No account needed.
const r = Router(), date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

// ---- Manage a booking with the private link from the confirmation message
const byToken = async (req, res, next) => {
  const a = await Appointment.findOne({ where: { manageToken: req.params.token }, include: [Service, { model: User, as: 'staff', attributes: ['id', 'name'] }] });
  if (!a) return res.status(404).json({ error: 'This link is not valid.' });
  req.appt = a; req.org = await Organization.findByPk(a.OrganizationId); next();
};
const late = (req) => req.org.cancelWindowHours > 0 && req.appt.startsAt - Date.now() < req.org.cancelWindowHours * 3600000;
r.get('/manage/:token', byToken, (req, res) => {
  const a = req.appt, live = ['pending', 'confirmed'].includes(a.status) && a.startsAt > Date.now();
  res.json({ org: { name: req.org.name, currency: req.org.currency, cancelWindowHours: req.org.cancelWindowHours, brandColor: req.org.brandColor }, service: a.Service.name, staff: a.staff.name,
    startsAt: a.startsAt, endsAt: a.endsAt, status: a.status, amount: a.amount, canChange: live && !late(req) });
});
r.post('/manage/:token/cancel', byToken, async (req, res) => {
  const a = req.appt;
  if (!['pending', 'confirmed'].includes(a.status)) return res.status(400).json({ error: 'This booking is already closed.' });
  if (late(req)) return res.status(403).json({ error: `Changes need ${req.org.cancelWindowHours} hours notice. Please contact us.` });
  await a.update({ status: 'cancelled', cancelReason: 'Cancelled by customer (link)' }); await restorePackage(a);
  await notify(req.org.id, a.staffId, 'Booking cancelled', `${a.Service.name} on ${fmtLocal(a.startsAt, req.org.utcOffsetMin)} was cancelled by the customer.`, { type: 'booking', link: '/' });
  await notifyWaitlist(req.org, a.staffId, a.startsAt); emit(req.org.id, 'booking.status_changed', { id: a.id, status: 'cancelled' });
  res.json({ ok: true });
});
r.get('/manage/:token/slots', byToken, async (req, res) => {
  const { date: d } = z.object({ date }).parse(req.query);
  res.json(await slotsFor(req.org, req.appt.Service, req.appt.staffId, d, true, req.appt.ResourceId));
});
r.post('/manage/:token/reschedule', byToken, async (req, res) => {
  const { startsAt } = z.object({ startsAt: z.coerce.date() }).parse(req.body), a = req.appt;
  if (!['pending', 'confirmed'].includes(a.status)) return res.status(400).json({ error: 'This booking can no longer be moved.' });
  if (late(req)) return res.status(403).json({ error: `Changes need ${req.org.cancelWindowHours} hours notice.` });
  const err = await sequelize.transaction(async (t) => {
    await User.findOne({ where: { id: a.staffId }, transaction: t, lock: t.LOCK.UPDATE });
    const e = await validateSlot({ org: req.org, service: a.Service, staffId: a.staffId, start: startsAt, t, excludeId: a.id });
    if (e) return e;
    const end = new Date(startsAt.getTime() + a.Service.durationMin * 60000);
    if (a.ResourceId && await resourceBusy(req.org.id, a.ResourceId, startsAt, end, t, a.id)) return 'That room is already booked at that time.';
    await a.update({ startsAt, endsAt: end, remindersSent: [] }, { transaction: t });
  });
  if (err) return res.status(409).json({ error: err });
  await notify(req.org.id, a.staffId, 'Appointment rescheduled', `${a.Service.name} moved to ${fmtLocal(startsAt, req.org.utcOffsetMin)} by the customer.`, { type: 'booking', link: '/' });
  emit(req.org.id, 'booking.rescheduled', { id: a.id, startsAt }); res.json({ ok: true });
});

// ---- Event RSVP
const byRsvp = async (req, res, next) => {
  const g = await Guest.findOne({ where: { rsvpToken: req.params.token }, include: [Event] });
  if (!g) return res.status(404).json({ error: 'This invitation link is not valid.' });
  req.guest = g; next();
};
r.get('/rsvp/:token', byRsvp, async (req, res) => {
  const g = req.guest, org = await Organization.findByPk(g.OrganizationId);
  res.json({ org: org.name, brandColor: org.brandColor, event: { name: g.Event.name, venue: g.Event.venue, startsAt: g.Event.startsAt, description: g.Event.description }, guest: { name: g.name, status: g.status, partySize: g.partySize } });
});
r.post('/rsvp/:token', byRsvp, async (req, res) => {
  const b = z.object({ status: z.enum(['confirmed', 'declined']), partySize: z.number().int().min(1).max(50).optional() }).parse(req.body);
  if (req.guest.status === 'checked_in') return res.status(400).json({ error: 'You are already checked in.' });
  await req.guest.update({ status: b.status, ...(b.partySize ? { partySize: b.partySize } : {}) }); res.json({ ok: true });
});

// ---- Quotes: view, then accept (typed signature) or decline
const byQuote = async (req, res, next) => {
  const q = await Quote.findOne({ where: { token: req.params.token } });
  if (!q) return res.status(404).json({ error: 'This link is not valid.' });
  req.quote = q; req.org = await Organization.findByPk(q.OrganizationId); next();
};
r.get('/quote/:token', byQuote, (req, res) => {
  const q = req.quote;
  res.json({ org: { name: req.org.name, currency: req.org.currency, brandColor: req.org.brandColor }, number: q.number, title: q.title, clientName: q.clientName, items: q.items, taxPct: Number(q.taxPct),
    total: Number(q.total), notes: q.notes, status: q.status, validUntil: q.validUntil, signedName: q.signedName, signedAt: q.signedAt, expired: !!q.validUntil && q.validUntil < new Date() && q.status === 'sent' });
});
r.post('/quote/:token/respond', byQuote, async (req, res) => {
  const b = z.object({ decision: z.enum(['accepted', 'declined']), signedName: z.string().min(2).max(120).optional() }).parse(req.body), q = req.quote;
  if (q.status !== 'sent') return res.status(400).json({ error: 'This quote can no longer be answered.' });
  if (q.validUntil && q.validUntil < new Date()) return res.status(400).json({ error: 'This quote has expired. Please ask for a new one.' });
  if (b.decision === 'accepted' && !b.signedName) return res.status(400).json({ error: 'Type your full name to accept.' });
  await q.update({ status: b.decision, signedName: b.signedName || null, signedAt: new Date(), signedIp: req.ip });
  for (const m of await User.findAll({ where: { OrganizationId: q.OrganizationId, role: ['owner', 'admin'] }, attributes: ['id'] }))
    await notify(q.OrganizationId, m.id, `Quote ${b.decision}`, `${q.clientName} ${b.decision} quote ${q.number}: ${q.title}`, { type: 'system', link: '/quotes' });
  emit(q.OrganizationId, 'quote.' + b.decision, { id: q.id, number: q.number }); res.json({ ok: true });
});

// ---- Public booking page
const org = async (req, res, next) => {
  const o = await Organization.findOne({ where: { slug: req.params.slug } });
  if (!o) return res.status(404).json({ error: 'Organization not found.' });
  req.org = o; next();
};
r.get('/:slug', org, async (req, res) => {
  const o = req.org, rv = await Review.findAll({ where: { OrganizationId: o.id, hidden: false }, order: [['createdAt', 'DESC']], limit: 50, include: [{ model: User, as: 'customer', attributes: ['name'] }] });
  res.json({ name: o.name, slug: o.slug, currency: o.currency, brandColor: o.brandColor, logoUrl: o.logoUrl, welcomeText: o.welcomeText,
    rating: rv.length ? { avg: +(rv.reduce((n, x) => n + x.rating, 0) / rv.length).toFixed(1), count: rv.length } : null,
    reviews: rv.filter((x) => x.comment).slice(0, 3).map((x) => ({ rating: x.rating, comment: x.comment, reply: x.reply, name: x.customer?.name?.split(' ')[0] })) });
});
r.get('/:slug/services', org, async (req, res) => res.json(await Service.findAll({
  where: { OrganizationId: req.org.id, active: true }, attributes: ['id', 'name', 'description', 'category', 'durationMin', 'price', 'capacity', 'color', 'requiresApproval'],
  order: [['category', 'ASC'], ['name', 'ASC']], include: [{ model: User, as: 'staff', attributes: ['id'], through: { attributes: [] } },
    { model: ServiceAddon, as: 'addons', where: { active: true }, required: false }, { model: ServiceQuestion, as: 'questions', required: false }] })));
r.get('/:slug/team', org, async (req, res) => res.json(await User.findAll({ where: { OrganizationId: req.org.id, role: ['owner', 'admin', 'staff'] }, attributes: ['id', 'name'] })));
const svc = (o, id) => Service.findOne({ where: { id, OrganizationId: o.id, active: true } });
r.get('/:slug/slots', org, async (req, res) => {
  const q = z.object({ serviceId: z.string(), staffId: z.string(), date }).parse(req.query), s = await svc(req.org, q.serviceId);
  res.json(s ? await slotsFor(req.org, s, q.staffId, q.date) : []);
});
r.get('/:slug/next-available', org, async (req, res) => {
  const q = z.object({ serviceId: z.string(), staffId: z.string() }).parse(req.query), s = await svc(req.org, q.serviceId);
  res.json(s ? await nextSlots(req.org, s, q.staffId) : []);
});
r.post('/:slug/book', org, async (req, res) => {
  const b = z.object({ serviceId: z.string(), staffId: z.string(), startsAt: z.coerce.date(), name: z.string().min(2).max(100), email: z.string().email(), phone: z.string().max(40).optional(),
    notes: z.string().max(1000).optional(), couponCode: z.string().optional(), giftCode: z.string().optional(), addonIds: z.array(z.string()).max(20).default([]),
    answers: z.array(z.object({ questionId: z.string(), answer: z.string().max(500).optional() })).max(30).default([]), source: z.enum(['public', 'embed']).default('public') }).parse(req.body);
  const service = await svc(req.org, b.serviceId);
  if (!service) return res.status(404).json({ error: 'Service not found.' });
  const email = b.email.toLowerCase();
  let u = await User.findOne({ where: { OrganizationId: req.org.id, email } });
  if (u && u.role !== 'customer') return res.status(400).json({ error: 'Please sign in to book with this email.' });
  u ||= await User.create({ name: b.name, email, phone: b.phone, role: 'customer', passwordHash: await bcrypt.hash(randomBytes(16).toString('hex'), 10), OrganizationId: req.org.id });
  const args = { org: req.org, service, staffId: b.staffId, startsAt: b.startsAt, customerId: u.id, notes: b.notes, couponCode: b.couponCode, giftCode: b.giftCode, addonIds: b.addonIds, answers: b.answers, source: b.source };
  const out = b.staffId === 'any' ? await createBookingsAny(args) : await createBookings(args);
  if (out.error) return res.status(out.code).json({ error: out.error });
  await announceBooking(req.org, service, out.staff, out.appts, u.id);
  res.status(201).json({ ok: true, service: service.name, with: out.staff.name, when: fmtLocal(out.appts[0].startsAt, req.org.utcOffsetMin), amount: out.appts[0].amount, status: out.appts[0].status, manageToken: out.appts[0].manageToken });
});
export default r;
