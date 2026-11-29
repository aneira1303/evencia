import { useEffect, useMemo, useRef, useState, useContext } from 'react';
import { api, qs, OrgCtx } from '../api.js';
import { toast, Drawer } from '../ui.jsx';
import { BookingDrawer } from '../drawer.jsx';

const HH = 48; // pixels per hour in day and week views
const sod = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const add = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const monday = (d) => add(sod(d), -((d.getDay() + 6) % 7));
const hhmm = (iso) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const color = (a) => a.Service?.color || '#3b4cff';

// Side-by-side lanes for overlapping bookings
function lanes(list) {
  const out = []; let group = [], end = 0;
  const flush = () => { const ls = []; group.forEach((g) => { let l = ls.findIndex((e) => e <= g.s); if (l < 0) { l = ls.length; ls.push(0); } ls[l] = g.e; g.lane = l; }); group.forEach((g) => { g.n = ls.length; }); out.push(...group); group = []; };
  list.forEach((a) => { const s = +new Date(a.startsAt), e = +new Date(a.endsAt); if (group.length && s >= end) { flush(); end = 0; } group.push({ a, s, e }); end = Math.max(end, e); });
  flush(); return out;
}

export default function Calendar({ user }) {
  const { org } = useContext(OrgCtx), manager = ['owner', 'admin'].includes(user.role);
  const [view, setView] = useState(localStorage.getItem('calView') || 'week'), [cur, setCur] = useState(sod(new Date()));
  const [rows, setRows] = useState(null), [staff, setStaff] = useState([]), [staffId, setStaffId] = useState(''), [open, setOpen] = useState(null), [over, setOver] = useState(''), [tick, setTick] = useState(0);
  const drag = useRef(null), [offs, setOffs] = useState([]), [hols, setHols] = useState([]), [quick, setQuick] = useState(null);
  useEffect(() => { if (user.role !== 'customer') { api('/timeoff').then(setOffs).catch(() => {}); api('/holidays').then(setHols).catch(() => {}); } }, []);
  useEffect(() => { if (manager) api('/team').then(setStaff).catch(() => {}); }, []);
  useEffect(() => localStorage.setItem('calView', view), [view]);

  const range = useMemo(() => {
    if (view === 'day') return [cur, add(cur, 1)];
    if (view === 'week') { const m = monday(cur); return [m, add(m, 7)]; }
    const m = monday(new Date(cur.getFullYear(), cur.getMonth(), 1)); return [m, add(m, 42)];
  }, [view, cur]);
  useEffect(() => {
    setRows(null);
    api('/appointments?' + qs({ from: range[0].toISOString(), to: range[1].toISOString(), pageSize: 500, staffId })).then((d) => setRows(d.rows.filter((a) => a.status !== 'cancelled'))).catch((e) => toast(e.message, 'error'));
  }, [range, staffId, tick]);

  const shift = (n) => setCur(view === 'month' ? new Date(cur.getFullYear(), cur.getMonth() + n, 1) : add(cur, n * (view === 'week' ? 7 : 1)));
  const title = view === 'month' ? cur.toLocaleDateString([], { month: 'long', year: 'numeric' }) : view === 'day' ? cur.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })
    : `${range[0].toLocaleDateString([], { day: 'numeric', month: 'short' })} to ${add(range[1], -1).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })}`;
  const canDrag = (a) => user.role !== 'customer' && ['pending', 'confirmed'].includes(a.status);

  const move = async (a, start) => {
    if (+start === +new Date(a.startsAt)) return;
    try { await api(`/appointments/${a.id}/reschedule`, { method: 'PATCH', body: { startsAt: start.toISOString() } }); toast(`Moved to ${start.toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}`); setTick((t) => t + 1); }
    catch (e) { toast(e.message, 'error'); }
  };
  const startDrag = (e, a) => { drag.current = { a, y: e.nativeEvent.offsetY }; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', a.id); };
  const dayOf = (a) => sod(a.startsAt).toDateString();

  const days = view === 'day' ? [cur] : Array.from({ length: 7 }, (_, i) => add(range[0], i));
  let h0 = 7, h1 = 21;
  (rows || []).forEach((a) => { h0 = Math.min(h0, new Date(a.startsAt).getHours()); const e = new Date(a.endsAt); h1 = Math.max(h1, e.getHours() + (e.getMinutes() ? 1 : 0)); });
  const now = new Date();

  return (
    <>
      <header className="page"><h2>Calendar</h2><p className="muted">{user.role !== 'customer' && 'Drag a booking to move it. The same checks as a normal reschedule apply.'}</p></header>
      <div className="cal-tools">
        <div className="actions"><button className="ghost" onClick={() => shift(-1)} aria-label="Previous">‹</button><button className="ghost" onClick={() => setCur(sod(new Date()))}>Today</button><button className="ghost" onClick={() => shift(1)} aria-label="Next">›</button></div>
        <span className="cal-title">{title}</span>
        {manager && <select value={staffId} onChange={(e) => setStaffId(e.target.value)} style={{ width: 'auto' }} aria-label="Team member"><option value="">Everyone</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>}
        <div className="seg">{['day', 'week', 'month'].map((v) => <button key={v} className={view === v ? 'on' : ''} onClick={() => setView(v)}>{v[0].toUpperCase() + v.slice(1)}</button>)}</div>
      </div>

      {view === 'month' ? (
        <div className="mgrid">
          {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <div key={d} className="mh">{d}</div>)}
          {Array.from({ length: 42 }, (_, i) => add(range[0], i)).map((d) => {
            const list = (rows || []).filter((a) => dayOf(a) === d.toDateString());
            return (
              <div key={+d} className={`mcell ${hols.some((h) => h.date === ymd(d)) ? 'closed' : ''} ${d.getMonth() !== cur.getMonth() ? 'out' : ''} ${d.toDateString() === now.toDateString() ? 'today' : ''}`}
                onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const a = drag.current?.a; if (!a) return; const s = new Date(a.startsAt); const n = new Date(d); n.setHours(s.getHours(), s.getMinutes(), 0, 0); move(a, n); }}>
                <button className="mnum" onClick={() => { setCur(d); setView('day'); }}>{d.getDate()}</button>
                {list.slice(0, 3).map((a) => <button key={a.id} className="chip" style={{ background: color(a) }} draggable={canDrag(a)} onDragStart={(e) => startDrag(e, a)} onClick={() => setOpen(a)}>{hhmm(a.startsAt)} {a.Service?.name}</button>)}
                {list.length > 3 && <button className="mnum" onClick={() => { setCur(d); setView('day'); }}>+{list.length - 3} more</button>}
              </div>);
          })}
        </div>
      ) : (
        <div className="tgrid" style={{ '--cols': days.length, '--hh': `${HH}px` }}>
          <div className="tg-head" style={{ cursor: 'default' }} />
          {days.map((d) => <div key={+d} className={`tg-head ${d.toDateString() === now.toDateString() ? 'today' : ''}`} onClick={() => { setCur(d); setView('day'); }}>{d.toLocaleDateString([], { weekday: 'short', day: 'numeric' })}</div>)}
          <div className="tg-gutter" style={{ height: (h1 - h0) * HH }}>{Array.from({ length: h1 - h0 }, (_, i) => <span key={i} style={{ top: i * HH }}>{new Date(2000, 0, 1, h0 + i).toLocaleTimeString([], { hour: 'numeric' })}</span>)}</div>
          {days.map((d) => {
            const list = lanes((rows || []).filter((a) => dayOf(a) === d.toDateString()).sort((a, b) => new Date(a.startsAt) - new Date(b.startsAt)));
            const isToday = d.toDateString() === now.toDateString(), nowTop = ((now - sod(d)) / 60000 - h0 * 60) * HH / 60;
            return (
              <div key={+d} className={`tg-col ${isToday ? 'today' : ''} ${over === d.toDateString() ? 'over' : ''}`} style={{ height: (h1 - h0) * HH }}
                onClick={(e) => { if (e.target !== e.currentTarget || user.role === 'customer') return; const y = e.clientY - e.currentTarget.getBoundingClientRect().top, mins = Math.min(1425, Math.max(0, h0 * 60 + Math.round((y * 60 / HH) / 15) * 15)); const n = new Date(d); n.setHours(0, mins, 0, 0); setQuick(n); }}
                onDragOver={(e) => { e.preventDefault(); setOver(d.toDateString()); }} onDragLeave={() => setOver('')}
                onDrop={(e) => {
                  e.preventDefault(); setOver(''); const a = drag.current?.a; if (!a) return;
                  const y = e.clientY - e.currentTarget.getBoundingClientRect().top - (drag.current.y || 0), mins = Math.min(1425, Math.max(0, h0 * 60 + Math.round((y * 60 / HH) / 15) * 15));
                  const n = new Date(d); n.setHours(0, mins, 0, 0); move(a, n);
                }}>
                {hols.filter((h) => h.date === ymd(d)).map((h) => <div key={h.id} className="offblock" style={{ top: 0, height: (h1 - h0) * HH }}>Closed{h.name ? `: ${h.name}` : ''}</div>)}
                {offs.filter((o) => (!staffId || o.staffId === staffId) && new Date(o.startsAt) < add(sod(d), 1) && new Date(o.endsAt) > sod(d)).map((o) => {
                  const top = Math.max(0, ((Math.max(new Date(o.startsAt), sod(d)) - sod(d)) / 60000 - h0 * 60) * HH / 60), end = ((Math.min(new Date(o.endsAt), add(sod(d), 1)) - sod(d)) / 60000 - h0 * 60) * HH / 60;
                  return end > 0 ? <div key={o.id} className="offblock" style={{ top, height: Math.min(end, (h1 - h0) * HH) - top }}>{o.staff?.name}: time off</div> : null;
                })}
                {isToday && nowTop >= 0 && nowTop <= (h1 - h0) * HH && <div className="now" style={{ top: nowTop }} />}
                {list.map(({ a, s, e, lane, n }) => {
                  const top = ((s - sod(d)) / 60000 - h0 * 60) * HH / 60, h = Math.max(((e - s) / 60000) * HH / 60, 24);
                  return (
                    <button key={a.id} className={`ev ${a.status}`} draggable={canDrag(a)} onDragStart={(ev) => startDrag(ev, a)} onClick={() => setOpen(a)}
                      style={{ top, height: h - 2, left: `calc(${(lane / n) * 100}% + 2px)`, width: `calc(${100 / n}% - 4px)`, background: color(a) }} title={`${a.Service?.name} · ${a.customer?.name}`}>
                      <b>{hhmm(a.startsAt)} {a.Service?.name}</b>{h > 44 && <span>{a.customer?.name}{manager && !staffId ? ` · ${a.staff?.name}` : ''}</span>}
                    </button>);
                })}
              </div>);
          })}
        </div>
      )}
      {rows && !rows.length && <p className="empty" style={{ marginTop: '1rem' }}>No bookings in this period.</p>}
      {quick && <QuickBook start={quick} user={user} staffId={staffId} onClose={() => setQuick(null)} onDone={() => { setQuick(null); setTick((t) => t + 1); }} />}
      {open && <BookingDrawer a={open} user={user} cur={org.currency} onClose={() => setOpen(null)} onChanged={() => setTick((t) => t + 1)} />}
    </>
  );
}

