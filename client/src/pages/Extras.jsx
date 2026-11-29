import { useContext, useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, countdown, day, download, fmt, money, OrgCtx } from '../api.js';
import { Donut } from '../charts.jsx';
import { AddForm, Pill } from '../components.jsx';
import { toast, Skeleton } from '../ui.jsx';
import { useList } from './Manage.jsx';

const fail = (e) => toast(e.message, 'error');

export function Customers({ user }) {
  const { org } = useContext(OrgCtx), manager = ['owner', 'admin'].includes(user.role), [sp] = useSearchParams();
  const [q, setQ] = useState(sp.get('q') || ''), [tag, setTag] = useState(''), [rows, setRows] = useState(null), [all, setAll] = useState([]), [imp, setImp] = useState(false), [csv, setCsv] = useState('');
  const load = () => api(`/customers?q=${encodeURIComponent(q)}&tag=${encodeURIComponent(tag)}`).then((r) => { setRows(r); if (!tag && !q) setAll([...new Set(r.flatMap((c) => c.tags || []))]); }).catch(fail);
  useEffect(() => { load(); }, [tag]);
  return (
    <>
      <header className="page row-head"><h2>Customers</h2>
        {manager && <div className="actions"><button className="ghost" onClick={() => setImp(!imp)}>Import CSV</button><button className="ghost" onClick={() => download('/customers/export.csv', 'customers.csv').catch(fail)}>Export CSV</button></div>}</header>
      {imp && (
        <div className="card form" style={{ marginBottom: '1rem', maxWidth: 'none' }}>
          <p className="muted">One customer per line: <code>name,email,phone,tags</code> (separate tags with semicolons). Up to 500 rows. Existing emails are skipped.</p>
          <textarea rows={5} value={csv} onChange={(e) => setCsv(e.target.value)} placeholder={'Asha Rao,asha@example.com,+91 98200 00000,vip;wedding'} />
          <div><button disabled={!csv.trim()} onClick={() => api('/customers/import', { method: 'POST', body: { csv } }).then((r) => { toast(`${r.created} added, ${r.skipped} skipped${r.errors.length ? `, ${r.errors.length} problems` : ''}`); if (r.errors.length) alert(r.errors.join('\n')); setCsv(''); load(); }).catch(fail)}>Import</button></div>
        </div>)}
      <form className="inline" onSubmit={(e) => { e.preventDefault(); load(); }}><label>Search<input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name or email" /></label><button>Search</button></form>
      {all.length > 0 && <p>{all.map((t) => <button key={t} className={`tag ${tag === t ? '' : ''}`} style={{ border: 0, cursor: 'pointer', outline: tag === t ? '2px solid var(--brand)' : 'none' }} onClick={() => setTag(tag === t ? '' : t)}>{t}</button>)}</p>}
      {!rows ? <Skeleton /> : !rows.length ? <p className="empty">No customers found.</p> : <div className="list">{rows.map((c) => <Customer key={c.id} c={c} cur={org.currency} />)}</div>}
    </>
  );
}
function Customer({ c, cur }) {
  const [notes, setNotes] = useState(c.internalNotes || ''), [tags, setTags] = useState((c.tags || []).join(', ')), [blocked, setBlocked] = useState(!!c.blocked);
  return (
    <details className="row block">
      <summary><strong>{c.name}</strong> <span className="muted">{c.email} · {c.bookings} bookings · {money(c.spent, cur)} paid{c.noShows ? ` · ${c.noShows} no-show${c.noShows > 1 ? 's' : ''}` : ''} · joined {day(c.createdAt)}</span> {(c.tags || []).map((t) => <span key={t} className="tag">{t}</span>)}{blocked && <span className="tag" style={{ background: 'var(--bad)', color: '#fff' }}>blocked</span>}</summary>
      <div className="panel">
        <label>Tags (comma separated)<input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="vip, wedding" /></label>
        <label>Private notes (customers never see these)<textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
        <div><button onClick={() => api(`/customers/${c.id}`, { method: 'PUT', body: { internalNotes: notes, tags: tags.split(',').map((x) => x.trim()).filter(Boolean) } }).then(() => toast('Saved')).catch(fail)}>Save</button> <button className="ghost danger" onClick={() => api(`/customers/${c.id}`, { method: 'PUT', body: { blocked: !blocked } }).then(() => { setBlocked(!blocked); toast(blocked ? 'Customer unblocked' : 'Customer blocked from online booking'); }).catch(fail)}>{blocked ? 'Unblock' : 'Block online booking'}</button></div>
      </div>
    </details>
  );
}

