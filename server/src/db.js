import { Sequelize, DataTypes as T } from 'sequelize';
import { randomBytes } from 'crypto';

// SQLite for local development. Any hosted Postgres (Neon, Render, Supabase...) through DATABASE_URL.
function connect() {
  // Forgive common paste mistakes: surrounding quotes, spaces, or the whole `psql '...'` command from Neon's Connect panel
  const raw = (process.env.DATABASE_URL || '').trim().replace(/^psql\s+/i, '').replace(/^['"]+|['"]+$/g, '').trim();
  if (!raw) return new Sequelize({ dialect: 'sqlite', storage: './dev.sqlite', logging: false });
  let u; try { u = new URL(raw); if (!/^postgres(ql)?:$/.test(u.protocol)) throw new Error('not postgres'); } catch {
    throw new Error('DATABASE_URL is not a valid Postgres address. Paste only the postgresql://user:password@host/dbname address from Neon: no psql, no quotes, no < > around it.');
  }
  const neon = /neon\.tech$/.test(u.hostname);
  const ssl = process.env.DB_SSL === 'true' || u.searchParams.get('sslmode') === 'require' || neon;
  ['sslmode', 'channel_binding'].forEach((k) => u.searchParams.delete(k)); // SSL is set explicitly below
  return new Sequelize(u.toString(), {
    logging: false,
    dialectOptions: { ...(ssl ? { ssl: { require: true, rejectUnauthorized: neon } } : {}), keepAlive: true },
    // Databases that scale to zero (Neon) drop idle connections: recycle them quickly and retry once when one was already closed
    pool: { max: 8, min: 0, idle: 10000, acquire: 30000, evict: 5000 },
    retry: { max: 2, match: ['Connection terminated', 'ECONNRESET', 'ETIMEDOUT', 'EPIPE', 'SequelizeConnectionError', 'SequelizeConnectionRefusedError'] },
  });
}
export const sequelize = connect();

const id = { type: T.UUID, defaultValue: T.UUIDV4, primaryKey: true };
const def = (name, attrs, opts) => sequelize.define(name, { id, ...attrs }, opts);

export const Organization = def('Organization', {
  name: { type: T.STRING, allowNull: false }, slug: { type: T.STRING, allowNull: false, unique: true },
  utcOffsetMin: { type: T.INTEGER, defaultValue: 0 }, plan: { type: T.STRING, defaultValue: 'free' },
  currency: { type: T.STRING, defaultValue: 'INR' },
  minNoticeHours: { type: T.INTEGER, defaultValue: 0 },      // customers must book this far ahead
  maxAdvanceDays: { type: T.INTEGER, defaultValue: 180 },    // ...but not further than this
  cancelWindowHours: { type: T.INTEGER, defaultValue: 0 },   // customers can't cancel/reschedule inside this
  brandColor: T.STRING, logoUrl: T.STRING, welcomeText: T.STRING,
  noShowLimit: { type: T.INTEGER, defaultValue: 0 },         // auto-block after this many no-shows (0 = off)
  reminderHours: { type: T.JSON, defaultValue: [24] }, followUpHours: { type: T.INTEGER, defaultValue: 24 },
  weeklyDigest: { type: T.BOOLEAN, defaultValue: true }, templates: { type: T.JSON, defaultValue: {} }, lastDigestAt: T.DATE,
  bannerText: T.STRING, taxPct: { type: T.DECIMAL(5, 2), defaultValue: 0 }, quoteSeq: { type: T.INTEGER, defaultValue: 0 }, invoiceSeq: { type: T.INTEGER, defaultValue: 0 },
  loyalty: { type: T.JSON, defaultValue: { enabled: false, silverVisits: 5, silverPct: 5, goldVisits: 10, goldPct: 10 } },
});

export const User = def('User', {
  name: { type: T.STRING, allowNull: false }, email: { type: T.STRING, allowNull: false },
  passwordHash: { type: T.STRING, allowNull: false },
  role: { type: T.ENUM('owner', 'admin', 'staff', 'customer'), defaultValue: 'customer' },
  phone: T.STRING, tags: { type: T.JSON, defaultValue: [] }, internalNotes: T.TEXT, notifyEmail: { type: T.BOOLEAN, defaultValue: true },
  resetTokenHash: T.STRING, resetExpires: T.DATE,
  notifyPrefs: { type: T.JSON, defaultValue: {} }, quietStart: T.INTEGER, quietEnd: T.INTEGER, calendarToken: T.STRING,
  totpSecret: T.STRING, totpEnabled: { type: T.BOOLEAN, defaultValue: false }, failedLogins: { type: T.INTEGER, defaultValue: 0 }, lockedUntil: T.DATE,
  blocked: { type: T.BOOLEAN, defaultValue: false }, commissionPct: { type: T.DECIMAL(5, 2), defaultValue: 0 }, tokenVersion: { type: T.INTEGER, defaultValue: 0 }, lastAgendaOn: T.STRING,
}, { indexes: [{ unique: true, fields: ['OrganizationId', 'email'] }] });

export const Service = def('Service', {
  name: { type: T.STRING, allowNull: false }, description: T.TEXT, category: T.STRING,
  durationMin: { type: T.INTEGER, allowNull: false }, bufferMin: { type: T.INTEGER, defaultValue: 0 },
  capacity: { type: T.INTEGER, defaultValue: 1 }, // >1 = group session
  color: { type: T.STRING, defaultValue: '#6d3df2' }, requiresApproval: { type: T.BOOLEAN, defaultValue: false },
  price: { type: T.DECIMAL(10, 2), defaultValue: 0 }, active: { type: T.BOOLEAN, defaultValue: true },
});

export const Event = def('Event', {
  name: { type: T.STRING, allowNull: false }, venue: T.STRING, description: T.TEXT,
  budget: { type: T.DECIMAL(12, 2), defaultValue: 0 }, capacity: T.INTEGER,
  status: { type: T.ENUM('planning', 'live', 'completed', 'cancelled'), defaultValue: 'planning' },
  startsAt: T.DATE, endsAt: T.DATE,
});

export const Availability = def('Availability', {
  weekday: { type: T.INTEGER, allowNull: false }, startMin: { type: T.INTEGER, allowNull: false }, endMin: { type: T.INTEGER, allowNull: false },
});

export const Appointment = def('Appointment', {
  startsAt: { type: T.DATE, allowNull: false }, endsAt: { type: T.DATE, allowNull: false },
  status: { type: T.ENUM('pending', 'confirmed', 'cancelled', 'completed', 'noshow'), defaultValue: 'confirmed' },
  notes: T.TEXT,
  paymentStatus: { type: T.ENUM('unpaid', 'paid', 'refunded'), defaultValue: 'unpaid' },
  amount: { type: T.DECIMAL(10, 2), defaultValue: 0 }, discount: { type: T.DECIMAL(10, 2), defaultValue: 0 },
  couponCode: T.STRING, recurrenceId: T.UUID, reminderSentAt: T.DATE, addons: { type: T.JSON, defaultValue: [] },
  manageToken: T.STRING, answers: { type: T.JSON, defaultValue: [] }, giftCode: T.STRING, giftApplied: { type: T.DECIMAL(10, 2), defaultValue: 0 },
  cancelReason: T.STRING, source: { type: T.STRING, defaultValue: 'admin' }, remindersSent: { type: T.JSON, defaultValue: [] }, followUpSentAt: T.DATE,
}, { indexes: [{ fields: ['OrganizationId', 'staffId', 'startsAt'] }] });

export const TimeOff = def('TimeOff', { startsAt: { type: T.DATE, allowNull: false }, endsAt: { type: T.DATE, allowNull: false }, reason: T.STRING, status: { type: T.ENUM('pending', 'approved', 'declined'), defaultValue: 'approved' } });
export const Coupon = def('Coupon', {
  code: { type: T.STRING, allowNull: false }, percentOff: { type: T.INTEGER, allowNull: false },
  maxUses: T.INTEGER, used: { type: T.INTEGER, defaultValue: 0 }, expiresAt: T.DATE, active: { type: T.BOOLEAN, defaultValue: true },
}, { indexes: [{ unique: true, fields: ['OrganizationId', 'code'] }] });
export const Review = def('Review', { rating: { type: T.INTEGER, allowNull: false }, comment: T.TEXT, reply: T.TEXT, hidden: { type: T.BOOLEAN, defaultValue: false } }, { indexes: [{ unique: true, fields: ['AppointmentId'] }] });
export const Task = def('Task', { title: { type: T.STRING, allowNull: false }, done: { type: T.BOOLEAN, defaultValue: false }, dueDate: T.DATE });
export const Waitlist = def('Waitlist', { date: { type: T.STRING, allowNull: false } });
export const Notification = def('Notification', { title: T.STRING, body: T.TEXT, type: { type: T.STRING, defaultValue: 'booking' }, link: T.STRING, read: { type: T.BOOLEAN, defaultValue: false } });
export const AuditLog = def('AuditLog', { action: T.STRING, entity: T.STRING, entityId: T.STRING, meta: T.JSON });
export const ServiceAddon = def('ServiceAddon', { name: { type: T.STRING, allowNull: false }, price: { type: T.DECIMAL(10, 2), defaultValue: 0 }, active: { type: T.BOOLEAN, defaultValue: true } });
export const Guest = def('Guest', { name: { type: T.STRING, allowNull: false }, email: T.STRING, partySize: { type: T.INTEGER, defaultValue: 1 },
  status: { type: T.ENUM('invited', 'confirmed', 'declined', 'checked_in'), defaultValue: 'invited' }, rsvpToken: T.STRING, dietary: T.STRING },
  { hooks: { beforeCreate: (g) => { g.rsvpToken ||= randomBytes(12).toString('hex'); } } });
export const Expense = def('Expense', { title: { type: T.STRING, allowNull: false }, category: T.STRING, amount: { type: T.DECIMAL(12, 2), defaultValue: 0 }, paid: { type: T.BOOLEAN, defaultValue: false } });
export const Holiday = def('Holiday', { date: { type: T.STRING, allowNull: false }, name: T.STRING }, { indexes: [{ unique: true, fields: ['OrganizationId', 'date'] }] });
export const Webhook = def('Webhook', { url: { type: T.STRING, allowNull: false }, secret: T.STRING, events: { type: T.JSON, defaultValue: ['*'] }, active: { type: T.BOOLEAN, defaultValue: true } });
export const Invite = def('Invite', { email: { type: T.STRING, allowNull: false }, role: { type: T.ENUM('admin', 'staff'), defaultValue: 'staff' }, tokenHash: T.STRING, expiresAt: T.DATE, acceptedAt: T.DATE });

export const GiftCard = def('GiftCard', { code: { type: T.STRING, allowNull: false }, initialValue: { type: T.DECIMAL(10, 2), allowNull: false }, balance: { type: T.DECIMAL(10, 2), defaultValue: 0 },
  expiresAt: T.DATE, active: { type: T.BOOLEAN, defaultValue: true }, note: T.STRING },
  { indexes: [{ unique: true, fields: ['OrganizationId', 'code'] }], hooks: { beforeValidate: (g) => { if (!g.code) g.code = 'GIFT-' + randomBytes(4).toString('hex').toUpperCase(); if (g.balance == null || (g.isNewRecord && !Number(g.balance))) g.balance = g.initialValue; } } });
export const Resource = def('Resource', { name: { type: T.STRING, allowNull: false }, kind: { type: T.STRING, defaultValue: 'room' }, capacity: T.INTEGER, active: { type: T.BOOLEAN, defaultValue: true } });
export const ServiceQuestion = def('ServiceQuestion', { label: { type: T.STRING, allowNull: false }, kind: { type: T.ENUM('text', 'yesno', 'choice'), defaultValue: 'text' }, options: T.STRING, required: { type: T.BOOLEAN, defaultValue: false } });
export const Vendor = def('Vendor', { name: { type: T.STRING, allowNull: false }, category: T.STRING, phone: T.STRING, email: T.STRING, notes: T.TEXT });
export const EventSession = def('EventSession', { title: { type: T.STRING, allowNull: false }, startsAt: { type: T.DATE, allowNull: false }, endsAt: T.DATE, location: T.STRING, notes: T.TEXT });
export const ApiKey = def('ApiKey', { name: T.STRING, prefix: T.STRING, keyHash: T.STRING, lastUsedAt: T.DATE });
export const AppointmentNote = def('AppointmentNote', { text: { type: T.TEXT, allowNull: false } });

export const Quote = def('Quote', { number: T.STRING, title: { type: T.STRING, allowNull: false }, clientName: { type: T.STRING, allowNull: false }, clientEmail: T.STRING, items: { type: T.JSON, defaultValue: [] },
  taxPct: { type: T.DECIMAL(5, 2), defaultValue: 0 }, total: { type: T.DECIMAL(12, 2), defaultValue: 0 }, notes: T.TEXT, status: { type: T.ENUM('draft', 'sent', 'accepted', 'declined'), defaultValue: 'draft' },
  token: T.STRING, validUntil: T.DATE, signedName: T.STRING, signedAt: T.DATE, signedIp: T.STRING }, { hooks: { beforeCreate: (q) => { q.token ||= randomBytes(16).toString('hex'); } } });
export const Invoice = def('Invoice', { number: T.STRING, clientName: { type: T.STRING, allowNull: false }, clientEmail: T.STRING, items: { type: T.JSON, defaultValue: [] }, taxPct: { type: T.DECIMAL(5, 2), defaultValue: 0 },
  total: { type: T.DECIMAL(12, 2), defaultValue: 0 }, status: { type: T.ENUM('unpaid', 'paid', 'void'), defaultValue: 'unpaid' }, dueDate: T.DATE, paidAt: T.DATE, notes: T.TEXT });
export const EventTable = def('EventTable', { name: { type: T.STRING, allowNull: false }, seats: { type: T.INTEGER, defaultValue: 8 } });
export const Package = def('Package', { name: { type: T.STRING, allowNull: false }, sessions: { type: T.INTEGER, allowNull: false }, price: { type: T.DECIMAL(10, 2), defaultValue: 0 }, validDays: { type: T.INTEGER, defaultValue: 365 }, active: { type: T.BOOLEAN, defaultValue: true } });
export const CustomerPackage = def('CustomerPackage', { remaining: { type: T.INTEGER, defaultValue: 0 }, expiresAt: T.DATE, pricePaid: { type: T.DECIMAL(10, 2), defaultValue: 0 } });
export const AvailabilityOverride = def('AvailabilityOverride', { date: { type: T.STRING, allowNull: false }, closed: { type: T.BOOLEAN, defaultValue: false }, startMin: T.INTEGER, endMin: T.INTEGER });
export const WebhookDelivery = def('WebhookDelivery', { event: T.STRING, status: T.INTEGER, ok: T.BOOLEAN, payload: T.TEXT });
export const LoginEvent = def('LoginEvent', { ip: T.STRING, userAgent: T.STRING });

for (const M of [User, Service, Event, Availability, Appointment, TimeOff, Coupon, Review, Task, Waitlist, Notification, AuditLog, ServiceAddon, Guest, Expense, Holiday, Webhook, Invite, GiftCard, Resource, ServiceQuestion, Vendor, EventSession, ApiKey, AppointmentNote, Quote, Invoice, EventTable, Package, CustomerPackage, AvailabilityOverride, WebhookDelivery, LoginEvent]) {
  Organization.hasMany(M); M.belongsTo(Organization);
}
Availability.belongsTo(User, { as: 'staff', foreignKey: 'staffId' });
User.hasMany(Availability, { foreignKey: 'staffId' });
TimeOff.belongsTo(User, { as: 'staff', foreignKey: 'staffId' });
Appointment.belongsTo(Service); Appointment.belongsTo(Event);
Appointment.belongsTo(User, { as: 'staff', foreignKey: 'staffId' });
Appointment.belongsTo(User, { as: 'customer', foreignKey: 'customerId' });
Event.hasMany(Appointment); Event.hasMany(Task); Task.belongsTo(Event);
Task.belongsTo(User, { as: 'assignee', foreignKey: 'assigneeId' });
Review.belongsTo(Appointment);
Review.belongsTo(User, { as: 'customer', foreignKey: 'customerId' });
Review.belongsTo(User, { as: 'staff', foreignKey: 'staffId' });
Waitlist.belongsTo(Service);
Waitlist.belongsTo(User, { as: 'staff', foreignKey: 'staffId' });
Waitlist.belongsTo(User, { as: 'customer', foreignKey: 'customerId' });
Notification.belongsTo(User); AuditLog.belongsTo(User);
Service.belongsToMany(User, { through: 'ServiceStaff', as: 'staff', foreignKey: 'ServiceId', otherKey: 'staffId' });
User.belongsToMany(Service, { through: 'ServiceStaff', as: 'services', foreignKey: 'staffId', otherKey: 'ServiceId' });
Service.hasMany(ServiceAddon, { as: 'addons' }); ServiceAddon.belongsTo(Service);
Guest.belongsTo(Event); Expense.belongsTo(Event);
Appointment.belongsTo(Resource); Service.hasMany(ServiceQuestion, { as: 'questions' }); ServiceQuestion.belongsTo(Service);
EventSession.belongsTo(Event); Expense.belongsTo(Vendor); AppointmentNote.belongsTo(Appointment);
AppointmentNote.belongsTo(User, { as: 'author', foreignKey: 'authorId' });
Quote.belongsTo(Event); Invoice.belongsTo(Event); Invoice.belongsTo(Quote); Guest.belongsTo(EventTable); EventTable.belongsTo(Event);
Package.belongsTo(Service); CustomerPackage.belongsTo(Package); CustomerPackage.belongsTo(User, { as: 'customer', foreignKey: 'customerId' }); Appointment.belongsTo(CustomerPackage);
AvailabilityOverride.belongsTo(User, { as: 'staff', foreignKey: 'staffId' }); WebhookDelivery.belongsTo(Webhook); LoginEvent.belongsTo(User);