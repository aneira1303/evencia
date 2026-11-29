import { Op } from 'sequelize';
import { Appointment, Availability, AvailabilityOverride, TimeOff, Holiday, User } from '../db.js';

export const MIN = 60000;
const live = { [Op.ne]: 'cancelled' };
export const dayStart = (date, off) => new Date(Date.parse(`${date}T00:00:00Z`) - off * MIN);
export const localDate = (d, off) => new Date(d.getTime() + off * MIN).toISOString().slice(0, 10);
export const fmtLocal = (d, off) => new Date(d.getTime() + off * MIN).toISOString().slice(0, 16).replace('T', ' ');
export const assignedStaff = async (service, t) => (await service.getStaff({ attributes: ['id'], transaction: t })).map((x) => x.id);

// Is this staff member unavailable for [start,end)? Handles time off, buffers and group capacity.
async function isTaken(orgId, staffId, start, end, svc, t, excludeId) {
  const skip = excludeId ? { id: { [Op.ne]: excludeId } } : {};
  if (await TimeOff.findOne({ where: { OrganizationId: orgId, staffId, status: 'approved', startsAt: { [Op.lt]: end }, endsAt: { [Op.gt]: start } }, transaction: t })) return true;
  const pad = svc.bufferMin * MIN;
  const overlap = { OrganizationId: orgId, staffId, status: live, ...skip,
    startsAt: { [Op.lt]: new Date(end.getTime() + pad) }, endsAt: { [Op.gt]: new Date(start.getTime() - pad) } };
  if (svc.capacity > 1) {
    const n = await Appointment.count({ where: { OrganizationId: orgId, staffId, ServiceId: svc.id, startsAt: start, status: live, ...skip }, transaction: t });
    if (n >= svc.capacity) return true;
    return !!(await Appointment.findOne({ where: { ...overlap, [Op.not]: { ServiceId: svc.id, startsAt: start } }, transaction: t }));
  }
  return !!(await Appointment.findOne({ where: overlap, transaction: t }));
}

// Returns an error message, or null when the booking is allowed.
export async function validateSlot({ org, service, staffId, start, t, excludeId, enforcePolicy = true }) {
  const assigned = await assignedStaff(service, t);
  if (assigned.length && !assigned.includes(staffId)) return 'That team member does not offer this service.';
  const now = Date.now();
  if (start.getTime() <= now) return 'Pick a time in the future.';
  if (enforcePolicy) {
    if (start.getTime() < now + org.minNoticeHours * 3600000) return `Bookings need at least ${org.minNoticeHours} hours notice.`;
    if (start.getTime() > now + org.maxAdvanceDays * 86400000) return `Bookings open up to ${org.maxAdvanceDays} days ahead.`;
  }
  if (await Holiday.findOne({ where: { OrganizationId: org.id, date: localDate(start, org.utcOffsetMin) }, transaction: t })) return 'We are closed on that date.';
  const end = new Date(start.getTime() + service.durationMin * MIN);
  const d = new Date(start.getTime() + org.utcOffsetMin * MIN), lm = d.getUTCHours() * 60 + d.getUTCMinutes();
  const ov = await AvailabilityOverride.findOne({ where: { OrganizationId: org.id, staffId, date: localDate(start, org.utcOffsetMin) }, transaction: t });
  const w = ov ? (!ov.closed && ov.startMin <= lm && ov.endMin >= lm + service.durationMin)
    : await Availability.findOne({ where: { staffId, OrganizationId: org.id, weekday: d.getUTCDay(), startMin: { [Op.lte]: lm }, endMin: { [Op.gte]: lm + service.durationMin } }, transaction: t });
  if (!w) return 'That team member is not working at that time.';
  if (await isTaken(org.id, staffId, start, end, service, t, excludeId)) return 'That slot is no longer available. Pick another time.';
  return null;
}

