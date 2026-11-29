import { Op } from 'sequelize';
import { Appointment, Service, Organization, User } from './db.js';
import { notify } from './lib/notify.js';
import { render } from './lib/templates.js';
import { fmtLocal } from './lib/schedule.js';

const H = 3600000, CLIENT = () => process.env.CLIENT_ORIGIN || 'http://localhost:5173';

// Reminders at each configured lead time (e.g. 24h and 2h before). Only the nearest applicable one is sent.
async function reminders(orgs, now) {
  for (const org of orgs) {
    const leads = [...(org.reminderHours || [24])].map(Number).filter(Boolean).sort((a, b) => a - b); if (!leads.length) continue;
    const due = await Appointment.findAll({ where: { OrganizationId: org.id, status: 'confirmed', startsAt: { [Op.gt]: new Date(now), [Op.lte]: new Date(now + leads.at(-1) * H) } },
      include: [Service, { model: User, as: 'staff', attributes: ['name'] }] });
    for (const a of due) {
      const sent = a.remindersSent || [], target = leads.find((h) => a.startsAt - now <= h * H);
      if (!target || sent.includes(target)) continue;
      const m = render(org, 'reminder', { service: a.Service.name, staff: a.staff.name, when: fmtLocal(a.startsAt, org.utcOffsetMin), org: org.name });
      await notify(org.id, a.customerId, m.title, m.body + (a.manageToken ? `\nManage: ${CLIENT()}/m/${a.manageToken}` : ''), { type: 'reminder', link: '/' });
      await a.update({ remindersSent: [...new Set([...sent, ...leads.filter((h) => h >= target)])] });
    }
  }
}

// Ask for a review some hours after a completed visit.
async function followUps(orgs, now) {
  for (const org of orgs) {
    if (!org.followUpHours) continue;
    const rows = await Appointment.findAll({ where: { OrganizationId: org.id, status: 'completed', followUpSentAt: null, endsAt: { [Op.lte]: new Date(now - org.followUpHours * H), [Op.gt]: new Date(now - 7 * 24 * H) } }, include: [Service] });
    for (const a of rows) {
      const m = render(org, 'followup', { service: a.Service.name, org: org.name });
      await notify(org.id, a.customerId, m.title, m.body, { type: 'followup', link: '/' }); await a.update({ followUpSentAt: new Date() });
    }
  }
}

// Monday-morning summary for owners and admins.
async function digests(orgs, now) {
  for (const org of orgs) {
    const local = new Date(now + org.utcOffsetMin * 60000);
    if (!org.weeklyDigest || local.getUTCDay() !== 1 || local.getUTCHours() < 8 || (org.lastDigestAt && now - org.lastDigestAt < 6 * 24 * H)) continue;
    const rows = await Appointment.findAll({ where: { OrganizationId: org.id, startsAt: { [Op.gte]: new Date(now - 7 * 24 * H), [Op.lt]: new Date(now) } }, attributes: ['status', 'amount', 'paymentStatus'] });
    const paid = rows.filter((a) => a.paymentStatus === 'paid').reduce((n, a) => n + Number(a.amount), 0);
    const fresh = await User.count({ where: { OrganizationId: org.id, role: 'customer', createdAt: { [Op.gte]: new Date(now - 7 * 24 * H) } } });
    const body = `Last 7 days: ${rows.length} bookings, ${rows.filter((a) => a.status === 'completed').length} completed, ${rows.filter((a) => a.status === 'noshow').length} no-shows, ${rows.filter((a) => a.status === 'cancelled').length} cancelled. Collected ${paid.toFixed(2)} ${org.currency}. ${fresh} new customers.`;
    for (const u of await User.findAll({ where: { OrganizationId: org.id, role: ['owner', 'admin'] } })) await notify(org.id, u.id, `Weekly summary for ${org.name}`, body, { type: 'digest', link: '/dashboard' });
    await org.update({ lastDigestAt: new Date() });
  }
}

// Each morning (7 to 10 local time) tell team members what is on today.
async function agendas(orgs, now) {
  for (const org of orgs) {
    const local = new Date(now + org.utcOffsetMin * 60000), hr = local.getUTCHours(); if (hr < 7 || hr >= 10) continue;
    const day = local.toISOString().slice(0, 10), s0 = new Date(Date.parse(`${day}T00:00:00Z`) - org.utcOffsetMin * 60000);
    for (const u of await User.findAll({ where: { OrganizationId: org.id, role: ['owner', 'admin', 'staff'] } })) {
      if (u.lastAgendaOn === day) continue;
      const rows = await Appointment.findAll({ where: { OrganizationId: org.id, staffId: u.id, status: ['pending', 'confirmed'], startsAt: { [Op.gte]: s0, [Op.lt]: new Date(+s0 + 864e5) } },
        include: [Service, { model: User, as: 'customer', attributes: ['name'] }], order: [['startsAt', 'ASC']] });
      await u.update({ lastAgendaOn: day }); if (!rows.length) continue;
      await notify(org.id, u.id, `Your day: ${rows.length} booking${rows.length > 1 ? 's' : ''}`, rows.map((a) => `${fmtLocal(a.startsAt, org.utcOffsetMin).slice(11)}  ${a.Service.name} (${a.customer.name})`).join('\n'), { type: 'agenda', link: '/agenda' });
    }
  }
}

export function startJobs() {
  const run = async () => {
    try { const orgs = await Organization.findAll(), now = Date.now(); await reminders(orgs, now); await followUps(orgs, now); await digests(orgs, now); await agendas(orgs, now); }
    catch (e) { console.error('background job failed:', e.message); }
  };
  setInterval(run, 10 * 60 * 1000); run();
}
