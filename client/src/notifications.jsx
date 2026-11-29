import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from './api.js';
import { Icon, toast } from './ui.jsx';

export const NOTIF_ICON = { booking: 'calendar', reminder: 'clock', followup: 'star', waitlist: 'clock', announcement: 'mail', digest: 'chart', system: 'bell' };
export const ago = (iso) => { const m = Math.round((Date.now() - new Date(iso)) / 60000); if (m < 1) return 'just now'; if (m < 60) return `${m} min ago`; const h = Math.round(m / 60); return h < 24 ? `${h} h ago` : new Date(iso).toLocaleDateString(); };

// Live notifications: a Server-Sent Events stream, with periodic polling as a safety net.
export function useLive(token) {
  const [items, setItems] = useState([]), [unread, setUnread] = useState(0);
  const load = () => api('/notifications?limit=100').then((d) => { setItems(d.rows); setUnread(d.unread); }).catch(() => {});
  useEffect(() => {
    if (!token) return; load(); let es;
    try {
      es = new EventSource('/api/notifications/stream?token=' + encodeURIComponent(token));
      es.onmessage = (e) => {
        const m = JSON.parse(e.data); if (m.kind !== 'notification') return;
        setItems((l) => [m.notification, ...l]); setUnread((n) => n + 1); toast(m.notification.title);
        if (localStorage.getItem('desktopNotif') === '1' && typeof Notification !== 'undefined' && Notification.permission === 'granted' && document.hidden)
          new Notification(m.notification.title, { body: m.notification.body.split('\n')[0] });
      };
    } catch { /* polling below still works */ }
    const t = setInterval(load, 120000); return () => { es?.close(); clearInterval(t); };
  }, [token]);
  return { items, unread, load, setItems, setUnread };
}

export function Bell({ live }) {
  const [open, setOpen] = useState(false), nav = useNavigate(), ref = useRef();
  useEffect(() => {
    const down = (e) => open && ref.current && !ref.current.contains(e.target) && setOpen(false), key = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', down); document.addEventListener('keydown', key); return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key); };
  }, [open]);
  const go = async (n) => {
    if (!n.read) { await api(`/notifications/${n.id}/read`, { method: 'POST' }).catch(() => {}); live.setItems((l) => l.map((x) => (x.id === n.id ? { ...x, read: true } : x))); live.setUnread((u) => Math.max(0, u - 1)); }
    setOpen(false); if (n.link) nav(n.link);
  };
  const markAll = () => api('/notifications/read', { method: 'POST' }).then(() => { live.setItems((l) => l.map((x) => ({ ...x, read: true }))); live.setUnread(0); });
  return (
    <div className="bell" ref={ref}>
      <button className="icon-btn" aria-label={`Notifications${live.unread ? `, ${live.unread} unread` : ''}`} aria-expanded={open} onClick={() => setOpen(!open)}><Icon n="bell" />{live.unread > 0 && <span className="badge">{live.unread}</span>}</button>
      {open && (
        <div className="popover" role="dialog" aria-label="Notifications">
          <div className="pop-head"><strong>Notifications</strong>{live.unread > 0 && <button className="linkish" onClick={markAll}>Mark all read</button>}</div>
          <ul>{live.items.slice(0, 8).map((n) => (
            <li key={n.id}><button className={n.read ? '' : 'unread'} onClick={() => go(n)}><Icon n={NOTIF_ICON[n.type] || 'bell'} /><span><b>{n.title}</b><small>{(n.body || '').split('\n')[0]}</small><em>{ago(n.createdAt)}</em></span></button></li>))}</ul>
          {!live.items.length && <p className="empty" style={{ margin: '.8rem' }}>You are all caught up.</p>}
          <button className="pop-foot" onClick={() => { setOpen(false); nav('/notifications'); }}>View all and settings</button>
        </div>)}
    </div>
  );
}
