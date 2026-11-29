import { useContext, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, countdown, day, fmt, money, toMin, toHHMM, OrgCtx } from '../api.js';
import { toast } from '../ui.jsx';
import { AddForm, Pill } from '../components.jsx';

export function useList(path) {
  const [rows, setRows] = useState([]), [err, setErr] = useState('');
  const load = () => api(path).then(setRows).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);
  return { rows, err, setErr, load };
}

export function Services() {
  const { org } = useContext(OrgCtx), { rows, err, setErr, load } = useList('/services'), team = useList('/team');
  const act = (p) => p.then(load).catch((e) => setErr(e.message));
  return (
    <>
      <header className="page"><h2>Services</h2></header>
      <AddForm label="Add service" onSubmit={async (v) => { await api('/services', { method: 'POST', body: v }); load(); }} fields={[
        { k: 'name', label: 'Name', req: true }, { k: 'category', label: 'Category' }, { k: 'color', label: 'Color', type: 'color', def: '#6d3df2' },
        { k: 'durationMin', label: 'Minutes', type: 'number', req: true, min: 5, def: 30 }, { k: 'bufferMin', label: 'Buffer after', type: 'number', min: 0, def: 0 },
        { k: 'capacity', label: 'Group size', type: 'number', min: 1, def: 1 }, { k: 'price', label: `Price (${org.currency || ''})`, type: 'number', min: 0, def: 0 }]} />
      {err && <p className="error">{err}</p>}
      <div className="list">{rows.map((s) => (
        <details className="row block" key={s.id + s.staff.length + s.addons.length + String(s.requiresApproval)}>
          <summary className="rowline">
            <span className="what"><strong><span className="dot" style={{ background: s.color }} />{s.name}{s.requiresApproval ? ' (needs approval)' : ''}</strong><span className="muted">{s.category || 'No category'} · {s.durationMin} min + {s.bufferMin} buffer · {money(s.price, org.currency)}{s.capacity > 1 ? ` · group of ${s.capacity}` : ''}</span></span>
            <Pill s={s.active ? 'confirmed' : 'cancelled'} />
          </summary>
          <div className="panel">
            <p className="muted">Who offers this service? Leave everyone unticked to allow all team members.</p>
            <StaffPicker service={s} team={team.rows} onSaved={load} setErr={setErr} />
            <AddonsEditor service={s} cur={org.currency} onSaved={load} />
            <QuestionsEditor service={s} onSaved={load} />
            <div className="actions">
              <button className="ghost" onClick={() => act(api(`/services/${s.id}`, { method: 'PUT', body: { active: !s.active } }))}>{s.active ? 'Hide' : 'Show'}</button>
              <button className="ghost" onClick={() => act(api(`/services/${s.id}`, { method: 'PUT', body: { requiresApproval: !s.requiresApproval } }))}>{s.requiresApproval ? 'Stop requiring approval' : 'Require approval'}</button>
              <button className="ghost danger" onClick={() => confirm(`Delete ${s.name}?`) && act(api(`/services/${s.id}`, { method: 'DELETE' }))}>Delete</button>
            </div>
          </div>
        </details>))}</div>
    </>
  );
}

function StaffPicker({ service, team, onSaved, setErr }) {
  const [ids, setIds] = useState(service.staff.map((x) => x.id));
  const toggle = (id) => setIds(ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]);
  return (
    <div className="actions wrap">
      {team.map((m) => <label key={m.id} className="check"><input type="checkbox" checked={ids.includes(m.id)} onChange={() => toggle(m.id)} />{m.name}</label>)}
      <button onClick={() => api(`/services/${service.id}/staff`, { method: 'PUT', body: { staffIds: ids } }).then(onSaved).catch((e) => setErr(e.message))}>Save</button>
    </div>
  );
}