// Two-click booking from an empty slot on the calendar
function QuickBook({ start, user, staffId, onClose, onDone }) {
  const [services, setServices] = useState([]), [customers, setCustomers] = useState([]), [team, setTeam] = useState([]);
  const [f, setF] = useState({ serviceId: '', customerId: '', staffId: staffId || (user.role === 'staff' ? user.id : 'any') }), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  useEffect(() => { Promise.all([api('/services'), api('/customers'), api('/team')]).then(([s, c, t]) => { setServices(s.filter((x) => x.active)); setCustomers(c); setTeam(t); }).catch((e) => setErr(e.message)); }, []);
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setErr('');
    try { await api('/appointments', { method: 'POST', body: { serviceId: f.serviceId, staffId: f.staffId, startsAt: start.toISOString(), customerId: f.customerId || undefined } }); toast('Booked'); onDone(); }
    catch (x) { setErr(x.message); setBusy(false); }
  };
  return (
    <Drawer modal title={`Book ${start.toLocaleString([], { weekday: 'long', hour: 'numeric', minute: '2-digit' })}`} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <label>Service<select value={f.serviceId} onChange={(e) => setF({ ...f, serviceId: e.target.value })} required><option value="">Choose</option>{services.map((s) => <option key={s.id} value={s.id}>{s.name} · {s.durationMin} min</option>)}</select></label>
        <label>Customer<select value={f.customerId} onChange={(e) => setF({ ...f, customerId: e.target.value })}><option value="">Myself (internal)</option>{customers.map((c) => <option key={c.id} value={c.id} disabled={c.blocked}>{c.name}</option>)}</select></label>
        {user.role !== 'staff' && <label>With<select value={f.staffId} onChange={(e) => setF({ ...f, staffId: e.target.value })}><option value="any">Any available team member</option>{team.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>}
        {err && <p className="error">{err}</p>}<div className="actions"><button disabled={busy || !f.serviceId}>Book it</button><button type="button" className="ghost" onClick={onClose}>Cancel</button></div>
      </form>
    </Drawer>
  );
}
