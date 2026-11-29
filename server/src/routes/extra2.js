import { Router } from 'express';
import { randomBytes, createHash } from 'crypto';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { Op } from 'sequelize';
import { User, Appointment, Event, Service, ServiceAddon, Guest, Expense, Holiday, Webhook, Invite, Organization, Vendor } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { crud } from '../lib/crud.js';
import { audit } from '../lib/audit.js';
import { notify, sendMail } from '../lib/notify.js';
import { PLANS, limits, usage, staffLimitError } from '../lib/plans.js';
import { safeUrl, sendHook } from '../lib/webhooks.js';

const r = Router(), M = ['owner', 'admin'], TEAM = ['owner', 'admin', 'staff'], manage = requireRole(...M);
const sha = (s) => createHash('sha256').update(s).digest('hex');
const eventCheck = async (req, d) => ((await Event.findOne({ where: { id: d.EventId, OrganizationId: req.user.orgId } })) ? null : 'Event not found.');
const byEvent = (req) => (req.query.eventId ? { EventId: req.query.eventId } : {});

// ---- Service add-ons (extras with a price)
crud(r, '/addons', ServiceAddon, z.object({ ServiceId: z.string(), name: z.string().min(2).max(80), price: z.coerce.number().min(0).default(0), active: z.boolean().optional() }),
  { order: [['name', 'ASC']], check: async (req, d) => ((await Service.findOne({ where: { id: d.ServiceId, OrganizationId: req.user.orgId } })) ? null : 'Service not found.') });

// ---- Company-wide closed dates
crud(r, '/holidays', Holiday, z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), name: z.string().max(100).optional() }), { order: [['date', 'ASC']] });

// ---- Event guest list (RSVP + check-in) and expenses (budget tracking)
crud(r, '/guests', Guest, z.object({ EventId: z.string(), name: z.string().min(1).max(120), email: z.string().max(200).optional(), partySize: z.coerce.number().int().min(1).max(50).default(1),
  dietary: z.string().max(200).optional(), EventTableId: z.string().nullable().optional(), status: z.enum(['invited', 'confirmed', 'declined', 'checked_in']).optional() }), { read: TEAM, write: TEAM, order: [['name', 'ASC']], where: byEvent, check: eventCheck });
crud(r, '/expenses', Expense, z.object({ EventId: z.string(), title: z.string().min(1).max(150), category: z.string().max(60).optional(), amount: z.coerce.number().min(0), paid: z.boolean().optional(), VendorId: z.string().nullable().optional() }),
  { read: M, write: M, order: [['createdAt', 'DESC']], where: byEvent, check: eventCheck, include: [{ model: Vendor, attributes: ['name'] }] });

// ---- Webhooks (signed with HMAC-SHA256 in X-Evencia-Signature)
crud(r, '/webhooks', Webhook, z.object({
  url: z.string().url().refine(safeUrl, 'That URL is not allowed (use https and a public address).'),
  events: z.array(z.string()).min(1).default(['*']), secret: z.string().min(8).default(() => randomBytes(16).toString('hex')), active: z.boolean().optional(),
}), { read: M, write: M });
r.post('/webhooks/:id/test', requireAuth, manage, async (req, res) => {
  const h = await Webhook.findOne({ where: { id: req.params.id, OrganizationId: req.user.orgId } });
  if (!h) return res.status(404).json({ error: 'Not found.' });
  res.json({ status: await sendHook(h, 'ping', { message: 'Hello from Evencia' }) });
});

// ---- Team invites by link
r.post('/invites', requireAuth, manage, async (req, res) => {
  const b = z.object({ email: z.string().email(), role: z.enum(['admin', 'staff']).default('staff') }).parse(req.body);
  const org = await Organization.findByPk(req.user.orgId), email = b.email.toLowerCase();
  const lim = await staffLimitError(org); if (lim) return res.status(402).json({ error: lim });
  if (await User.findOne({ where: { OrganizationId: org.id, email } })) return res.status(409).json({ error: 'That email already has an account.' });
  const token = randomBytes(24).toString('hex');
  await Invite.create({ email, role: b.role, tokenHash: sha(token), expiresAt: new Date(Date.now() + 7 * 864e5), OrganizationId: org.id });
  const link = `${process.env.CLIENT_ORIGIN || 'http://localhost:5173'}/invite?token=${token}`;
  await sendMail(email, `You are invited to ${org.name}`, `Join the team here (valid for 7 days):\n${link}`);
  audit(req, 'invite', 'User', null, { email }); res.status(201).json({ link });
});
r.get('/invites', requireAuth, manage, async (req, res) => res.json(await Invite.findAll({
  where: { OrganizationId: req.user.orgId, acceptedAt: null, expiresAt: { [Op.gt]: new Date() } }, attributes: ['id', 'email', 'role', 'expiresAt'] })));
r.delete('/invites/:id', requireAuth, manage, async (req, res) => res.status((await Invite.destroy({ where: { id: req.params.id, OrganizationId: req.user.orgId } })) ? 204 : 404).end());

