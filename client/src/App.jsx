import { useEffect, useMemo, useState } from 'react';
import { Routes, Route, NavLink, Navigate, useNavigate } from 'react-router-dom';
import { api, session, OrgCtx } from './api.js';
import { Icon, Avatar, Toasts, Drawer, useTheme, toast } from './ui.jsx';
import { Palette, SHORTCUTS } from './palette.jsx';
import { Login, Signup, Join, Forgot, Reset, AcceptInvite } from './pages/Auth.jsx';
import Bookings from './pages/Bookings.jsx';
import Book from './pages/Book.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Calendar from './pages/Calendar.jsx';
import Public, { ManageBooking, Rsvp, QuotePage } from './pages/Public.jsx';
import { Services, Events, Team } from './pages/Manage.jsx';
import { Coupons, Reviews, Audit, Profile, Waitlist } from './pages/More.jsx';
import { Notifications } from './pages/Notif.jsx';
import { GiftCards, Resources, Vendors, ApiKeys, Packages } from './pages/Business.jsx';
import { useLive, Bell } from './notifications.jsx';
import { Customers, EventDetail, Settings, CheckIn } from './pages/Extras.jsx';
import { Quotes, Invoices } from './pages/Sales.jsx';
import { TAGLINE } from './brand.js';
import { Webhooks, Plan, Broadcast, Agenda } from './pages/Admin.jsx';

export default function App() {
  return (
    <>
      <Routes><Route path="/b/:slug" element={<Public />} /><Route path="/embed/:slug" element={<Public embed />} /><Route path="/m/:token" element={<ManageBooking />} /><Route path="/rsvp/:token" element={<Rsvp />} /><Route path="/q/:token" element={<QuotePage />} /><Route path="*" element={<Shell />} /></Routes>
      <Toasts />
    </>
  );
}

