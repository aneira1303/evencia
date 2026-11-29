import { useContext, useEffect, useState } from 'react';
import { api, day, download, money, session, OrgCtx } from '../api.js';
import { AddForm, Pill } from '../components.jsx';
import { toast, Icon, applyDisplay } from '../ui.jsx';
import { useList } from './Manage.jsx';

const fail = (e) => toast(e.message, 'error');
const copy = (text) => navigator.clipboard?.writeText(text).then(() => toast('Copied')).catch(() => toast('Copy failed', 'error'));

export function GiftCards() {
  const { org } = useContext(OrgCtx), { rows, load } = useList('/giftcards');
  return (
    <>
      <header className="page"><h2>Gift cards</h2><p className="muted">Issue a code, then customers enter it when booking. The balance is used up as bookings are made.</p></header>
      <AddForm label="Issue gift card" onSubmit={async (v) => { await api('/giftcards', { method: 'POST', body: { code: v.code || undefined, initialValue: Number(v.value), expiresAt: v.expiresAt || undefined, note: v.note || undefined } }); toast('Gift card issued'); load(); }}
        fields={[{ k: 'code', label: 'Code (blank = generate)' }, { k: 'value', label: `Value (${org.currency})`, type: 'number', min: 1, req: true }, { k: 'expiresAt', label: 'Expires', type: 'date' }, { k: 'note', label: 'Note' }]} />
      <div className="list">{rows.map((g) => (
        <div className="row" key={g.id}><div className="what"><strong>{g.code}</strong><span className="muted">Balance {money(g.balance, org.currency)} of {money(g.initialValue, org.currency)}{g.expiresAt ? ` · expires ${day(g.expiresAt)}` : ''}{g.note ? ` · ${g.note}` : ''}</span></div>
          <Pill s={g.active && Number(g.balance) > 0 ? 'confirmed' : 'cancelled'} />
          <div className="actions"><button className="ghost" onClick={() => copy(g.code)}>Copy</button><button className="ghost" onClick={() => api(`/giftcards/${g.id}`, { method: 'PUT', body: { active: !g.active } }).then(load).catch(fail)}>{g.active ? 'Disable' : 'Enable'}</button>
            <button className="ghost danger" onClick={() => api(`/giftcards/${g.id}`, { method: 'DELETE' }).then(load).catch(fail)}>Delete</button></div></div>))}
        {!rows.length && <p className="empty">No gift cards yet.</p>}</div>
    </>
  );
}

export function Resources() {
  const { rows, load } = useList('/resources');
  return (
    <>
      <header className="page"><h2>Rooms &amp; resources</h2><p className="muted">Venues, rooms and equipment that can be booked along with a service. A room can only be used once at a time.</p></header>
      <AddForm label="Add resource" onSubmit={async (v) => { await api('/resources', { method: 'POST', body: { name: v.name, kind: v.kind, capacity: v.capacity ? Number(v.capacity) : undefined } }); load(); }}
        fields={[{ k: 'name', label: 'Name', req: true }, { k: 'kind', label: 'Kind', opts: ['room', 'equipment', 'vehicle'], def: 'room' }, { k: 'capacity', label: 'Capacity', type: 'number', min: 1 }]} />
      <div className="list">{rows.map((x) => (
        <div className="row" key={x.id}><div className="what"><strong>{x.name}</strong><span className="muted">{x.kind}{x.capacity ? ` · up to ${x.capacity}` : ''}</span></div><Pill s={x.active ? 'confirmed' : 'cancelled'} />
          <div className="actions"><button className="ghost" onClick={() => api(`/resources/${x.id}`, { method: 'PUT', body: { active: !x.active } }).then(load).catch(fail)}>{x.active ? 'Disable' : 'Enable'}</button>
            <button className="ghost danger" onClick={() => api(`/resources/${x.id}`, { method: 'DELETE' }).then(load).catch(fail)}>Delete</button></div></div>))}
        {!rows.length && <p className="empty">No rooms or resources yet.</p>}</div>
    </>
  );
}

