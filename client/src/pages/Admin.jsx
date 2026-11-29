import { useContext, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, day, fmt, money, today, OrgCtx } from '../api.js';
import { AddForm, Pill } from '../components.jsx';
import { toast, Skeleton } from '../ui.jsx';
import { useList } from './Manage.jsx';

export function Webhooks() {
  const { rows, load } = useList('/webhooks'), fail = (e) => toast(e.message, 'error');
  return (
    <>
      <header className="page"><h2>Webhooks</h2><p className="muted">Send booking events to your own systems. Each request is signed: verify the <code>X-Evencia-Signature</code> header with HMAC-SHA256 and your secret.</p></header>
      <AddForm label="Add webhook" onSubmit={async (v) => { await api('/webhooks', { method: 'POST', body: { url: v.url, events: [v.event] } }); toast('Webhook added'); load(); }}
        fields={[{ k: 'url', label: 'Endpoint URL', type: 'url', req: true }, { k: 'event', label: 'Send', opts: ['*', 'booking.created', 'booking.status_changed', 'booking.rescheduled'], def: '*' }]} />
      <div className="list">{rows.map((h) => (
        <details className="row block" key={h.id}>
          <summary className="rowline"><span className="what"><strong>{h.url}</strong><span className="muted">{(h.events || []).join(', ')}</span></span><Pill s={h.active ? 'confirmed' : 'cancelled'} /></summary>
          <div className="panel"><p className="muted">Signing secret: <code>{h.secret}</code></p>
            <div className="actions wrap">
              <button onClick={() => api(`/webhooks/${h.id}/test`, { method: 'POST' }).then((r) => toast(r.status ? `Endpoint answered ${r.status}` : 'No response from the endpoint', r.status >= 200 && r.status < 300 ? 'ok' : 'error')).catch(fail)}>Send test</button>
              <button className="ghost" onClick={() => api(`/webhooks/${h.id}`, { method: 'PUT', body: { active: !h.active } }).then(load).catch(fail)}>{h.active ? 'Pause' : 'Resume'}</button>
              <button className="ghost danger" onClick={() => api(`/webhooks/${h.id}`, { method: 'DELETE' }).then(load).catch(fail)}>Delete</button></div></div>
        </details>))}
        {!rows.length && <p className="empty">No webhooks yet.</p>}</div>
      <Deliveries />
    </>
  );
}

export function Plan({ user }) {
  const { org } = useContext(OrgCtx), [d, setD] = useState(null), load = () => api('/plan').then(setD).catch((e) => toast(e.message, 'error'));
  useEffect(() => { load(); }, []);
  if (!d) return <Skeleton rows={3} />;
  const pick = (key) => confirm(`Switch to the ${d.plans[key].label} plan?`) && api('/plan', { method: 'PUT', body: { plan: key } }).then(() => { toast('Plan updated'); load(); }).catch((e) => toast(e.message, 'error'));
  return (
    <>
      <header className="page"><h2>Plan &amp; usage</h2><p className="muted">Limits are enforced on the server. Billing is not connected, so plan changes take effect immediately.</p></header>
      <div className="grid">{Object.entries(d.plans).map(([key, p]) => (
        <div className="box" key={key} style={key === d.plan ? { borderColor: 'var(--brand)' } : null}>
          <h3>{p.label} {key === d.plan && <Pill s="confirmed" />}</h3>
          <p><strong>{p.price ? `${money(p.price, org.currency)} / month` : 'Free'}</strong></p>
          <p className="muted">{p.staff} team members<br />{p.bookingsPerMonth.toLocaleString()} bookings per month</p>
          {user.role === 'owner' && key !== d.plan && <button className="ghost" onClick={() => pick(key)}>Switch to {p.label}</button>}
        </div>))}</div>
      <p className="muted">This month: {d.usage.bookings} bookings, {d.usage.staff} team members.</p>
    </>
  );
}

