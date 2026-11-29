import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { api, fmt, money } from '../api.js';
import { SlotPicker, Stars } from '../components.jsx';
import { toast } from '../ui.jsx';
import { TAGLINE } from '../brand.js';

const brand = (c) => (c ? { '--brand': c, '--brand-soft': c + '22', '--brand-ink': '#fff' } : {});
const Wrap = ({ org, embed, children }) => (
  <div className={`auth ${embed ? 'embed' : ''}`} style={brand(org?.brandColor)}>{children}{!embed && <p className="powered">Powered by <b>Evencia</b> · {TAGLINE}</p>}</div>
);
const Question = ({ q, value, onChange }) => (
  <label>{q.label}{q.required && ' *'}
    {q.kind === 'yesno' ? <select value={value || ''} onChange={(e) => onChange(e.target.value)}><option value="">Choose</option><option>Yes</option><option>No</option></select>
      : q.kind === 'choice' ? <select value={value || ''} onChange={(e) => onChange(e.target.value)}><option value="">Choose</option>{(q.options || '').split(',').map((o) => <option key={o.trim()}>{o.trim()}</option>)}</select>
      : <input value={value || ''} onChange={(e) => onChange(e.target.value)} />}
  </label>
);

// Public booking page and embeddable widget: three steps, no account needed.
export default function Public({ embed }) {
  const { slug } = useParams();
  const [org, setOrg] = useState(null), [services, setServices] = useState([]), [team, setTeam] = useState([]), [err, setErr] = useState(''), [done, setDone] = useState(null), [busy, setBusy] = useState(false);
  const [step, setStep] = useState(1), [slot, setSlot] = useState(''), [next, setNext] = useState(null);
  const [f, setF] = useState({ serviceId: '', staffId: 'any', name: '', email: '', phone: '', notes: '', couponCode: '', giftCode: '', addonIds: [], answers: {} });
  useEffect(() => { Promise.all([api(`/public/${slug}`), api(`/public/${slug}/services`), api(`/public/${slug}/team`)]).then(([o, s, t]) => { setOrg(o); setServices(s); setTeam(t); }).catch((e) => setErr(e.message)); }, [slug]);
  const svc = services.find((s) => s.id === f.serviceId), allowed = svc?.staff?.length ? team.filter((p) => svc.staff.some((x) => x.id === p.id)) : team;
  const bind = (k) => ({ value: f[k], onChange: (e) => setF({ ...f, [k]: e.target.value }) });
  const cats = [...new Set(services.map((s) => s.category || 'Services'))];
  const extras = (svc?.addons || []).filter((a) => f.addonIds.includes(a.id)), total = svc ? Number(svc.price) + extras.reduce((n, a) => n + Number(a.price), 0) : 0;
  const submit = async (e) => {
    e.preventDefault(); setErr(''); setBusy(true);
    try {
      const body = { serviceId: f.serviceId, staffId: f.staffId, startsAt: slot, name: f.name, email: f.email, phone: f.phone || undefined, notes: f.notes || undefined, couponCode: f.couponCode || undefined,
        giftCode: f.giftCode || undefined, addonIds: f.addonIds, source: embed ? 'embed' : 'public', answers: Object.entries(f.answers).map(([questionId, answer]) => ({ questionId, answer })) };
      setDone(await api(`/public/${slug}/book`, { method: 'POST', body }));
    } catch (x) { setErr(x.message); setBusy(false); }
  };
  if (err && !org) return <Wrap embed={embed}><div className="card"><h1>Not found</h1><p className="error">{err}</p></div></Wrap>;
  if (!org) return null;
  if (done) return (
    <Wrap org={org} embed={embed}><div className="card"><h1>{done.status === 'pending' ? 'Request received' : 'You are booked'}</h1>
      <p><strong>{done.service}</strong> with {done.with}<br />{done.when}</p>
      <p className="muted">{done.status === 'pending' ? 'The team will confirm your time soon. ' : ''}We sent details to {f.email}.</p>
      <p className="muted">Need to change it? Use your private link: <Link to={`/m/${done.manageToken}`}>manage this booking</Link>.</p></div></Wrap>);
  const ready = step === 3 && f.name && f.email && slot;
  return (
    <Wrap org={org} embed={embed}>
      <form className="card form wizard" onSubmit={submit}>
        <div className="brandrow">{org.logoUrl && <img src={org.logoUrl} alt="" height="36" />}<div><h1>{org.name}</h1>{org.welcomeText && <p className="muted">{org.welcomeText}</p>}</div></div>
        {org.rating && <p className="muted"><Stars value={Math.round(org.rating.avg)} /> {org.rating.avg} from {org.rating.count} reviews</p>}
        <ol className="steps3" aria-label="Progress">{['Service', 'Time', 'Your details'].map((l, i) => <li key={l} className={step === i + 1 ? 'on' : step > i + 1 ? 'done' : ''}>{l}</li>)}</ol>

        {step === 1 && <>{cats.map((c) => <div key={c}><h3>{c}</h3><div className="svc-grid">{services.filter((s) => (s.category || 'Services') === c).map((s) => (
          <button type="button" key={s.id} className={`svc ${f.serviceId === s.id ? 'on' : ''}`} onClick={() => { setF({ ...f, serviceId: s.id, staffId: 'any', addonIds: [], answers: {} }); setSlot(''); setNext(null); setStep(2); }}>
            <span className="dot" style={{ background: s.color }} /><b>{s.name}</b><small>{s.durationMin} min · {Number(s.price) ? money(s.price, org.currency) : 'Free'}{s.requiresApproval ? ' · needs approval' : ''}</small>{s.description && <small>{s.description}</small>}</button>))}</div></div>)}
          {org.reviews?.length > 0 && <div className="box">{org.reviews.map((r, i) => <p key={i}><Stars value={r.rating} /> “{r.comment}” <span className="muted">{r.name}</span>{r.reply && <><br /><small>Reply from {org.name}: {r.reply}</small></>}</p>)}</div>}</>}

        {step === 2 && svc && <>
          <p><b>{svc.name}</b> <button type="button" className="linkish" onClick={() => setStep(1)}>change</button></p>
          <label>With<select {...bind('staffId')}><option value="any">Any available team member</option>{allowed.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <SlotPicker load={(d) => api(`/public/${slug}/slots?serviceId=${f.serviceId}&staffId=${f.staffId}&date=${d}`)} deps={[f.serviceId, f.staffId]} value={slot} onChange={setSlot} />
          <div><button type="button" className="ghost" onClick={() => api(`/public/${slug}/next-available?serviceId=${f.serviceId}&staffId=${f.staffId}`).then(setNext).catch((e) => toast(e.message, 'error'))}>Find the next available times</button></div>
          {next && (next.length ? <div className="slots">{next.map((s) => <button type="button" key={s} className={`slot ${slot === s ? 'on' : ''}`} onClick={() => setSlot(s)}>{fmt(s)}</button>)}</div> : <p className="muted">Nothing free in the next 30 days.</p>)}
          <div className="actions"><button type="button" className="ghost" onClick={() => setStep(1)}>Back</button><button type="button" disabled={!slot} onClick={() => setStep(3)}>Continue</button></div></>}

        {step === 3 && svc && <>
          <p><b>{svc.name}</b> · {fmt(slot)} <button type="button" className="linkish" onClick={() => setStep(2)}>change</button></p>
          <label>Your name<input {...bind('name')} required /></label><label>Email<input type="email" {...bind('email')} required /></label><label>Phone<input {...bind('phone')} /></label>
          {(svc.questions || []).map((q) => <Question key={q.id} q={q} value={f.answers[q.id]} onChange={(v) => setF({ ...f, answers: { ...f.answers, [q.id]: v } })} />)}
          {svc.addons?.length > 0 && <fieldset className="panel" style={{ border: 0, padding: 0, margin: 0 }}><legend className="muted">Extras</legend>{svc.addons.map((a) => (
            <label key={a.id} className="check" style={{ width: 'auto' }}><input type="checkbox" checked={f.addonIds.includes(a.id)} onChange={() => setF({ ...f, addonIds: f.addonIds.includes(a.id) ? f.addonIds.filter((x) => x !== a.id) : [...f.addonIds, a.id] })} />{a.name} (+{money(a.price, org.currency)})</label>))}</fieldset>}
          <div className="couponrow"><label>Coupon code<input {...bind('couponCode')} /></label><label>Gift card<input {...bind('giftCode')} /></label></div>
          <label>Notes<textarea rows={2} {...bind('notes')} /></label>
          <p><strong>Total: {money(total, org.currency)}</strong>{svc.requiresApproval && <span className="muted"> · needs approval</span>}</p>
          {err && <p className="error">{err}</p>}
          <div className="actions"><button type="button" className="ghost" onClick={() => setStep(2)}>Back</button><button disabled={!ready || busy}>Confirm booking</button></div></>}
      </form>
    </Wrap>
  );
}

// Private link from the confirmation message: view, move or cancel without an account.
export function ManageBooking() {
  const { token } = useParams(), [d, setD] = useState(null), [err, setErr] = useState(''), [moving, setMoving] = useState(false), [slot, setSlot] = useState('');
  const load = () => api(`/public/manage/${token}`).then(setD).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, [token]);
  if (err) return <Wrap><div className="card"><h1>Link problem</h1><p className="error">{err}</p></div></Wrap>;
  if (!d) return null;
  const act = (p, msg) => p.then(() => { toast(msg); setMoving(false); load(); }).catch((e) => toast(e.message, 'error'));
  return (
    <Wrap org={d.org}><div className="card form">
      <h1>{d.org.name}</h1><p><b>{d.service}</b> with {d.staff}<br />{fmt(d.startsAt)}</p><p className="muted">Status: {d.status} · {money(d.amount, d.org.currency)}</p>
      {d.canChange ? <>
        <div className="actions"><button className="ghost" onClick={() => setMoving(!moving)}>Reschedule</button>
          <button className="ghost danger" onClick={() => confirm('Cancel this booking?') && act(api(`/public/manage/${token}/cancel`, { method: 'POST' }), 'Booking cancelled')}>Cancel booking</button></div>
        {moving && <><SlotPicker load={(dt) => api(`/public/manage/${token}/slots?date=${dt}`)} value={slot} onChange={setSlot} />
          <div><button disabled={!slot} onClick={() => act(api(`/public/manage/${token}/reschedule`, { method: 'POST', body: { startsAt: slot } }), 'Booking moved')}>Move my booking</button></div></>}</>
        : <p className="muted">{['pending', 'confirmed'].includes(d.status) ? `Changes need ${d.org.cancelWindowHours} hours notice. Please contact us.` : 'This booking can no longer be changed.'}</p>}
    </div></Wrap>
  );
}

