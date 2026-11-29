import { Router } from 'express';
import { z } from 'zod';
import { Op } from 'sequelize';
import { User, Appointment, Event, Task, Guest, EventTable, Package, CustomerPackage, AvailabilityOverride, Quote, Invoice, Review, AuditLog, Organization, WebhookDelivery, Webhook } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { crud } from '../lib/crud.js';
import { audit } from '../lib/audit.js';
import { notify, sendMail } from '../lib/notify.js';
import { sendHook } from '../lib/webhooks.js';

const r = Router(), M = ['owner', 'admin'], TEAM = ['owner', 'admin', 'staff'], manage = requireRole(...M), team = requireRole(...TEAM);
const CLIENT = () => process.env.CLIENT_ORIGIN || 'http://localhost:5173';
const byEvent = (req) => (req.query.eventId ? { EventId: req.query.eventId } : {});
const eventCheck = async (req, d) => ((await Event.findOne({ where: { id: d.EventId, OrganizationId: req.user.orgId } })) ? null : 'Event not found.');
const csvCell = (v) => { let s = String(v ?? ''); if (/^[=+\-@]/.test(s)) s = `'${s}`; return `"${s.replace(/"/g, '""')}"`; };
function parseCsv(text) {
  return text.split(/\r?\n/).filter((l) => l.trim()).map((line) => {
    const out = []; let cur = '', q = false;
    for (const ch of line) { if (ch === '"') q = !q; else if (ch === ',' && !q) { out.push(cur.trim()); cur = ''; } else cur += ch; }
    return [...out, cur.trim()];
  });
}

// =================== Quotes (proposals) and invoices ===================
const lines = z.array(z.object({ description: z.string().min(1).max(200), qty: z.coerce.number().min(0.01).max(10000), unitPrice: z.coerce.number().min(0) })).min(1).max(50);
const totalOf = (items, tax) => +(items.reduce((n, i) => n + i.qty * i.unitPrice, 0) * (1 + Number(tax || 0) / 100)).toFixed(2);
const nextNumber = async (orgId, field, prefix) => { const o = await Organization.findByPk(orgId); await o.increment(field); await o.reload(); return `${prefix}-${String(o[field]).padStart(4, '0')}`; };
const quoteSchema = z.object({ title: z.string().min(2).max(200), clientName: z.string().min(2).max(120), clientEmail: z.string().email().optional().or(z.literal('')), items: lines,
  taxPct: z.coerce.number().min(0).max(100).default(0), notes: z.string().max(3000).optional(), validUntil: z.coerce.date().nullable().optional(), EventId: z.string().nullable().optional() });

