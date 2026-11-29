import { Router } from 'express';
import { Op, Sequelize } from 'sequelize';
import { z } from 'zod';
import { sequelize, Appointment, Service, User, Event, Organization, Review, Resource } from '../db.js';
import { requireAuth, requireRole, isManager, isTeam } from '../auth.js';
import { slotsFor, nextSlots, validateSlot, resourceBusy, fmtLocal } from '../lib/schedule.js';
import { createBookings, createBookingsAny, announceBooking, notifyWaitlist, restorePackage } from '../lib/booking.js';
import { notify } from '../lib/notify.js';
import { render } from '../lib/templates.js';
import { audit } from '../lib/audit.js';
import { emit } from '../lib/webhooks.js';

const r = Router();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const include = [
  { model: Service, attributes: ['name', 'durationMin', 'price', 'capacity', 'color'] }, { model: Event, attributes: ['name'] }, { model: Resource, attributes: ['name'] },
  { model: User, as: 'staff', attributes: ['id', 'name'] }, { model: User, as: 'customer', attributes: ['id', 'name', 'email'] }];

const canSee = (u, a) => isManager(u.role) || (u.role === 'staff' && a.staffId === u.id) || (u.role === 'customer' && a.customerId === u.id);
const owned = async (req) => { const a = await Appointment.findOne({ where: { id: req.params.id, OrganizationId: req.user.orgId }, include }); return a && canSee(req.user, a) ? a : null; };
const tooLate = (org, a, u) => u.role === 'customer' && org.cancelWindowHours > 0 && a.startsAt.getTime() - Date.now() < org.cancelWindowHours * 3600000;

async function buildWhere(req) {
  const q = req.query, u = req.user, where = { OrganizationId: u.orgId };
  if (u.role === 'customer') where.customerId = u.id; else if (u.role === 'staff') where.staffId = u.id; else if (q.staffId) where.staffId = q.staffId;
  if (q.status) where.status = q.status; if (q.serviceId) where.ServiceId = q.serviceId; if (q.eventId) where.EventId = q.eventId;
  const range = {}; if (q.from) range[Op.gte] = new Date(q.from); if (q.to) range[Op.lt] = new Date(q.to);
  if (Reflect.ownKeys(range).length) where.startsAt = range;
  if (q.q && u.role !== 'customer') {
    const p = `%${String(q.q).toLowerCase()}%`;
    const ids = await User.findAll({ where: { OrganizationId: u.orgId, [Op.or]: [
      Sequelize.where(Sequelize.fn('lower', Sequelize.col('name')), { [Op.like]: p }), Sequelize.where(Sequelize.fn('lower', Sequelize.col('email')), { [Op.like]: p })] }, attributes: ['id'] });
    where.customerId = ids.map((x) => x.id);
  }
  return where;
}
const slotQuery = z.object({ serviceId: z.string(), staffId: z.string(), resourceId: z.string().optional() });
const loadSvc = (req, id) => Promise.all([Organization.findByPk(req.user.orgId), Service.findOne({ where: { id, OrganizationId: req.user.orgId, active: true } })]);

r.get('/slots', requireAuth, async (req, res) => {
  const q = slotQuery.extend({ date }).parse(req.query), [org, service] = await loadSvc(req, q.serviceId);
  if (!service) return res.status(404).json({ error: 'Service not found.' });
  res.json(await slotsFor(org, service, q.staffId, q.date, !isTeam(req.user.role), q.resourceId || null));
});
r.get('/next-available', requireAuth, async (req, res) => {
  const q = slotQuery.parse(req.query), [org, service] = await loadSvc(req, q.serviceId);
  if (!service) return res.status(404).json({ error: 'Service not found.' });
  res.json(await nextSlots(org, service, q.staffId, !isTeam(req.user.role), q.resourceId || null));
});

// Book once, or as a series. staffId may be "any".
r.post('/', requireAuth, async (req, res) => {
  const b = z.object({ serviceId: z.string(), staffId: z.string(), startsAt: z.coerce.date(), eventId: z.string().optional(), customerId: z.string().optional(), resourceId: z.string().optional(),
    notes: z.string().max(1000).optional(), couponCode: z.string().optional(), giftCode: z.string().optional(), packageId: z.string().optional(), addonIds: z.array(z.string()).max(20).default([]),
    answers: z.array(z.object({ questionId: z.string(), answer: z.string().max(500).optional() })).max(30).default([]),
    repeat: z.number().int().min(1).max(12).default(1), everyDays: z.union([z.literal(7), z.literal(14), z.literal(28)]).default(7) }).parse(req.body);
  const org = await Organization.findByPk(req.user.orgId), team = isTeam(req.user.role);
  const service = await Service.findOne({ where: { id: b.serviceId, OrganizationId: org.id, active: true } });
  if (!service) return res.status(404).json({ error: 'Service not found.' });
  const customerId = team && b.customerId ? b.customerId : req.user.id;
  if (customerId !== req.user.id && !(await User.findOne({ where: { id: customerId, OrganizationId: org.id, role: 'customer' } }))) return res.status(404).json({ error: 'Customer not found.' });
  const args = { org, service, staffId: b.staffId, startsAt: b.startsAt, customerId, eventId: b.eventId, notes: b.notes, couponCode: b.couponCode, giftCode: b.giftCode, packageId: b.packageId, addonIds: b.addonIds,
    answers: b.answers, resourceId: b.resourceId, repeat: b.repeat, everyDays: b.everyDays, source: team ? 'admin' : 'customer', enforcePolicy: !team };
  const out = b.staffId === 'any' ? await createBookingsAny(args) : await createBookings(args);
  if (out.error) return res.status(out.code).json({ error: out.error });
  await announceBooking(org, service, out.staff, out.appts, customerId);
  audit(req, 'book', 'Appointment', out.appts[0].id, { count: out.appts.length });
  res.status(201).json(out.appts.length > 1 ? out.appts : out.appts[0]);
});

