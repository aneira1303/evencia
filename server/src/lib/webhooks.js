import { createHmac } from 'crypto';
import { Webhook, WebhookDelivery } from '../db.js';

// Basic guard against pointing hooks at internal addresses. (Does not stop DNS rebinding: put the API behind an egress proxy in production.)
export function safeUrl(u) {
  try {
    const x = new URL(u), prod = process.env.NODE_ENV === 'production';
    if (!['https:', 'http:'].includes(x.protocol)) return false;
    if (prod && x.protocol !== 'https:') return false;
    if (prod && /^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.|\[)/i.test(x.hostname)) return false;
    return true;
  } catch { return false; }
}

// Sends one signed request and records the outcome. Pass `raw` to resend an earlier payload unchanged.
export async function sendHook(h, event, data, raw) {
  const body = raw || JSON.stringify({ event, data, sentAt: new Date().toISOString() });
  const sig = createHmac('sha256', h.secret || '').update(body).digest('hex');
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 5000);
  let status = 0;
  try {
    const r = await fetch(h.url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Evencia-Event': event, 'X-Evencia-Signature': `sha256=${sig}` }, body, signal: ctl.signal });
    status = r.status;
  } catch { status = 0; } finally { clearTimeout(timer); }
  WebhookDelivery.create({ OrganizationId: h.OrganizationId, WebhookId: h.id, event, status, ok: status >= 200 && status < 300, payload: body }).catch(() => {});
  return status;
}

// Fire-and-forget: never blocks or fails the request that triggered it.
export async function emit(orgId, event, data) {
  try {
    const hooks = await Webhook.findAll({ where: { OrganizationId: orgId, active: true } });
    for (const h of hooks) if ((h.events || ['*']).some((e) => e === '*' || e === event)) sendHook(h, event, data);
  } catch (e) { console.error('webhook failed:', e.message); }
}