r.get('/quotes', requireAuth, manage, async (req, res) => res.json(await Quote.findAll({ where: { OrganizationId: req.user.orgId }, order: [['createdAt', 'DESC']], include: [{ model: Event, attributes: ['name'] }] })));
r.post('/quotes', requireAuth, manage, async (req, res) => {
  const b = quoteSchema.parse(req.body);
  const q = await Quote.create({ ...b, clientEmail: b.clientEmail || null, total: totalOf(b.items, b.taxPct), number: await nextNumber(req.user.orgId, 'quoteSeq', 'Q'), OrganizationId: req.user.orgId });
  audit(req, 'create', 'Quote', q.id); res.status(201).json(q);
});
r.put('/quotes/:id', requireAuth, manage, async (req, res) => {
  const q = await Quote.findOne({ where: { id: req.params.id, OrganizationId: req.user.orgId } }); if (!q) return res.status(404).json({ error: 'Not found.' });
  if (!['draft', 'sent'].includes(q.status)) return res.status(400).json({ error: 'An answered quote can no longer be edited.' });
  const b = quoteSchema.partial().parse(req.body), items = b.items || q.items, tax = b.taxPct ?? q.taxPct;
  await q.update({ ...b, total: totalOf(items, tax) }); audit(req, 'update', 'Quote', q.id); res.json(q);
});
r.delete('/quotes/:id', requireAuth, manage, async (req, res) => res.status((await Quote.destroy({ where: { id: req.params.id, OrganizationId: req.user.orgId } })) ? 204 : 404).end());
r.post('/quotes/:id/send', requireAuth, manage, async (req, res) => {
  const q = await Quote.findOne({ where: { id: req.params.id, OrganizationId: req.user.orgId } }); if (!q) return res.status(404).json({ error: 'Not found.' });
  if (!['draft', 'sent'].includes(q.status)) return res.status(400).json({ error: 'This quote was already answered.' });
  const org = await Organization.findByPk(req.user.orgId), link = `${CLIENT()}/q/${q.token}`;
  await q.update({ status: 'sent' });
  if (q.clientEmail) await sendMail(q.clientEmail, `Quote ${q.number} from ${org.name}`, `Hi ${q.clientName},\n\nHere is your quote for ${q.title}. You can review and accept it online:\n${link}`);
  audit(req, 'send', 'Quote', q.id); res.json({ link, emailed: !!q.clientEmail });
});
r.post('/quotes/:id/invoice', requireAuth, manage, async (req, res) => {
  const q = await Quote.findOne({ where: { id: req.params.id, OrganizationId: req.user.orgId } }); if (!q) return res.status(404).json({ error: 'Not found.' });
  if (q.status !== 'accepted') return res.status(400).json({ error: 'Only an accepted quote can be invoiced.' });
  const inv = await Invoice.create({ number: await nextNumber(req.user.orgId, 'invoiceSeq', 'INV'), clientName: q.clientName, clientEmail: q.clientEmail, items: q.items, taxPct: q.taxPct, total: q.total,
    dueDate: new Date(Date.now() + 14 * 864e5), EventId: q.EventId, QuoteId: q.id, notes: `For quote ${q.number}: ${q.title}`, OrganizationId: req.user.orgId });
  audit(req, 'create', 'Invoice', inv.id); res.status(201).json(inv);
});
const invSchema = z.object({ clientName: z.string().min(2).max(120), clientEmail: z.string().email().optional().or(z.literal('')), items: lines, taxPct: z.coerce.number().min(0).max(100).default(0),
  dueDate: z.coerce.date().nullable().optional(), notes: z.string().max(2000).optional(), EventId: z.string().nullable().optional() });
r.get('/invoices', requireAuth, manage, async (req, res) => res.json(await Invoice.findAll({ where: { OrganizationId: req.user.orgId, ...byEvent(req) }, order: [['createdAt', 'DESC']], include: [{ model: Event, attributes: ['name'] }] })));
r.post('/invoices', requireAuth, manage, async (req, res) => {
  const b = invSchema.parse(req.body);
  const inv = await Invoice.create({ ...b, clientEmail: b.clientEmail || null, total: totalOf(b.items, b.taxPct), number: await nextNumber(req.user.orgId, 'invoiceSeq', 'INV'), OrganizationId: req.user.orgId });
  audit(req, 'create', 'Invoice', inv.id); res.status(201).json(inv);
});
r.put('/invoices/:id', requireAuth, manage, async (req, res) => {
  const { status } = z.object({ status: z.enum(['unpaid', 'paid', 'void']) }).parse(req.body);
  const inv = await Invoice.findOne({ where: { id: req.params.id, OrganizationId: req.user.orgId } }); if (!inv) return res.status(404).json({ error: 'Not found.' });
  await inv.update({ status, paidAt: status === 'paid' ? new Date() : null }); audit(req, status, 'Invoice', inv.id); res.json(inv);
});
r.post('/invoices/:id/send', requireAuth, manage, async (req, res) => {
  const inv = await Invoice.findOne({ where: { id: req.params.id, OrganizationId: req.user.orgId } }); if (!inv?.clientEmail) return res.status(400).json({ error: 'This invoice has no client email.' });
  const org = await Organization.findByPk(req.user.orgId);
  await sendMail(inv.clientEmail, `Invoice ${inv.number} from ${org.name}`, `Hi ${inv.clientName},\n\nInvoice ${inv.number} for ${Number(inv.total).toFixed(2)} ${org.currency} is ready${inv.dueDate ? `, due ${inv.dueDate.toISOString().slice(0, 10)}` : ''}.\nPlease contact us to arrange payment.`);
  res.json({ ok: true });
});

// =================== Packages (prepaid session credits) ===================
crud(r, '/packages', Package, z.object({ name: z.string().min(2).max(100), sessions: z.coerce.number().int().min(1).max(200), price: z.coerce.number().min(0), validDays: z.coerce.number().int().min(1).max(3650).default(365),
  ServiceId: z.string().nullable().optional(), active: z.boolean().optional() }));
