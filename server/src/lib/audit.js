import { AuditLog } from '../db.js';
export const audit = (req, action, entity, entityId, meta) =>
  AuditLog.create({ OrganizationId: req.user.orgId, UserId: req.user.id, action, entity, entityId: entityId ? String(entityId) : null, meta }).catch(() => {});
