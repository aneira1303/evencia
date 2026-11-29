import { requireAuth, requireRole } from '../auth.js';
import { audit } from './audit.js';

const ALL = ['owner', 'admin', 'staff', 'customer'];

// Tenant-scoped CRUD with role gates and audit logging.
export function crud(r, path, Model, schema, { read = ALL, write = ['owner', 'admin'], include, where = () => ({}), order = [['createdAt', 'DESC']], check } = {}) {
  const org = (req) => req.user.orgId, W = requireRole(...write);
  r.get(path, requireAuth, requireRole(...read), async (req, res) =>
    res.json(await Model.findAll({ where: { ...where(req), OrganizationId: org(req) }, include, order })));
  r.post(path, requireAuth, W, async (req, res) => {
    const data = schema.parse(req.body);
    const bad = check && await check(req, data); if (bad) return res.status(400).json({ error: bad });
    const row = await Model.create({ ...data, OrganizationId: org(req) });
    audit(req, 'create', Model.name, row.id); res.status(201).json(row);
  });
  r.put(`${path}/:id`, requireAuth, W, async (req, res) => {
    const row = await Model.findOne({ where: { id: req.params.id, OrganizationId: org(req) } });
    if (!row) return res.status(404).json({ error: 'Not found.' });
    await row.update(schema.partial().parse(req.body)); audit(req, 'update', Model.name, row.id); res.json(row);
  });
  r.delete(`${path}/:id`, requireAuth, W, async (req, res) => {
    const n = await Model.destroy({ where: { id: req.params.id, OrganizationId: org(req) } });
    if (n) audit(req, 'delete', Model.name, req.params.id); res.status(n ? 204 : 404).end();
  });
}
