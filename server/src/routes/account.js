import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { createHash, randomBytes } from 'crypto';
import { z } from 'zod';
import { Op } from 'sequelize';
import { Organization, User, Invite, Appointment, Review, Notification, LoginEvent } from '../db.js';
import { newSecret, verifyTotp, otpauth } from '../lib/totp.js';
import { requireAuth, signToken } from '../auth.js';
import { staffLimitError } from '../lib/plans.js';
import { sendMail } from '../lib/notify.js';

const r = Router(), sha = (s) => createHash('sha256').update(s).digest('hex');

r.post('/forgot-password', async (req, res) => {
  const b = z.object({ orgSlug: z.string(), email: z.string().email() }).parse(req.body);
  const org = await Organization.findOne({ where: { slug: b.orgSlug } });
  const u = org && await User.findOne({ where: { OrganizationId: org.id, email: b.email.toLowerCase() } });
  if (u) {
    const token = randomBytes(24).toString('hex');
    await u.update({ resetTokenHash: sha(token), resetExpires: new Date(Date.now() + 3600000) });
    await sendMail(u.email, 'Reset your password', `Use this link within one hour:\n${process.env.CLIENT_ORIGIN || 'http://localhost:5173'}/reset?token=${token}`);
  }
  res.json({ ok: true }); // same answer whether or not the account exists
});
r.post('/reset-password', async (req, res) => {
  const b = z.object({ token: z.string().min(10), password: z.string().min(8, 'Password needs at least 8 characters') }).parse(req.body);
  const u = await User.findOne({ where: { resetTokenHash: sha(b.token) } });
  if (!u || u.resetExpires < new Date()) return res.status(400).json({ error: 'This reset link is invalid or has expired.' });
  await u.update({ passwordHash: await bcrypt.hash(b.password, 10), resetTokenHash: null, resetExpires: null });
  res.json({ ok: true });
});
r.put('/me', requireAuth, async (req, res) => {
  const b = z.object({ name: z.string().min(2).optional(), phone: z.string().max(40).optional(), notifyEmail: z.boolean().optional() }).parse(req.body);
  const u = await User.findByPk(req.user.id); await u.update(b);
  res.json({ id: u.id, name: u.name, email: u.email, role: u.role, phone: u.phone, notifyEmail: u.notifyEmail });
});
r.put('/me/password', requireAuth, async (req, res) => {
  const b = z.object({ current: z.string(), next: z.string().min(8, 'Password needs at least 8 characters') }).parse(req.body);
  const u = await User.findByPk(req.user.id);
  if (!(await bcrypt.compare(b.current, u.passwordHash))) return res.status(400).json({ error: 'Current password is incorrect.' });
  await u.update({ passwordHash: await bcrypt.hash(b.next, 10) }); res.json({ ok: true });
});
r.get('/invite-info', async (req, res) => {
  const inv = await Invite.findOne({ where: { tokenHash: sha(String(req.query.token || '')), acceptedAt: null } });
  if (!inv || inv.expiresAt < new Date()) return res.status(400).json({ error: 'This invitation is invalid or has expired.' });
  const org = await Organization.findByPk(inv.OrganizationId);
  res.json({ org: org.name, email: inv.email, role: inv.role });
});
r.post('/accept-invite', async (req, res) => {
  const b = z.object({ token: z.string().min(10), name: z.string().min(2), password: z.string().min(8, 'Password needs at least 8 characters') }).parse(req.body);
  const inv = await Invite.findOne({ where: { tokenHash: sha(b.token), acceptedAt: null } });
  if (!inv || inv.expiresAt < new Date()) return res.status(400).json({ error: 'This invitation is invalid or has expired.' });
  const org = await Organization.findByPk(inv.OrganizationId);
  const lim = await staffLimitError(org); if (lim) return res.status(402).json({ error: lim });
  if (await User.findOne({ where: { OrganizationId: org.id, email: inv.email } })) return res.status(409).json({ error: 'That email already has an account.' });
  const u = await User.create({ name: b.name, email: inv.email, role: inv.role, passwordHash: await bcrypt.hash(b.password, 10), OrganizationId: org.id });
  await inv.update({ acceptedAt: new Date() });
  res.status(201).json({ token: signToken(u), user: { id: u.id, name: u.name, email: u.email, role: u.role, OrganizationId: org.id }, org: { name: org.name, slug: org.slug } });
});
// ---- Two-factor authentication (authenticator app)
r.get('/2fa/status', requireAuth, async (req, res) => res.json({ enabled: !!(await User.findByPk(req.user.id)).totpEnabled }));
r.post('/2fa/setup', requireAuth, async (req, res) => {
  const u = await User.findByPk(req.user.id); if (u.totpEnabled) return res.status(400).json({ error: 'Two-factor authentication is already on.' });
  const secret = newSecret(); await u.update({ totpSecret: secret }); res.json({ secret, uri: otpauth(u.email, secret) });
});
r.post('/2fa/enable', requireAuth, async (req, res) => {
  const { code } = z.object({ code: z.string() }).parse(req.body), u = await User.findByPk(req.user.id);
  if (!u.totpSecret || !verifyTotp(u.totpSecret, code)) return res.status(400).json({ error: 'That code is not correct. Check the time on your phone and try again.' });
  await u.update({ totpEnabled: true }); res.json({ ok: true });
});
r.post('/2fa/disable', requireAuth, async (req, res) => {
  const b = z.object({ password: z.string(), code: z.string() }).parse(req.body), u = await User.findByPk(req.user.id);
  if (!(await bcrypt.compare(b.password, u.passwordHash)) || !verifyTotp(u.totpSecret || '', b.code)) return res.status(400).json({ error: 'Password or code is incorrect.' });
  await u.update({ totpEnabled: false, totpSecret: null }); res.json({ ok: true });
});

