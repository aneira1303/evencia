import { randomBytes, randomUUID } from 'crypto';
import { sequelize, Appointment, User, Event, Coupon, Waitlist, ServiceAddon, ServiceQuestion, Resource, GiftCard, CustomerPackage, Package } from '../db.js';
import { validateSlot, resourceBusy, eligibleStaffIds, fmtLocal, localDate } from './schedule.js';
import { notify } from './notify.js';
import { render } from './templates.js';
import { bookingLimitError } from './plans.js';
import { emit } from './webhooks.js';

const CLIENT = () => process.env.CLIENT_ORIGIN || 'http://localhost:5173';

// One booking, or a series (every 7/14/28 days). All-or-nothing, serialised per staff member.
export function createBookings({ org, service, staffId, startsAt, customerId, eventId, notes, couponCode, giftCode, packageId, addonIds = [], answers = [], resourceId, repeat = 1, everyDays = 7, source = 'admin', enforcePolicy = true }) {
  return sequelize.transaction(async (t) => {
    const customer = await User.findByPk(customerId, { transaction: t });
    if (enforcePolicy && customer?.blocked) return { code: 403, error: 'This account cannot book online. Please contact us.' };
    if (packageId && (couponCode || giftCode)) return { code: 400, error: 'Package credit cannot be combined with a coupon or gift card.' };
    const staff = await User.findOne({ where: { id: staffId, OrganizationId: org.id, role: ['owner', 'admin', 'staff'] }, transaction: t, lock: t.LOCK.UPDATE });
    if (!staff) return { code: 404, error: 'Team member not found.' };
    if (eventId && !(await Event.findOne({ where: { id: eventId, OrganizationId: org.id }, transaction: t }))) return { code: 404, error: 'Event not found.' };
    if (resourceId && !(await Resource.findOne({ where: { id: resourceId, OrganizationId: org.id, active: true }, transaction: t }))) return { code: 404, error: 'Room not found.' };
    const limit = await bookingLimitError(org, repeat, t); if (limit) return { code: 402, error: limit };
    const starts = Array.from({ length: repeat }, (_, i) => new Date(startsAt.getTime() + i * everyDays * 86400000));
    for (const s of starts) {
      const suffix = repeat > 1 ? ` (${fmtLocal(s, org.utcOffsetMin)})` : '';
      const err = await validateSlot({ org, service, staffId, start: s, t, enforcePolicy });
      if (err) return { code: 409, error: err + suffix };
      if (resourceId && await resourceBusy(org.id, resourceId, s, new Date(s.getTime() + service.durationMin * 60000), t)) return { code: 409, error: 'That room is already booked at that time.' + suffix };
    }
    const qs = await ServiceQuestion.findAll({ where: { ServiceId: service.id, OrganizationId: org.id }, transaction: t });
    const given = new Map(answers.map((a) => [a.questionId, String(a.answer ?? '').slice(0, 500)]));
    for (const q of qs) if (q.required && !given.get(q.id)?.trim()) return { code: 400, error: `Please answer: ${q.label}` };
    const answersOut = qs.filter((q) => given.get(q.id)?.trim()).map((q) => ({ q: q.label, a: given.get(q.id) }));
    let addons = [];
    if (addonIds.length) {
      const rows = await ServiceAddon.findAll({ where: { id: addonIds, ServiceId: service.id, OrganizationId: org.id, active: true }, transaction: t });
      if (rows.length !== new Set(addonIds).size) return { code: 400, error: 'One of the extras is no longer available.' };
      addons = rows.map((a) => ({ name: a.name, price: Number(a.price) }));
    }
    const subtotal = Number(service.price) + addons.reduce((n, a) => n + a.price, 0);
    let pack = null;
    if (packageId) {
      pack = await CustomerPackage.findOne({ where: { id: packageId, customerId, OrganizationId: org.id }, transaction: t, lock: t.LOCK.UPDATE });
      const pkg = pack && await Package.findByPk(pack.PackageId, { transaction: t });
      if (!pack || pack.remaining < repeat || (pack.expiresAt && pack.expiresAt < new Date()) || (pkg?.ServiceId && pkg.ServiceId !== service.id)) return { code: 400, error: 'That package cannot be used for this booking.' };
    }
    // Loyalty tier discount (automatic) or coupon, whichever is larger
    let tierPct = 0, tierLabel = null;
    if (org.loyalty?.enabled && !pack) {
      const visits = await Appointment.count({ where: { OrganizationId: org.id, customerId, status: 'completed' }, transaction: t });
      if (visits >= Number(org.loyalty.goldVisits)) { tierPct = Number(org.loyalty.goldPct); tierLabel = 'GOLD'; }
      else if (visits >= Number(org.loyalty.silverVisits)) { tierPct = Number(org.loyalty.silverPct); tierLabel = 'SILVER'; }
    }
    let discount = 0, code = null, couponPct = 0, coupon = null;
    if (couponCode) {
      coupon = await Coupon.findOne({ where: { OrganizationId: org.id, code: couponCode.toUpperCase(), active: true }, transaction: t, lock: t.LOCK.UPDATE });
      if (!coupon || (coupon.expiresAt && coupon.expiresAt < new Date()) || (coupon.maxUses != null && coupon.used >= coupon.maxUses)) return { code: 400, error: 'That coupon is not valid.' };
      couponPct = coupon.percentOff;
    }
    discount = +(subtotal * Math.max(couponPct, tierPct) / 100).toFixed(2);
    if (coupon && couponPct >= tierPct) { code = coupon.code; await coupon.increment('used', { transaction: t }); } else if (tierPct > 0) code = `${tierLabel} MEMBER`;
    let gift = null, balance = 0;
    if (giftCode) {
      gift = await GiftCard.findOne({ where: { OrganizationId: org.id, code: giftCode.toUpperCase(), active: true }, transaction: t, lock: t.LOCK.UPDATE });
      if (!gift || (gift.expiresAt && gift.expiresAt < new Date()) || Number(gift.balance) <= 0) return { code: 400, error: 'That gift card is not valid.' };
      balance = Number(gift.balance);
    }
    const total = pack ? 0 : subtotal - discount, status = service.requiresApproval && enforcePolicy ? 'pending' : 'confirmed';
    const recurrenceId = repeat > 1 ? randomUUID() : null, appts = [];
    for (const s of starts) {
      const applied = +Math.min(balance, total).toFixed(2); balance = +(balance - applied).toFixed(2);
      appts.push(await Appointment.create({
        startsAt: s, endsAt: new Date(s.getTime() + service.durationMin * 60000), notes, status, addons, answers: answersOut, amount: total, discount: pack ? 0 : discount, couponCode: pack ? null : code,
        giftCode: gift?.code || null, giftApplied: applied, paymentStatus: pack || (total > 0 && applied >= total) ? 'paid' : 'unpaid', recurrenceId, source,
        manageToken: randomBytes(12).toString('hex'), OrganizationId: org.id, ServiceId: service.id, staffId, customerId, EventId: eventId || null, ResourceId: resourceId || null, CustomerPackageId: pack?.id || null,
      }, { transaction: t }));
    }
    if (gift) await gift.update({ balance }, { transaction: t });
    if (pack) await pack.update({ remaining: pack.remaining - repeat }, { transaction: t });
    return { code: 201, appts, staff };
  });
}