export function Rsvp() {
  const { token } = useParams(), [d, setD] = useState(null), [err, setErr] = useState(''), [size, setSize] = useState(1);
  const load = () => api(`/public/rsvp/${token}`).then((x) => { setD(x); setSize(x.guest.partySize); }).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, [token]);
  if (err) return <Wrap><div className="card"><h1>Invitation problem</h1><p className="error">{err}</p></div></Wrap>;
  if (!d) return null;
  const reply = (status) => api(`/public/rsvp/${token}`, { method: 'POST', body: { status, partySize: Number(size) } }).then(() => { toast(status === 'confirmed' ? 'See you there!' : 'Thanks for letting us know'); load(); }).catch((e) => toast(e.message, 'error'));
  return (
    <Wrap org={d}><div className="card form">
      <h1>{d.event.name}</h1><p className="muted">{d.org}{d.event.venue ? ` · ${d.event.venue}` : ''}{d.event.startsAt ? ` · ${fmt(d.event.startsAt)}` : ''}</p>{d.event.description && <p>{d.event.description}</p>}
      <p>Hi {d.guest.name}. {d.guest.status === 'confirmed' ? 'You are going.' : d.guest.status === 'declined' ? 'You declined.' : d.guest.status === 'checked_in' ? 'You are checked in.' : 'Will you join us?'}</p>
      <label>Total people in your party<input type="number" min="1" max="50" value={size} onChange={(e) => setSize(e.target.value)} /></label>
      <div className="actions"><button onClick={() => reply('confirmed')}>I will be there</button><button className="ghost" onClick={() => reply('declined')}>Can’t make it</button></div>
    </div></Wrap>
  );
}

