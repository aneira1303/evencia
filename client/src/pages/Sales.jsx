import { useContext, useEffect, useState } from 'react';
import { api, day, money, OrgCtx } from '../api.js';
import { toast, Skeleton } from '../ui.jsx';
import { useList } from './Manage.jsx';

const fail = (e) => toast(e.message, 'error');
const blank = () => ({ description: '', qty: 1, unitPrice: 0 });
const totals = (items, tax) => { const sub = items.reduce((n, i) => n + (Number(i.qty) || 0) * (Number(i.unitPrice) || 0), 0), t = sub * (Number(tax) || 0) / 100; return { sub, tax: t, total: sub + t }; };
const copy = (text) => navigator.clipboard?.writeText(text).then(() => toast('Link copied')).catch(() => toast('Copy failed', 'error'));
const QSTATE = { draft: 'pending', sent: 'completed', accepted: 'confirmed', declined: 'cancelled', unpaid: 'pending', paid: 'confirmed', void: 'cancelled' };
export const StatePill = ({ s }) => <span className={`pill ${QSTATE[s] || ''}`}>{s}</span>;

// Line items editor shared by quotes and invoices
function Items({ items, setItems, tax, setTax, cur }) {
  const set = (i, k, v) => setItems(items.map((x, j) => (j === i ? { ...x, [k]: v } : x))), t = totals(items, tax);
  return (
    <div className="panel">
      {items.map((it, i) => (
        <div key={i} className="actions" style={{ alignItems: 'end' }}>
          <label style={{ flex: 3 }}>Item<input value={it.description} onChange={(e) => set(i, 'description', e.target.value)} required /></label>
          <label style={{ width: 90 }}>Qty<input type="number" min="0.01" step="any" value={it.qty} onChange={(e) => set(i, 'qty', e.target.value)} /></label>
          <label style={{ width: 130 }}>Unit price<input type="number" min="0" step="any" value={it.unitPrice} onChange={(e) => set(i, 'unitPrice', e.target.value)} /></label>
          {items.length > 1 && <button type="button" className="ghost danger" onClick={() => setItems(items.filter((_, j) => j !== i))}>Remove</button>}
        </div>))}
      <div className="actions" style={{ alignItems: 'end' }}><button type="button" className="ghost" onClick={() => setItems([...items, blank()])}>Add line</button>
        <label style={{ width: 120 }}>Tax %<input type="number" min="0" max="100" step="any" value={tax} onChange={(e) => setTax(e.target.value)} /></label></div>
      <p className="muted">Subtotal {money(t.sub, cur)} · Tax {money(t.tax, cur)} · <strong>Total {money(t.total, cur)}</strong></p>
    </div>
  );
}