// "Any available team member": try each eligible person until one is free.
export async function createBookingsAny(args) {
  for (const staffId of await eligibleStaffIds(args.org, args.service)) {
    const r = await createBookings({ ...args, staffId });
    if (r.code === 201 || r.code !== 409) return r;
  }
  return { code: 409, error: 'No team member is free at that time. Pick another time.' };
}

export async function announceBooking(org, service, staff, appts, customerId) {
  const cu = await User.findByPk(customerId, { attributes: ['name'] });
  const when = appts.map((a) => fmtLocal(a.startsAt, org.utcOffsetMin)).join(', '), pending = appts[0].status === 'pending';
  const vars = { service: service.name, staff: staff.name, when, customer: cu?.name || '', org: org.name };
  const c = render(org, pending ? 'booking_pending' : 'booking_confirmed', vars);
  await notify(org.id, customerId, c.title, `${c.body}\nManage your booking: ${CLIENT()}/m/${appts[0].manageToken}`, { type: 'booking', link: '/' });
  if (staff.id !== customerId) { const m = render(org, pending ? 'booking_approval' : 'booking_new', vars); await notify(org.id, staff.id, m.title, m.body, { type: 'booking', link: '/' }); }
  emit(org.id, 'booking.created', { ids: appts.map((a) => a.id), service: service.name, staffId: staff.id, customerId, startsAt: appts[0].startsAt, status: appts[0].status });
}

export async function notifyWaitlist(org, staffId, start) {
  const date = localDate(start, org.utcOffsetMin), where = { OrganizationId: org.id, staffId, date };
  const rows = await Waitlist.findAll({ where }), m = render(org, 'waitlist_open', { date });
  for (const w of rows) await notify(org.id, w.customerId, m.title, m.body, { type: 'waitlist', link: '/book' });
  if (rows.length) await Waitlist.destroy({ where });
}

// Give a package credit back when a booking that used one is cancelled.
export async function restorePackage(a) { if (a.CustomerPackageId) await CustomerPackage.increment('remaining', { by: 1, where: { id: a.CustomerPackageId } }); }