r.get('/customer-packages', requireAuth, async (req, res) => {
  const where = { OrganizationId: req.user.orgId };
  if (req.user.role === 'customer') where.customerId = req.user.id; else if (req.query.customerId) where.customerId = req.query.customerId;
  if (req.user.role === 'customer' || req.query.all !== '1') { where.remaining = { [Op.gt]: 0 }; where[Op.or] = [{ expiresAt: null }, { expiresAt: { [Op.gt]: new Date() } }]; }
  res.json(await CustomerPackage.findAll({ where, order: [['createdAt', 'DESC']], include: [{ model: Package, attributes: ['name', 'sessions', 'ServiceId'] }, { model: User, as: 'customer', attributes: ['name'] }] }));
});
r.post('/customer-packages', requireAuth, manage, async (req, res) => {
  const b = z.object({ customerId: z.string(), packageId: z.string(), pricePaid: z.coerce.number().min(0).optional() }).parse(req.body);
  const [cu, pk] = await Promise.all([User.findOne({ where: { id: b.customerId, OrganizationId: req.user.orgId, role: 'customer' } }), Package.findOne({ where: { id: b.packageId, OrganizationId: req.user.orgId, active: true } })]);
  if (!cu || !pk) return res.status(404).json({ error: 'Customer or package not found.' });
  const row = await CustomerPackage.create({ remaining: pk.sessions, expiresAt: new Date(Date.now() + pk.validDays * 864e5), pricePaid: b.pricePaid ?? pk.price, PackageId: pk.id, customerId: cu.id, OrganizationId: req.user.orgId });
  await notify(req.user.orgId, cu.id, 'Package added', `${pk.name}: ${pk.sessions} sessions are ready to use.`, { type: 'system', link: '/book' }); audit(req, 'sell', 'Package', pk.id, { customerId: cu.id }); res.status(201).json(row);
});
r.delete('/customer-packages/:id', requireAuth, manage, async (req, res) => res.status((await CustomerPackage.destroy({ where: { id: req.params.id, OrganizationId: req.user.orgId } })) ? 204 : 404).end());

// =================== Date-specific working hours ===================
r.get('/overrides', requireAuth, team, async (req, res) => {
  const where = { OrganizationId: req.user.orgId }; if (req.user.role === 'staff') where.staffId = req.user.id;
  res.json(await AvailabilityOverride.findAll({ where, order: [['date', 'ASC']], include: [{ model: User, as: 'staff', attributes: ['name'] }] }));
});
r.post('/overrides', requireAuth, team, async (req, res) => {
  const b = z.object({ staffId: z.string().optional(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), closed: z.boolean().default(false), startMin: z.number().int().min(0).max(1439).optional(), endMin: z.number().int().min(1).max(1440).optional() })
    .refine((v) => v.closed || (v.startMin != null && v.endMin != null && v.endMin > v.startMin), 'Give a start and end time, or mark the day as closed.').parse(req.body);
  const staffId = req.user.role === 'staff' ? req.user.id : b.staffId || req.user.id;
  if (!(await User.findOne({ where: { id: staffId, OrganizationId: req.user.orgId, role: TEAM } }))) return res.status(404).json({ error: 'Team member not found.' });
  await AvailabilityOverride.destroy({ where: { OrganizationId: req.user.orgId, staffId, date: b.date } });
  res.status(201).json(await AvailabilityOverride.create({ ...b, staffId, OrganizationId: req.user.orgId }));
});
r.delete('/overrides/:id', requireAuth, team, async (req, res) => {
  const where = { id: req.params.id, OrganizationId: req.user.orgId }; if (req.user.role === 'staff') where.staffId = req.user.id;
  res.status((await AvailabilityOverride.destroy({ where })) ? 204 : 404).end();
});