export function Quotes() {
  const { org } = useContext(OrgCtx), { rows, load } = useList('/quotes'), events = useList('/events');
  const init = () => ({ title: '', clientName: '', clientEmail: '', validUntil: '', EventId: '', notes: '' });
  const [open, setOpen] = useState(false), [f, setF] = useState(init()), [items, setItems] = useState([blank()]), [tax, setTax] = useState(Number(org.taxPct || 0));
  const bind = (k) => ({ value: f[k], onChange: (e) => setF({ ...f, [k]: e.target.value }) });
  const save = async (e) => {
    e.preventDefault();
    try {
      await api('/quotes', { method: 'POST', body: { ...f, validUntil: f.validUntil || null, EventId: f.EventId || null, notes: f.notes || undefined, taxPct: Number(tax), items: items.map((i) => ({ ...i, qty: Number(i.qty), unitPrice: Number(i.unitPrice) })) } });
      toast('Quote saved'); setOpen(false); setF(init()); setItems([blank()]); load();
    } catch (x) { fail(x); }
  };
  return (
    <>
      <header className="page row-head"><div><h2>Quotes</h2><p className="muted">Send a proposal, let the client accept it online with a typed signature, then turn it into an invoice.</p></div><button onClick={() => setOpen(!open)}>{open ? 'Close' : 'New quote'}</button></header>
      {open && (
        <form className="card form" style={{ maxWidth: 'none', marginBottom: '1rem' }} onSubmit={save}>
          <div className="inline" style={{ margin: 0, border: 0, padding: 0, background: 'none' }}>
            <label>Title<input {...bind('title')} required /></label><label>Client name<input {...bind('clientName')} required /></label><label>Client email<input type="email" {...bind('clientEmail')} /></label>
            <label>Valid until<input type="date" {...bind('validUntil')} /></label>
            <label>Event<select {...bind('EventId')}><option value="">None</option>{events.rows.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label></div>
          <Items items={items} setItems={setItems} tax={tax} setTax={setTax} cur={org.currency} />
          <label>Notes for the client<textarea rows={2} {...bind('notes')} /></label><div><button>Save quote</button></div>
        </form>)}
      <div className="list">{rows.map((q) => (
        <div className="row block" key={q.id}>
          <div className="rowline"><div className="what"><strong>{q.number} · {q.title}</strong><span className="muted">{q.clientName}{q.Event ? ` · ${q.Event.name}` : ''}{q.validUntil ? ` · valid until ${day(q.validUntil)}` : ''}</span></div>
            <strong>{money(q.total, org.currency)}</strong><StatePill s={q.status} /></div>
          {q.status === 'accepted' && <p className="muted">Accepted by {q.signedName} on {day(q.signedAt)}.</p>}
          <div className="actions wrap">
            {['draft', 'sent'].includes(q.status) && <button onClick={() => api(`/quotes/${q.id}/send`, { method: 'POST' }).then((r) => { copy(r.link); toast(r.emailed ? 'Quote emailed. Link copied.' : 'Marked as sent. Link copied.'); load(); }).catch(fail)}>{q.status === 'draft' ? 'Send to client' : 'Resend'}</button>}
            {q.status !== 'draft' && <button className="ghost" onClick={() => copy(`${location.origin}/q/${q.token}`)}>Copy client link</button>}
            {q.status === 'accepted' && <button onClick={() => api(`/quotes/${q.id}/invoice`, { method: 'POST' }).then((r) => toast(`Invoice ${r.number} created`)).catch(fail)}>Create invoice</button>}
            {['draft', 'declined'].includes(q.status) && <button className="ghost danger" onClick={() => api(`/quotes/${q.id}`, { method: 'DELETE' }).then(load).catch(fail)}>Delete</button>}
          </div>
        </div>))}{!rows.length && <p className="empty">No quotes yet.</p>}</div>
    </>
  );
}

export function Invoices() {
  const { org } = useContext(OrgCtx), { rows, load } = useList('/invoices'), [view, setView] = useState(null), [open, setOpen] = useState(false);
  const [f, setF] = useState({ clientName: '', clientEmail: '', dueDate: '', notes: '' }), [items, setItems] = useState([blank()]), [tax, setTax] = useState(Number(org.taxPct || 0));
  const bind = (k) => ({ value: f[k], onChange: (e) => setF({ ...f, [k]: e.target.value }) });
  const set = (inv, status) => api(`/invoices/${inv.id}`, { method: 'PUT', body: { status } }).then(() => { toast('Invoice updated'); load(); }).catch(fail);
  const save = async (e) => {
    e.preventDefault();
    try { await api('/invoices', { method: 'POST', body: { ...f, dueDate: f.dueDate || null, notes: f.notes || undefined, taxPct: Number(tax), items: items.map((i) => ({ ...i, qty: Number(i.qty), unitPrice: Number(i.unitPrice) })) } }); toast('Invoice created'); setOpen(false); setItems([blank()]); load(); }
    catch (x) { fail(x); }
  };
  return (
    <>
      <header className="page row-head noprint"><div><h2>Invoices</h2></div><button onClick={() => setOpen(!open)}>{open ? 'Close' : 'New invoice'}</button></header>
      {view && (
        <div className="card receipt invoice">
          <h3>Invoice {view.number}</h3><p className="muted">{org.name} · {day(view.createdAt)}</p><p><strong>Bill to:</strong> {view.clientName}{view.clientEmail ? ` (${view.clientEmail})` : ''}</p>
          <div className="scroll"><table><tr><th>Item</th><th>Qty</th><th>Unit</th><th>Amount</th></tr>
            {view.items.map((i, n) => <tr key={n}><td>{i.description}</td><td>{i.qty}</td><td>{money(i.unitPrice, org.currency)}</td><td>{money(i.qty * i.unitPrice, org.currency)}</td></tr>)}
            <tr><td colSpan={3}>Tax ({Number(view.taxPct)}%)</td><td>{money(totals(view.items, view.taxPct).tax, org.currency)}</td></tr>
            <tr><td colSpan={3}><strong>Total</strong></td><td><strong>{money(view.total, org.currency)}</strong></td></tr></table></div>
          <p className="muted">Status: {view.status}{view.dueDate ? ` · due ${day(view.dueDate)}` : ''}</p>
          <div className="actions noprint"><button onClick={() => window.print()}>Print</button><button className="ghost" onClick={() => setView(null)}>Close</button></div>
        </div>)}
      <div className="noprint">
        {open && (
          <form className="card form" style={{ maxWidth: 'none', marginBottom: '1rem' }} onSubmit={save}>
            <div className="inline" style={{ margin: 0, border: 0, padding: 0, background: 'none' }}>
              <label>Client name<input {...bind('clientName')} required /></label><label>Client email<input type="email" {...bind('clientEmail')} /></label><label>Due date<input type="date" {...bind('dueDate')} /></label></div>
            <Items items={items} setItems={setItems} tax={tax} setTax={setTax} cur={org.currency} /><label>Notes<textarea rows={2} {...bind('notes')} /></label><div><button>Create invoice</button></div>
          </form>)}
        <div className="list">{rows.map((inv) => (
          <div className="row" key={inv.id}>
            <div className="what"><strong>{inv.number} · {inv.clientName}</strong><span className="muted">{inv.Event ? `${inv.Event.name} · ` : ''}{inv.dueDate ? `due ${day(inv.dueDate)}` : 'no due date'}</span></div>
            <strong>{money(inv.total, org.currency)}</strong><StatePill s={inv.status} />
            <div className="actions"><button className="ghost" onClick={() => setView(inv)}>View</button>
              {inv.status === 'unpaid' && <><button onClick={() => set(inv, 'paid')}>Mark paid</button><button className="ghost" onClick={() => api(`/invoices/${inv.id}/send`, { method: 'POST' }).then(() => toast('Invoice emailed')).catch(fail)}>Email</button><button className="ghost danger" onClick={() => set(inv, 'void')}>Void</button></>}</div>
          </div>))}{!rows.length && <p className="empty">No invoices yet. Accepted quotes can be turned into invoices.</p>}</div>
      </div>
    </>
  );
}
