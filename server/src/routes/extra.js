import { Router } from 'express';
import { Op, Sequelize } from 'sequelize';
import { z } from 'zod';
import { User, Appointment, Service, Event, Coupon, Review, Task, Waitlist, Notification, AuditLog, Organization } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { crud } from '../lib/crud.js';
import { audit } from '../lib/audit.js';

const r = Router();
const manage = requireRole('owner', 'admin'), team = requireRole('owner', 'admin', 'staff');
const TEAM = ['owner', 'admin', 'staff'];

// ---- Customer directory + internal notes
r.get('/customers', requireAuth, team, async (req, res) => {
  const where = { OrganizationId: req.user.orgId, role: 'customer' };
  if (req.query.q) { const p = `%${String(req.query.q).toLowerCase()}%`;
    where[Op.or] = [Sequelize.where(Sequelize.fn('lower', Sequelize.col('name')), { [Op.like]: p }), Sequelize.where(Sequelize.fn('lower', Sequelize.col('email')), { [Op.like]: p })]; }
  const users = await User.findAll({ where, attributes: ['id', 'name', 'email', 'phone', 'tags', 'blocked', 'internalNotes', 'createdAt'], order: [['name', 'ASC']], limit: 500 });
  const appts = await Appointment.findAll({ where: { OrganizationId: req.user.orgId, customerId: users.map((u) => u.id) }, attributes: ['customerId', 'status', 'amount', 'paymentStatus'] });
  const stats = {};
  for (const a of appts) { const s = (stats[a.customerId] ||= { bookings: 0, spent: 0, noShows: 0 }); if (a.status !== 'cancelled') s.bookings++; if (a.status === 'noshow') s.noShows++; if (a.paymentStatus === 'paid') s.spent += Number(a.amount); }
  res.json(users.map((u) => ({ ...u.toJSON(), ...(stats[u.id] || { bookings: 0, spent: 0, noShows: 0 }) })).filter((c) => !req.query.tag || (c.tags || []).includes(req.query.tag)));
});
r.put('/customers/:id', requireAuth, team, async (req, res) => {
  const b = z.object({ internalNotes: z.string().max(5000).optional(), phone: z.string().max(40).optional(), tags: z.array(z.string().trim().min(1).max(30)).max(20).optional(), blocked: z.boolean().optional() }).parse(req.body);
  const u = await User.findOne({ where: { id: req.params.id, OrganizationId: req.user.orgId, role: 'customer' } });
  if (!u) return res.status(404).json({ error: 'Not found.' });
  await u.update(b); audit(req, 'update', 'Customer', u.id); res.json({ ok: true });
});

// ---- Coupons
crud(r, '/coupons', Coupon, z.object({
  code: z.string().min(3).max(30).transform((s) => s.toUpperCase()), percentOff: z.coerce.number().int().min(1).max(100),
  maxUses: z.coerce.number().int().min(1).nullable().optional(), expiresAt: z.coerce.date().nullable().optional(), active: z.boolean().optional(),
}), { read: ['owner', 'admin'] });
r.post('/coupons/validate', requireAuth, async (req, res) => {
  const b = z.object({ code: z.string(), serviceId: z.string() }).parse(req.body);
  const [c, s] = await Promise.all([
    Coupon.findOne({ where: { OrganizationId: req.user.orgId, code: b.code.toUpperCase(), active: true } }),
    Service.findOne({ where: { id: b.serviceId, OrganizationId: req.user.orgId } })]);
  if (!c || !s || (c.expiresAt && c.expiresAt < new Date()) || (c.maxUses != null && c.used >= c.maxUses)) return res.json({ valid: false });
  res.json({ valid: true, percentOff: c.percentOff, price: +(Number(s.price) * (100 - c.percentOff) / 100).toFixed(2) });
});

