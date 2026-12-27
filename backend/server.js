import 'dotenv/config';
import cors from 'cors';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { createClient } from '@supabase/supabase-js';

const required = ['SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY'];
for (const name of required) {
  if (!process.env[name]) throw new Error(`Missing required environment variable: ${name}`);
}

const app = express();
const port = Number(process.env.PORT || 3000);
const allowedOrigins = (process.env.FRONTEND_ORIGIN || 'http://localhost:5173')
  .split(',').map((origin) => origin.trim()).filter(Boolean);
const authClient = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false }
});

app.disable('x-powered-by');
app.use(helmet());
app.use(cors({
  origin(origin, done) {
    if (!origin || allowedOrigins.includes(origin)) return done(null, true);
    return done(new Error('Origin not allowed'));
  },
  methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));
app.use(express.json({ limit: '32kb' }));
app.use('/api', rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: 'draft-8', legacyHeaders: false }));

const allowedClaims = new Set([
  'Unclaimed', 'Claim received', 'Identity review', 'Authority review', 'Resolved', 'On hold'
]);
const allowedNetworks = new Set(['Bitcoin', 'Ethereum', 'Litecoin', 'Dogecoin', 'Other / unknown']);
const allowedAuthorizations = new Set([
  "Owner's written authorization",
  'Executor / estate authority documented',
  'Custodian / institutional authority',
  'Other documented legal authority'
]);
const limits = { label: 100, network: 80, address: 180, source: 160, authorization: 160, claim: 80, contact_ref: 160, notes: 1000 };
const text = (value) => typeof value === 'string' ? value.trim() : '';
const isUuid = (value) => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

async function authenticate(req, res, next) {
  const match = /^Bearer\s+(.+)$/i.exec(req.get('authorization') || '');
  if (!match) return res.status(401).json({ error: 'Sign in is required.' });
  const { data, error } = await authClient.auth.getUser(match[1]);
  if (error || !data.user) return res.status(401).json({ error: 'Your session is invalid or expired. Sign in again.' });
  req.user = data.user;
  req.supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${match[1]}` } }
  });
  next();
}

function recordInput(body, partial = false) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { error: 'Record data must be an object.' };
  }
  const out = {};
  const keys = ['label', 'network', 'address', 'source', 'authorization', 'claim', 'contact_ref', 'notes'];
  for (const key of keys) {
    if (partial && !Object.hasOwn(body, key)) continue;
    if (body[key] !== undefined && typeof body[key] !== 'string') {
      return { error: `${key} must be text.` };
    }
    out[key] = text(body[key]);
    if (out[key].length > limits[key]) return { error: `${key} must be ${limits[key]} characters or fewer.` };
  }
  if ((!partial || Object.hasOwn(out, 'label')) && !out.label) return { error: 'Record label is required.' };
  if ((!partial || Object.hasOwn(out, 'network')) && !allowedNetworks.has(out.network)) return { error: 'Choose a supported network.' };
  if ((!partial || Object.hasOwn(out, 'source')) && !out.source) return { error: 'Record source is required.' };
  if ((!partial || Object.hasOwn(out, 'authorization')) && !out.authorization) return { error: 'Authorization basis is required.' };
  if ((!partial || Object.hasOwn(out, 'authorization')) && !allowedAuthorizations.has(out.authorization)) return { error: 'Choose a valid authorization basis.' };
  if ((!partial || Object.hasOwn(out, 'claim')) && !allowedClaims.has(out.claim)) return { error: 'Choose a valid claim status.' };
  return { value: out };
}

async function addActivity(client, ownerId, action, label, recordId = null) {
  const { error } = await client.from('activity_events').insert({
    owner_id: ownerId, action, label: text(label).slice(0, 160), record_id: recordId
  });
  if (error) throw error;
}

app.get('/health', (_req, res) => res.json({ ok: true, service: 'ledgerlight-api' }));
app.get('/api/records', authenticate, async (req, res) => {
  const { data, error } = await req.supabase.from('wallet_records').select('*')
    .eq('owner_id', req.user.id).order('updated_at', { ascending: false }).limit(500);
  if (error) return res.status(500).json({ error: 'Could not load records.' });
  res.json({ records: data });
});

app.get('/api/activity', authenticate, async (req, res) => {
  const { data, error } = await req.supabase.from('activity_events').select('id,action,label,record_id,created_at')
    .eq('owner_id', req.user.id).order('created_at', { ascending: false }).limit(100);
  if (error) return res.status(500).json({ error: 'Could not load activity.' });
  res.json({ events: data });
});

app.post('/api/records', authenticate, async (req, res) => {
  const parsed = recordInput(req.body);
  if (parsed.error) return res.status(400).json({ error: parsed.error });
  const { data, error } = await req.supabase.from('wallet_records')
    .insert({ ...parsed.value, owner_id: req.user.id }).select('*').single();
  if (error) return res.status(500).json({ error: 'Could not save record.' });
  try { await addActivity(req.supabase, req.user.id, 'Added', data.label, data.id); }
  catch { return res.status(500).json({ error: 'Record saved, but activity logging failed. Check the activity table setup.' }); }
  res.status(201).json({ record: data });
});

app.patch('/api/records/:id', authenticate, async (req, res) => {
  if (!isUuid(req.params.id)) return res.status(400).json({ error: 'Record ID is invalid.' });
  const parsed = recordInput(req.body, true);
  if (parsed.error) return res.status(400).json({ error: parsed.error });
  if (!Object.keys(parsed.value).length) return res.status(400).json({ error: 'There are no record changes to save.' });
  const { data, error } = await req.supabase.from('wallet_records')
    .update(parsed.value).eq('id', req.params.id).eq('owner_id', req.user.id).select('*').maybeSingle();
  if (error) return res.status(500).json({ error: 'Could not update record.' });
  if (!data) return res.status(404).json({ error: 'Record not found.' });
  try { await addActivity(req.supabase, req.user.id, 'Updated', data.label, data.id); }
  catch { return res.status(500).json({ error: 'Record saved, but activity logging failed. Check the activity table setup.' }); }
  res.json({ record: data });
});

app.delete('/api/records/:id', authenticate, async (req, res) => {
  if (!isUuid(req.params.id)) return res.status(400).json({ error: 'Record ID is invalid.' });
  const { data: existing, error: readError } = await req.supabase.from('wallet_records').select('id,label')
    .eq('id', req.params.id).eq('owner_id', req.user.id).maybeSingle();
  if (readError) return res.status(500).json({ error: 'Could not load record.' });
  if (!existing) return res.status(404).json({ error: 'Record not found.' });
  try { await addActivity(req.supabase, req.user.id, 'Deleted', existing.label, existing.id); }
  catch { return res.status(500).json({ error: 'Could not write the activity entry; record was not deleted.' }); }
  const { error } = await req.supabase.from('wallet_records').delete()
    .eq('id', req.params.id).eq('owner_id', req.user.id);
  if (error) return res.status(500).json({ error: 'Could not delete record.' });
  res.status(204).end();
});

app.use((error, _req, res, _next) => {
  if (error.message === 'Origin not allowed') return res.status(403).json({ error: 'Origin is not allowed.' });
  if (error.type === 'entity.parse.failed') return res.status(400).json({ error: 'Request body must be valid JSON.' });
  if (error.type === 'entity.too.large') return res.status(413).json({ error: 'Request body is too large.' });
  console.error('Unhandled request error:', error.message);
  res.status(500).json({ error: 'Unexpected server error.' });
});

app.listen(port, '0.0.0.0', () => console.log(`Ledgerlight API listening on ${port}`));
