import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { sequelize, Organization, User, Service, Event, Availability, Appointment, Coupon, Task, Review, ServiceAddon, Guest, Expense, Holiday, Resource, ServiceQuestion, Vendor, EventSession, GiftCard, Package, CustomerPackage, Quote, EventTable } from './db.js';

await sequelize.sync({ force: true });
const org = await Organization.create({ name: 'Demo Events Co', slug: 'demo', utcOffsetMin: 330, minNoticeHours: 2, cancelWindowHours: 4 });
const OrganizationId = org.id, passwordHash = await bcrypt.hash('password123', 10);
const mk = (name, email, role) => User.create({ name, email, role, passwordHash, OrganizationId });
const owner = await mk('Olivia Owner', 'owner@demo.com', 'owner');
const staff = await mk('Sam Staff', 'staff@demo.com', 'staff');
const cust = await mk('Cleo Customer', 'customer@demo.com', 'customer');
for (const u of [owner, staff]) for (const d of [1, 2, 3, 4, 5]) await Availability.create({ weekday: d, startMin: 540, endMin: 1020, staffId: u.id, OrganizationId });
const [walk, cater, decor, tour] = await Service.bulkCreate([
  { name: 'Venue walkthrough', category: 'Planning', durationMin: 45, bufferMin: 15, price: 0, OrganizationId },
  { name: 'Catering tasting', category: 'Food', durationMin: 60, bufferMin: 10, price: 1500, OrganizationId },
  { name: 'Decor consultation', category: 'Planning', durationMin: 30, price: 500, OrganizationId },
  { name: 'Open house tour (group)', category: 'Planning', durationMin: 60, capacity: 10, price: 200, OrganizationId }], { returning: true });
await cater.setStaff([staff.id]); // only Sam offers catering tastings
const ev = await Event.create({ name: 'Sharma Wedding', venue: 'Taj Lands End', description: '300 guests, two-day celebration.', budget: 1800000, status: 'planning', capacity: 300,
  OrganizationId, startsAt: new Date(Date.now() + 60 * 864e5), endsAt: new Date(Date.now() + 61 * 864e5) });
await Task.bulkCreate([{ title: 'Confirm caterer', EventId: ev.id, OrganizationId }, { title: 'Book decorator', EventId: ev.id, OrganizationId, done: true }, { title: 'Send save-the-dates', EventId: ev.id, OrganizationId }]);
await Coupon.create({ code: 'WELCOME10', percentOff: 10, OrganizationId });
const past = new Date(Date.now() - 2 * 864e5);
const done = await Appointment.create({ startsAt: past, endsAt: new Date(+past + 30 * 6e4), status: 'completed', paymentStatus: 'paid', amount: 500, ServiceId: decor.id, staffId: staff.id, customerId: cust.id, EventId: ev.id, OrganizationId });
await Review.create({ rating: 5, comment: 'Great ideas, very helpful.', AppointmentId: done.id, staffId: staff.id, customerId: cust.id, OrganizationId });
await Promise.all([walk.update({ color: '#6d3df2' }), cater.update({ color: '#f59e0b' }), decor.update({ color: '#ec4899' }), tour.update({ color: '#0ea5e9' })]);
await ServiceAddon.bulkCreate([{ name: 'Premium dessert table', price: 800, ServiceId: cater.id, OrganizationId }, { name: 'Extra guest tasting', price: 300, ServiceId: cater.id, OrganizationId }]);
await Service.create({ name: 'Custom proposal review', category: 'Planning', durationMin: 30, price: 0, requiresApproval: true, color: '#14b8a6', OrganizationId });
await Holiday.create({ date: new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10), name: 'Office closed', OrganizationId });
await Guest.bulkCreate([{ name: 'Anita Sharma', email: 'anita@example.com', partySize: 2, status: 'confirmed' }, { name: 'Rohan Mehta', partySize: 1 }, { name: 'Priya Nair', partySize: 3, status: 'declined' }].map((g) => ({ ...g, EventId: ev.id, OrganizationId })), { individualHooks: true });
await Expense.bulkCreate([{ title: 'Venue deposit', category: 'Venue', amount: 400000, paid: true }, { title: 'Catering advance', category: 'Food', amount: 250000 }, { title: 'Decor', category: 'Decor', amount: 120000 }].map((x) => ({ ...x, EventId: ev.id, OrganizationId })));
await cust.update({ tags: ['vip', 'wedding'] });
await Resource.bulkCreate([{ name: 'Grand Hall', kind: 'room', capacity: 300 }, { name: 'Tasting Room', kind: 'room', capacity: 12 }, { name: 'Sound system', kind: 'equipment' }].map((x) => ({ ...x, OrganizationId })));
await ServiceQuestion.bulkCreate([{ label: 'How many guests are you planning for?', required: true, ServiceId: walk.id }, { label: 'Any dietary requirements?', ServiceId: cater.id }].map((x) => ({ ...x, OrganizationId })));
const [v1] = await Vendor.bulkCreate([{ name: 'Spice Route Caterers', category: 'Food', phone: '+91 98200 11111' }, { name: 'Bloom & Co Decor', category: 'Decor' }].map((x) => ({ ...x, OrganizationId })), { returning: true });
await Expense.update({ VendorId: v1.id }, { where: { title: 'Catering advance' } });
const t0 = new Date(Date.now() + 60 * 864e5); t0.setHours(9, 0, 0, 0);
await EventSession.bulkCreate([{ title: 'Guest arrival', off: 0, location: 'Main gate' }, { title: 'Ceremony', off: 2, location: 'Grand Hall' }, { title: 'Dinner', off: 5, location: 'Garden' }]
  .map((x) => ({ title: x.title, location: x.location, startsAt: new Date(+t0 + x.off * 36e5), EventId: ev.id, OrganizationId })));
await GiftCard.create({ code: 'GIFT-DEMO', initialValue: 1000, OrganizationId });
await org.update({ bannerText: 'Welcome to Evencia: every event, a beautiful experience.', loyalty: { enabled: true, silverVisits: 3, silverPct: 5, goldVisits: 8, goldPct: 10 }, taxPct: 18 });
const pk = await Package.create({ name: '5-session pass', sessions: 5, price: 2000, OrganizationId });
await CustomerPackage.create({ remaining: 5, expiresAt: new Date(Date.now() + 365 * 864e5), pricePaid: 2000, PackageId: pk.id, customerId: cust.id, OrganizationId });
await Quote.create({ number: 'Q-0001', title: 'Sharma wedding planning', clientName: 'Anita Sharma', clientEmail: 'anita@example.com', taxPct: 18, total: 147500, status: 'sent', EventId: ev.id, OrganizationId,
  items: [{ description: 'Full-day coordination', qty: 1, unitPrice: 80000 }, { description: 'Decor styling', qty: 1, unitPrice: 45000 }], validUntil: new Date(Date.now() + 30 * 864e5) });
await org.update({ quoteSeq: 1 });
await EventTable.bulkCreate([{ name: 'Table 1', seats: 8 }, { name: 'Table 2', seats: 8 }].map((x) => ({ ...x, EventId: ev.id, OrganizationId })));
console.log('Seeded. Org code: demo | owner@demo.com, staff@demo.com, customer@demo.com | password: password123');
process.exit(0);
