import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { Icon, toast, Skeleton } from '../ui.jsx';
import { NOTIF_ICON, ago } from '../notifications.jsx';

const TYPES = [['booking', 'Bookings', 'New, changed and cancelled bookings'], ['reminder', 'Reminders', 'Before your appointments'], ['followup', 'Follow-ups', 'Review requests after a visit'],
  ['waitlist', 'Waitlist', 'When a time opens up'], ['announcement', 'Announcements', 'Messages from the organization'], ['digest', 'Weekly summary', 'Owner and admin summary on Mondays'], ['system', 'System', 'Tests and account notices'], ['agenda', 'Daily agenda', 'Your schedule each morning (team)']];
const fail = (e) => toast(e.message, 'error');

export function Notifications({ live, user }) {
  const [tab, setTab] = useState('inbox'), manager = ['owner', 'admin'].includes(user.role);
  return (
    <>
      <header className="page"><h2>Notifications</h2></header>
      <div className="tabs" role="tablist">{[['inbox', `Inbox${live.unread ? ` (${live.unread})` : ''}`], ['prefs', 'Preferences'], ...(manager ? [['templates', 'Message templates']] : [])].map(([k, l]) => (
        <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>))}</div>
      {tab === 'inbox' && <Inbox live={live} />}{tab === 'prefs' && <Prefs />}{tab === 'templates' && <Templates />}
    </>
  );
}

function Inbox({ live }) {
  const [type, setType] = useState(''), [onlyUnread, setOnly] = useState(false), nav = useNavigate();
  let list = live.items.filter((n) => (!type || n.type === type) && (!onlyUnread || !n.read));
  const groups = {}; list.forEach((n) => { const d = new Date(n.createdAt), k = d.toDateString() === new Date().toDateString() ? 'Today' : d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'short' }); (groups[k] ||= []).push(n); });
  const mark = (n) => api(`/notifications/${n.id}/read`, { method: 'POST' }).then(() => { live.setItems((l) => l.map((x) => (x.id === n.id ? { ...x, read: true } : x))); live.setUnread((u) => Math.max(0, u - 1)); }).catch(fail);
  const del = (n) => api(`/notifications/${n.id}`, { method: 'DELETE' }).then(() => { live.setItems((l) => l.filter((x) => x.id !== n.id)); if (!n.read) live.setUnread((u) => Math.max(0, u - 1)); }).catch(fail);
  return (
    <>
      <div className="cal-tools">
        <div className="seg"><button className={!type ? 'on' : ''} onClick={() => setType('')}>All</button>{TYPES.slice(0, 5).map(([k, l]) => <button key={k} className={type === k ? 'on' : ''} onClick={() => setType(k)}>{l}</button>)}</div>
        <label className="check" style={{ width: 'auto' }}><input type="checkbox" checked={onlyUnread} onChange={(e) => setOnly(e.target.checked)} />Unread only</label>
        <span className="cal-title" />
        <button className="ghost" onClick={() => api('/notifications/read', { method: 'POST' }).then(() => { live.setItems((l) => l.map((x) => ({ ...x, read: true }))); live.setUnread(0); })}>Mark all read</button>
        <button className="ghost danger" onClick={() => api('/notifications', { method: 'DELETE' }).then(() => live.setItems((l) => l.filter((x) => !x.read))).catch(fail)}>Clear read</button>
      </div>
      {!list.length && <p className="empty">Nothing here.</p>}
      {Object.entries(groups).map(([day, ns]) => (
        <section key={day}><h3>{day}</h3>
          <div className="list">{ns.map((n) => (
            <div key={n.id} className={`row notif ${n.read ? '' : 'unread'}`}>
              <span className="n-ico"><Icon n={NOTIF_ICON[n.type] || 'bell'} /></span>
              <div className="what"><strong>{n.title}</strong><span className="muted" style={{ whiteSpace: 'pre-line' }}>{n.body}</span><small>{ago(n.createdAt)}</small></div>
              <div className="actions">{n.link && <button className="ghost" onClick={() => { mark(n); nav(n.link); }}>Open</button>}{!n.read && <button className="ghost" onClick={() => mark(n)}>Mark read</button>}
                <button className="icon-btn" aria-label="Delete notification" onClick={() => del(n)}><Icon n="trash" /></button></div>
            </div>))}</div></section>))}
    </>
  );
}