export function EventDetail({ user }) {
  const { id } = useParams(), { org } = useContext(OrgCtx), manager = ['owner', 'admin'].includes(user.role), cur = org.currency;
  const [d, setD] = useState(null), [f, setF] = useState(null), [tab, setTab] = useState('overview'), nav = useNavigate();
  const clone = () => {
    const when = prompt('Start date and time for the copy (YYYY-MM-DD HH:MM). Leave blank to copy the checklist only.', ''); if (when === null) return;
    const startsAt = when.trim() ? new Date(when.trim().replace(' ', 'T')) : null; if (startsAt && isNaN(startsAt)) return toast('That date was not understood.', 'error');
    api(`/events/${id}/clone`, { method: 'POST', body: { startsAt: startsAt?.toISOString() } }).then((c) => { toast('Event duplicated'); nav(`/events/${c.id}`); }).catch(fail);
  };
  const load = () => api(`/events/${id}`).then((x) => { setD(x); setF((p) => p || { status: x.event.status, budget: x.event.budget, description: x.event.description || '', capacity: x.event.capacity ?? '' }); }).catch(fail);
  useEffect(() => { load(); }, [id]);
  if (!d) return <Skeleton rows={3} />;
  const { event, tasks, appointments } = d, doneN = tasks.filter((t) => t.done).length;
  const tabs = [['overview', 'Overview'], ['tasks', `Checklist (${doneN}/${tasks.length})`], ['sessions', 'Run of show'], ['guests', 'Guests'], ['seating', 'Seating'], ...(manager ? [['budget', 'Budget']] : []), ['bookings', `Bookings (${appointments.length})`]];
  return (
    <>
      <header className="page"><Link to="/events">← All events</Link><div className="row-head"><h2>{event.name}</h2>{manager && <button className="ghost" onClick={clone}>Duplicate event</button>}</div><p className="muted">{event.venue}{event.startsAt ? ` · ${fmt(event.startsAt)}` : ''}</p></header>
      <div className="actions noprint" style={{ marginBottom: '.6rem' }}>{event.startsAt && <span className="countdown">{countdown(event.startsAt)}</span>}<Link to={`/checkin/${id}`}><button className="ghost">Check-in mode</button></Link></div>
      <div className="tabs" role="tablist">{tabs.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>
      {tab === 'overview' && (
        <form className="inline" onSubmit={async (e) => { e.preventDefault(); try { await api(`/events/${id}`, { method: 'PUT', body: { status: f.status, budget: f.budget || 0, description: f.description, capacity: f.capacity === '' ? undefined : Number(f.capacity) } }); toast('Event saved'); } catch (x) { fail(x); } }}>
          <label>Status<select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>{['planning', 'live', 'completed', 'cancelled'].map((s) => <option key={s}>{s}</option>)}</select></label>
          <label>Budget ({cur})<input type="number" min="0" value={f.budget} onChange={(e) => setF({ ...f, budget: e.target.value })} /></label>
          <label>Guest capacity<input type="number" min="0" value={f.capacity} onChange={(e) => setF({ ...f, capacity: e.target.value })} /></label>
          <label style={{ flexBasis: '100%' }}>Description<input value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></label><button>Save</button>
        </form>)}
      {tab === 'tasks' && <Tasks id={id} tasks={tasks} reload={load} />}
      {tab === 'sessions' && <Sessions id={id} />}
      {tab === 'seating' && <Seating id={id} />}
      {tab === 'guests' && <Guests id={id} capacity={event.capacity} />}
      {tab === 'budget' && <Budget id={id} budget={Number(event.budget)} cur={cur} appts={appointments} />}
      {tab === 'bookings' && (appointments.length ? <div className="list">{appointments.map((a) => (
        <div className="row" key={a.id}><div className="when">{fmt(a.startsAt)}</div><div className="what"><strong>{a.Service?.name}</strong><span className="muted">{a.staff?.name} · {a.customer?.name}</span></div><Pill s={a.status} /></div>))}</div>
        : <p className="empty">No bookings are linked to this event yet.</p>)}
    </>
  );
}

function Tasks({ id, tasks, reload }) {
  const team = useList('/team');
  return (
    <>
      <AddForm label="Add task" onSubmit={async (v) => { await api('/tasks', { method: 'POST', body: { title: v.title, EventId: id, dueDate: v.dueDate || undefined, assigneeId: v.assigneeId || undefined } }); reload(); }} fields={[{ k: 'title', label: 'Task', req: true }, { k: 'dueDate', label: 'Due', type: 'date' }, { k: 'assigneeId', label: 'Assign to', opts: [{ v: '', l: 'Unassigned' }, ...team.rows.map((m) => ({ v: m.id, l: m.name }))] }]} />
      <div className="list">{tasks.map((t) => (
        <div className="row" key={t.id}>
          <label className="check"><input type="checkbox" checked={t.done} onChange={() => api(`/tasks/${t.id}`, { method: 'PUT', body: { done: !t.done } }).then(reload)} /><span style={{ textDecoration: t.done ? 'line-through' : 'none' }}>{t.title}</span></label>
          {t.assigneeId && <span className="tag">{team.rows.find((m) => m.id === t.assigneeId)?.name}</span>}{t.dueDate && <span className="muted">due {day(t.dueDate)}</span>}<button className="ghost danger" onClick={() => api(`/tasks/${t.id}`, { method: 'DELETE' }).then(reload)}>Delete</button></div>))}
        {!tasks.length && <p className="empty">No tasks yet.</p>}</div>
    </>
  );
}

function Guests({ id, capacity }) {
  const { rows, load } = useList(`/guests?eventId=${id}`);
  const set = (g, status) => api(`/guests/${g.id}`, { method: 'PUT', body: { status } }).then(load).catch(fail);
  const heads = (st) => rows.filter((g) => st.includes(g.status)).reduce((n, g) => n + g.partySize, 0), going = heads(['confirmed', 'checked_in']);
  return (
    <>
      <div className="stats">
        <div className="stat"><span className="muted">Confirmed</span><strong>{going}{capacity ? ` / ${capacity}` : ''}</strong>{capacity > 0 && <div className="meter"><i style={{ width: `${Math.min(100, (going / capacity) * 100)}%` }} /></div>}</div>
        <div className="stat"><span className="muted">Checked in</span><strong>{heads(['checked_in'])}</strong></div><div className="stat"><span className="muted">Awaiting reply</span><strong>{heads(['invited'])}</strong></div>
      </div>
      <div className="actions" style={{ marginBottom: '.8rem' }}><button className="ghost" onClick={() => api(`/events/${id}/invite-guests`, { method: 'POST' }).then((r) => toast(`${r.sent} invitation emails sent`)).catch(fail)}>Email RSVP invitations</button></div>
      <GuestTools id={id} rows={rows} reload={load} />
      <AddForm label="Add guest" onSubmit={async (v) => { await api('/guests', { method: 'POST', body: { EventId: id, name: v.name, email: v.email || undefined, partySize: Number(v.partySize), dietary: v.dietary || undefined } }); load(); }}
        fields={[{ k: 'name', label: 'Name', req: true }, { k: 'email', label: 'Email' }, { k: 'partySize', label: 'Party size', type: 'number', min: 1, def: 1 }, { k: 'dietary', label: 'Dietary needs' }]} />
      <div className="list">{rows.map((g) => (
        <div className="row" key={g.id}><div className="what"><strong>{g.name}{g.partySize > 1 ? ` +${g.partySize - 1}` : ''}</strong><span className="muted">{[g.email, g.dietary && `Diet: ${g.dietary}`].filter(Boolean).join(' · ')}</span></div>
          <select value={g.status} onChange={(e) => set(g, e.target.value)} style={{ width: 'auto' }} aria-label={`Status for ${g.name}`}>{['invited', 'confirmed', 'declined', 'checked_in'].map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}</select>
          {g.status !== 'checked_in' && <button onClick={() => set(g, 'checked_in')}>Check in</button>}
          <button className="ghost danger" onClick={() => api(`/guests/${g.id}`, { method: 'DELETE' }).then(load).catch(fail)}>Remove</button></div>))}
        {!rows.length && <p className="empty">No guests yet.</p>}</div>
    </>
  );
}

function Budget({ id, budget, cur, appts }) {
  const { rows, load } = useList(`/expenses?eventId=${id}`), vendors = useList('/vendors'), invoices = useList(`/invoices?eventId=${id}`);
  const spent = rows.reduce((n, x) => n + Number(x.amount), 0), paid = rows.filter((x) => x.paid).reduce((n, x) => n + Number(x.amount), 0), over = budget > 0 && spent > budget;
  const income = (appts || []).filter((a) => a.paymentStatus === 'paid').reduce((n, a) => n + Number(a.amount), 0) + invoices.rows.filter((i) => i.status === 'paid').reduce((n, i) => n + Number(i.total), 0);
  const cats = {}; rows.forEach((x) => { const k = x.category || 'Other'; cats[k] = (cats[k] || 0) + Number(x.amount); });
  return (
    <>
      <div className="stats">
        <div className="stat"><span className="muted">Budget</span><strong>{money(budget, cur)}</strong></div>
        <div className="stat"><span className="muted">Planned spend</span><strong style={over ? { color: 'var(--bad)' } : null}>{money(spent, cur)}</strong>{budget > 0 && <div className="meter"><i style={{ width: `${Math.min(100, (spent / budget) * 100)}%`, background: over ? 'var(--bad)' : undefined }} /></div>}</div>
        <div className="stat"><span className="muted">Paid so far</span><strong>{money(paid, cur)}</strong></div>
        <div className="stat"><span className="muted">{over ? 'Over budget by' : 'Remaining'}</span><strong>{money(Math.abs(budget - spent), cur)}</strong></div>
      </div>
      <div className="grid">
        <div className="box"><h3>Profit and loss</h3>
          <p>Income received: <strong>{money(income, cur)}</strong><br /><span className="muted">paid bookings and paid invoices for this event</span></p>
          <p>Planned expenses: <strong>{money(spent, cur)}</strong></p>
          <p>{income - spent >= 0 ? 'Profit' : 'Loss'}: <strong style={{ color: income - spent >= 0 ? 'var(--ok)' : 'var(--bad)' }}>{money(Math.abs(income - spent), cur)}</strong></p></div>
        <div className="box"><h3>Where the money goes</h3><Donut items={Object.entries(cats).map(([label, value], i) => ({ label, value, color: ['#6d3df2', '#ec4899', '#f59e0b', '#0ea5e9', '#10b981', '#ef4444'][i % 6] }))} /></div>
      </div>
      <AddForm label="Add expense" onSubmit={async (v) => { await api('/expenses', { method: 'POST', body: { EventId: id, title: v.title, category: v.category || undefined, amount: Number(v.amount), VendorId: v.VendorId || null } }); load(); }}
        fields={[{ k: 'title', label: 'Item', req: true }, { k: 'category', label: 'Category' }, { k: 'VendorId', label: 'Vendor', opts: [{ v: '', l: 'None' }, ...vendors.rows.map((x) => ({ v: x.id, l: x.name }))] }, { k: 'amount', label: `Amount (${cur})`, type: 'number', min: 0, req: true }]} />
      <div className="list">{rows.map((x) => (
        <div className="row" key={x.id}><div className="what"><strong>{x.title}</strong><span className="muted">{[x.category, x.Vendor?.name].filter(Boolean).join(' · ')}</span></div><strong>{money(x.amount, cur)}</strong>
          <label className="check"><input type="checkbox" checked={x.paid} onChange={() => api(`/expenses/${x.id}`, { method: 'PUT', body: { paid: !x.paid } }).then(load).catch(fail)} />Paid</label>
          <button className="ghost danger" onClick={() => api(`/expenses/${x.id}`, { method: 'DELETE' }).then(load).catch(fail)}>Delete</button></div>))}
        {!rows.length && <p className="empty">No expenses yet.</p>}</div>
    </>
  );
}

export function Settings() {
  const [f, setF] = useState(null), holidays = useList('/holidays');
  useEffect(() => { api('/settings').then(setF); }, []);
  if (!f) return <Skeleton rows={3} />;
  const field = (k, label, type = 'text', hint) => <label>{label}<input type={type} value={f[k] ?? ''} onChange={(e) => setF({ ...f, [k]: e.target.value })} />{hint && <small>{hint}</small>}</label>;
  const save = async (e) => { e.preventDefault(); try { await api('/settings', { method: 'PUT', body: { name: f.name, currency: f.currency, utcOffsetMin: f.utcOffsetMin, minNoticeHours: f.minNoticeHours, maxAdvanceDays: f.maxAdvanceDays, cancelWindowHours: f.cancelWindowHours, noShowLimit: f.noShowLimit, followUpHours: f.followUpHours, reminderHours: f.reminderHours || [], weeklyDigest: !!f.weeklyDigest, brandColor: f.brandColor || null, logoUrl: f.logoUrl || '', welcomeText: f.welcomeText || null, bannerText: f.bannerText || null, taxPct: Number(f.taxPct || 0), loyalty: f.loyalty || { enabled: false, silverVisits: 5, silverPct: 5, goldVisits: 10, goldPct: 10 } } }); toast('Settings saved. Reload to refresh the currency everywhere.'); } catch (x) { fail(x); } };
  return (
    <>
      <header className="page"><h2>Settings</h2></header>
      <form className="card form" onSubmit={save}>
        {field('name', 'Organization name')}{field('currency', 'Currency code', 'text', 'For example INR, USD, EUR')}
        {field('utcOffsetMin', 'Time zone offset from UTC (minutes)', 'number', 'India is 330')}
        {field('minNoticeHours', 'Minimum booking notice (hours)', 'number', 'Customers cannot book sooner than this')}
        {field('maxAdvanceDays', 'Booking window (days ahead)', 'number')}
        {field('cancelWindowHours', 'Customer cancellation window (hours)', 'number', 'Customers cannot cancel or move bookings inside this window')}
        {field('noShowLimit', 'Block customers after this many no-shows', 'number', '0 turns automatic blocking off')}
        <label>Reminder times before a booking (hours, comma separated)<input value={(f.reminderHours || []).join(', ')} onChange={(e) => setF({ ...f, reminderHours: e.target.value.split(',').map((x) => Number(x.trim())).filter(Boolean) })} /><small>For example 24, 2. Up to four.</small></label>
        {field('followUpHours', 'Ask for a review this many hours after a visit', 'number', '0 turns follow-ups off')}
        <label className="check" style={{ width: 'auto' }}><input type="checkbox" checked={!!f.weeklyDigest} onChange={(e) => setF({ ...f, weeklyDigest: e.target.checked })} />Email a weekly summary to owners and admins</label>
        <label>Tax rate used on quotes and invoices (%)<input type="number" min="0" max="100" step="any" value={f.taxPct ?? 0} onChange={(e) => setF({ ...f, taxPct: e.target.value })} /></label>
        <label>Message shown to everyone in the app<input value={f.bannerText || ''} onChange={(e) => setF({ ...f, bannerText: e.target.value })} /><small>Leave blank for none.</small></label>
        <h3>Loyalty rewards</h3>
        <label className="check" style={{ width: 'auto' }}><input type="checkbox" checked={!!f.loyalty?.enabled} onChange={(e) => setF({ ...f, loyalty: { silverVisits: 5, silverPct: 5, goldVisits: 10, goldPct: 10, ...(f.loyalty || {}), enabled: e.target.checked } })} />Give returning customers an automatic discount</label>
        {f.loyalty?.enabled && <div className="inline" style={{ margin: 0 }}>{[['silverVisits', 'Silver after visits'], ['silverPct', 'Silver discount %'], ['goldVisits', 'Gold after visits'], ['goldPct', 'Gold discount %']].map(([k, l]) => (
          <label key={k}>{l}<input type="number" min="0" value={f.loyalty[k]} onChange={(e) => setF({ ...f, loyalty: { ...f.loyalty, [k]: e.target.value } })} /></label>))}</div>}
        <h3>Branding for your public booking page</h3>
        <label>Brand color<input type="color" value={f.brandColor || '#3b4cff'} onChange={(e) => setF({ ...f, brandColor: e.target.value })} /></label>
        {field('logoUrl', 'Logo image address (https)', 'url')}{field('welcomeText', 'Welcome message')}
        <button>Save settings</button>
      </form>
      <h3>Share your booking page</h3>
      <div className="card form" style={{ maxWidth: 'none' }}>
        <p>Public page: <a href={`/b/${f.slug}`}>{location.origin}/b/{f.slug}</a></p>
        <p className="muted">Embed it on your own website:</p>
        <pre className="code">{`<iframe src="${location.origin}/embed/${f.slug}" width="100%" height="760" style="border:0" title="Book with ${f.name}"></iframe>`}</pre>
        <p className="muted">When you host the app, allow framing from your site (a Content-Security-Policy frame-ancestors rule) so the widget can load.</p>
      </div>
      <h3>Closed dates</h3><p className="muted">Nobody can be booked on these days, across the whole organization.</p>
      <AddForm label="Add closed date" onSubmit={async (v) => { await api('/holidays', { method: 'POST', body: { date: v.date, name: v.name || undefined } }); toast('Closed date added'); holidays.load(); }} fields={[{ k: 'date', label: 'Date', type: 'date', req: true }, { k: 'name', label: 'Reason' }]} />
      <div className="list">{holidays.rows.map((h) => (
        <div className="row" key={h.id}><div className="what"><strong>{h.date}</strong><span className="muted">{h.name}</span></div><button className="ghost danger" onClick={() => api(`/holidays/${h.id}`, { method: 'DELETE' }).then(holidays.load).catch(fail)}>Remove</button></div>))}</div>
    </>
  );
}

function Sessions({ id }) {
  const { rows, load } = useList(`/sessions?eventId=${id}`);
  const t = (iso) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return (
    <>
      <AddForm label="Add session" onSubmit={async (v) => { await api('/sessions', { method: 'POST', body: { EventId: id, title: v.title, startsAt: new Date(v.startsAt).toISOString(), endsAt: v.endsAt ? new Date(v.endsAt).toISOString() : undefined, location: v.location || undefined } }); load(); }}
        fields={[{ k: 'title', label: 'What happens', req: true }, { k: 'startsAt', label: 'Starts', type: 'datetime-local', req: true }, { k: 'endsAt', label: 'Ends', type: 'datetime-local' }, { k: 'location', label: 'Where' }]} />
      {!rows.length ? <p className="empty">Build the run of show: arrivals, speeches, meals, anything with a time.</p> : (
        <ol className="timeline">{rows.map((s) => (
          <li key={s.id}><b>{t(s.startsAt)}{s.endsAt ? ` to ${t(s.endsAt)}` : ''}</b> {s.title}{s.location && <span className="muted"> · {s.location}</span>}<br /><small>{day(s.startsAt)}</small>
            <button className="linkish" style={{ marginLeft: '.6rem', color: 'var(--bad)' }} onClick={() => api(`/sessions/${s.id}`, { method: 'DELETE' }).then(load).catch(fail)}>remove</button></li>))}</ol>)}
    </>
  );
}

function GuestTools({ id, rows, reload }) {
  const [open, setOpen] = useState(''), [csv, setCsv] = useState(''), [m, setM] = useState({ subject: '', body: '', status: 'all' });
  const diets = {}; rows.forEach((g) => { if (g.dietary) diets[g.dietary] = (diets[g.dietary] || 0) + g.partySize; });
  return (
    <div className="noprint" style={{ marginBottom: '1rem' }}>
      <div className="actions wrap"><button className="ghost" onClick={() => setOpen(open === 'csv' ? '' : 'csv')}>Import CSV</button><button className="ghost" onClick={() => setOpen(open === 'msg' ? '' : 'msg')}>Message guests</button><button className="ghost" onClick={() => window.print()}>Print guest list</button></div>
      {Object.keys(diets).length > 0 && <p className="muted">Catering notes: {Object.entries(diets).map(([k, v]) => `${k} (${v})`).join(', ')}</p>}
      {open === 'csv' && <div className="card form" style={{ maxWidth: 'none', marginTop: '.6rem' }}><p className="muted">One guest per line: <code>name,email,party size,dietary needs</code>. Up to 500 rows.</p>
        <textarea rows={4} value={csv} onChange={(e) => setCsv(e.target.value)} placeholder="Meera Shah,meera@example.com,2,Vegetarian" />
        <div><button disabled={!csv.trim()} onClick={() => api(`/events/${id}/import-guests`, { method: 'POST', body: { csv } }).then((r) => { toast(`${r.created} guests added${r.errors.length ? `, ${r.errors.length} problems` : ''}`); setCsv(''); reload(); }).catch(fail)}>Import</button></div></div>}
      {open === 'msg' && <div className="card form" style={{ maxWidth: 'none', marginTop: '.6rem' }}>
        <label>Send to<select value={m.status} onChange={(e) => setM({ ...m, status: e.target.value })}>{['all', 'invited', 'confirmed', 'declined', 'checked_in'].map((s) => <option key={s} value={s}>{s === 'all' ? 'All guests with an email' : s.replace('_', ' ')}</option>)}</select></label>
        <label>Subject<input value={m.subject} onChange={(e) => setM({ ...m, subject: e.target.value })} /></label><label>Message<textarea rows={4} value={m.body} onChange={(e) => setM({ ...m, body: e.target.value })} /></label>
        <div><button disabled={!m.subject || !m.body} onClick={() => api(`/events/${id}/message-guests`, { method: 'POST', body: m }).then((r) => { toast(`Sending to ${r.queued} guests`); setM({ ...m, subject: '', body: '' }); }).catch(fail)}>Send</button></div></div>}
    </div>
  );
}

function Seating({ id }) {
  const tables = useList(`/tables?eventId=${id}`), guests = useList(`/guests?eventId=${id}`), seat = (g, tableId) => api(`/guests/${g.id}`, { method: 'PUT', body: { EventTableId: tableId || null } }).then(guests.load).catch(fail);
  const going = guests.rows.filter((g) => g.status !== 'declined'), loose = going.filter((g) => !g.EventTableId);
  return (
    <>
      <div className="noprint"><AddForm label="Add table" onSubmit={async (v) => { await api('/tables', { method: 'POST', body: { EventId: id, name: v.name, seats: Number(v.seats) } }); tables.load(); }} fields={[{ k: 'name', label: 'Table name', req: true }, { k: 'seats', label: 'Seats', type: 'number', min: 1, def: 8 }]} /></div>
      <div className="seating">{tables.rows.map((t) => {
        const here = going.filter((g) => g.EventTableId === t.id), used = here.reduce((n, g) => n + g.partySize, 0), over = used > t.seats;
        return (
          <div className="box" key={t.id} style={over ? { borderColor: 'var(--bad)' } : null}>
            <div className="row-head"><h3 style={{ margin: 0 }}>{t.name}</h3><span className={over ? 'error' : 'muted'}>{used} / {t.seats} seats</span></div>
            <div className="meter" style={{ margin: '.4rem 0' }}><i style={{ width: `${Math.min(100, (used / t.seats) * 100)}%`, background: over ? 'var(--bad)' : undefined }} /></div>
            {here.map((g) => <p key={g.id} className="seatrow">{g.name}{g.partySize > 1 ? ` +${g.partySize - 1}` : ''}{g.dietary ? <small> · {g.dietary}</small> : null}<button className="linkish noprint" onClick={() => seat(g, null)}>remove</button></p>)}
            <button className="ghost noprint" style={{ marginTop: '.4rem' }} onClick={() => confirm(`Delete ${t.name}? Guests become unseated.`) && api(`/tables/${t.id}`, { method: 'DELETE' }).then(() => { tables.load(); guests.load(); }).catch(fail)}>Delete table</button>
          </div>);
      })}</div>
      <h3>Not seated yet ({loose.length})</h3>
      <div className="list">{loose.map((g) => (
        <div className="row" key={g.id}><div className="what"><strong>{g.name}{g.partySize > 1 ? ` +${g.partySize - 1}` : ''}</strong><span className="muted">{g.status.replace('_', ' ')}{g.dietary ? ` · ${g.dietary}` : ''}</span></div>
          <select style={{ width: 'auto' }} value="" onChange={(e) => seat(g, e.target.value)} aria-label={`Seat ${g.name}`}><option value="">Seat at…</option>{tables.rows.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>))}
        {!loose.length && <p className="empty">Everyone is seated.</p>}</div>
      <div className="actions noprint"><button className="ghost" onClick={() => window.print()}>Print seating plan</button></div>
    </>
  );
}

// Fast check-in at the door: search, tap, done
export function CheckIn() {
  const { id } = useParams(), [ev, setEv] = useState(null), [q, setQ] = useState(''), guests = useList(`/guests?eventId=${id}`);
  useEffect(() => { api(`/events/${id}`).then((x) => setEv(x.event)).catch(fail); }, [id]);
  const set = (g, status) => api(`/guests/${g.id}`, { method: 'PUT', body: { status } }).then(() => { toast(status === 'checked_in' ? `${g.name} checked in` : 'Check-in undone'); guests.load(); }).catch(fail);
  const list = guests.rows.filter((g) => g.status !== 'declined' && g.name.toLowerCase().includes(q.toLowerCase())), done = guests.rows.filter((g) => g.status === 'checked_in').reduce((n, g) => n + g.partySize, 0);
  const total = guests.rows.filter((g) => g.status !== 'declined').reduce((n, g) => n + g.partySize, 0);
  return (
    <>
      <header className="page"><Link to={`/events/${id}`}>← Back to event</Link><h2>{ev?.name || 'Check-in'}</h2><p className="muted">{done} of {total} guests in</p><div className="meter"><i style={{ width: `${total ? (done / total) * 100 : 0}%` }} /></div></header>
      <input className="bigsearch" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type a guest name" aria-label="Search guests" />
      <div className="list" style={{ marginTop: '1rem' }}>{list.map((g) => (
        <div className="row checkrow" key={g.id}><div className="what"><strong>{g.name}{g.partySize > 1 ? ` +${g.partySize - 1}` : ''}</strong><span className="muted">{g.dietary || g.status.replace('_', ' ')}</span></div>
          {g.status === 'checked_in' ? <button className="ghost" onClick={() => set(g, 'confirmed')}>Undo</button> : <button className="bigbtn" onClick={() => set(g, 'checked_in')}>Check in</button>}</div>))}
        {!list.length && <p className="empty">No guests match.</p>}</div>
    </>
  );
}