export function Vendors() {
  const { rows, load } = useList('/vendors');
  return (
    <>
      <header className="page"><h2>Vendors</h2><p className="muted">Caterers, decorators and other suppliers. Link them to expenses on an event's budget.</p></header>
      <AddForm label="Add vendor" onSubmit={async (v) => { await api('/vendors', { method: 'POST', body: { name: v.name, category: v.category || undefined, phone: v.phone || undefined, email: v.email || undefined } }); load(); }}
        fields={[{ k: 'name', label: 'Name', req: true }, { k: 'category', label: 'Category' }, { k: 'phone', label: 'Phone' }, { k: 'email', label: 'Email' }]} />
      <div className="list">{rows.map((v) => <Vendor key={v.id} v={v} reload={load} />)}{!rows.length && <p className="empty">No vendors yet.</p>}</div>
    </>
  );
}
function Vendor({ v, reload }) {
  const [notes, setNotes] = useState(v.notes || '');
  return (
    <details className="row block"><summary><strong>{v.name}</strong> <span className="muted">{[v.category, v.phone, v.email].filter(Boolean).join(' · ')}</span></summary>
      <div className="panel"><label>Notes<textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
        <div className="actions"><button onClick={() => api(`/vendors/${v.id}`, { method: 'PUT', body: { notes } }).then(() => toast('Saved')).catch(fail)}>Save notes</button>
          <button className="ghost danger" onClick={() => confirm(`Delete ${v.name}?`) && api(`/vendors/${v.id}`, { method: 'DELETE' }).then(reload).catch(fail)}>Delete</button></div></div></details>
  );
}

export function ApiKeys() {
  const { rows, load } = useList('/api-keys'), [fresh, setFresh] = useState('');
  return (
    <>
      <header className="page"><h2>Integrations</h2><p className="muted">Read-only API for your own tools. Send the key in the <code>X-API-Key</code> header.</p></header>
      {fresh && <div className="card" style={{ marginBottom: '1rem' }}><p><strong>Copy your key now. It will not be shown again.</strong></p><p><code style={{ wordBreak: 'break-all' }}>{fresh}</code></p>
        <div className="actions"><button onClick={() => copy(fresh)}>Copy key</button><button className="ghost" onClick={() => setFresh('')}>I have saved it</button></div></div>}
      <AddForm label="Create API key" onSubmit={async (v) => { const r = await api('/api-keys', { method: 'POST', body: { name: v.name } }); setFresh(r.key); load(); }} fields={[{ k: 'name', label: 'Name (for example Zapier)', req: true }]} />
      <div className="list">{rows.map((k) => (
        <div className="row" key={k.id}><div className="what"><strong>{k.name}</strong><span className="muted"><code>{k.prefix}…</code> · {k.lastUsedAt ? `last used ${day(k.lastUsedAt)}` : 'never used'}</span></div>
          <button className="ghost danger" onClick={() => confirm('Revoke this key? Anything using it will stop working.') && api(`/api-keys/${k.id}`, { method: 'DELETE' }).then(load).catch(fail)}>Revoke</button></div>))}</div>
      <h3>Endpoints</h3>
      <pre className="code">{`curl -H "X-API-Key: evc_..." ${location.origin}/api/v1/appointments?from=2026-01-01
GET /api/v1/services
GET /api/v1/appointments?from=&to=&status=
GET /api/v1/slots?serviceId=&staffId=&date=YYYY-MM-DD`}</pre>
    </>
  );
}

