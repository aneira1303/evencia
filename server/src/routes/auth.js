import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { Organization, User, LoginEvent } from '../db.js';
import { signToken, requireAuth } from '../auth.js';
import { verifyTotp } from '../lib/totp.js';

const r = Router();
const pw = z.string().min(8, 'Password needs at least 8 characters');
const safe = (u) => ({ id: u.id, name: u.name, email: u.email, role: u.role, OrganizationId: u.OrganizationId });
const slugify = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// Create a new tenant + its owner
r.post('/register-org', async (req, res) => {
  const b = z.object({ orgName: z.string().min(2), name: z.string().min(2), email: z.string().email(),
    password: pw, utcOffsetMin: z.number().int().default(0) }).parse(req.body);
  let slug = slugify(b.orgName), n = 1;
  while (await Organization.findOne({ where: { slug } })) slug = `${slugify(b.orgName)}-${++n}`;
  const org = await Organization.create({ name: b.orgName, slug, utcOffsetMin: b.utcOffsetMin });
  const user = await User.create({ name: b.name, email: b.email.toLowerCase(), role: 'owner',
    passwordHash: await bcrypt.hash(b.password, 10), OrganizationId: org.id });
  res.status(201).json({ token: signToken(user), user: safe(user), org: { name: org.name, slug } });
});

// Customer self-signup under an existing tenant
r.post('/register', async (req, res) => {
  const b = z.object({ orgSlug: z.string(), name: z.string().min(2), email: z.string().email(), password: pw }).parse(req.body);
  const org = await Organization.findOne({ where: { slug: b.orgSlug } });
  if (!org) return res.status(404).json({ error: 'We could not find that organization.' });
  if (await User.findOne({ where: { OrganizationId: org.id, email: b.email.toLowerCase() } }))
    return res.status(409).json({ error: 'That email already has an account. Sign in instead.' });
  const user = await User.create({ name: b.name, email: b.email.toLowerCase(), role: 'customer',
    passwordHash: await bcrypt.hash(b.password, 10), OrganizationId: org.id });
  res.status(201).json({ token: signToken(user), user: safe(user), org: { name: org.name, slug: org.slug } });
});

r.post('/login', async (req, res) => {
  const b = z.object({ orgSlug: z.string(), email: z.string().email(), password: z.string(), code: z.string().optional() }).parse(req.body);
  const org = await Organization.findOne({ where: { slug: b.orgSlug } });
  const user = org && await User.findOne({ where: { OrganizationId: org.id, email: b.email.toLowerCase() } });
  if (user?.lockedUntil && user.lockedUntil > new Date()) return res.status(429).json({ error: `Too many attempts. Try again in ${Math.ceil((user.lockedUntil - Date.now()) / 60000)} minutes.` });
  const fail = async (msg, extra = {}) => {
    if (user) { const n = (user.failedLogins || 0) + 1; await user.update(n >= 5 ? { failedLogins: 0, lockedUntil: new Date(Date.now() + 15 * 60000) } : { failedLogins: n }); }
    return res.status(401).json({ error: msg, ...extra });
  };
  if (!user || !(await bcrypt.compare(b.password, user.passwordHash))) return fail('Email or password is incorrect.');
  if (user.totpEnabled) {
    if (!b.code) return res.status(401).json({ error: 'Enter your authentication code.', needs2fa: true });
    if (!verifyTotp(user.totpSecret, b.code)) return fail('That authentication code is not correct.', { needs2fa: true });
  }
  if (user.failedLogins) await user.update({ failedLogins: 0 });
  LoginEvent.create({ UserId: user.id, OrganizationId: org.id, ip: req.ip, userAgent: String(req.get('user-agent') || '').slice(0, 200) }).catch(() => {});
  res.json({ token: signToken(user), user: safe(user), org: { name: org.name, slug: org.slug } });
});

r.get('/me', requireAuth, async (req, res) => {
  const user = await User.findByPk(req.user.id);
  const org = await Organization.findByPk(req.user.orgId);
  res.json({ user: safe(user), org: { name: org.name, slug: org.slug, utcOffsetMin: org.utcOffsetMin, currency: org.currency, bannerText: org.bannerText, taxPct: Number(org.taxPct) } });
});

export default r;
