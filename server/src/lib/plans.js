import { Op } from 'sequelize';
import { User, Appointment } from '../db.js';

// Plan limits are enforced server-side. There is no billing here: owners switch plans in the app.
export const PLANS = {
  free: { label: 'Free', staff: 3, bookingsPerMonth: 100, price: 0 },
  pro: { label: 'Pro', staff: 15, bookingsPerMonth: 2000, price: 1999 },
  business: { label: 'Business', staff: 1000, bookingsPerMonth: 100000, price: 5999 },
};
export const limits = (org) => PLANS[org.plan] || PLANS.free;

export async function usage(org, t) {
  const m = new Date(); m.setUTCDate(1); m.setUTCHours(0, 0, 0, 0);
  return {
    staff: await User.count({ where: { OrganizationId: org.id, role: ['owner', 'admin', 'staff'] }, transaction: t }),
    bookings: await Appointment.count({ where: { OrganizationId: org.id, createdAt: { [Op.gte]: m } }, transaction: t }),
  };
}
export async function staffLimitError(org) {
  const u = await usage(org), l = limits(org);
  return u.staff >= l.staff ? `Your ${l.label} plan allows ${l.staff} team members. Upgrade to add more.` : null;
}
export async function bookingLimitError(org, add, t) {
  const u = await usage(org, t), l = limits(org);
  return u.bookings + add > l.bookingsPerMonth ? `This organization reached its monthly limit of ${l.bookingsPerMonth} bookings.` : null;
}