// Security and privacy tools, shown on the profile page
export function Security() {
  const { user } = useContext(OrgCtx), [on, setOn] = useState(null), [setup, setSetup] = useState(null), [code, setCode] = useState(''), [off, setOff] = useState({ password: '', code: '' }), [cal, setCal] = useState('');
  const [del, setDel] = useState(''), [hist, setHist] = useState([]);
  useEffect(() => { api('/auth/2fa/status').then((r) => setOn(r.enabled)).catch(() => {}); api('/calendar-link').then((r) => setCal(r.url)).catch(() => {}); api('/auth/login-history').then(setHist).catch(() => {}); }, []);
  return (
    <>
      <h3>Two-factor authentication</h3>
      <div className="card form">
        {on === null ? null : on ? (<>
          <p><Pill s="confirmed" /> Two-factor authentication is on.</p>
          <label>Password<input type="password" value={off.password} onChange={(e) => setOff({ ...off, password: e.target.value })} /></label>
          <label>Current code<input value={off.code} onChange={(e) => setOff({ ...off, code: e.target.value })} inputMode="numeric" /></label>
          <div><button className="ghost danger" onClick={() => api('/auth/2fa/disable', { method: 'POST', body: off }).then(() => { setOn(false); setOff({ password: '', code: '' }); toast('Two-factor authentication turned off'); }).catch(fail)}>Turn off</button></div></>)
          : setup ? (<>
            <p>Add this key to an authenticator app (Google Authenticator, Authy, 1Password), then enter the 6-digit code it shows.</p>
            <p><code style={{ wordBreak: 'break-all', fontSize: '1.05rem' }}>{setup.secret}</code></p>
            <div className="actions"><button className="ghost" onClick={() => copy(setup.secret)}>Copy key</button><a href={setup.uri}>Open in authenticator app</a></div>
            <label>6-digit code<input value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" maxLength={6} /></label>
            <div><button onClick={() => api('/auth/2fa/enable', { method: 'POST', body: { code } }).then(() => { setOn(true); setSetup(null); setCode(''); toast('Two-factor authentication is on'); }).catch(fail)}>Confirm and turn on</button></div></>)
          : (<><p className="muted">Ask for a code from your phone each time you sign in.</p><div><button onClick={() => api('/auth/2fa/setup', { method: 'POST' }).then(setSetup).catch(fail)}>Set up</button></div></>)}
      </div>
      <h3>Calendar feed</h3>
      <div className="card form"><p className="muted">Subscribe to your bookings from Google Calendar, Apple Calendar or Outlook using this private link.</p>
        <input readOnly value={cal} onFocus={(e) => e.target.select()} aria-label="Calendar feed link" />
        <div className="actions"><button className="ghost" onClick={() => copy(cal)}>Copy link</button><button className="ghost danger" onClick={() => confirm('Old links will stop working. Continue?') && api('/calendar-link/rotate', { method: 'POST' }).then(() => api('/calendar-link')).then((r) => { setCal(r.url); toast('New link created'); }).catch(fail)}>Create a new link</button></div></div>
      <h3>Sessions</h3>
      <div className="card form"><p className="muted">Recent sign-ins to your account. If you do not recognise one, sign out everywhere and change your password.</p>
        <div className="list">{hist.map((h) => <div key={h.id} className="row"><div className="what"><strong>{new Date(h.createdAt).toLocaleString()}</strong><span className="muted">{h.ip} · {(h.userAgent || '').slice(0, 70)}</span></div></div>)}</div>
        <div><button className="ghost danger" onClick={() => confirm('Sign out of every device, including this one?') && api('/auth/logout-all', { method: 'POST' }).then((r) => { session.set({ ...session.get(), token: r.token }); toast('Signed out of other devices'); location.reload(); }).catch(fail)}>Sign out of all other devices</button></div></div>
      <h3>Your data</h3>
      <div className="card form"><p className="muted">Download everything we hold about you as a file.</p>
        <div><button className="ghost" onClick={() => download('/auth/me/export', 'my-data.json').catch(fail)}><Icon n="download" size={16} /> Download my data</button></div>
        {user.role === 'customer' && <>
          <hr style={{ border: 0, borderTop: '1px solid var(--line)', width: '100%' }} /><p className="muted">Delete your account. Upcoming bookings are cancelled and your personal details are erased. This cannot be undone.</p>
          <label>Confirm with your password<input type="password" value={del} onChange={(e) => setDel(e.target.value)} /></label>
          <div><button className="ghost danger" disabled={!del} onClick={() => confirm('Delete your account permanently?') && api('/auth/me', { method: 'DELETE', body: { password: del } }).then(() => { session.clear(); location.href = '/login'; }).catch(fail)}>Delete my account</button></div></>}
      </div>
    </>
  );
}