export async function freeSlots(org, service, staffId, date, enforcePolicy = true) {
  const assigned = await assignedStaff(service);
  if (assigned.length && !assigned.includes(staffId)) return [];
  if (await Holiday.findOne({ where: { OrganizationId: org.id, date } })) return [];
  const ov = await AvailabilityOverride.findOne({ where: { OrganizationId: org.id, staffId, date } });
  if (ov?.closed) return [];
  const s0 = dayStart(date, org.utcOffsetMin), weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  const dayEnd = new Date(s0.getTime() + 86400000);
  const [wins, busy, offs] = await Promise.all([
    Availability.findAll({ where: { OrganizationId: org.id, staffId, weekday } }),
    Appointment.findAll({ where: { OrganizationId: org.id, staffId, status: live, startsAt: { [Op.lt]: new Date(dayEnd.getTime() + 3600000) }, endsAt: { [Op.gt]: new Date(s0.getTime() - 3600000) } } }),
    TimeOff.findAll({ where: { OrganizationId: org.id, staffId, status: 'approved', startsAt: { [Op.lt]: dayEnd }, endsAt: { [Op.gt]: s0 } } }),
  ]);
  const pad = service.bufferMin * MIN, now = Date.now(), cap = service.capacity || 1, out = [];
  const minAt = enforcePolicy ? now + org.minNoticeHours * 3600000 : now, maxAt = enforcePolicy ? now + org.maxAdvanceDays * 86400000 : Infinity;
  for (const w of (ov ? [{ startMin: ov.startMin, endMin: ov.endMin }] : wins))
    for (let m = w.startMin; m + service.durationMin <= w.endMin; m += service.durationMin) {
      const s = new Date(s0.getTime() + m * MIN), e = new Date(s.getTime() + service.durationMin * MIN);
      if (s.getTime() <= minAt || s.getTime() > maxAt) continue;
      if (offs.some((o) => o.startsAt < e && o.endsAt > s)) continue;
      const ov = busy.filter((a) => a.startsAt < new Date(e.getTime() + pad) && a.endsAt > new Date(s.getTime() - pad));
      const same = ov.filter((a) => a.ServiceId === service.id && +a.startsAt === +s).length;
      if (ov.length - same === 0 && same < cap) out.push(s.toISOString());
    }
  return out.sort();
}

// ---- v4: any-available-staff, rooms, next available
export async function eligibleStaffIds(org, service) {
  const assigned = await assignedStaff(service);
  const where = { OrganizationId: org.id, role: ['owner', 'admin', 'staff'] }; if (assigned.length) where.id = assigned;
  const users = await User.findAll({ where, attributes: ['id'], include: [{ model: Availability, required: true, attributes: [] }] });
  return [...new Set(users.map((u) => u.id))];
}
export const resourceBusy = async (orgId, resourceId, start, end, t, excludeId) => !!(await Appointment.findOne({
  where: { OrganizationId: orgId, ResourceId: resourceId, status: live, ...(excludeId ? { id: { [Op.ne]: excludeId } } : {}), startsAt: { [Op.lt]: end }, endsAt: { [Op.gt]: start } }, transaction: t }));

// Free times for one person, or for "any" team member, optionally also requiring a free room.
export async function slotsFor(org, service, staffId, date, enforce = true, resourceId = null) {
  let slots;
  if (staffId === 'any') {
    const ids = await eligibleStaffIds(org, service);
    slots = [...new Set((await Promise.all(ids.map((id) => freeSlots(org, service, id, date, enforce)))).flat())].sort();
  } else slots = await freeSlots(org, service, staffId, date, enforce);
  if (resourceId && slots.length) {
    const s0 = dayStart(date, org.utcOffsetMin);
    const busy = await Appointment.findAll({ where: { OrganizationId: org.id, ResourceId: resourceId, status: live, startsAt: { [Op.lt]: new Date(s0.getTime() + 86400000) }, endsAt: { [Op.gt]: s0 } } });
    slots = slots.filter((iso) => { const s = new Date(iso), e = new Date(s.getTime() + service.durationMin * MIN); return !busy.some((a) => a.startsAt < e && a.endsAt > s); });
  }
  return slots;
}
export async function nextSlots(org, service, staffId, enforce = true, resourceId = null, max = 6, days = 30) {
  const out = []; let d = localDate(new Date(), org.utcOffsetMin);
  for (let i = 0; i < days && out.length < max; i++) {
    out.push(...(await slotsFor(org, service, staffId, d, enforce, resourceId)));
    d = new Date(Date.parse(`${d}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
  }
  return out.slice(0, max);
}
