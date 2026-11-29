import { useContext, useEffect, useState } from 'react';
import { api, day, download, fmt, money, OrgCtx } from '../api.js';
import { AddForm, Stars, Pill } from '../components.jsx';
import { useList } from './Manage.jsx';
import { Security, Display } from './Business.jsx';

export function Coupons() {
  const { rows, err, setErr, load } = useList('/coupons');
  return (
    <>
      <header className="page"><h2>Coupons</h2></header>
      <AddForm label="Create coupon" onSubmit={async (v) => { await api('/coupons', { method: 'POST', body: { code: v.code, percentOff: v.percentOff, maxUses: v.maxUses ? Number(v.maxUses) : undefined, expiresAt: v.expiresAt || undefined } }); load(); }} fields={[
        { k: 'code', label: 'Code', req: true }, { k: 'percentOff', label: 'Percent off', type: 'number', min: 1, req: true, def: 10 }, { k: 'maxUses', label: 'Max uses', type: 'number', min: 1 }, { k: 'expiresAt', label: 'Expires', type: 'date' }]} />
      {err && <p className="error">{err}</p>}
      <div className="list">{rows.map((c) => (
        <div className="row" key={c.id}><div className="what"><strong>{c.code}</strong><span className="muted">{c.percentOff}% off · used {c.used}{c.maxUses ? ` of ${c.maxUses}` : ''}{c.expiresAt ? ` · expires ${day(c.expiresAt)}` : ''}</span></div>
          <Pill s={c.active ? 'confirmed' : 'cancelled'} />
          <div className="actions"><button className="ghost" onClick={() => api(`/coupons/${c.id}`, { method: 'PUT', body: { active: !c.active } }).then(load).catch((e) => setErr(e.message))}>{c.active ? 'Turn off' : 'Turn on'}</button>
            <button className="ghost danger" onClick={() => api(`/coupons/${c.id}`, { method: 'DELETE' }).then(load).catch((e) => setErr(e.message))}>Delete</button></div></div>))}</div>
    </>
  );
}

export function Reviews() {
  const { rows, err, load } = useList('/reviews'), { user } = useContext(OrgCtx), manager = ['owner', 'admin'].includes(user.role);
  return (
    <>
      <header className="page"><h2>Reviews</h2></header>
      {err && <p className="error">{err}</p>}{!rows.length && <p className="empty">No reviews yet.</p>}
      <div className="list">{rows.map((r) => (
        <div className="row block" key={r.id}><Stars value={r.rating} /> <strong>{r.customer?.name}</strong> <span className="muted">about {r.staff?.name} · {r.Appointment?.Service?.name} · {day(r.createdAt)}</span>
          {r.comment && <p>{r.comment}</p>}<ReviewReply r={r} manager={manager} reload={load} /></div>))}</div>
    </>
  );
}

export function Audit() {
  const [entity, setEntity] = useState(''), [rows, setRows] = useState([]), [err, setErr] = useState('');
  useEffect(() => { api(`/audit?entity=${encodeURIComponent(entity)}`).then(setRows).catch((e) => setErr(e.message)); }, [entity]);
  return (
    <>
      <header className="page row-head"><div><h2>Audit log</h2><p className="muted">The latest 200 changes made in your organization.</p></div>
        <div className="actions"><select value={entity} onChange={(e) => setEntity(e.target.value)} style={{ width: 'auto' }} aria-label="Filter by type"><option value="">Everything</option>{['Appointment', 'Service', 'Event', 'Quote', 'Invoice', 'Customer', 'User', 'Organization', 'Template'].map((x) => <option key={x}>{x}</option>)}</select>
          <button className="ghost" onClick={() => download('/audit/export.csv', 'audit-log.csv').catch((e) => setErr(e.message))}>Export CSV</button></div></header>
      {err && <p className="error">{err}</p>}
      <div className="scroll"><table><tr><th>When</th><th>Who</th><th>Action</th><th>On</th></tr>
        {rows.map((a) => <tr key={a.id}><td>{fmt(a.createdAt)}</td><td>{a.User?.name}</td><td>{a.action}</td><td>{a.entity}</td></tr>)}</table></div>
    </>
  );
}