export function Events() {
  const { org } = useContext(OrgCtx), { rows, err, setErr, load } = useList('/events');
  return (
    <>
      <header className="page"><h2>Events</h2></header>
      <AddForm label="Add event" onSubmit={async (v) => { await api('/events', { method: 'POST', body: { name: v.name, venue: v.venue, status: v.status, budget: v.budget || undefined, startsAt: v.startsAt || undefined, endsAt: v.endsAt || undefined } }); load(); }} fields={[
        { k: 'name', label: 'Name', req: true }, { k: 'venue', label: 'Venue' }, { k: 'status', label: 'Status', opts: ['planning', 'live', 'completed', 'cancelled'], def: 'planning' },
        { k: 'budget', label: 'Budget', type: 'number', min: 0 }, { k: 'startsAt', label: 'Starts', type: 'datetime-local' }, { k: 'endsAt', label: 'Ends', type: 'datetime-local' }]} />
      {err && <p className="error">{err}</p>}
      <div className="list">{rows.map((e) => (
        <div className="row" key={e.id}>
          <div className="what"><Link to={`/events/${e.id}`}><strong>{e.name}</strong></Link><span className="muted">{e.venue}{e.startsAt ? ` · ${fmt(e.startsAt)} (${countdown(e.startsAt)})` : ''}{Number(e.budget) ? ` · budget ${money(e.budget, org.currency)}` : ''}</span></div>
          <Pill s={e.status === 'cancelled' ? 'cancelled' : e.status === 'completed' ? 'completed' : e.status === 'live' ? 'confirmed' : 'pending'} />
          <div className="actions"><button className="ghost danger" onClick={() => confirm(`Delete ${e.name}?`) && api(`/events/${e.id}`, { method: 'DELETE' }).then(load).catch((x) => setErr(x.message))}>Delete</button></div>
        </div>))}</div>
    </>
  );
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function Hours({ member, canEdit, onSaved }) {
  const init = () => DAYS.map((_, d) => { const w = member.Availabilities?.find((a) => a.weekday === d); return { on: !!w, start: toHHMM(w?.startMin ?? 540), end: toHHMM(w?.endMin ?? 1020) }; });
  const [days, setDays] = useState(init), [msg, setMsg] = useState('');
  const patch = (i, p) => setDays(days.map((d, j) => (j === i ? { ...d, ...p } : d)));
  const save = async () => {
    try {
      await api(`/team/${member.id}/availability`, { method: 'PUT', body: days.flatMap((d, i) => d.on ? [{ weekday: i, startMin: toMin(d.start), endMin: toMin(d.end) }] : []) });
      setMsg('Saved'); onSaved();
    } catch (e) { setMsg(e.message); }
  };
  return (
    <div className="hours">
      {days.map((d, i) => (
        <div key={i} className="day">
          <label className="check"><input type="checkbox" checked={d.on} disabled={!canEdit} onChange={(e) => patch(i, { on: e.target.checked })} />{DAYS[i]}</label>
          {d.on && <><input type="time" value={d.start} disabled={!canEdit} onChange={(e) => patch(i, { start: e.target.value })} /><input type="time" value={d.end} disabled={!canEdit} onChange={(e) => patch(i, { end: e.target.value })} /></>}
        </div>))}
      {canEdit && <div><button onClick={save}>Save hours</button> <span className="muted">{msg}</span></div>}
    </div>
  );
}

function TimeOff({ team, user, manager }) {
  const { rows, err, setErr, load } = useList('/timeoff');
  return (
    <>
      <h3>Time off</h3>
      <p className="muted">Blocks new bookings during these dates. Existing bookings are not cancelled automatically.</p>
      <AddForm label="Add time off" onSubmit={async (v) => { await api('/timeoff', { method: 'POST', body: { staffId: v.staffId || undefined, startsAt: new Date(v.startsAt).toISOString(), endsAt: new Date(v.endsAt).toISOString(), reason: v.reason || undefined } }); load(); }} fields={[
        ...(manager ? [{ k: 'staffId', label: 'Team member', opts: [{ v: '', l: 'Me' }, ...team.map((m) => ({ v: m.id, l: m.name }))] }] : []),
        { k: 'startsAt', label: 'From', type: 'datetime-local', req: true }, { k: 'endsAt', label: 'To', type: 'datetime-local', req: true }, { k: 'reason', label: 'Reason' }]} />
      {err && <p className="error">{err}</p>}
      <div className="list">{rows.map((o) => (
        <div className="row" key={o.id}><div className="what"><strong>{o.staff?.name}</strong><span className="muted">{fmt(o.startsAt)} to {fmt(o.endsAt)}{o.reason ? ` · ${o.reason}` : ''}</span></div>
          <span className={`pill ${o.status === 'approved' ? 'confirmed' : o.status === 'declined' ? 'cancelled' : 'pending'}`}>{o.status}</span>
          {manager && o.status === 'pending' && <><button onClick={() => api(`/timeoff/${o.id}/review`, { method: 'PUT', body: { status: 'approved' } }).then(load).catch((e) => setErr(e.message))}>Approve</button><button className="ghost" onClick={() => api(`/timeoff/${o.id}/review`, { method: 'PUT', body: { status: 'declined' } }).then(load).catch((e) => setErr(e.message))}>Decline</button></>}
          <button className="ghost danger" onClick={() => api(`/timeoff/${o.id}`, { method: 'DELETE' }).then(load).catch((e) => setErr(e.message))}>Remove</button></div>))}</div>
    </>
  );
}

export function Team({ user }) {
  const { rows, err, load } = useList('/team'), manager = ['owner', 'admin'].includes(user.role);
  return (
    <>
      <header className="page"><h2>Team &amp; hours</h2></header>
      {manager && <AddForm label="Add staff" onSubmit={async (v) => { await api('/team', { method: 'POST', body: { ...v, role: 'staff' } }); load(); }} fields={[
        { k: 'name', label: 'Name', req: true }, { k: 'email', label: 'Email', type: 'email', req: true }, { k: 'password', label: 'Temporary password', type: 'password', req: true, minLength: 8 }]} />}
      {err && <p className="error">{err}</p>}
      <div className="list">{rows.map((m) => (
        <details className="row block" key={m.id + m.Availabilities?.length}>
          <summary><strong>{m.name}</strong> <span className="muted">{m.role} · {m.email}</span></summary>
          <Hours member={m} canEdit={manager || m.id === user.id} onSaved={load} />
          {manager && <Commission member={m} />}
        </details>))}</div>
      <TimeOff team={rows} user={user} manager={manager} />
      <Overrides team={rows} manager={manager} />
      {manager && <Invites />}
    </>
  );
}

function AddonsEditor({ service, cur, onSaved }) {
  return (
    <div>
      <h3 style={{ margin: '0 0 .4rem' }}>Extras</h3>
      {service.addons.map((a) => (
        <div key={a.id} className="actions" style={{ alignItems: 'center', marginBottom: '.3rem' }}><span>{a.name} · {money(a.price, cur)}</span>
          <button className="ghost danger" onClick={() => api(`/addons/${a.id}`, { method: 'DELETE' }).then(onSaved).catch((e) => toast(e.message, 'error'))}>Remove</button></div>))}
      <AddForm label="Add extra" onSubmit={async (v) => { await api('/addons', { method: 'POST', body: { ServiceId: service.id, name: v.name, price: Number(v.price) || 0 } }); onSaved(); }}
        fields={[{ k: 'name', label: 'Extra name', req: true }, { k: 'price', label: `Price (${cur})`, type: 'number', min: 0, def: 0 }]} />
    </div>
  );
}

function Invites() {
  const { rows, load } = useList('/invites');
  return (
    <>
      <h3>Invite by link</h3><p className="muted">Invite someone without sharing a password. Links work for 7 days.</p>
      <AddForm label="Send invite" onSubmit={async (v) => {
        const r = await api('/invites', { method: 'POST', body: { email: v.email, role: v.role } });
        try { await navigator.clipboard.writeText(r.link); toast('Invite sent. The link was copied to your clipboard.'); } catch { toast('Invite sent.'); }
        load();
      }} fields={[{ k: 'email', label: 'Email', type: 'email', req: true }, { k: 'role', label: 'Role', opts: ['staff', 'admin'], def: 'staff' }]} />
      <div className="list">{rows.map((i) => (
        <div className="row" key={i.id}><div className="what"><strong>{i.email}</strong><span className="muted">{i.role} · expires {day(i.expiresAt)}</span></div>
          <button className="ghost danger" onClick={() => api(`/invites/${i.id}`, { method: 'DELETE' }).then(load)}>Revoke</button></div>))}</div>
    </>
  );
}

function QuestionsEditor({ service, onSaved }) {
  return (
    <div>
      <h3 style={{ margin: '0 0 .4rem' }}>Questions to ask when booking</h3>
      {(service.questions || []).map((q) => (
        <div key={q.id} className="actions" style={{ alignItems: 'center', marginBottom: '.3rem' }}><span>{q.label}{q.required ? ' *' : ''} <span className="muted">({q.kind})</span></span>
          <button className="ghost danger" onClick={() => api(`/questions/${q.id}`, { method: 'DELETE' }).then(onSaved).catch((e) => toast(e.message, 'error'))}>Remove</button></div>))}
      <AddForm label="Add question" onSubmit={async (v) => { await api('/questions', { method: 'POST', body: { ServiceId: service.id, label: v.label, kind: v.kind, options: v.options || undefined, required: v.required === 'yes' } }); onSaved(); }}
        fields={[{ k: 'label', label: 'Question', req: true }, { k: 'kind', label: 'Answer type', opts: ['text', 'yesno', 'choice'], def: 'text' }, { k: 'options', label: 'Choices (comma separated)' }, { k: 'required', label: 'Required', opts: ['no', 'yes'], def: 'no' }]} />
    </div>
  );
}

function Commission({ member }) {
  const [v, setV] = useState(member.commissionPct ?? 0);
  return (
    <div className="actions" style={{ alignItems: 'end', marginTop: '.8rem' }}>
      <label>Commission on collected revenue (%)<input type="number" min="0" max="100" step="0.5" value={v} onChange={(e) => setV(e.target.value)} style={{ width: 120 }} /></label>
      <button className="ghost" onClick={() => api(`/team/${member.id}/commission`, { method: 'PUT', body: { commissionPct: Number(v) } }).then(() => toast('Commission saved')).catch((e) => toast(e.message, 'error'))}>Save</button>
    </div>
  );
}

// A day with different hours from the usual week, or a day off for one person
function Overrides({ team, manager }) {
  const { rows, load } = useList('/overrides');
  return (
    <>
      <h3>Special days</h3><p className="muted">Open on a day you are normally off, work different hours, or close for the whole day.</p>
      <AddForm label="Add special day" onSubmit={async (v) => {
        const closed = v.mode === 'Closed all day';
        await api('/overrides', { method: 'POST', body: { staffId: v.staffId || undefined, date: v.date, closed, ...(closed ? {} : { startMin: toMin(v.start), endMin: toMin(v.end) }) } }); toast('Saved'); load();
      }} fields={[...(manager ? [{ k: 'staffId', label: 'Team member', opts: [{ v: '', l: 'Me' }, ...team.map((m) => ({ v: m.id, l: m.name }))] }] : []), { k: 'date', label: 'Date', type: 'date', req: true },
        { k: 'mode', label: 'On that day', opts: ['Special hours', 'Closed all day'], def: 'Special hours' }, { k: 'start', label: 'From', type: 'time', def: '10:00' }, { k: 'end', label: 'To', type: 'time', def: '14:00' }]} />
      <div className="list">{rows.map((o) => (
        <div className="row" key={o.id}><div className="what"><strong>{o.staff?.name} · {o.date}</strong><span className="muted">{o.closed ? 'Closed all day' : `${toHHMM(o.startMin)} to ${toHHMM(o.endMin)}`}</span></div>
          <button className="ghost danger" onClick={() => api(`/overrides/${o.id}`, { method: 'DELETE' }).then(load).catch((e) => toast(e.message, 'error'))}>Remove</button></div>))}</div>
    </>
  );
}
