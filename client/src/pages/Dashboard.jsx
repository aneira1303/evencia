import { useContext, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, money, qs, OrgCtx } from '../api.js';
import { Skeleton, Icon } from '../ui.jsx';
import { LineChart, Donut, Heatmap, HBars } from '../charts.jsx';
import { MyTasks } from './Admin.jsx';

const COLORS = { confirmed: '#10b981', pending: '#f59e0b', completed: '#6d3df2', cancelled: '#ef4444', noshow: '#ec4899' };

export default function Dashboard() {
  const { org, user } = useContext(OrgCtx), [days, setDays] = useState(30), [metric, setMetric] = useState('revenue');
  const [st, setSt] = useState([]), [ci, setCi] = useState(null);
  const [d, setD] = useState(null), [plan, setPlan] = useState(null), [setup, setSetup] = useState(null), [err, setErr] = useState('');
  useEffect(() => { Promise.all([api('/plan'), api('/services'), api('/team')]).then(([p, s, t]) => { setPlan(p); setSetup({ services: s.length, hours: t.some((m) => m.Availabilities?.length) }); }).catch(() => {}); }, []);
  useEffect(() => {
    setD(null);
    api('/reports/summary?' + qs({ from: new Date(Date.now() - days * 864e5).toISOString(), to: new Date(Date.now() + 864e5).toISOString() })).then(setD).catch((e) => setErr(e.message));
  }, [days]);
  useEffect(() => {
    const q = qs({ from: new Date(Date.now() - days * 864e5).toISOString(), to: new Date().toISOString() });
    api('/reports/staff?' + q).then(setSt).catch(() => {}); api('/reports/customers').then(setCi).catch(() => {});
  }, [days]);
  const t = d?.totals;
  const stat = (label, value, sub) => <div className="stat"><span className="muted">{label}</span><strong>{value}</strong>{sub && <small>{sub}</small>}</div>;
  const steps = setup && t ? [[setup.services > 0, 'Add your first service', '/services'], [setup.hours, 'Set working hours for your team', '/team'], [t.bookings > 0, 'Take your first booking', '/book']] : [];
  const pct = (n, max) => Math.min(100, Math.round((n / max) * 100));

  return (
    <>
      <header className="page row-head"><div><h2>Dashboard</h2><p className="muted">Public booking page: <a href={`/b/${org.slug}`}>{location.origin}/b/{org.slug}</a></p></div>
        <select value={days} onChange={(e) => setDays(+e.target.value)} aria-label="Date range" style={{ width: 'auto' }}>{[7, 30, 90].map((n) => <option key={n} value={n}>Last {n} days</option>)}</select></header>
      <section className="hero" aria-label="Welcome">
        <div><p className="hero-kicker">{new Date().toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}</p>
          <h2>{new Date().getHours() < 12 ? 'Good morning' : new Date().getHours() < 18 ? 'Good afternoon' : 'Good evening'}, {user.name.split(' ')[0]}</h2>
          <p>{t ? `${t.upcoming7d} bookings in the next 7 days · ${t.newCustomers} new customers this period` : 'Here is how your events are doing.'}</p></div>
        <div className="actions"><Link to="/book"><button className="hero-btn">New booking</button></Link><Link to="/calendar"><button className="hero-btn ghosty">Open calendar</button></Link></div>
      </section>
      <MyTasks />
      {err && <p className="error">{err}</p>}
      {!d && <Skeleton rows={3} />}
      {steps.length > 0 && steps.some((s) => !s[0]) && (
        <div className="box" style={{ marginBottom: '1rem' }}><h3>Finish setting up</h3>
          <ul className="checklist">{steps.map(([done, label, to]) => <li key={label} className={done ? 'done' : ''}><span className="tick">{done && <Icon n="check" size={14} />}</span>{done ? <s className="muted">{label}</s> : <Link to={to}>{label}</Link>}</li>)}</ul></div>)}
      {t && <>
        <div className="stats">
          {stat('Bookings', t.bookings, `${t.completed} completed · ${t.cancelled} cancelled`)}
          {stat('Revenue collected', money(t.revenuePaid, org.currency), `${money(t.revenueExpected, org.currency)} expected`)}
          {stat('New customers', t.newCustomers)}{stat('Next 7 days', t.upcoming7d, 'upcoming bookings')}
          {stat('Average rating', t.avgRating ? `${t.avgRating} ★` : '—', `${t.ratingCount} reviews`)}
        </div>
        <div className="box"><div className="row-head"><h3>Trend</h3>
          <div className="seg"><button className={metric === 'revenue' ? 'on' : ''} onClick={() => setMetric('revenue')}>Revenue</button><button className={metric === 'count' ? 'on' : ''} onClick={() => setMetric('count')}>Bookings</button></div></div>
          <LineChart data={d.byDay.map((x) => ({ x: x.date.slice(5), y: metric === 'revenue' ? x.revenue : x.count }))} fmtY={metric === 'revenue' ? (v) => money(v, org.currency) : (v) => v} /></div>
        <div className="grid">
          <div className="box"><h3>Status</h3><Donut items={Object.entries(d.byStatus).map(([label, value]) => ({ label, value, color: COLORS[label] || '#888' }))} /></div>
          <div className="box"><h3>Top services</h3>{d.topServices.length ? <HBars items={d.topServices.map((s) => ({ label: s.name, value: s.count }))} /> : <p className="muted">No data yet.</p>}</div>
          <div className="box"><h3>By team member</h3>{d.byStaff.length ? <HBars items={d.byStaff.map((s) => ({ label: s.name, value: s.count }))} /> : <p className="muted">No data yet.</p>}</div>
          {plan && <div className="box"><h3>Plan: {plan.limits.label}</h3>
            <p className="muted">Bookings this month: {plan.usage.bookings} of {plan.limits.bookingsPerMonth}</p><div className="meter"><i style={{ width: `${pct(plan.usage.bookings, plan.limits.bookingsPerMonth)}%` }} /></div>
            <p className="muted">Team members: {plan.usage.staff} of {plan.limits.staff}</p><div className="meter"><i style={{ width: `${pct(plan.usage.staff, plan.limits.staff)}%` }} /></div>
            <p><Link to="/plan">Manage plan</Link></p></div>}
        </div>
        {d.forecast && <div className="box" style={{ marginBottom: '1rem' }}><h3>Expected revenue, next 8 weeks</h3><p className="muted">From pending and confirmed bookings.</p>
          <LineChart data={d.forecast.map((w) => ({ x: w.week === 0 ? 'This week' : `+${w.week}w`, y: w.revenue }))} fmtY={(v) => money(v, org.currency)} /></div>}
        <div className="box"><h3>Busiest times</h3><p className="muted">Darker squares mean more bookings. Use it to plan staffing.</p><Heatmap grid={d.heatmap} /></div>
        <div className="grid">
          <div className="box"><h3>Where bookings come from</h3><Donut items={Object.entries(d.bySource || {}).map(([label, value], i) => ({ label, value, color: ['#6d3df2', '#ec4899', '#f59e0b', '#0ea5e9'][i % 4] }))} /></div>
          <div className="box"><h3>Why bookings were cancelled</h3>{Object.keys(d.cancelReasons || {}).length ? <HBars items={Object.entries(d.cancelReasons).map(([label, value]) => ({ label, value }))} /> : <p className="muted">No cancellations in this period.</p>}</div>
          {ci && <div className="box"><h3>Customers</h3><p><strong>{ci.repeatRate}%</strong> come back for a second visit<br /><span className="muted">{ci.customers} customers with bookings</span></p>
            <p><strong>{money(ci.avgLifetimeValue, org.currency)}</strong> average lifetime value</p>
            {ci.topCustomers.map((c) => <p key={c.name} className="muted">{c.name}: {money(c.paid, org.currency)} · {c.visits} visits</p>)}</div>}
        </div>
        {st.length > 0 && <div className="box"><h3>Team performance</h3><div className="scroll"><table>
          <tr><th>Team member</th><th>Bookings</th><th>Booked hours</th><th>Utilization</th><th>Collected</th><th>Commission</th></tr>
          {st.map((s) => <tr key={s.id}><td>{s.name}</td><td>{s.bookings}</td><td>{s.bookedHours} of {s.availableHours}</td><td><div className="meter" style={{ width: 90 }}><i style={{ width: `${s.utilization}%` }} /></div> {s.utilization}%</td>
            <td>{money(s.revenuePaid, org.currency)}</td><td>{s.commissionPct ? `${money(s.commission, org.currency)} (${s.commissionPct}%)` : '—'}</td></tr>)}</table></div></div>}
      </>}
    </>
  );
}
