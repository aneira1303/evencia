import { useEffect, useState } from 'react';
import { today } from './api.js';

export function AddForm({ fields, onSubmit, label }) {
  const blank = Object.fromEntries(fields.map((f) => [f.k, f.def ?? '']));
  const [v, setV] = useState(blank), [err, setErr] = useState('');
  return (
    <form className="inline" onSubmit={async (e) => { e.preventDefault(); setErr(''); try { await onSubmit(v); setV(blank); } catch (x) { setErr(x.message); } }}>
      {fields.map((f) => (
        <label key={f.k}>{f.label}
          {f.opts
            ? <select value={v[f.k]} onChange={(e) => setV({ ...v, [f.k]: e.target.value })}>{f.opts.map((o) => typeof o === 'string' ? <option key={o}>{o}</option> : <option key={o.v} value={o.v}>{o.l}</option>)}</select>
            : <input type={f.type || 'text'} value={v[f.k]} required={f.req} min={f.min} minLength={f.minLength} onChange={(e) => setV({ ...v, [f.k]: e.target.value })} />}
        </label>))}
      <button>{label}</button>{err && <p className="error">{err}</p>}
    </form>
  );
}

// Date input + free-time buttons. `load(date)` must resolve to ISO strings. `empty(date)` renders under "no times".
export function SlotPicker({ load, deps = [], value, onChange, empty }) {
  const [date, setDate] = useState(''), [slots, setSlots] = useState(null), [err, setErr] = useState('');
  useEffect(() => {
    onChange(''); setSlots(null); setErr('');
    if (date) load(date).then(setSlots).catch((e) => setErr(e.message));
  }, [date, ...deps]);
  return (
    <div className="picker">
      <label>Date<input type="date" min={today()} value={date} onChange={(e) => setDate(e.target.value)} /></label>
      {err && <p className="error">{err}</p>}
      {slots && <>
        <p className="muted">{slots.length ? 'Pick a time' : 'No times free on this day.'}</p>
        <div className="slots">{slots.map((s) => (
          <button type="button" key={s} className={`slot ${value === s ? 'on' : ''}`} onClick={() => onChange(s)}>
            {new Date(s).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</button>))}</div>
        {!slots.length && empty?.(date)}
      </>}
    </div>
  );
}

export const Stars = ({ value, onChange }) => (
  <span className="stars" role="radiogroup" aria-label="Rating">
    {[1, 2, 3, 4, 5].map((n) => (
      <button type="button" key={n} className={`star ${n <= value ? 'on' : ''}`} aria-label={`${n} star${n > 1 ? 's' : ''}`} onClick={() => onChange?.(n)} disabled={!onChange}>★</button>))}
  </span>
);

export const Pager = ({ page, total, size, set }) => {
  const pages = Math.max(1, Math.ceil(total / size));
  return pages > 1 ? (
    <div className="pager"><button className="ghost" disabled={page <= 1} onClick={() => set(page - 1)}>Previous</button>
      <span className="muted">Page {page} of {pages}</span><button className="ghost" disabled={page >= pages} onClick={() => set(page + 1)}>Next</button></div>) : null;
};

export const Pill = ({ s }) => <span className={`pill ${s}`}>{s}</span>;

export function Password({ label = 'Password', value, onChange }) {
  const v = value || '', score = [v.length >= 8, v.length >= 12, /[a-z]/.test(v) && /[A-Z]/.test(v), /\d/.test(v) && /[^A-Za-z0-9]/.test(v)].filter(Boolean).length;
  const names = ['Too short', 'Weak', 'Fair', 'Good', 'Strong'];
  return (
    <label>{label}<input type="password" value={v} onChange={onChange} minLength={8} required autoComplete="new-password" />
      <span className="strength" aria-live="polite"><span className="track"><i style={{ width: `${(score / 4) * 100}%` }} data-s={score} /></span><small>{v ? names[score] : 'Use 8 or more characters'}</small></span></label>
  );
}
