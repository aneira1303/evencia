import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { Service, Event, User, Availability, Organization, TimeOff, Task, Appointment, ServiceAddon, ServiceQuestion } from '../db.js';
import { staffLimitError } from '../lib/plans.js';
import { notify } from '../lib/notify.js';
import { requireAuth, requireRole } from '../auth.js';
import { crud } from '../lib/crud.js';
import { audit } from '../lib/audit.js';

const r = Router();
const manage = requireRole('owner', 'admin'), team = requireRole('owner', 'admin', 'staff');
const num = z.coerce.number();

// ---- Organization settings
const settings = z.object({
  name: z.string().min(2), currency: z.string().length(3).transform((s) => s.toUpperCase()),
  utcOffsetMin: num.int().min(-720).max(840), minNoticeHours: num.int().min(0).max(720),
  maxAdvanceDays: num.int().min(1).max(730), cancelWindowHours: num.int().min(0).max(720),
  brandColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable().optional(), logoUrl: z.string().max(500).refine((v) => !v || /^https:\/\//.test(v), 'Use an https image address').optional(),
  welcomeText: z.string().max(300).nullable().optional(), noShowLimit: num.int().min(0).max(50), reminderHours: z.array(num.int().min(1).max(168)).max(4),
  followUpHours: num.int().min(0).max(168), weeklyDigest: z.boolean(),
  bannerText: z.string().max(200).nullable().optional(), taxPct: num.min(0).max(100),
  loyalty: z.object({ enabled: z.boolean(), silverVisits: num.int().min(1).max(500), silverPct: num.min(0).max(100), goldVisits: num.int().min(1).max(1000), goldPct: num.min(0).max(100) }),
});
r.get('/settings', requireAuth, async (req, res) => res.json(await Organization.findByPk(req.user.orgId)));
r.put('/settings', requireAuth, manage, async (req, res) => {
  const o = await Organization.findByPk(req.user.orgId);
  await o.update(settings.partial().parse(req.body)); audit(req, 'update', 'Organization', o.id); res.json(o);
});

// ---- Services (with categories, group capacity and staff assignment)
r.get('/services', requireAuth, async (req, res) => res.json(await Service.findAll({
  where: { OrganizationId: req.user.orgId }, order: [['category', 'ASC'], ['name', 'ASC']],
  include: [{ model: User, as: 'staff', attributes: ['id'], through: { attributes: [] } }, { model: ServiceAddon, as: 'addons' }, { model: ServiceQuestion, as: 'questions' }] })));
crud(r, '/services', Service, z.object({
  name: z.string().min(2), description: z.string().optional(), category: z.string().max(60).optional(),
  durationMin: num.int().min(5).max(1440), bufferMin: num.int().min(0).default(0),
  capacity: num.int().min(1).max(500).default(1), price: num.min(0).default(0), active: z.boolean().optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(), requiresApproval: z.boolean().optional(),
}));
r.put('/services/:id/staff', requireAuth, manage, async (req, res) => {
  const { staffIds } = z.object({ staffIds: z.array(z.string()) }).parse(req.body);
  const s = await Service.findOne({ where: { id: req.params.id, OrganizationId: req.user.orgId } });
  if (!s) return res.status(404).json({ error: 'Not found.' });
  const ok = await User.findAll({ where: { id: staffIds, OrganizationId: req.user.orgId, role: ['owner', 'admin', 'staff'] }, attributes: ['id'] });
  await s.setStaff(ok.map((u) => u.id)); audit(req, 'assign-staff', 'Service', s.id); res.json({ ok: true });
});

// ---- Events (budget, status, detail view with tasks and linked bookings)
crud(r, '/events', Event, z.object({
  name: z.string().min(2), venue: z.string().optional(), description: z.string().optional(),
  budget: num.min(0).optional(), capacity: num.int().min(0).optional(),
  status: z.enum(['planning', 'live', 'completed', 'cancelled']).optional(),
  startsAt: z.coerce.date().optional(), endsAt: z.coerce.date().optional(),
}));
r.get('/events/:id', requireAuth, team, async (req, res) => {
  const OrganizationId = req.user.orgId;
  const event = await Event.findOne({ where: { id: req.params.id, OrganizationId } });
  if (!event) return res.status(404).json({ error: 'Not found.' });
  const [tasks, appointments] = await Promise.all([
    Task.findAll({ where: { EventId: event.id, OrganizationId }, order: [['done', 'ASC'], ['createdAt', 'ASC']] }),
    Appointment.findAll({ where: { EventId: event.id, OrganizationId }, order: [['startsAt', 'ASC']],
      include: [Service, { model: User, as: 'staff', attributes: ['id', 'name'] }, { model: User, as: 'customer', attributes: ['id', 'name'] }] }),
  ]);
  res.json({ event, tasks, appointments });
});

// ---- Team, availability, time off
r.get('/team', requireAuth, async (req, res) => res.json(await User.findAll({
  where: { OrganizationId: req.user.orgId, role: ['owner', 'admin', 'staff'] },
  attributes: ['id', 'name', 'email', 'role', 'commissionPct'], include: [{ model: Availability }] })));
r.post('/team', requireAuth, manage, async (req, res) => {
  const b = z.object({ name: z.string().min(2), email: z.string().email(), password: z.string().min(8), role: z.enum(['admin', 'staff']).default('staff') }).parse(req.body);
  const lim = await staffLimitError(await Organization.findByPk(req.user.orgId)); if (lim) return res.status(402).json({ error: lim });
  const u = await User.create({ name: b.name, email: b.email.toLowerCase(), role: b.role, passwordHash: await bcrypt.hash(b.password, 10), OrganizationId: req.user.orgId });
  audit(req, 'create', 'User', u.id); res.status(201).json({ id: u.id, name: u.name, email: u.email, role: u.role });
});
r.put('/team/:id/availability', requireAuth, async (req, res) => {
  if (req.user.role === 'customer' || (req.user.role === 'staff' && req.user.id !== req.params.id)) return res.status(403).json({ error: 'You can only edit your own hours.' });
  const staff = await User.findOne({ where: { id: req.params.id, OrganizationId: req.user.orgId } });
  if (!staff) return res.status(404).json({ error: 'Not found.' });
  const rows = z.array(z.object({ weekday: z.number().int().min(0).max(6), startMin: z.number().int().min(0).max(1439), endMin: z.number().int().min(1).max(1440) })
    .refine((v) => v.endMin > v.startMin, 'End must be after start')).parse(req.body);
  await Availability.destroy({ where: { staffId: staff.id, OrganizationId: req.user.orgId } });
  res.json(await Availability.bulkCreate(rows.map((x) => ({ ...x, staffId: staff.id, OrganizationId: req.user.orgId }))));
});

r.get('/timeoff', requireAuth, team, async (req, res) => {
  const where = { OrganizationId: req.user.orgId }; if (req.user.role === 'staff') where.staffId = req.user.id;
  res.json(await TimeOff.findAll({ where, order: [['startsAt', 'ASC']], include: [{ model: User, as: 'staff', attributes: ['id', 'name'] }] }));
});
r.post('/timeoff', requireAuth, team, async (req, res) => {
  const b = z.object({ staffId: z.string().optional(), startsAt: z.coerce.date(), endsAt: z.coerce.date(), reason: z.string().max(200).optional() }).parse(req.body);
  if (b.endsAt <= b.startsAt) return res.status(400).json({ error: 'End must be after start.' });
  const staffId = req.user.role === 'staff' ? req.user.id : b.staffId || req.user.id;
  if (!(await User.findOne({ where: { id: staffId, OrganizationId: req.user.orgId, role: ['owner', 'admin', 'staff'] } }))) return res.status(404).json({ error: 'Team member not found.' });
  const pending = req.user.role === 'staff';
  const row = await TimeOff.create({ ...b, staffId, status: pending ? 'pending' : 'approved', OrganizationId: req.user.orgId }); audit(req, 'create', 'TimeOff', row.id);
  if (pending) for (const m of await User.findAll({ where: { OrganizationId: req.user.orgId, role: ['owner', 'admin'] }, attributes: ['id'] }))
    await notify(req.user.orgId, m.id, 'Time off request', `A team member asked for time off from ${b.startsAt.toISOString().slice(0, 10)} to ${b.endsAt.toISOString().slice(0, 10)}.`, { type: 'system', link: '/team' });
  res.status(201).json(row);
});
r.delete('/timeoff/:id', requireAuth, team, async (req, res) => {
  const where = { id: req.params.id, OrganizationId: req.user.orgId }; if (req.user.role === 'staff') where.staffId = req.user.id;
  res.status((await TimeOff.destroy({ where })) ? 204 : 404).end();
});

r.put('/timeoff/:id/review', requireAuth, manage, async (req, res) => {
  const { status } = z.object({ status: z.enum(['approved', 'declined']) }).parse(req.body);
  const o = await TimeOff.findOne({ where: { id: req.params.id, OrganizationId: req.user.orgId } }); if (!o) return res.status(404).json({ error: 'Not found.' });
  await o.update({ status }); audit(req, status, 'TimeOff', o.id);
  await notify(req.user.orgId, o.staffId, `Time off ${status}`, `Your time off request from ${o.startsAt.toISOString().slice(0, 10)} was ${status}.`, { type: 'system', link: '/team' }); res.json(o);
});
export default r;