// =================== Events: seating, guest tools, my tasks ===================
crud(r, '/tables', EventTable, z.object({ EventId: z.string(), name: z.string().min(1).max(60), seats: z.coerce.number().int().min(1).max(100).default(8) }), { read: TEAM, write: TEAM, order: [['name', 'ASC']], where: byEvent, check: eventCheck });
r.post('/events/:id/import-guests', requireAuth, team, async (req, res) => {
  const { csv } = z.object({ csv: z.string().max(300000) }).parse(req.body);
  const ev = await Event.findOne({ where: { id: req.params.id, OrganizationId: req.user.orgId } }); if (!ev) return res.status(404).json({ error: 'Not found.' });
  let rows = parseCsv(csv); if (rows[0]?.[0]?.toLowerCase() === 'name') rows = rows.slice(1);
  if (rows.length > 500) return res.status(400).json({ error: 'Import up to 500 guests at a time.' });
  let created = 0; const errors = [];
  for (const [i, [name, email, size, dietary]] of rows.entries()) {
    if (!name) { errors.push(`Row ${i + 1}: needs a name`); continue; }
    await Guest.create({ name, email: email || null, partySize: Math.min(50, Math.max(1, parseInt(size) || 1)), dietary: dietary || null, EventId: ev.id, OrganizationId: req.user.orgId }); created++;
  }
  audit(req, 'import-guests', 'Event', ev.id, { created }); res.json({ created, errors: errors.slice(0, 10) });
});
r.post('/events/:id/message-guests', requireAuth, team, async (req, res) => {
  const b = z.object({ subject: z.string().min(2).max(150), body: z.string().min(2).max(5000), status: z.enum(['all', 'invited', 'confirmed', 'declined', 'checked_in']).default('all') }).parse(req.body);
  const ev = await Event.findOne({ where: { id: req.params.id, OrganizationId: req.user.orgId } }); if (!ev) return res.status(404).json({ error: 'Not found.' });
  const guests = await Guest.findAll({ where: { EventId: ev.id, OrganizationId: req.user.orgId, ...(b.status === 'all' ? {} : { status: b.status }) } });
  const to = guests.filter((g) => g.email); res.json({ queued: to.length });
  for (const g of to) await sendMail(g.email, b.subject, `Hi ${g.name},\n\n${b.body}\n\n${ev.name}${ev.venue ? ` · ${ev.venue}` : ''}`);
  audit(req, 'message-guests', 'Event', ev.id, { count: to.length });
});
r.get('/tasks/mine', requireAuth, team, async (req, res) => res.json(await Task.findAll({
  where: { OrganizationId: req.user.orgId, assigneeId: req.user.id, done: false }, order: [['dueDate', 'ASC']], include: [{ model: Event, attributes: ['id', 'name'] }] })));

// =================== Reviews: reply and hide ===================
r.put('/reviews/:id', requireAuth, manage, async (req, res) => {
  const b = z.object({ reply: z.string().max(1000).nullable().optional(), hidden: z.boolean().optional() }).parse(req.body);
  const rv = await Review.findOne({ where: { id: req.params.id, OrganizationId: req.user.orgId } }); if (!rv) return res.status(404).json({ error: 'Not found.' });
  await rv.update(b); audit(req, 'update', 'Review', rv.id); res.json(rv);
});

// =================== Audit export, webhook delivery log ===================
r.get('/audit/export.csv', requireAuth, manage, async (req, res) => {
  const rows = await AuditLog.findAll({ where: { OrganizationId: req.user.orgId }, order: [['createdAt', 'DESC']], limit: 5000, include: [{ model: User, attributes: ['name'] }] });
  res.type('text/csv').attachment('audit-log.csv').send(['When (UTC),Who,Action,Entity,Entity id', ...rows.map((a) => [a.createdAt.toISOString(), a.User?.name, a.action, a.entity, a.entityId].map(csvCell).join(','))].join('\r\n'));
});
r.get('/webhook-deliveries', requireAuth, manage, async (req, res) => res.json(await WebhookDelivery.findAll({
  where: { OrganizationId: req.user.orgId }, order: [['createdAt', 'DESC']], limit: 50, attributes: ['id', 'event', 'status', 'ok', 'createdAt'], include: [{ model: Webhook, attributes: ['url'] }] })));
r.post('/webhook-deliveries/:id/retry', requireAuth, manage, async (req, res) => {
  const d = await WebhookDelivery.findOne({ where: { id: req.params.id, OrganizationId: req.user.orgId } }); if (!d) return res.status(404).json({ error: 'Not found.' });
  const h = await Webhook.findOne({ where: { id: d.WebhookId, OrganizationId: req.user.orgId } }); if (!h) return res.status(404).json({ error: 'That webhook was deleted.' });
  res.json({ status: await sendHook(h, d.event, null, d.payload) });
});

export default r;