export function Display() {
  const [d, setD] = useState(JSON.parse(localStorage.getItem('display') || '{}'));
  const set = (k, v) => { const n = { ...d, [k]: v }; setD(n); localStorage.setItem('display', JSON.stringify(n)); applyDisplay(n); };
  return (
    <>
      <h3>Display and accessibility</h3>
      <div className="card form">
        <label>Text size<select value={d.text || 'normal'} onChange={(e) => set('text', e.target.value)}><option value="normal">Normal</option><option value="large">Large</option><option value="xlarge">Extra large</option></select></label>
        <label className="check" style={{ width: 'auto' }}><input type="checkbox" checked={d.contrast === 'high'} onChange={(e) => set('contrast', e.target.checked ? 'high' : 'normal')} />High contrast</label>
        <label className="check" style={{ width: 'auto' }}><input type="checkbox" checked={d.motion === 'reduce'} onChange={(e) => set('motion', e.target.checked ? 'reduce' : 'normal')} />Reduce motion</label>
      </div>
    </>
  );
}

export function Packages() {
  const { org } = useContext(OrgCtx), pk = useList('/packages'), sold = useList('/customer-packages?all=1'), cu = useList('/customers'), services = useList('/services');
  const opt = (rows, none) => [{ v: '', l: none }, ...rows.map((x) => ({ v: x.id, l: x.name }))];
  return (
    <>
      <header className="page"><h2>Packages</h2><p className="muted">Prepaid session bundles. Customers spend one credit per booking, and a cancelled booking gives the credit back.</p></header>
      <AddForm label="Create package" onSubmit={async (v) => { await api('/packages', { method: 'POST', body: { name: v.name, sessions: Number(v.sessions), price: Number(v.price), validDays: Number(v.validDays), ServiceId: v.ServiceId || null } }); toast('Package created'); pk.load(); }}
        fields={[{ k: 'name', label: 'Name', req: true }, { k: 'sessions', label: 'Sessions', type: 'number', min: 1, def: 5, req: true }, { k: 'price', label: `Price (${org.currency})`, type: 'number', min: 0, def: 0 },
          { k: 'validDays', label: 'Valid for (days)', type: 'number', min: 1, def: 365 }, { k: 'ServiceId', label: 'Only for service', opts: opt(services.rows, 'Any service') }]} />
      <div className="list">{pk.rows.map((p) => (
        <div className="row" key={p.id}><div className="what"><strong>{p.name}</strong><span className="muted">{p.sessions} sessions · {money(p.price, org.currency)} · valid {p.validDays} days</span></div>
          <div className="actions"><button className="ghost" onClick={() => api(`/packages/${p.id}`, { method: 'PUT', body: { active: !p.active } }).then(pk.load).catch(fail)}>{p.active ? 'Pause' : 'Resume'}</button>
            <button className="ghost danger" onClick={() => api(`/packages/${p.id}`, { method: 'DELETE' }).then(pk.load).catch(fail)}>Delete</button></div></div>))}{!pk.rows.length && <p className="empty">No packages yet.</p>}</div>
      <h3>Sell a package to a customer</h3>
      <AddForm label="Add to customer" onSubmit={async (v) => { await api('/customer-packages', { method: 'POST', body: { customerId: v.customerId, packageId: v.packageId } }); toast('Package added'); sold.load(); }}
        fields={[{ k: 'customerId', label: 'Customer', opts: opt(cu.rows, 'Choose a customer') }, { k: 'packageId', label: 'Package', opts: opt(pk.rows.filter((p) => p.active), 'Choose a package') }]} />
      <div className="list">{sold.rows.map((s) => (
        <div className="row" key={s.id}><div className="what"><strong>{s.customer?.name}</strong><span className="muted">{s.Package?.name} · {s.remaining} left{s.expiresAt ? ` · expires ${day(s.expiresAt)}` : ''}</span></div>
          <button className="ghost danger" onClick={() => api(`/customer-packages/${s.id}`, { method: 'DELETE' }).then(sold.load).catch(fail)}>Remove</button></div>))}</div>
    </>
  );
}