// ---- Event task checklist
crud(r, '/tasks', Task, z.object({ title: z.string().min(1).max(200), done: z.boolean().optional(), dueDate: z.coerce.date().nullable().optional(), EventId: z.string(), assigneeId: z.string().nullable().optional() }),
  { read: TEAM, write: TEAM, order: [['done', 'ASC'], ['createdAt', 'ASC']], where: (req) => (req.query.eventId ? { EventId: req.query.eventId } : {}),
    check: async (req, d) => (await Event.findOne({ where: { id: d.EventId, OrganizationId: req.user.orgId } })) ? null : 'Event not found.' });

// ---- Reviews
r.post('/reviews', requireAuth, requireRole('customer'), async (req, res) => {
  const b = z.object({ appointmentId: z.string(), rating: z.number().int().min(1).max(5), comment: z.string().max(2000).optional() }).parse(req.body);
  const a = await Appointment.findOne({ where: { id: b.appointmentId, OrganizationId: req.user.orgId, customerId: req.user.id, status: 'completed' } });
  if (!a) return res.status(400).json({ error: 'You can review a completed appointment of your own.' });
  if (await Review.findOne({ where: { AppointmentId: a.id } })) return res.status(409).json({ error: 'You already reviewed this appointment.' });
  res.status(201).json(await Review.create({ rating: b.rating, comment: b.comment, AppointmentId: a.id, staffId: a.staffId, customerId: req.user.id, OrganizationId: req.user.orgId }));
});
r.get('/reviews', requireAuth, team, async (req, res) => {
  const where = { OrganizationId: req.user.orgId }; if (req.user.role === 'staff') where.staffId = req.user.id;
  res.json(await Review.findAll({ where, order: [['createdAt', 'DESC']], limit: 100, include: [
    { model: User, as: 'customer', attributes: ['name'] }, { model: User, as: 'staff', attributes: ['name'] }, { model: Appointment, include: [Service] }] }));
});