r.get('/', requireAuth, async (req, res) => {
  const page = Math.max(1, +req.query.page || 1), pageSize = Math.min(500, +req.query.pageSize || 20);
  const { rows, count } = await Appointment.findAndCountAll({ where: await buildWhere(req), include, distinct: true, limit: pageSize, offset: (page - 1) * pageSize, order: [['startsAt', req.query.order === 'desc' ? 'DESC' : 'ASC']] });
  const reviewed = new Set((await Review.findAll({ where: { AppointmentId: rows.map((a) => a.id) }, attributes: ['AppointmentId'] })).map((x) => x.AppointmentId));
  res.json({ rows: rows.map((a) => ({ ...a.toJSON(), reviewed: reviewed.has(a.id) })), total: count, page, pageSize });
});

r.get('/export.csv', requireAuth, requireRole('owner', 'admin'), async (req, res) => {
  const rows = await Appointment.findAll({ where: await buildWhere(req), include, order: [['startsAt', 'ASC']], limit: 20000 });
  const c = (v) => { let s = String(v ?? ''); if (/^[=+\-@]/.test(s)) s = `'${s}`; return `"${s.replace(/"/g, '""')}"`; };
  const lines = [['Start (UTC)', 'Service', 'Staff', 'Customer', 'Email', 'Event', 'Room', 'Source', 'Status', 'Payment', 'Amount'].join(',')];
  for (const a of rows) lines.push([a.startsAt.toISOString(), a.Service?.name, a.staff?.name, a.customer?.name, a.customer?.email, a.Event?.name, a.Resource?.name, a.source, a.status, a.paymentStatus, a.amount].map(c).join(','));
  audit(req, 'export', 'Appointment', null, { rows: rows.length });
  res.type('text/csv').attachment('appointments.csv').send(lines.join('\r\n'));
});

// Bulk status / payment changes (team)
r.post('/bulk', requireAuth, requireRole('owner', 'admin', 'staff'), async (req, res) => {
  const { ids, action } = z.object({ ids: z.array(z.string()).min(1).max(100), action: z.enum(['confirm', 'cancel', 'complete', 'paid']) }).parse(req.body);
  const where = { id: ids, OrganizationId: req.user.orgId }; if (req.user.role === 'staff') where.staffId = req.user.id;
  const rows = await Appointment.findAll({ where }), org = await Organization.findByPk(req.user.orgId); let n = 0;
  for (const a of rows) {
    if (action === 'paid') { if (Number(a.amount) > 0 && a.paymentStatus !== 'paid') { await a.update({ paymentStatus: 'paid' }); n++; } continue; }
    const status = { confirm: 'confirmed', cancel: 'cancelled', complete: 'completed' }[action];
    if (a.status === status || ['cancelled', 'completed'].includes(a.status)) continue;
    await a.update({ status, ...(status === 'cancelled' ? { cancelReason: 'Bulk action' } : {}) }); n++; if (status === 'cancelled') await restorePackage(a);
    emit(org.id, 'booking.status_changed', { id: a.id, status }); if (status === 'cancelled') await notifyWaitlist(org, a.staffId, a.startsAt);
  }
  audit(req, 'bulk', 'Appointment', null, { action, count: n }); res.json({ updated: n });
});

r.get('/:id/ics', requireAuth, async (req, res) => {
  const a = await owned(req); if (!a) return res.status(404).json({ error: 'Not found.' });
  const f = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Evencia//EN', 'BEGIN:VEVENT', `UID:${a.id}@evencia`, `DTSTAMP:${f(new Date())}`, `DTSTART:${f(a.startsAt)}`, `DTEND:${f(a.endsAt)}`,
    `SUMMARY:${a.Service.name} with ${a.staff.name}`, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  res.type('text/calendar').attachment('appointment.ics').send(ics);
});

