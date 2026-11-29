import { useContext, useEffect, useState } from 'react';
import { api, download, fmt, money, qs, OrgCtx } from '../api.js';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { SlotPicker, Stars, Pager, Pill } from '../components.jsx';
import { BookingDrawer } from '../drawer.jsx';
import { Icon, Skeleton, toast } from '../ui.jsx';

const SIZE = 15;

export default function Bookings({ user }) {
  const { org } = useContext(OrgCtx), team = user.role !== 'customer', manager = ['owner', 'admin'].includes(user.role);
  const [sp] = useSearchParams(), [sel, setSel] = useState([]);
  const [f, setF] = useState({ q: sp.get('q') || '', status: '', from: '', to: '' }), [page, setPage] = useState(1), [tick, setTick] = useState(0);
  const [data, setData] = useState(null), [err, setErr] = useState(''), [receipt, setReceipt] = useState(null), [openA, setOpenA] = useState(null);
  const params = () => qs({ ...f, from: f.from ? new Date(f.from).toISOString() : '', to: f.to ? new Date(f.to + 'T23:59:59').toISOString() : '', order: 'desc', pageSize: SIZE });
  const load = () => api(`/appointments?${params()}&page=${page}`).then(setData).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, [page, tick, f.status]);
  const refresh = () => setTick((t) => t + 1);
  const hasFilters = !!(f.q || f.status || f.from || f.to);
  const iso = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const range = (from, to) => { setF({ ...f, from, to }); setPage(1); refresh(); };
  const clear = () => { setF({ q: '', status: '', from: '', to: '' }); setPage(1); refresh(); };
  const now = new Date(), plus = (n) => new Date(now.getTime() + n * 864e5);
  const [views, setViews] = useState(JSON.parse(localStorage.getItem('bookingViews') || '[]'));
  const store = (v) => { setViews(v); localStorage.setItem('bookingViews', JSON.stringify(v)); };
  const saveView = () => { const name = prompt('Name this view'); if (!name) return; store([...views.filter((x) => x.name !== name), { name, f }]); toast('View saved'); };

  return (
    <>
      <header className="page row-head"><h2>Bookings</h2>
        {manager && <button className="ghost" onClick={() => download(`/appointments/export.csv?${params()}`, 'appointments.csv').catch((e) => setErr(e.message))}>Export CSV</button>}</header>
      <form className="inline noprint" onSubmit={(e) => { e.preventDefault(); setPage(1); refresh(); }}>
        {team && <label>Search customer<input value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} placeholder="Name or email" /></label>}
        <label>Status<select value={f.status} onChange={(e) => { setPage(1); setF({ ...f, status: e.target.value }); }}>
          <option value="">All</option>{['pending', 'confirmed', 'completed', 'cancelled', 'noshow'].map((s) => <option key={s}>{s}</option>)}</select></label>
        <label>From<input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></label>
        <label>To<input type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></label>
        <button>Apply</button>
      </form>
      <div className="chips noprint">
        <button className={`chip-btn ${f.from === iso(now) && f.to === iso(now) ? 'on' : ''}`} onClick={() => range(iso(now), iso(now))}>Today</button>
        <button className="chip-btn" onClick={() => range(iso(now), iso(plus(7)))}>Next 7 days</button>
        <button className="chip-btn" onClick={() => range(iso(new Date(now.getFullYear(), now.getMonth(), 1)), iso(new Date(now.getFullYear(), now.getMonth() + 1, 0)))}>This month</button>
        <button className={`chip-btn ${!hasFilters ? 'on' : ''}`} onClick={clear}>All bookings</button>
        {views.map((v) => <span key={v.name} className="chip-group"><button className="chip-btn" onClick={() => { setF(v.f); setPage(1); refresh(); }}>{v.name}</button><button className="linkish" aria-label={`Delete view ${v.name}`} onClick={() => store(views.filter((x) => x.name !== v.name))}>×</button></span>)}
        <button className="chip-btn" onClick={saveView}>+ Save this view</button>
      </div>
      {err && <p className="error">{err}</p>}
      {receipt && <Receipt r={receipt} onClose={() => setReceipt(null)} />}
      {!data && !err && <Skeleton />}
      {data && !data.rows.length && (hasFilters ? (
        <div className="empty big"><span className="empty-ico"><Icon n="search" size={26} /></span><h3>No bookings match these filters</h3>
          <p className="muted">{[f.q && `customer “${f.q}”`, f.status && `status ${f.status}`, f.from && `from ${f.from}`, f.to && `to ${f.to}`].filter(Boolean).join(' · ')}</p>
          <button onClick={clear}>Clear filters</button></div>
      ) : (
        <div className="empty big"><span className="empty-ico"><Icon n="calendar" size={26} /></span><h3>No bookings yet</h3>
          <p className="muted">Bookings appear here as soon as someone books a service.</p><Link to="/book"><button>Create the first booking</button></Link></div>))}
      {sel.length > 0 && <div className="bulkbar noprint"><strong>{sel.length} selected</strong>
        {[['confirm', 'Confirm'], ['complete', 'Mark done'], ['paid', 'Mark paid'], ['cancel', 'Cancel']].map(([k, l]) => <button key={k} className={k === 'cancel' ? 'ghost danger' : 'ghost'} onClick={() => api('/appointments/bulk', { method: 'POST', body: { ids: sel, action: k } }).then((r) => { toast(`${r.updated} updated`); setSel([]); refresh(); }).catch((e) => toast(e.message, 'error'))}>{l}</button>)}
        <button className="linkish" onClick={() => setSel([])}>Clear</button></div>}
      <div className="list noprint">{data?.rows.map((a) => <Row key={a.id} a={a} team={team} user={user} cur={org.currency} refresh={refresh} setErr={setErr} setReceipt={setReceipt} onOpen={setOpenA} selected={sel.includes(a.id)} onSel={(id) => setSel(sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id])} />)}</div>
      {data && <Pager page={page} total={data.total} size={SIZE} set={setPage} />}
      {openA && <BookingDrawer a={openA} user={user} cur={org.currency} onClose={() => setOpenA(null)} onChanged={refresh} />}
    </>
  );
}