function ReviewReply({ r, manager, reload }) {
  const [text, setText] = useState(r.reply || ''), [edit, setEdit] = useState(false);
  const save = (body) => api(`/reviews/${r.id}`, { method: 'PUT', body }).then(() => { setEdit(false); reload(); }).catch((e) => alert(e.message));
  return (
    <>
      {r.reply && !edit && <p className="muted" style={{ borderLeft: '3px solid var(--brand2)', paddingLeft: '.6rem' }}>Reply: {r.reply}</p>}
      {r.hidden && <span className="tag">hidden from public page</span>}
      {manager && (edit
        ? <div className="panel"><label>Reply to this review<textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} /></label><div className="actions"><button onClick={() => save({ reply: text || null })}>Save reply</button><button className="ghost" onClick={() => setEdit(false)}>Cancel</button></div></div>
        : <div className="actions wrap"><button className="ghost" onClick={() => setEdit(true)}>{r.reply ? 'Edit reply' : 'Reply'}</button><button className="ghost" onClick={() => save({ hidden: !r.hidden })}>{r.hidden ? 'Show on public page' : 'Hide from public page'}</button></div>)}
    </>
  );
}

export function Profile({ user, onSaved }) {
  const [f, setF] = useState({ name: user.name, phone: user.phone || '', notifyEmail: user.notifyEmail !== false }), [pw, setPw] = useState({ current: '', next: '' }), [m1, setM1] = useState(''), [m2, setM2] = useState('');
  return (
    <>
      <header className="page"><h2>Profile</h2></header>
      <form className="card form" onSubmit={async (e) => { e.preventDefault(); try { onSaved(await api('/auth/me', { method: 'PUT', body: f })); setM1('Saved'); } catch (x) { setM1(x.message); } }}>
        <label>Name<input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required /></label>
        <label>Phone<input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></label>
        <label className="check"><input type="checkbox" checked={f.notifyEmail} onChange={(e) => setF({ ...f, notifyEmail: e.target.checked })} />Email me about bookings</label>
        <button>Save profile</button>{m1 && <p className="muted">{m1}</p>}
      </form>
      <form className="card form" style={{ marginTop: '1rem' }} onSubmit={async (e) => { e.preventDefault(); try { await api('/auth/me/password', { method: 'PUT', body: pw }); setPw({ current: '', next: '' }); setM2('Password changed'); } catch (x) { setM2(x.message); } }}>
        <h3>Change password</h3>
        <label>Current password<input type="password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} required /></label>
        <label>New password<input type="password" minLength={8} value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} required /></label>
        <button>Change password</button>{m2 && <p className="muted">{m2}</p>}
      </form>
      <Display />
      <Security />
    </>
  );
}

export function Waitlist({ user }) {
  const { rows, err, setErr, load } = useList('/waitlist');
  return (
    <>
      <header className="page"><h2>Waitlist</h2><p className="muted">Customers waiting for a time to open up. They are notified automatically when a booking is cancelled or moved.</p></header>
      {err && <p className="error">{err}</p>}{!rows.length && <p className="empty">Nobody is waiting.</p>}
      <div className="list">{rows.map((w) => (
        <div className="row" key={w.id}><div className="what"><strong>{w.Service?.name} on {w.date}</strong><span className="muted">with {w.staff?.name}{user.role !== 'customer' ? ` · ${w.customer?.name}` : ''}</span></div>
          <button className="ghost danger" onClick={() => api(`/waitlist/${w.id}`, { method: 'DELETE' }).then(load).catch((e) => setErr(e.message))}>Remove</button></div>))}</div>
    </>
  );
}