// ---- Privacy: download or erase your own data
r.get('/me/export', requireAuth, async (req, res) => {
  const u = await User.findByPk(req.user.id, { attributes: { exclude: ['passwordHash', 'resetTokenHash', 'totpSecret', 'calendarToken'] } });
  const [appointments, reviews, notifications] = await Promise.all([
    Appointment.findAll({ where: { OrganizationId: u.OrganizationId, [u.role === 'customer' ? 'customerId' : 'staffId']: u.id } }),
    Review.findAll({ where: { customerId: u.id } }), Notification.findAll({ where: { UserId: u.id } })]);
  res.attachment('my-data.json').json({ exportedAt: new Date(), user: u, appointments, reviews, notifications });
});
r.delete('/me', requireAuth, async (req, res) => {
  const { password } = z.object({ password: z.string() }).parse(req.body), u = await User.findByPk(req.user.id);
  if (u.role !== 'customer') return res.status(400).json({ error: 'Team accounts are removed by an owner.' });
  if (!(await bcrypt.compare(password, u.passwordHash))) return res.status(400).json({ error: 'Password is incorrect.' });
  await Appointment.update({ status: 'cancelled', cancelReason: 'Account deleted' }, { where: { customerId: u.id, status: ['pending', 'confirmed'], startsAt: { [Op.gt]: new Date() } } });
  await Notification.destroy({ where: { UserId: u.id } });
  await u.update({ name: 'Deleted user', email: `deleted-${u.id}@invalid.local`, phone: null, internalNotes: null, tags: [], blocked: true, totpEnabled: false, totpSecret: null, calendarToken: null,
    passwordHash: await bcrypt.hash(randomBytes(16).toString('hex'), 10) });
  res.json({ ok: true });
});
r.post('/logout-all', requireAuth, async (req, res) => { // every other device is signed out; this one gets a fresh token
  const u = await User.findByPk(req.user.id); await u.increment('tokenVersion'); await u.reload(); res.json({ token: signToken(u) });
});
r.get('/login-history', requireAuth, async (req, res) => res.json(await LoginEvent.findAll({ where: { UserId: req.user.id }, order: [['createdAt', 'DESC']], limit: 10, attributes: ['id', 'ip', 'userAgent', 'createdAt'] })));
export default r;
