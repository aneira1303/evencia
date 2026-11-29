import { Router } from 'express';
import { createHash } from 'crypto';
import { Op } from 'sequelize';
import { z } from 'zod';
import { ApiKey, Appointment, Service, User, Organization } from '../db.js';
import { slotsFor } from '../lib/schedule.js';

// Read-only public API. Authenticate with the header  X-API-Key: evc_...
const r = Router();
r.use(async (req, res, next) => {
  const raw = req.headers['x-api-key']; if (!raw) return res.status(401).json({ error: 'Send your key in the X-API-Key header.' });
  const k = await ApiKey.findOne({ where: { keyHash: createHash('sha256').update(String(raw)).digest('hex') } });
  if (!k) return res.status(401).json({ error: 'Invalid API key.' });
  k.update({ lastUsedAt: new Date() }).catch(() => {}); req.orgId = k.OrganizationId; next();
});
r.get('/services', async (req, res) => res.json(await Service.findAll({ where: { OrganizationId: req.orgId, active: true }, attributes: ['id', 'name', 'category', 'durationMin', 'price', 'capacity'] })));
r.get('/appointments', async (req, res) => {
  const where = { OrganizationId: req.orgId }; if (req.query.status) where.status = String(req.query.status);
  const range = {}; if (req.query.from) range[Op.gte] = new Date(req.query.from); if (req.query.to) range[Op.lt] = new Date(req.query.to);
  if (Reflect.ownKeys(range).length) where.startsAt = range;
  const rows = await Appointment.findAll({ where, order: [['startsAt', 'ASC']], limit: 500, include: [{ model: Service, attributes: ['name'] }, { model: User, as: 'staff', attributes: ['name'] }, { model: User, as: 'customer', attributes: ['name', 'email'] }] });
  res.json(rows.map((a) => ({ id: a.id, startsAt: a.startsAt, endsAt: a.endsAt, status: a.status, paymentStatus: a.paymentStatus, amount: Number(a.amount), service: a.Service?.name, staff: a.staff?.name, customer: a.customer && { name: a.customer.name, email: a.customer.email } })));
});
r.get('/slots', async (req, res) => {
  const q = z.object({ serviceId: z.string(), staffId: z.string(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).parse(req.query);
  const [org, s] = await Promise.all([Organization.findByPk(req.orgId), Service.findOne({ where: { id: q.serviceId, OrganizationId: req.orgId, active: true } })]);
  res.json(s ? await slotsFor(org, s, q.staffId, q.date) : []);
});
export default r;