export function Broadcast() {
  const [f, setF] = useState({ subject: '', body: '', audience: 'all', tag: '' }), [busy, setBusy] = useState(false);
  const bind = (k) => ({ value: f[k], onChange: (e) => setF({ ...f, [k]: e.target.value }) });
  return (
    <>
      <header className="page"><h2>Announcements</h2><p className="muted">Message your customers. They get an in-app notification and an email if they have email turned on.</p></header>
      <form className="card form" onSubmit={async (e) => { e.preventDefault(); setBusy(true); try { const r = await api('/broadcast', { method: 'POST', body: { ...f, tag: f.tag || undefined } }); toast(`Sending to ${r.queued} customers`); setF({ ...f, subject: '', body: '' }); } catch (x) { toast(x.message, 'error'); } setBusy(false); }}>
        <label>Who should get it?<select {...bind('audience')}><option value="all">All customers</option><option value="upcoming">Customers with an upcoming booking</option><option value="tag">Customers with a tag</option><option value="winback">Win-back: no visit in 90 days</option></select></label>
        {f.audience === 'tag' && <label>Tag<input {...bind('tag')} placeholder="vip" required /></label>}
        <label>Subject<input {...bind('subject')} required /></label>
        <label>Message<textarea rows={5} {...bind('body')} required /></label>
        <button disabled={busy}>Send announcement</button>
      </form>
    </>
  );
}

// Printable list of one day's bookings
export function Agenda() {
  const [date, setDate] = useState(today()), [rows, setRows] = useState(null);
  useEffect(() => {
    setRows(null);
    const from = new Date(date + 'T00:00:00'), to = new Date(date + 'T23:59:59');
    api(`/appointments?from=${from.toISOString()}&to=${to.toISOString()}&pageSize=500`).then((d) => setRows(d.rows.filter((a) => a.status !== 'cancelled'))).catch((e) => toast(e.message, 'error'));
  }, [date]);
  return (
    <>
      <header className="page row-head"><h2>Daily agenda</h2>
        <div className="actions noprint"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} style={{ width: 'auto' }} /><button onClick={() => window.print()}>Print</button></div></header>
      <MyTasks />
      <h3>{new Date(date + 'T12:00:00').toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</h3>
      {!rows ? <Skeleton rows={3} /> : !rows.length ? <p className="empty">Nothing scheduled.</p> : (
        <div className="card">{rows.map((a) => (
          <div className="agenda-item" key={a.id}>
            <strong>{new Date(a.startsAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</strong>
            <div><strong>{a.Service?.name}</strong><br /><span className="muted">{a.customer?.name} · with {a.staff?.name}{a.Event ? ` · ${a.Event.name}` : ''}</span>{a.notes && <><br /><small>Note: {a.notes}</small></>}</div>
            <Pill s={a.status} />
          </div>))}</div>)}
    </>
  );
}

function Deliveries() {
  const { rows, load } = useList('/webhook-deliveries');
  return (
    <>
      <h3>Recent deliveries</h3>
      <div className="list">{rows.map((d) => (
        <div className="row" key={d.id}><span className={`pill ${d.ok ? 'confirmed' : 'cancelled'}`}>{d.status || 'no reply'}</span><div className="what"><strong>{d.event}</strong><span className="muted">{d.Webhook?.url} · {fmt(d.createdAt)}</span></div>
          <button className="ghost" onClick={() => api(`/webhook-deliveries/${d.id}/retry`, { method: 'POST' }).then((r) => { toast(r.status ? `Resent: answered ${r.status}` : 'Resent: no reply', r.status >= 200 && r.status < 300 ? 'ok' : 'error'); load(); }).catch((e) => toast(e.message, 'error'))}>Resend</button></div>))}
        {!rows.length && <p className="empty">Deliveries will appear here.</p>}</div>
    </>
  );
}

// Tasks assigned to the signed-in team member
export function MyTasks() {
  const { rows, load } = useList('/tasks/mine');
  if (!rows.length) return null;
  return (
    <div className="box" style={{ marginBottom: '1rem' }}><h3>My tasks</h3>
      <ul className="checklist">{rows.map((t) => (
        <li key={t.id}><label className="check" style={{ width: 'auto' }}><input type="checkbox" onChange={() => api(`/tasks/${t.id}`, { method: 'PUT', body: { done: true } }).then(() => { toast('Task done'); load(); })} /><span>{t.title}</span></label>
          <Link to={`/events/${t.Event?.id}`} className="muted">{t.Event?.name}{t.dueDate ? ` · due ${day(t.dueDate)}` : ''}</Link></li>))}</ul></div>
  );
}
