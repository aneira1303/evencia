import jwt from 'jsonwebtoken';
import { User } from './db.js';

const secret = () => process.env.JWT_SECRET || 'dev-secret';
export const signToken = (u) => jwt.sign({ uid: u.id, org: u.OrganizationId, role: u.role, tv: u.tokenVersion || 0 }, secret(), { expiresIn: '7d' });

export async function requireAuth(req, res, next) {
  let p; try { p = jwt.verify((req.headers.authorization || '').replace('Bearer ', ''), secret()); } catch { return res.status(401).json({ error: 'Please sign in again.' }); }
  const u = await User.findByPk(p.uid, { attributes: ['id', 'tokenVersion'] });
  if (!u || (u.tokenVersion || 0) !== (p.tv || 0)) return res.status(401).json({ error: 'Please sign in again.' });
  req.user = { id: p.uid, orgId: p.org, role: p.role }; next();
}

export const requireRole = (...roles) => (req, res, next) =>
  roles.includes(req.user.role) ? next() : res.status(403).json({ error: 'You do not have access to this.' });

export const isManager = (r) => r === 'owner' || r === 'admin';
export const isTeam = (r) => r !== 'customer';
export const verifyToken = (t) => jwt.verify(t, secret());