// Client-facing quote: review the items, then accept with a typed signature or decline.
export function QuotePage() {
  const { token } = useParams(), [q, setQ] = useState(null), [err, setErr] = useState(''), [name, setName] = useState('');
  const load = () => api(`/public/quote/${token}`).then(setQ).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, [token]);
  if (err) return <Wrap><div className="card"><h1>Link problem</h1><p className="error">{err}</p></div></Wrap>;
  if (!q) return null;
  const cur = q.org.currency, sub = q.items.reduce((n, i) => n + i.qty * i.unitPrice, 0), reply = (decision) => api(`/public/quote/${token}/respond`, { method: 'POST', body: { decision, signedName: name || undefined } })
    .then(() => { toast(decision === 'accepted' ? 'Thank you. Your acceptance was recorded.' : 'Your reply was sent.'); load(); }).catch((e) => toast(e.message, 'error'));
  return (
    <Wrap org={q.org}><div className="card form" style={{ maxWidth: 680, width: '100%' }}>
      <h1>{q.title}</h1><p className="muted">{q.org.name} · Quote {q.number} for {q.clientName}{q.validUntil ? ` · valid until ${new Date(q.validUntil).toLocaleDateString()}` : ''}</p>
      <div className="scroll"><table><tr><th>Item</th><th>Qty</th><th>Unit</th><th>Amount</th></tr>
        {q.items.map((i, n) => <tr key={n}><td>{i.description}</td><td>{i.qty}</td><td>{money(i.unitPrice, cur)}</td><td>{money(i.qty * i.unitPrice, cur)}</td></tr>)}
        <tr><td colSpan={3}>Tax ({q.taxPct}%)</td><td>{money(q.total - sub, cur)}</td></tr><tr><td colSpan={3}><strong>Total</strong></td><td><strong>{money(q.total, cur)}</strong></td></tr></table></div>
      {q.notes && <p>{q.notes}</p>}
      {q.status === 'sent' && !q.expired ? (<>
        <label>Type your full name to accept<input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" /></label>
        <p className="muted">Typing your name and pressing Accept is your signature. We record the date and your network address.</p>
        <div className="actions"><button disabled={name.trim().length < 2} onClick={() => reply('accepted')}>Accept quote</button><button className="ghost danger" onClick={() => confirm('Decline this quote?') && reply('declined')}>Decline</button></div></>)
        : <p><strong>{q.expired ? 'This quote has expired. Please ask for a new one.' : q.status === 'accepted' ? `Accepted by ${q.signedName}.` : q.status === 'declined' ? 'This quote was declined.' : 'This quote is not open for a reply yet.'}</strong></p>}
    </div></Wrap>
  );
}
