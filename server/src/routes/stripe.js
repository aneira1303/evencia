import { createHmac, timingSafeEqual } from 'crypto';
import { Appointment } from '../db.js';

// Stripe webhook: verifies the signature, then marks the booking paid. Needs the raw request body.
export async function stripeWebhook(req, res) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET; if (!secret) return res.status(501).end();
  const parts = Object.fromEntries(String(req.headers['stripe-signature'] || '').split(',').map((p) => p.split('='))), raw = req.body;
  const expected = createHmac('sha256', secret).update(`${parts.t}.${raw}`).digest('hex');
  const ok = parts.v1 && parts.v1.length === expected.length && timingSafeEqual(Buffer.from(parts.v1), Buffer.from(expected)) && Math.abs(Date.now() / 1000 - Number(parts.t)) < 300;
  if (!ok) return res.status(400).end();
  const evt = JSON.parse(raw.toString()), meta = evt.data?.object?.metadata || {};
  if (evt.type === 'checkout.session.completed' && meta.appointmentId) await Appointment.update({ paymentStatus: 'paid' }, { where: { id: meta.appointmentId, OrganizationId: meta.orgId } });
  res.json({ received: true });
}
