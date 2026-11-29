import 'dotenv/config';
import 'express-async-errors'; // lets async route handlers throw into the error handler
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { ZodError } from 'zod';
import { sequelize } from './db.js';
import auth from './routes/auth.js';
import account from './routes/account.js';
import resources from './routes/resources.js';
import extra from './routes/extra.js';
import extra2 from './routes/extra2.js';
import extra3 from './routes/extra3.js';
import extra4 from './routes/extra4.js';
import v1 from './routes/v1.js';
import { stripeWebhook } from './routes/stripe.js';
import appointments from './routes/appointments.js';
import pub from './routes/public.js';
import { startJobs } from './jobs.js';

const app = express();
app.set('trust proxy', 1); // hosts like Render put a proxy in front: needed for real client IPs and rate limiting
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
// The web app lives on another domain (for example Vercel). CLIENT_ORIGIN is the main one; CORS_ORIGINS adds more (comma separated).
const allowed = [process.env.CLIENT_ORIGIN || 'http://localhost:5173', ...(process.env.CORS_ORIGINS || '').split(',')].map((s) => s.trim().replace(/\/$/, '')).filter(Boolean);
app.use(cors({ origin: (origin, cb) => cb(null, !origin || allowed.includes(origin)) }));
app.post('/api/stripe/webhook', express.raw({ type: '*/*', limit: '1mb' }), stripeWebhook); // must see the raw body
app.use(express.json({ limit: '100kb' }));
app.use('/api/auth', rateLimit({ windowMs: 15 * 60 * 1000, limit: 100 }), auth, account);
app.use('/api/public', rateLimit({ windowMs: 15 * 60 * 1000, limit: 200 }), pub);
app.use('/api/appointments', appointments);
app.use('/api/v1', rateLimit({ windowMs: 15 * 60 * 1000, limit: 300 }), v1);
app.use('/api', resources, extra, extra2, extra3, extra4);
app.get('/', (_, res) => res.json({ service: 'Evencia API', health: '/api/health' }));
app.get('/api/health', (_, res) => res.json({ ok: true })); // does not touch the database, so health checks never keep it awake
app.get('/api/health/db', async (_, res) => { try { await sequelize.query('SELECT 1'); res.json({ ok: true }); } catch { res.status(503).json({ ok: false }); } });

app.use((err, _req, res, _next) => {
  if (err instanceof ZodError) return res.status(400).json({ error: err.issues.map((i) => i.message).join('. ') });
  if (err.name === 'SequelizeUniqueConstraintError') return res.status(409).json({ error: 'That already exists.' });
  if (err.name === 'SequelizeForeignKeyConstraintError') return res.status(400).json({ error: 'That request refers to something that does not exist.' });
  if (err.name === 'SequelizeDatabaseError') {
    console.error('Database error:', err.original?.message || err.message);
    return res.status(500).json({ error: process.env.NODE_ENV === 'production' ? 'Something went wrong on our side.'
      : `Database error: ${err.original?.message || err.message}. If it mentions a missing column or table, stop the server, run "npm run seed", then sign in again.` });
  }
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on our side.' });
});

function explain(e) {
  const m = String(e?.original?.message || e?.message || e);
  console.error('\n[!] Evencia could not start.\n    ' + m + '\n');
  const hint = /Cannot find (module|package)/i.test(m) ? 'A package is missing. Run "npm install" in the server folder.'
    : /EADDRINUSE/i.test(m) ? 'That port is already in use. Stop the other server, or change PORT in server/.env.'
    : /ECONNREFUSED|ENOTFOUND|ETIMEDOUT|EAI_AGAIN/i.test(m) ? 'The database cannot be reached. Check DATABASE_URL, your internet connection, and that the Neon project exists.'
    : /password authentication failed|no pg_hba|role .* does not exist/i.test(m) ? 'The database rejected the login. Copy the connection string again from Neon.'
    : /SSL|self-signed|certificate/i.test(m) ? 'SSL problem. Try DB_SSL=true, or paste the connection string exactly as Neon shows it.'
    : /does not exist|already exists|column|relation|enum/i.test(m) ? 'The database does not match this version of the app. On a throwaway database run "npm run seed" to rebuild it.' : '';
  if (hint) console.error('    Hint: ' + hint + '\n');
  process.exit(1);
}
process.on('unhandledRejection', explain);

try {
  await sequelize.sync(); // creates missing tables only; new columns on an existing DB need migrations (or `npm run seed` in dev)
  { // Warn clearly when an existing database is older than this version of the code
    const qi = sequelize.getQueryInterface(), missing = [];
    for (const m of Object.values(sequelize.models)) {
      const cols = await qi.describeTable(m.getTableName()).catch(() => ({}));
      for (const k of Object.keys(m.rawAttributes)) { const col = m.rawAttributes[k].field || k; if (!(col in cols)) missing.push(`${m.name}.${col}`); }
    }
    if (missing.length) console.warn(`\n[!] Your database is older than this version of the app. Missing columns: ${missing.slice(0, 8).join(', ')}${missing.length > 8 ? ', ...' : ''}\n    Development fix: stop the server, run "npm run seed" (rebuilds the demo database), start again, then sign in again.\n`);
  }
  startJobs();
  app.listen(process.env.PORT || 4000, () => console.log('API ready on :' + (process.env.PORT || 4000))).on('error', explain);
} catch (e) { explain(e); }