// ---- Broadcast announcements to customers
r.post('/broadcast', requireAuth, manage, async (req, res) => {
  const b = z.object({ subject: z.string().min(2).max(150), body: z.string().min(2).max(5000), audience: z.enum(['all', 'upcoming', 'tag', 'winback']).default('all'), tag: z.string().optional() }).parse(req.body);
  const OrganizationId = req.user.orgId;
  let people = await User.findAll({ where: { OrganizationId, role: 'customer' }, attributes: ['id', 'tags'] });
  if (b.audience === 'tag') people = people.filter((p) => (p.tags || []).includes(b.tag));
  if (b.audience === 'upcoming') {
    const ids = new Set((await Appointment.findAll({ where: { OrganizationId, status: ['pending', 'confirmed'], startsAt: { [Op.gt]: new Date() } }, attributes: ['customerId'] })).map((a) => a.customerId));
    people = people.filter((p) => ids.has(p.id));
  }
  if (b.audience === 'winback') { // had a visit, but none in the last 90 days and nothing booked
    const rows = await Appointment.findAll({ where: { OrganizationId, customerId: people.map((p) => p.id), status: ['completed', 'confirmed', 'pending', 'noshow'] }, attributes: ['customerId', 'startsAt'] }), last = {};
    for (const a of rows) last[a.customerId] = Math.max(last[a.customerId] || 0, +a.startsAt);
    people = people.filter((p) => last[p.id] && last[p.id] < Date.now() - 90 * 864e5);
  }
  people = people.slice(0, 1000);
  audit(req, 'broadcast', 'User', null, { subject: b.subject, count: people.length });
  res.json({ queued: people.length });
  for (const p of people) await notify(OrganizationId, p.id, b.subject, b.body, { type: 'announcement' });
});

// ---- Customer CSV import / export
function parseCsv(text) {
  return text.split(/\r?\n/).filter((l) => l.trim()).map((line) => {
    const out = []; let cur = '', q = false;
    for (const ch of line) { if (ch === '"') q = !q; else if (ch === ',' && !q) { out.push(cur.trim()); cur = ''; } else cur += ch; }
    return [...out, cur.trim()];
  });
}
r.post('/customers/import', requireAuth, manage, async (req, res) => {
  const { csv } = z.object({ csv: z.string().max(500000) }).parse(req.body);
  let rows = parseCsv(csv); if (rows[0]?.[0]?.toLowerCase() === 'name') rows = rows.slice(1);
  if (rows.length > 500) return res.status(400).json({ error: 'Import up to 500 rows at a time.' });
  let created = 0, skipped = 0; const errors = [];
  for (const [i, [name, email, phone, tags]] of rows.entries()) {
    const ok = z.string().email().safeParse(email);
    if (!name || !ok.success) { errors.push(`Row ${i + 1}: needs a name and a valid email`); continue; }
    const e = email.toLowerCase();
    if (await User.findOne({ where: { OrganizationId: req.user.orgId, email: e } })) { skipped++; continue; }
    await User.create({ name, email: e, phone: phone || null, role: 'customer', tags: (tags || '').split(';').map((x) => x.trim()).filter(Boolean).slice(0, 20),
      passwordHash: await bcrypt.hash(randomBytes(16).toString('hex'), 10), OrganizationId: req.user.orgId });
    created++;
  }
  audit(req, 'import', 'Customer', null, { created, skipped }); res.json({ created, skipped, errors: errors.slice(0, 10) });
});
r.get('/customers/export.csv', requireAuth, manage, async (req, res) => {
  const users = await User.findAll({ where: { OrganizationId: req.user.orgId, role: 'customer' }, order: [['name', 'ASC']], limit: 20000 });
  const c = (v) => { let s = String(v ?? ''); if (/^[=+\-@]/.test(s)) s = `'${s}`; return `"${s.replace(/"/g, '""')}"`; };
  res.type('text/csv').attachment('customers.csv').send(['name,email,phone,tags', ...users.map((u) => [u.name, u.email, u.phone, (u.tags || []).join(';')].map(c).join(','))].join('\r\n'));
});

// ---- Plan and usage
r.get('/plan', requireAuth, manage, async (req, res) => {
  const org = await Organization.findByPk(req.user.orgId);
  res.json({ plan: org.plan, limits: limits(org), usage: await usage(org), plans: PLANS });
});
r.put('/plan', requireAuth, requireRole('owner'), async (req, res) => {
  const { plan } = z.object({ plan: z.enum(Object.keys(PLANS)) }).parse(req.body);
  const org = await Organization.findByPk(req.user.orgId), u = await usage(org);
  if (u.staff > PLANS[plan].staff) return res.status(400).json({ error: `You have ${u.staff} team members, more than the ${PLANS[plan].label} plan allows.` });
  await org.update({ plan }); audit(req, 'plan', 'Organization', org.id, { plan }); res.json({ plan });
});

export default r;
