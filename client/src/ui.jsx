import { useEffect, useRef, useState } from 'react';

const P = {
  home: 'M3 11l9-8 9 8v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z', calendar: 'M7 3v4M17 3v4M4 8h16M5 5h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01', plus: 'M12 5v14M5 12h14', grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  star: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z', users: 'M16 11a4 4 0 1 0-8 0 4 4 0 0 0 8 0zM4 21a8 8 0 0 1 16 0',
  clock: 'M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z', tag: 'M3 12V4h8l10 10-8 8zM7.5 8.5h.01', chat: 'M4 5h16v11H8l-4 4z',
  shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z', sliders: 'M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M14 4v4M8 10v4M16 16v4',
  bell: 'M6 16V11a6 6 0 1 1 12 0v5l2 2H4zM10 21h4', search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-4.3-4.3',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M5 19l1.5-1.5M17.5 6.5L19 5', moon: 'M20 14A8 8 0 0 1 10 4a8 8 0 1 0 10 10z',
  menu: 'M4 6h16M4 12h16M4 18h16', x: 'M6 6l12 12M18 6L6 18', chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2', mail: 'M3 6h18v12H3zM3 7l9 6 9-6',
  plug: 'M9 3v5M15 3v5M7 8h10v4a5 5 0 0 1-10 0zM12 17v4', card: 'M3 6h18v12H3zM3 10h18', download: 'M12 4v12M7 11l5 5 5-5M5 20h14', upload: 'M12 16V4M7 9l5-5 5 5M5 20h14',
  print: 'M7 9V3h10v6M6 18H4v-8h16v8h-2M7 14h10v7H7z', logout: 'M10 4H5v16h5M15 8l4 4-4 4M19 12H9', chev: 'M9 6l6 6-6 6', check: 'M5 12l5 5 9-10',
  panel: 'M4 5h16v14H4zM9 5v14', alert: 'M12 4l9 16H3zM12 10v4M12 17h.01',
  gift: 'M4 10h16v10H4zM3 7h18v3H3zM12 7v13M12 7c-3 0-4-3-2-3 2 0 2 3 2 3zM12 7c3 0 4-3 2-3-2 0-2 3-2 3z', room: 'M3 21V8l9-5 9 5v13M9 21v-6h6v6',
  key: 'M15 7a4 4 0 1 1-3.9 5L4 19v-3h3v-3h3l1.1-1.1A4 4 0 0 1 15 7z', link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  copy: 'M9 9h11v11H9zM5 15V4h11', trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
};
export const Icon = ({ n, size = 18 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={P[n]} /></svg>
);

// ---- Toasts: call toast('Saved') from anywhere
export const toast = (text, type = 'ok') => window.dispatchEvent(new CustomEvent('toast', { detail: { text, type } }));
export function Toasts() {
  const [items, setItems] = useState([]);
  useEffect(() => {
    const on = (e) => { const id = Math.random(); setItems((l) => [...l, { id, ...e.detail }]); setTimeout(() => setItems((l) => l.filter((x) => x.id !== id)), 4200); };
    window.addEventListener('toast', on); return () => window.removeEventListener('toast', on);
  }, []);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {items.map((t) => <div key={t.id} className={`toast ${t.type}`}><Icon n={t.type === 'error' ? 'alert' : 'check'} size={16} />{t.text}</div>)}
    </div>
  );
}

// ---- Slide-over drawer and centered modal
export function Drawer({ title, onClose, children, modal }) {
  const ref = useRef();
  useEffect(() => {
    const key = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', key); ref.current?.focus();
    const prev = document.activeElement; return () => { document.removeEventListener('keydown', key); prev?.focus?.(); };
  }, []);
  return (
    <div className="scrim" onMouseDown={onClose}>
      <div className={modal ? 'modal' : 'drawer'} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref} onMouseDown={(e) => e.stopPropagation()}>
        <header className="drawer-head"><h2>{title}</h2><button className="icon-btn" onClick={onClose} aria-label="Close"><Icon n="x" /></button></header>
        <div className="drawer-body">{children}</div>
      </div>
    </div>
  );
}

export const Avatar = ({ name = '?', size = 32 }) => {
  const hue = [...name].reduce((n, c) => n + c.charCodeAt(0), 0) % 360;
  return <span className="avatar" style={{ width: size, height: size, background: `hsl(${hue} 60% 45%)`, fontSize: size * 0.4 }}>{name.split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase()}</span>;
};

export const Skeleton = ({ rows = 4 }) => <div className="list">{Array.from({ length: rows }, (_, i) => <div key={i} className="skel" style={{ animationDelay: `${i * 80}ms` }} />)}</div>;

// ---- Theme: 'system' | 'light' | 'dark'
export function useTheme() {
  const [mode, setMode] = useState(localStorage.getItem('theme') || 'system');
  useEffect(() => {
    const root = document.documentElement;
    if (mode === 'system') root.removeAttribute('data-theme'); else root.setAttribute('data-theme', mode);
    localStorage.setItem('theme', mode);
  }, [mode]);
  const dark = mode === 'dark' || (mode === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  return { mode, dark, toggle: () => setMode(dark ? 'light' : 'dark') };
}

// Text size, contrast and motion preferences, remembered in this browser
export function applyDisplay(d = JSON.parse(localStorage.getItem('display') || '{}')) {
  const r = document.documentElement; r.dataset.text = d.text || 'normal'; r.dataset.contrast = d.contrast || 'normal'; r.dataset.motion = d.motion || 'normal';
}
