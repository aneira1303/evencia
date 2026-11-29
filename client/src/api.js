import { createContext } from 'react';

export const OrgCtx = createContext({ user: null, org: {} });
const get = () => JSON.parse(localStorage.getItem('session') || 'null');
export const session = { get, set: (s) => localStorage.setItem('session', JSON.stringify(s)), clear: () => localStorage.removeItem('session') };

export async function api(path, { method = 'GET', body } = {}) {
  const s = get();
  const res = await fetch('/api' + path, {
    method, headers: { 'Content-Type': 'application/json', ...(s ? { Authorization: `Bearer ${s.token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401 && s) { session.clear(); location.href = '/login'; }
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

// Authenticated file download (CSV, .ics)
export async function download(path, filename) {
  const res = await fetch('/api' + path, { headers: { Authorization: `Bearer ${get().token}` } });
  if (!res.ok) throw new Error('Download failed');
  const url = URL.createObjectURL(await res.blob());
  Object.assign(document.createElement('a'), { href: url, download: filename }).click();
  URL.revokeObjectURL(url);
}

export const fmt = (iso) => new Date(iso).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
export const day = (iso) => new Date(iso).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
export const time = (iso) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
export const money = (n, c = 'INR') => new Intl.NumberFormat(undefined, { style: 'currency', currency: c, maximumFractionDigits: 2 }).format(Number(n) || 0);
export const qs = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== '' && v != null)).toString();
export const toMin = (h) => { const [a, b] = h.split(':').map(Number); return a * 60 + b; };
export const toHHMM = (n) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
export const today = () => new Date().toISOString().slice(0, 10);
export const countdown = (iso) => { const d = Math.ceil((new Date(iso) - Date.now()) / 864e5); return d > 1 ? `in ${d} days` : d === 1 ? 'tomorrow' : d === 0 ? 'today' : d === -1 ? 'yesterday' : `${-d} days ago`; };