function Shell() {
  const [s, setS] = useState(session.get()), live = useLive(s?.token);
  const [open, setOpen] = useState(false), [pal, setPal] = useState(false), [help, setHelp] = useState(false), [dismissed, setDismissed] = useState(localStorage.getItem('bannerDismissed') || '');
  const [collapsed, setCollapsed] = useState(localStorage.getItem('collapsed') === '1');
  const theme = useTheme(), nav = useNavigate();
  const login = (data) => { session.set(data); setS(data); nav('/'); };
  const logout = () => { session.clear(); setS(null); nav('/login'); };

  useEffect(() => {
    if (!s) return;
    api('/auth/me').then((me) => { const next = { ...s, ...me }; session.set(next); setS(next); }).catch(() => {});
  }, [s?.token]);

  const role = s?.user.role, manager = role === 'owner' || role === 'admin', team = !!s && role !== 'customer';
  const groups = useMemo(() => !s ? [] : [
    ['Workspace', [['/', 'Bookings', 'list', 1], ['/calendar', 'Calendar', 'calendar', team], ['/agenda', 'Daily agenda', 'print', team], ['/book', 'Book a service', 'plus', 1], ['/waitlist', 'Waitlist', 'clock', 1]]],
    ['Manage', [['/services', 'Services', 'grid', manager], ['/events', 'Events', 'star', manager], ['/team', 'Team & hours', 'users', team], ['/customers', 'Customers', 'users', team], ['/coupons', 'Coupons', 'tag', manager], ['/reviews', 'Reviews', 'chat', team], ['/resources', 'Rooms & resources', 'room', manager], ['/vendors', 'Vendors', 'users', manager], ['/giftcards', 'Gift cards', 'gift', manager], ['/packages', 'Packages', 'gift', manager], ['/quotes', 'Quotes', 'card', manager], ['/invoices', 'Invoices', 'card', manager]]],
    ['Insights', [['/dashboard', 'Dashboard', 'chart', manager]]],
    ['Admin', [['/broadcast', 'Announcements', 'mail', manager], ['/webhooks', 'Webhooks', 'plug', manager], ['/integrations', 'API keys', 'key', manager], ['/plan', 'Plan & usage', 'card', manager], ['/audit', 'Audit log', 'shield', manager], ['/settings', 'Settings', 'sliders', manager]]],
  ].map(([g, items]) => [g, items.filter((i) => i[3])]).filter(([, i]) => i.length), [s?.token, role]);

  // Keyboard shortcuts
  useEffect(() => {
    if (!s) return; let g = 0;
    const on = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPal((v) => !v); return; }
      if (e.target.matches('input,textarea,select,[contenteditable]') || e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (g && Date.now() - g < 1200) { const m = { d: '/dashboard', b: '/', c: '/calendar', u: '/customers' }[k]; g = 0; if (m) nav(m); return; }
      if (k === 'g') g = Date.now(); else if (k === '?') setHelp(true); else if (k === 'n') nav('/book'); else if (k === 't') theme.toggle();
    };
    window.addEventListener('keydown', on); return () => window.removeEventListener('keydown', on);
  }, [s?.token, theme.dark]);

  if (!s) return (
    <Routes>
      <Route path="/signup" element={<Signup onAuth={login} />} />
      <Route path="/join/:slug" element={<Join onAuth={login} />} />
      <Route path="/forgot" element={<Forgot />} />
      <Route path="/reset" element={<Reset />} />
      <Route path="/invite" element={<AcceptInvite onAuth={login} />} />
      <Route path="*" element={<Login onAuth={login} />} />
    </Routes>
  );

  const items = groups.flatMap(([, i]) => i).map(([to, label, icon]) => ({ to, label, icon }));
  const actions = [{ label: 'New booking', icon: 'plus', run: () => nav('/book') }, { label: theme.dark ? 'Switch to light theme' : 'Switch to dark theme', icon: theme.dark ? 'sun' : 'moon', run: theme.toggle },
    { label: 'Notification settings', icon: 'bell', run: () => nav('/notifications') }, { label: 'Keyboard shortcuts', icon: 'panel', run: () => setHelp(true) }, { label: 'Sign out', icon: 'logout', run: logout }];
  const link = ([to, label, icon]) => (
    <NavLink key={to} to={to} end={to === '/'} onClick={() => setOpen(false)}><Icon n={icon} /><span>{label}</span></NavLink>);

  return (
    <OrgCtx.Provider value={{ user: s.user, org: s.org }}>
      <a className="skip" href="#main">Skip to content</a>
      <div className={`shell ${collapsed ? 'collapsed' : ''}`}>
        <aside className={open ? 'open' : ''} aria-label="Main navigation">
          <div className="brand"><i /><span>Evencia<small className="tagline">{TAGLINE}</small></span></div>
          <nav>{groups.map(([g, list]) => <div key={g}><div className="group">{g}</div>{list.map(link)}</div>)}</nav>
          <div className="me-card"><Avatar name={s.user.name} /><div><strong>{s.user.name}</strong><small>{s.org.name} · {role}</small></div></div>
        </aside>
        <div className="content">
          <header className="topbar">
            <button className="icon-btn" onClick={() => (matchMedia('(max-width:860px)').matches ? setOpen(!open) : (setCollapsed(!collapsed), localStorage.setItem('collapsed', collapsed ? '0' : '1')))} aria-label="Toggle menu"><Icon n="menu" /></button>
            <button className="search-btn" onClick={() => setPal(true)}><Icon n="search" size={16} />Search or jump to…<kbd>Ctrl K</kbd></button>
            <span className="spacer" />
            <button className="icon-btn" onClick={theme.toggle} aria-label="Toggle theme"><Icon n={theme.dark ? 'sun' : 'moon'} /></button>
            <Bell live={live} />
            <NavLink to="/profile" className="icon-btn" aria-label="Profile"><Avatar name={s.user.name} size={28} /></NavLink>
            <button className="icon-btn" onClick={logout} aria-label="Sign out"><Icon n="logout" /></button>
          </header>
          {s.org.bannerText && dismissed !== s.org.bannerText && <div className="banner" role="status"><span>{s.org.bannerText}</span><button className="icon-btn" aria-label="Dismiss message" onClick={() => { localStorage.setItem('bannerDismissed', s.org.bannerText); setDismissed(s.org.bannerText); }}><Icon n="x" size={16} /></button></div>}
          <main id="main" tabIndex={-1}>
            <Routes>
              <Route path="/" element={<Bookings user={s.user} />} />
              <Route path="/book" element={<Book user={s.user} />} />
              <Route path="/waitlist" element={<Waitlist user={s.user} />} />
              <Route path="/notifications" element={<Notifications live={live} user={s.user} />} />
              <Route path="/profile" element={<Profile user={s.user} onSaved={(u) => { const n = { ...s, user: { ...s.user, ...u } }; session.set(n); setS(n); toast('Profile saved'); }} />} />
              {team && <><Route path="/calendar" element={<Calendar user={s.user} />} /><Route path="/agenda" element={<Agenda />} /><Route path="/team" element={<Team user={s.user} />} />
                <Route path="/customers" element={<Customers user={s.user} />} /><Route path="/reviews" element={<Reviews />} /><Route path="/events/:id" element={<EventDetail user={s.user} />} /><Route path="/checkin/:id" element={<CheckIn />} /></>}
              {manager && <><Route path="/dashboard" element={<Dashboard />} /><Route path="/services" element={<Services />} /><Route path="/events" element={<Events />} /><Route path="/coupons" element={<Coupons />} />
                <Route path="/audit" element={<Audit />} /><Route path="/settings" element={<Settings org={s.org} />} /><Route path="/broadcast" element={<Broadcast />} />
                <Route path="/webhooks" element={<Webhooks />} /><Route path="/integrations" element={<ApiKeys />} /><Route path="/resources" element={<Resources />} /><Route path="/vendors" element={<Vendors />} /><Route path="/giftcards" element={<GiftCards />} /><Route path="/packages" element={<Packages />} /><Route path="/quotes" element={<Quotes />} /><Route path="/invoices" element={<Invoices />} /><Route path="/plan" element={<Plan user={s.user} />} /></>}
              <Route path="*" element={<Navigate to="/" />} />
            </Routes>
          </main>
        </div>
        <nav className="bottomnav" aria-label="Quick navigation">
          <NavLink to="/" end><Icon n="list" /><span>Bookings</span></NavLink>
          {team ? <NavLink to="/calendar"><Icon n="calendar" /><span>Calendar</span></NavLink> : <NavLink to="/waitlist"><Icon n="clock" /><span>Waitlist</span></NavLink>}
          <NavLink to="/book"><Icon n="plus" /><span>Book</span></NavLink>
          <NavLink to="/notifications"><Icon n="bell" /><span>Alerts</span></NavLink>
          <button onClick={() => setOpen(true)}><Icon n="menu" /><span>More</span></button>
        </nav>
      </div>
      <Palette open={pal} onClose={() => setPal(false)} items={items} actions={actions} />
      {open && <div className="scrim" style={{ zIndex: 55, background: 'transparent' }} onClick={() => setOpen(false)} />}
      {help && <Drawer modal title="Keyboard shortcuts" onClose={() => setHelp(false)}><div className="keys">{SHORTCUTS.map(([k, d]) => [<kbd key={k}>{k}</kbd>, <span key={d}>{d}</span>])}</div></Drawer>}
    </OrgCtx.Provider>
  );
}
