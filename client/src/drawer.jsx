import { useEffect, useState } from 'react';
import { api, download, fmt, money } from './api.js';
import { Drawer, toast, Skeleton } from './ui.jsx';
import { Pill } from './components.jsx';
import { ago } from './notifications.jsx';

const REASONS = ['Customer request', 'Schedule conflict', 'Staff unavailable', 'Duplicate booking', 'Other'];
const fail = (e) => toast(e.message, 'error');

// Everything about one booking: details, team notes, history and quick actions.
export function BookingDrawer({ a, user, cur, onClose, onChanged }) {
  const team = user.role !== 'customer', live = ['pending', 'confirmed'].includes(a.status), [tab, setTab] = useState('details'), [asking, setAsking] = useState(false), [reason, setReason] = useState(REASONS[0]);
  const run = (p, msg) => p.then(() => { toast(msg); onChanged(); onClose(); }).catch(fail);
  const patch = (status, msg, extra = {}) => run(api(`/appointments/${a.id}`, { method: 'PATCH', body: { status, ...extra } }), msg);
  const addons = a.addons || [], due = Number(a.amount) - Number(a.giftApplied || 0);
  return (
    <Drawer title={a.Service?.name || 'Booking'} onClose={onClose}>
      <p><Pill s={a.status} /> {Number(a.amount) > 0 && <Pill s={a.paymentStatus === 'paid' ? 'confirmed' : a.paymentStatus === 'refunded' ? 'completed' : 'pending'} />}</p>
      {team && <div className="tabs" role="tablist">{[['details', 'Details'], ['notes', 'Team notes'], ['history', 'History']].map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>}
      {tab === 'details' && <>
        <dl className="facts">
          <dt>When</dt><dd>{fmt(a.startsAt)} to {new Date(a.endsAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</dd>
          <dt>With</dt><dd>{a.staff?.name}</dd>
          {a.Resource && <><dt>Room</dt><dd>{a.Resource.name}</dd></>}
          {a.customer && <><dt>Customer</dt><dd>{a.customer.name}<br /><span className="muted">{a.customer.email}</span></dd></>}
          {a.Event && <><dt>Event</dt><dd>{a.Event.name}</dd></>}
          {a.recurrenceId && <><dt>Series</dt><dd>Part of a repeating series</dd></>}
          {team && <><dt>Booked via</dt><dd>{a.source}</dd></>}
          {a.notes && <><dt>Notes</dt><dd>{a.notes}</dd></>}
          {a.status === 'cancelled' && a.cancelReason && <><dt>Cancelled</dt><dd>{a.cancelReason}</dd></>}
          {(a.answers || []).map((x, i) => <><dt key={'q' + i}>Intake</dt><dd key={'a' + i}><span className="muted">{x.q}</span><br />{x.a}</dd></>)}
        </dl>
        <h3>Price</h3>
        <div className="scroll"><table>
          <tr><td>{a.Service?.name}</td><td>{money(a.Service?.price, cur)}</td></tr>
          {addons.map((x, i) => <tr key={i}><td>+ {x.name}</td><td>{money(x.price, cur)}</td></tr>)}
          {Number(a.discount) > 0 && <tr><td>Discount {a.couponCode && `(${a.couponCode})`}</td><td>−{money(a.discount, cur)}</td></tr>}
          {Number(a.giftApplied) > 0 && <tr><td>Gift card {a.giftCode && `(${a.giftCode})`}</td><td>−{money(a.giftApplied, cur)}</td></tr>}
          <tr><td><strong>Total</strong></td><td><strong>{money(a.amount, cur)}</strong></td></tr></table></div>
        {asking ? (
          <div className="panel"><label>Reason for cancelling<select value={reason} onChange={(e) => setReason(e.target.value)}>{REASONS.map((r) => <option key={r}>{r}</option>)}</select></label>
            <div className="actions"><button className="danger-solid" onClick={() => patch('cancelled', 'Booking cancelled', { reason })}>Cancel booking</button><button className="ghost" onClick={() => setAsking(false)}>Keep it</button></div></div>
        ) : (
          <div className="actions wrap">
            {team && a.status === 'pending' && <button onClick={() => patch('confirmed', 'Booking confirmed')}>Approve</button>}
            {team && a.status === 'confirmed' && <button onClick={() => patch('completed', 'Marked as done')}>Mark done</button>}
            {team && a.status === 'confirmed' && <button className="ghost" onClick={() => patch('noshow', 'Marked as no-show')}>No-show</button>}
            {team && Number(a.amount) > 0 && a.paymentStatus !== 'paid' && <button className="ghost" onClick={() => run(api(`/appointments/${a.id}/payment`, { method: 'PATCH', body: { paymentStatus: 'paid' } }), 'Marked as paid')}>Mark paid</button>}
            {due > 0 && a.paymentStatus !== 'paid' && <button className="ghost" onClick={() => api(`/appointments/${a.id}/pay-link`, { method: 'POST' }).then((r) => window.open(r.url, '_blank', 'noopener')).catch(fail)}>Pay online</button>}
            {live && <button className="ghost danger" onClick={() => setAsking(true)}>Cancel booking</button>}
            <button className="ghost" onClick={() => download(`/appointments/${a.id}/ics`, 'appointment.ics').catch(fail)}>Add to calendar</button>
          </div>)}
      </>}
      {tab === 'notes' && <Notes id={a.id} />}{tab === 'history' && <History id={a.id} />}
    </Drawer>
  );
}

function Notes({ id }) {
  const [rows, setRows] = useState(null), [text, setText] = useState(''), load = () => api(`/appointments/${id}/notes`).then(setRows).catch(fail);
  useEffect(() => { load(); }, [id]);
  return (
    <>
      <p className="muted">Only your team sees these. Customers never do.</p>
      {!rows ? <Skeleton rows={2} /> : <div className="list">{rows.map((n) => <div className="row block" key={n.id}><strong>{n.author?.name}</strong> <span className="muted">{ago(n.createdAt)}</span><p style={{ whiteSpace: 'pre-line' }}>{n.text}</p></div>)}{!rows.length && <p className="empty">No notes yet.</p>}</div>}
      <form className="panel" onSubmit={(e) => { e.preventDefault(); api(`/appointments/${id}/notes`, { method: 'POST', body: { text } }).then(() => { setText(''); load(); }).catch(fail); }}>
        <label>Add a note<textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} required /></label><div><button>Add note</button></div></form>
    </>
  );
}

function History({ id }) {
  const [rows, setRows] = useState(null);
  useEffect(() => { api(`/appointments/${id}/history`).then(setRows).catch(fail); }, [id]);
  if (!rows) return <Skeleton rows={3} />;
  return rows.length ? <ol className="timeline">{rows.map((h) => <li key={h.id}><b>{h.action}</b> {h.meta?.status ? `→ ${h.meta.status}` : ''} {h.meta?.paymentStatus ? `→ ${h.meta.paymentStatus}` : ''}<br /><small>{h.User?.name} · {ago(h.createdAt)}</small></li>)}</ol> : <p className="empty">No recorded changes yet.</p>;
}