const hhmm = (m) => (m == null ? '' : `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
const mins = (h) => (h ? Number(h.slice(0, 2)) * 60 + Number(h.slice(3)) : null);

function Prefs() {
  const [d, setD] = useState(null), [desktop, setDesktop] = useState(localStorage.getItem('desktopNotif') === '1' && typeof Notification !== 'undefined' && Notification.permission === 'granted');
  useEffect(() => { api('/notification-prefs').then(setD).catch(fail); }, []);
  if (!d) return <Skeleton rows={3} />;
  const set = (k, ch, v) => setD({ ...d, prefs: { ...d.prefs, [k]: { ...d.prefs[k], [ch]: v } } });
  const quiet = d.quietStart != null && d.quietEnd != null;
  const save = () => api('/notification-prefs', { method: 'PUT', body: { prefs: d.prefs, quietStart: d.quietStart ?? null, quietEnd: d.quietEnd ?? null, phone: d.phone || '', notifyEmail: d.notifyEmail } }).then(() => toast('Preferences saved')).catch(fail);
  const toggleDesktop = async (on) => {
    if (!on) { localStorage.setItem('desktopNotif', '0'); return setDesktop(false); }
    if (typeof Notification === 'undefined') return toast('This browser does not support desktop notifications.', 'error');
    const p = await Notification.requestPermission(); localStorage.setItem('desktopNotif', p === 'granted' ? '1' : '0'); setDesktop(p === 'granted');
    if (p !== 'granted') toast('Permission was not granted in the browser.', 'error');
  };
  const sw = (checked, onChange, label, disabled) => <label className="switch"><input type="checkbox" role="switch" aria-label={label} checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} /><span /></label>;
  return (
    <>
      <p className="muted">Choose how you hear about each kind of event. In-app alerts appear live in the bell; email and text messages pause during quiet hours.</p>
      <div className="scroll"><table>
        <tr><th>Type</th><th>In-app</th><th>Email</th><th>Text message</th></tr>
        {TYPES.map(([k, label, hint]) => (
          <tr key={k}><td><strong>{label}</strong><br /><small>{hint}</small></td>
            <td>{sw(d.prefs[k].app, (v) => set(k, 'app', v), `${label} in-app`)}</td>
            <td>{sw(d.prefs[k].email, (v) => set(k, 'email', v), `${label} email`, !d.notifyEmail)}</td>
            <td>{sw(d.prefs[k].sms, (v) => set(k, 'sms', v), `${label} text message`, !d.phone)}</td></tr>))}</table></div>
      <div className="grid">
        <div className="box"><h3>Contact</h3>
          <label>Mobile number for text messages<input value={d.phone || ''} onChange={(e) => setD({ ...d, phone: e.target.value })} placeholder="+91 98200 00000" /></label>
          {!d.smsAvailable && <small>No SMS provider is connected on the server yet, so text messages are written to the server log.</small>}
          <label className="check" style={{ width: 'auto', marginTop: '.6rem' }}><input type="checkbox" checked={d.notifyEmail} onChange={(e) => setD({ ...d, notifyEmail: e.target.checked })} />Allow email notifications</label></div>
        <div className="box"><h3>Quiet hours</h3>
          <label className="check" style={{ width: 'auto' }}><input type="checkbox" checked={quiet} onChange={(e) => setD(e.target.checked ? { ...d, quietStart: 22 * 60, quietEnd: 7 * 60 } : { ...d, quietStart: null, quietEnd: null })} />Pause email and text messages</label>
          {quiet && <div className="actions" style={{ marginTop: '.6rem' }}><label>From<input type="time" value={hhmm(d.quietStart)} onChange={(e) => setD({ ...d, quietStart: mins(e.target.value) })} /></label><label>Until<input type="time" value={hhmm(d.quietEnd)} onChange={(e) => setD({ ...d, quietEnd: mins(e.target.value) })} /></label></div>}</div>
        <div className="box"><h3>This browser</h3>
          <label className="check" style={{ width: 'auto' }}><input type="checkbox" checked={desktop} onChange={(e) => toggleDesktop(e.target.checked)} />Show desktop notifications when this tab is in the background</label></div>
      </div>
      <div className="actions"><button onClick={save}>Save preferences</button><button className="ghost" onClick={() => api('/notifications/test', { method: 'POST' }).then(() => toast('Test sent')).catch(fail)}>Send a test</button></div>
    </>
  );
}

function Templates() {
  const [d, setD] = useState(null), load = () => api('/notification-templates').then(setD).catch(fail);
  useEffect(() => { load(); }, []);
  if (!d) return <Skeleton rows={3} />;
  return (
    <>
      <p className="muted">Edit the wording customers and team members receive. Placeholders: {d.variables.map((v) => <code key={v} style={{ marginRight: '.3rem' }}>{`{{${v}}}`}</code>)}</p>
      <div className="list">{Object.entries(d.defaults).map(([key, def]) => <Template key={key + JSON.stringify(d.custom[key])} k={key} def={def} custom={d.custom[key]} onChange={load} />)}</div>
    </>
  );
}
function Template({ k, def, custom, onChange }) {
  const cur = custom || def, [t, setT] = useState(cur.title), [b, setB] = useState(cur.body);
  return (
    <details className="row block"><summary><strong>{def.label}</strong> {custom && <span className="tag">customized</span>}</summary>
      <div className="panel"><label>Title<input value={t} onChange={(e) => setT(e.target.value)} /></label><label>Message<textarea rows={3} value={b} onChange={(e) => setB(e.target.value)} /></label>
        <div className="actions"><button onClick={() => api('/notification-templates', { method: 'PUT', body: { key: k, title: t, body: b } }).then(() => { toast('Template saved'); onChange(); }).catch(fail)}>Save</button>
          {custom && <button className="ghost" onClick={() => api(`/notification-templates/${k}`, { method: 'DELETE' }).then(() => { toast('Reset to default'); onChange(); }).catch(fail)}>Reset to default</button>}</div></div></details>
  );
}