r.get('/:id/receipt', requireAuth, async (req, res) => {
  const a = await owned(req); if (!a) return res.status(404).json({ error: 'Not found.' });
  const org = await Organization.findByPk(req.user.orgId);
  res.json({ number: a.id.slice(0, 8).toUpperCase(), business: org.name, currency: org.currency, service: a.Service.name, when: fmtLocal(a.startsAt, org.utcOffsetMin),
    staff: a.staff.name, customer: a.customer.name, email: a.customer.email, price: Number(a.Service.price), addons: a.addons || [], discount: Number(a.discount), couponCode: a.couponCode,
    giftApplied: Number(a.giftApplied || 0), total: Number(a.amount), status: a.status, paymentStatus: a.paymentStatus });
});

r.patch('/:id/payment', requireAuth, requireRole('owner', 'admin', 'staff'), async (req, res) => {
  const { paymentStatus } = z.object({ paymentStatus: z.enum(['unpaid', 'paid', 'refunded']) }).parse(req.body);
  const a = await owned(req); if (!a) return res.status(404).json({ error: 'Not found.' });
  await a.update({ paymentStatus }); audit(req, 'payment', 'Appointment', a.id, { paymentStatus }); res.json({ ok: true });
});

r.patch('/:id/reschedule', requireAuth, async (req, res) => {
  const { startsAt } = z.object({ startsAt: z.coerce.date() }).parse(req.body);
  const a = await owned(req); if (!a) return res.status(404).json({ error: 'Not found.' });
  if (['cancelled', 'completed', 'noshow'].includes(a.status)) return res.status(400).json({ error: 'This booking can no longer be moved.' });
  const org = await Organization.findByPk(req.user.orgId);
  if (tooLate(org, a, req.user)) return res.status(403).json({ error: `Changes need ${org.cancelWindowHours} hours notice.` });
  const service = await Service.findByPk(a.ServiceId), oldStart = a.startsAt;
  const err = await sequelize.transaction(async (t) => {
    await User.findOne({ where: { id: a.staffId }, transaction: t, lock: t.LOCK.UPDATE });
    const e = await validateSlot({ org, service, staffId: a.staffId, start: startsAt, t, excludeId: a.id, enforcePolicy: !isTeam(req.user.role) });
    if (e) return e;
    const end = new Date(startsAt.getTime() + service.durationMin * 60000);
    if (a.ResourceId && await resourceBusy(org.id, a.ResourceId, startsAt, end, t, a.id)) return 'That room is already booked at that time.';
    await a.update({ startsAt, endsAt: end, remindersSent: [] }, { transaction: t });
  });
  if (err) return res.status(409).json({ error: err });
  const m = render(org, 'rescheduled', { service: service.name, when: fmtLocal(startsAt, org.utcOffsetMin) });
  await notify(org.id, req.user.id === a.customerId ? a.staffId : a.customerId, m.title, m.body, { type: 'booking', link: '/' });
  await notifyWaitlist(org, a.staffId, oldStart); audit(req, 'reschedule', 'Appointment', a.id); emit(org.id, 'booking.rescheduled', { id: a.id, startsAt });
  res.json({ ok: true });
});

r.patch('/:id', requireAuth, async (req, res) => {
  const { status, reason } = z.object({ status: z.enum(['pending', 'confirmed', 'cancelled', 'completed', 'noshow']), reason: z.string().max(200).optional() }).parse(req.body);
  const a = await owned(req); if (!a) return res.status(404).json({ error: 'Not found.' });
  if (req.user.role === 'customer' && status !== 'cancelled') return res.status(403).json({ error: 'You can only cancel your own bookings.' });
  const org = await Organization.findByPk(req.user.orgId);
  if (status === 'cancelled' && tooLate(org, a, req.user)) return res.status(403).json({ error: `Cancellations need ${org.cancelWindowHours} hours notice.` });
  const wasCancelled = a.status === 'cancelled';
  await a.update({ status, ...(status === 'cancelled' ? { cancelReason: reason || null } : {}) });
  if (status === 'cancelled' && !wasCancelled) await restorePackage(a);
  audit(req, 'status', 'Appointment', a.id, { status, reason }); emit(org.id, 'booking.status_changed', { id: a.id, status });
  const m = render(org, 'status_changed', { service: a.Service.name, when: fmtLocal(a.startsAt, org.utcOffsetMin), status });
  await notify(org.id, req.user.id === a.customerId ? a.staffId : a.customerId, m.title, m.body, { type: 'booking', link: '/' });
  if (status === 'cancelled') await notifyWaitlist(org, a.staffId, a.startsAt);
  if (status === 'noshow' && org.noShowLimit > 0 && (await Appointment.count({ where: { OrganizationId: org.id, customerId: a.customerId, status: 'noshow' } })) >= org.noShowLimit) {
    await User.update({ blocked: true }, { where: { id: a.customerId } }); audit(req, 'auto-block', 'Customer', a.customerId, { limit: org.noShowLimit });
  }
  res.json(a);
});

export default r;