// ---- Waitlist
r.post('/waitlist', requireAuth, requireRole('customer'), async (req, res) => {
  const b = z.object({ serviceId: z.string(), staffId: z.string(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).parse(req.body);
  const [w] = await Waitlist.findOrCreate({ where: { OrganizationId: req.user.orgId, ServiceId: b.serviceId, staffId: b.staffId, customerId: req.user.id, date: b.date } });
  res.status(201).json(w);
});
r.get('/waitlist', requireAuth, async (req, res) => {
  const where = { OrganizationId: req.user.orgId }; if (req.user.role === 'customer') where.customerId = req.user.id; if (req.user.role === 'staff') where.staffId = req.user.id;
  res.json(await Waitlist.findAll({ where, order: [['date', 'ASC']], include: [Service, { model: User, as: 'staff', attributes: ['name'] }, { model: User, as: 'customer', attributes: ['name'] }] }));
});
r.delete('/waitlist/:id', requireAuth, async (req, res) => {
  const where = { id: req.params.id, OrganizationId: req.user.orgId }; if (req.user.role === 'customer') where.customerId = req.user.id;
  res.status((await Waitlist.destroy({ where })) ? 204 : 404).end();
});

// ---- In-app notifications
r.get('/notifications', requireAuth, async (req, res) => {
  const where = { OrganizationId: req.user.orgId, UserId: req.user.id };
  const f = { ...where }; if (req.query.type) f.type = String(req.query.type); if (req.query.unread === '1') f.read = false;
  res.json({ rows: await Notification.findAll({ where: f, order: [['createdAt', 'DESC']], limit: Math.min(200, +req.query.limit || 50) }), unread: await Notification.count({ where: { ...where, read: false } }) });
});
r.post('/notifications/read', requireAuth, async (req, res) => {
  await Notification.update({ read: true }, { where: { OrganizationId: req.user.orgId, UserId: req.user.id, read: false } }); res.json({ ok: true });
});

// ---- Analytics
r.get('/reports/summary', requireAuth, manage, async (req, res) => {
  const OrganizationId = req.user.orgId, to = req.query.to ? new Date(req.query.to) : new Date(Date.now() + 30 * 864e5);
  const from = req.query.from ? new Date(req.query.from) : new Date(Date.now() - 30 * 864e5);
  const rows = await Appointment.findAll({ where: { OrganizationId, startsAt: { [Op.gte]: from, [Op.lt]: to } }, include: [{ model: Service, attributes: ['name'] }, { model: User, as: 'staff', attributes: ['name'] }] });
  const byStatus = {}, svc = {}, stf = {}, day = {}, bySource = {}, cancelReasons = {}; let paid = 0, expected = 0;
  const off = (await Organization.findByPk(OrganizationId)).utcOffsetMin, heat = Array.from({ length: 7 }, () => Array(24).fill(0));
  for (const a of rows) {
    byStatus[a.status] = (byStatus[a.status] || 0) + 1;
    if (a.status === 'cancelled') { const k = a.cancelReason || 'No reason given'; cancelReasons[k] = (cancelReasons[k] || 0) + 1; continue; }
    bySource[a.source || 'admin'] = (bySource[a.source || 'admin'] || 0) + 1;
    const amt = Number(a.amount); expected += amt; if (a.paymentStatus === 'paid') paid += amt;
    const s = (svc[a.Service.name] ||= { name: a.Service.name, count: 0, revenue: 0 }); s.count++; s.revenue += amt;
    const t = (stf[a.staff.name] ||= { name: a.staff.name, count: 0 }); t.count++;
    const d = a.startsAt.toISOString().slice(0, 10); const dd = (day[d] ||= { count: 0, revenue: 0 }); dd.count++; if (a.paymentStatus === 'paid') dd.revenue += amt;
    const loc = new Date(a.startsAt.getTime() + off * 60000); heat[loc.getUTCDay()][loc.getUTCHours()]++;
  }
  const ratings = await Review.findAll({ where: { OrganizationId }, attributes: ['rating'] });
  const fut = await Appointment.findAll({ where: { OrganizationId, status: ['pending', 'confirmed'], startsAt: { [Op.gte]: new Date(), [Op.lt]: new Date(Date.now() + 56 * 864e5) } }, attributes: ['startsAt', 'amount'] });
  const forecast = Array.from({ length: 8 }, (_, i) => ({ week: i, revenue: 0, count: 0 }));
  for (const a of fut) { const w = forecast[Math.min(7, Math.floor((a.startsAt - Date.now()) / (7 * 864e5)))]; w.revenue += Number(a.amount); w.count++; }
  res.json({
    totals: { bookings: rows.length, completed: byStatus.completed || 0, cancelled: byStatus.cancelled || 0, revenuePaid: paid, revenueExpected: expected,
      newCustomers: await User.count({ where: { OrganizationId, role: 'customer', createdAt: { [Op.gte]: from } } }),
      upcoming7d: await Appointment.count({ where: { OrganizationId, status: ['pending', 'confirmed'], startsAt: { [Op.between]: [new Date(), new Date(Date.now() + 7 * 864e5)] } } }),
      avgRating: ratings.length ? +(ratings.reduce((n, x) => n + x.rating, 0) / ratings.length).toFixed(2) : null, ratingCount: ratings.length },
    byStatus, bySource, cancelReasons, forecast, topServices: Object.values(svc).sort((a, b) => b.count - a.count).slice(0, 5), byStaff: Object.values(stf).sort((a, b) => b.count - a.count),
    byDay: Object.entries(day).sort().map(([date, v]) => ({ date, ...v })), heatmap: heat,
  });
});

// ---- Audit log
r.get('/audit', requireAuth, manage, async (req, res) => res.json(await AuditLog.findAll({
  where: { OrganizationId: req.user.orgId, ...(req.query.entity ? { entity: String(req.query.entity) } : {}), ...(req.query.action ? { action: String(req.query.action) } : {}) }, order: [['createdAt', 'DESC']], limit: 200, include: [{ model: User, attributes: ['name', 'role'] }] })));

export default r;
