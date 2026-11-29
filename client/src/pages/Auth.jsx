import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { TAGLINE } from '../brand.js';
import { Password } from '../components.jsx';

function Frame({ title, hint, children }) {
  return <div className="auth"><div className="card"><div className="authbrand"><i /><b>Evencia</b><small>{TAGLINE}</small></div><h1>{title}</h1><p className="muted">{hint}</p>{children}</div></div>;
}
function useForm(init, path, onDone, extra = {}) {
  const [f, setF] = useState(init), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const bind = (k) => ({ value: f[k], onChange: (e) => setF({ ...f, [k]: e.target.value }) });
  const submit = async (e) => {
    e.preventDefault(); setErr(''); setBusy(true);
    try { onDone(await api(path, { method: 'POST', body: { ...f, ...extra } })); } catch (x) { setErr(x.message); setBusy(false); }
  };
  return { bind, submit, err, busy };
}

export function Login({ onAuth }) {
  const { bind, submit, err, busy } = useForm({ orgSlug: '', email: '', password: '', code: '' }, '/auth/login', onAuth);
  return (
    <Frame title="Sign in" hint="Use the organization code your team shared with you.">
      <form onSubmit={submit}>
        <label>Organization code<input {...bind('orgSlug')} placeholder="demo" required /></label>
        <label>Email<input type="email" {...bind('email')} required /></label>
        <label>Password<input type="password" {...bind('password')} required /></label>
        {/authentication code/i.test(err) && <label>Authentication code<input {...bind('code')} inputMode="numeric" autoComplete="one-time-code" autoFocus /></label>}
        {err && <p className="error">{err}</p>}
        <button disabled={busy}>Sign in</button>
      </form>
      <p className="muted"><Link to="/forgot">Forgot your password?</Link></p>
      <p className="muted">Running events? <Link to="/signup">Create your organization</Link></p>
    </Frame>
  );
}

export function Signup({ onAuth }) {
  const { bind, submit, err, busy } = useForm({ orgName: '', name: '', email: '', password: '' }, '/auth/register-org', onAuth, { utcOffsetMin: -new Date().getTimezoneOffset() });
  return (
    <Frame title="Create your organization" hint="You become the owner and can add staff, services and events.">
      <form onSubmit={submit}>
        <label>Organization name<input {...bind('orgName')} required /></label>
        <label>Your name<input {...bind('name')} required /></label>
        <label>Email<input type="email" {...bind('email')} required /></label>
        <Password {...bind('password')} />
        {err && <p className="error">{err}</p>}
        <button disabled={busy}>Create organization</button>
      </form>
      <p className="muted"><Link to="/login">Back to sign in</Link></p>
    </Frame>
  );
}

export function Join({ onAuth }) {
  const { slug } = useParams();
  const { bind, submit, err, busy } = useForm({ name: '', email: '', password: '' }, '/auth/register', onAuth, { orgSlug: slug });
  return (
    <Frame title="Create your account" hint={`Book appointments with ${slug}.`}>
      <form onSubmit={submit}>
        <label>Your name<input {...bind('name')} required /></label>
        <label>Email<input type="email" {...bind('email')} required /></label>
        <Password {...bind('password')} />
        {err && <p className="error">{err}</p>}
        <button disabled={busy}>Create account</button>
      </form>
    </Frame>
  );
}

export function Forgot() {
  const [sent, setSent] = useState(false);
  const { bind, submit, err, busy } = useForm({ orgSlug: '', email: '' }, '/auth/forgot-password', () => setSent(true));
  return (
    <Frame title="Reset your password" hint="We will email you a link that works for one hour.">
      {sent ? <p>If that account exists, a reset link is on its way.</p> : (
        <form onSubmit={submit}>
          <label>Organization code<input {...bind('orgSlug')} required /></label>
          <label>Email<input type="email" {...bind('email')} required /></label>
          {err && <p className="error">{err}</p>}
          <button disabled={busy}>Send reset link</button>
        </form>)}
      <p className="muted"><Link to="/login">Back to sign in</Link></p>
    </Frame>
  );
}

export function Reset() {
  const [sp] = useSearchParams(), [done, setDone] = useState(false);
  const { bind, submit, err, busy } = useForm({ password: '' }, '/auth/reset-password', () => setDone(true), { token: sp.get('token') || '' });
  return (
    <Frame title="Choose a new password" hint="Use at least 8 characters.">
      {done ? <p>Password updated. <Link to="/login">Sign in</Link></p> : (
        <form onSubmit={submit}>
          <Password label="New password" {...bind('password')} />
          {err && <p className="error">{err}</p>}
          <button disabled={busy}>Update password</button>
        </form>)}
    </Frame>
  );
}

export function AcceptInvite({ onAuth }) {
  const [sp] = useSearchParams(), token = sp.get('token') || '', [info, setInfo] = useState(null), [err0, setErr0] = useState('');
  useEffect(() => { api('/auth/invite-info?token=' + encodeURIComponent(token)).then(setInfo).catch((e) => setErr0(e.message)); }, [token]);
  const { bind, submit, err, busy } = useForm({ name: '', password: '' }, '/auth/accept-invite', onAuth, { token });
  if (err0) return <Frame title="Invitation problem" hint={err0}><p><Link to="/login">Go to sign in</Link></p></Frame>;
  if (!info) return null;
  return (
    <Frame title={`Join ${info.org}`} hint={`You were invited as ${info.role} using ${info.email}.`}>
      <form onSubmit={submit}>
        <label>Your name<input {...bind('name')} required /></label>
        <Password label="Choose a password" {...bind('password')} />
        {err && <p className="error">{err}</p>}
        <button disabled={busy}>Join the team</button>
      </form>
    </Frame>
  );
}
