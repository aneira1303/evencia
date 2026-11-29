import { useContext, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, fmt, money, OrgCtx } from '../api.js';
import { SlotPicker } from '../components.jsx';
import { toast } from '../ui.jsx';

const Question = ({ q, value, onChange }) => (
  <label>{q.label}{q.required && ' *'}
    {q.kind === 'yesno' ? <select value={value || ''} onChange={(e) => onChange(e.target.value)}><option value="">Choose</option><option>Yes</option><option>No</option></select>
      : q.kind === 'choice' ? <select value={value || ''} onChange={(e) => onChange(e.target.value)}><option value="">Choose</option>{(q.options || '').split(',').map((o) => <option key={o.trim()}>{o.trim()}</option>)}</select>
      : <input value={value || ''} onChange={(e) => onChange(e.target.value)} />}
  </label>
);

export default function Book({ user }) {
  const nav = useNavigate(), [sp] = useSearchParams(), { org } = useContext(OrgCtx), team = user.role !== 'customer';
  const [services, setServices] = useState([]), [events, setEvents] = useState([]), [staff, setStaff] = useState([]), [customers, setCustomers] = useState([]), [rooms, setRooms] = useState([]);
  const [f, setF] = useState({ serviceId: sp.get('serviceId') || '', staffId: sp.get('staffId') || '', eventId: '', customerId: sp.get('customerId') || '', resourceId: '', notes: '', repeat: 1, everyDays: 7, couponCode: '', giftCode: '', addonIds: [], answers: {}, packageId: '' });
  const [packs, setPacks] = useState([]);
  useEffect(() => { if (!team || f.customerId) api(`/customer-packages${team ? `?customerId=${f.customerId}` : ''}`).then(setPacks).catch(() => setPacks([])); else setPacks([]); }, [f.customerId]);
  const [slot, setSlot] = useState(''), [coupon, setCoupon] = useState(null), [gift, setGift] = useState(null), [next, setNext] = useState(null), [err, setErr] = useState(''), [info, setInfo] = useState(''), [busy, setBusy] = useState(false);

  useEffect(() => {
    Promise.all([api('/services'), api('/events'), api('/team'), team ? api('/customers') : [], api('/resources')])
      .then(([s, e, t, c, r]) => { setServices(s.filter((x) => x.active)); setEvents(e); setStaff(t); setCustomers(c); setRooms(r.filter((x) => x.active)); }).catch((x) => setErr(x.message));
  }, []);
  const svc = services.find((s) => s.id === f.serviceId), allowed = svc?.staff?.length ? staff.filter((p) => svc.staff.some((x) => x.id === p.id)) : staff;
  const cats = [...new Set(services.map((s) => s.category || 'Other'))];
  const bind = (k) => ({ value: f[k], onChange: (e) => setF({ ...f, [k]: e.target.value }) });
  const extras = (svc?.addons || []).filter((a) => a.active && f.addonIds.includes(a.id)), subtotal = (svc ? Number(svc.price) : 0) + extras.reduce((n, a) => n + Number(a.price), 0);
  const price = coupon?.valid ? +(subtotal * (100 - coupon.percentOff) / 100).toFixed(2) : subtotal, giftCovers = gift?.valid ? Math.min(gift.balance, price) : 0, shown = f.packageId ? 0 : price;
  const q = (p) => `serviceId=${f.serviceId}&staffId=${f.staffId}${f.resourceId ? `&resourceId=${f.resourceId}` : ''}${p}`;

  const submit = async (e) => {
    e.preventDefault(); setErr(''); setBusy(true);
    try {
      await api('/appointments', { method: 'POST', body: { serviceId: f.serviceId, staffId: f.staffId, startsAt: slot, notes: f.notes || undefined, repeat: Number(f.repeat), everyDays: Number(f.everyDays), addonIds: f.addonIds,
        eventId: f.eventId || undefined, customerId: f.customerId || undefined, resourceId: f.resourceId || undefined, couponCode: coupon?.valid ? f.couponCode : undefined, giftCode: gift?.valid ? f.giftCode : undefined, packageId: f.packageId || undefined,
        answers: Object.entries(f.answers).map(([questionId, answer]) => ({ questionId, answer })) } });
      toast(svc?.requiresApproval && !team ? 'Request sent. The team will confirm it.' : 'Booking confirmed'); nav('/');
    } catch (x) { setErr(x.message); setBusy(false); }
  };

  return (
    <>
      <header className="page"><h2>Book a service</h2></header>
      <form className="card form" onSubmit={submit}>
        {team && <label>Customer<select {...bind('customerId')}><option value="">Myself (internal booking)</option>{customers.map((c) => <option key={c.id} value={c.id} disabled={c.blocked}>{c.name} · {c.email}{c.blocked ? ' (blocked)' : ''}</option>)}</select></label>}
        <label>Service
          <select {...bind('serviceId')} onChange={(e) => { setF({ ...f, serviceId: e.target.value, staffId: '', addonIds: [], answers: {} }); setCoupon(null); setNext(null); }} required>
            <option value="">Choose a service</option>
            {cats.map((c) => <optgroup key={c} label={c}>{services.filter((s) => (s.category || 'Other') === c).map((s) => <option key={s.id} value={s.id}>{s.name} · {s.durationMin} min{Number(s.price) ? ` · ${money(s.price, org.currency)}` : ''}{s.capacity > 1 ? ` · group of ${s.capacity}` : ''}</option>)}</optgroup>)}
          </select></label>
        <label>With<select {...bind('staffId')} required><option value="">Choose</option><option value="any">Any available team member</option>{allowed.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        {rooms.length > 0 && <label>Room or equipment (optional)<select {...bind('resourceId')}><option value="">None</option>{rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>}
        <label>Event (optional)<select {...bind('eventId')}><option value="">Not linked to an event</option>{events.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        <SlotPicker load={(d) => api(`/appointments/slots?${q(`&date=${d}`)}`)} deps={[f.serviceId, f.staffId, f.resourceId]} value={slot} onChange={setSlot}
          empty={(d) => !team && <div><button type="button" className="ghost" onClick={() => api('/waitlist', { method: 'POST', body: { serviceId: f.serviceId, staffId: f.staffId, date: d } }).then(() => setInfo('You are on the waitlist. We will notify you if a time opens up.')).catch((x) => setErr(x.message))}>Join the waitlist for this day</button></div>} />
        {f.serviceId && f.staffId && <div><button type="button" className="ghost" onClick={() => api(`/appointments/next-available?${q('')}`).then(setNext).catch((x) => setErr(x.message))}>Find the next available times</button>
          {next && (next.length ? <div className="slots" style={{ marginTop: '.5rem' }}>{next.map((s) => <button type="button" key={s} className={`slot ${slot === s ? 'on' : ''}`} onClick={() => setSlot(s)}>{fmt(s)}</button>)}</div> : <p className="muted">Nothing free in the next 30 days.</p>)}</div>}
        {f.serviceId && f.staffId && <>
          {svc?.questions?.length > 0 && svc.questions.map((x) => <Question key={x.id} q={x} value={f.answers[x.id]} onChange={(v) => setF({ ...f, answers: { ...f.answers, [x.id]: v } })} />)}
          {svc?.addons?.some((a) => a.active) && <fieldset className="panel" style={{ border: 0, padding: 0, margin: 0 }}><legend className="muted">Extras</legend>{svc.addons.filter((a) => a.active).map((a) => (
            <label key={a.id} className="check" style={{ width: 'auto' }}><input type="checkbox" checked={f.addonIds.includes(a.id)} onChange={() => setF({ ...f, addonIds: f.addonIds.includes(a.id) ? f.addonIds.filter((x) => x !== a.id) : [...f.addonIds, a.id] })} />{a.name} (+{money(a.price, org.currency)})</label>))}</fieldset>}
          {svc?.requiresApproval && !team && <p className="muted">This service needs approval. Your time is held while the team reviews it.</p>}
          <div className="actions"><label>Repeat<select {...bind('repeat')}>{[1, 2, 4, 8, 12].map((n) => <option key={n} value={n}>{n === 1 ? 'Just once' : `${n} sessions`}</option>)}</select></label>
            {f.repeat > 1 && <label>Every<select {...bind('everyDays')}><option value={7}>week</option><option value={14}>2 weeks</option><option value={28}>4 weeks</option></select></label>}</div>
          <div className="couponrow"><label>Coupon code<input {...bind('couponCode')} /></label><button type="button" className="ghost" disabled={!f.couponCode} onClick={() => api('/coupons/validate', { method: 'POST', body: { code: f.couponCode, serviceId: f.serviceId } }).then(setCoupon).catch(() => setCoupon({ valid: false }))}>Apply</button></div>
          {coupon && <p className={coupon.valid ? 'muted' : 'error'}>{coupon.valid ? `${coupon.percentOff}% off applied.` : 'That coupon is not valid.'}</p>}
          <div className="couponrow"><label>Gift card<input {...bind('giftCode')} /></label><button type="button" className="ghost" disabled={!f.giftCode} onClick={() => api('/giftcards/validate', { method: 'POST', body: { code: f.giftCode } }).then(setGift).catch(() => setGift({ valid: false }))}>Apply</button></div>
          {gift && <p className={gift.valid ? 'muted' : 'error'}>{gift.valid ? `Gift card balance ${money(gift.balance, org.currency)}.` : 'That gift card is not valid.'}</p>}
          {packs.length > 0 && <label>Use package credit<select value={f.packageId} onChange={(e) => setF({ ...f, packageId: e.target.value })}><option value="">Pay normally</option>{packs.filter((p) => !p.Package?.ServiceId || p.Package.ServiceId === f.serviceId).map((p) => <option key={p.id} value={p.id}>{p.Package?.name} · {p.remaining} left</option>)}</select></label>}
          {svc && <p><strong>Total per session: {money(shown, org.currency)}</strong>{giftCovers > 0 && <span className="muted"> · gift card covers {money(giftCovers, org.currency)}</span>}</p>}
        </>}
        <label>Notes<textarea rows={3} {...bind('notes')} /></label>
        {info && <p className="muted">{info}</p>}{err && <p className="error">{err}</p>}
        <button disabled={!slot || busy}>Confirm booking</button>
      </form>
    </>
  );
}