function Row({ a, team, user, cur, refresh, setErr, setReceipt, onOpen, selected, onSel }) {
  const nav = useNavigate();
  const [panel, setPanel] = useState(''), [slot, setSlot] = useState(''), [rating, setRating] = useState(5), [comment, setComment] = useState('');
  const act = (p) => p.then(() => { setPanel(''); refresh(); toast('Updated'); }).catch((e) => setErr(e.message));
  const patch = (status) => act(api(`/appointments/${a.id}`, { method: 'PATCH', body: { status } }));
  const live = ['pending', 'confirmed'].includes(a.status);
  return (
    <div className="row block" style={{ borderLeftColor: a.Service?.color || 'transparent' }}>
      <div className="rowline">
        {team && <input type="checkbox" aria-label="Select booking" checked={selected} onChange={() => onSel(a.id)} style={{ width: 'auto' }} />}
        <div className="when">{fmt(a.startsAt)}</div>
        <div className="what">
          <button className="linkish" onClick={() => onOpen(a)}><strong>{a.Service?.name}</strong></button>
          <span className="muted">with {a.staff?.name}{team && a.customer ? ` for ${a.customer.name}` : ''}{a.Event ? ` · ${a.Event.name}` : ''}{a.recurrenceId ? ' · weekly series' : ''}</span>
        </div>
        <span className="muted">{money(a.amount, cur)}{Number(a.discount) ? ` (−${money(a.discount, cur)})` : ''}</span>
        <Pill s={a.status} />{Number(a.amount) > 0 && <Pill s={a.paymentStatus === 'paid' ? 'confirmed' : a.paymentStatus === 'refunded' ? 'completed' : 'pending'} />}
      </div>
      <div className="actions wrap">
        {a.status === 'pending' && team && <button onClick={() => patch('confirmed')}>Confirm</button>}
        {a.status === 'confirmed' && team && <button className="ghost" onClick={() => patch('completed')}>Mark done</button>}
        {a.status === 'confirmed' && team && <button className="ghost" onClick={() => patch('noshow')}>No-show</button>}
        {live && <button className="ghost" onClick={() => setPanel(panel === 'move' ? '' : 'move')}>Reschedule</button>}
        {live && <button className="ghost danger" onClick={() => patch('cancelled')}>Cancel</button>}
        {team && Number(a.amount) > 0 && a.paymentStatus !== 'paid' && <button className="ghost" onClick={() => act(api(`/appointments/${a.id}/payment`, { method: 'PATCH', body: { paymentStatus: 'paid' } }))}>Mark paid</button>}
        {team && a.paymentStatus === 'paid' && <button className="ghost" onClick={() => act(api(`/appointments/${a.id}/payment`, { method: 'PATCH', body: { paymentStatus: 'refunded' } }))}>Refund</button>}
        <button className="ghost" onClick={() => api(`/appointments/${a.id}/receipt`).then(setReceipt).catch((e) => setErr(e.message))}>Receipt</button>
        <button className="ghost" onClick={() => download(`/appointments/${a.id}/ics`, 'appointment.ics').catch((e) => setErr(e.message))}>Add to calendar</button>
        <button className="ghost" onClick={() => nav(`/book?serviceId=${a.ServiceId}&staffId=${a.staffId}${team ? `&customerId=${a.customerId}` : ''}`)}>Book again</button>
        {user.role === 'customer' && a.status === 'completed' && !a.reviewed && <button className="ghost" onClick={() => setPanel(panel === 'review' ? '' : 'review')}>Leave a review</button>}
      </div>
      {panel === 'move' && (
        <div className="panel">
          <SlotPicker load={(d) => api(`/appointments/slots?serviceId=${a.ServiceId}&staffId=${a.staffId}&date=${d}`)} value={slot} onChange={setSlot} />
          <button disabled={!slot} onClick={() => act(api(`/appointments/${a.id}/reschedule`, { method: 'PATCH', body: { startsAt: slot } }))}>Move booking</button>
        </div>)}
      {panel === 'review' && (
        <div className="panel"><Stars value={rating} onChange={setRating} />
          <label>Comment<textarea rows={2} value={comment} onChange={(e) => setComment(e.target.value)} /></label>
          <button onClick={() => act(api('/reviews', { method: 'POST', body: { appointmentId: a.id, rating, comment } }))}>Send review</button></div>)}
    </div>
  );
}

function Receipt({ r, onClose }) {
  return (
    <div className="card receipt">
      <h3>Receipt #{r.number}</h3><p className="muted">{r.business}</p>
      <p><strong>{r.service}</strong> with {r.staff}<br />{r.when}<br />Billed to {r.customer} ({r.email})</p>
      <div className="scroll"><table>
        <tr><td>Price</td><td>{money(r.price, r.currency)}</td></tr>
        {r.discount > 0 && <tr><td>Discount {r.couponCode && `(${r.couponCode})`}</td><td>−{money(r.discount, r.currency)}</td></tr>}
        <tr><td><strong>Total</strong></td><td><strong>{money(r.total, r.currency)}</strong></td></tr>
        <tr><td>Payment</td><td>{r.paymentStatus}</td></tr></table></div>
      <div className="actions noprint"><button onClick={() => window.print()}>Print</button><button className="ghost" onClick={onClose}>Close</button></div>
    </div>
  );
}
