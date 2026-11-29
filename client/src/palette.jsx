import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from './api.js';
import { Icon } from './ui.jsx';

// Ctrl/Cmd+K: jump to any page, run quick actions, find customers.
export function Palette({ open, onClose, items, actions }) {
  const [q, setQ] = useState(''), [i, setI] = useState(0), [people, setPeople] = useState([]), nav = useNavigate(), inp = useRef();
  useEffect(() => { if (open) { setQ(''); setI(0); setTimeout(() => inp.current?.focus(), 0); } }, [open]);
  useEffect(() => {
    if (!open || q.length < 2 || !items.some((x) => x.to === '/customers' || x.to === '/dashboard')) { setPeople([]); return; }
    const t = setTimeout(() => api('/search?q=' + encodeURIComponent(q)).then((r) => setPeople([
      ...r.customers.map((c) => ({ label: c.name, sub: c.email, icon: 'users', to: `/customers?q=${encodeURIComponent(c.email)}`, kind: 'Customer' })),
      ...r.events.map((e) => ({ label: e.name, sub: e.venue, icon: 'star', to: `/events/${e.id}`, kind: 'Event' })),
      ...r.services.map((s) => ({ label: s.name, sub: s.category, icon: 'grid', to: '/services', kind: 'Service' }))])).catch(() => {}), 200);
    return () => clearTimeout(t);
  }, [q, open]);
  const list = useMemo(() => {
    const s = q.toLowerCase();
    return [...items.map((x) => ({ ...x, kind: 'Go to' })), ...actions.map((x) => ({ ...x, kind: 'Action' })), ...people]
      .filter((x) => !s || x.label.toLowerCase().includes(s) || ['Customer', 'Event', 'Service'].includes(x.kind));
  }, [q, items, actions, people]);
  if (!open) return null;
  const run = (x) => { onClose(); x.run ? x.run() : nav(x.to); };
  const key = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setI((v) => Math.min(v + 1, list.length - 1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setI((v) => Math.max(v - 1, 0)); }
    if (e.key === 'Enter' && list[i]) run(list[i]);
    if (e.key === 'Escape') onClose();
  };
  return (
    <div className="scrim top" onMouseDown={onClose}>
      <div className="palette" role="dialog" aria-modal="true" aria-label="Command palette" onMouseDown={(e) => e.stopPropagation()}>
        <div className="pal-in"><Icon n="search" /><input ref={inp} value={q} onChange={(e) => { setQ(e.target.value); setI(0); }} onKeyDown={key} placeholder="Search pages, actions and customers" aria-label="Search" /></div>
        <ul>{list.map((x, n) => (
          <li key={x.kind + x.label + n}><button className={n === i ? 'on' : ''} onMouseEnter={() => setI(n)} onClick={() => run(x)}>
            <Icon n={x.icon || 'chev'} /><span>{x.label}{x.sub && <small>{x.sub}</small>}</span><em>{x.kind}</em></button></li>))}
          {!list.length && <li className="pal-empty">Nothing matches “{q}”.</li>}</ul>
      </div>
    </div>
  );
}

export const SHORTCUTS = [['Ctrl/⌘ + K', 'Open the command palette'], ['?', 'Show this list'], ['N', 'New booking'], ['G then D', 'Dashboard'], ['G then B', 'Bookings'], ['G then C', 'Calendar'], ['G then U', 'Customers'], ['T', 'Toggle theme']];
