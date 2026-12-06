import Fastify from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import jwt from '@fastify/jwt';
import { Pool, type PoolClient } from 'pg';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { generateActivationCode, hashActivationCode } from './security.js';

const env = z.object({
  NODE_ENV: z.enum(['development','test','production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(32),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  ADMIN_EMAIL: z.preprocess(value => value === '' ? undefined : value, z.string().email().optional()),
  ADMIN_PASSWORD: z.preprocess(value => value === '' ? undefined : value, z.string().min(12).optional()),
  SUPABASE_URL: z.string().url().optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(20).optional(),
  STORAGE_BUCKET: z.string().default('android-store'),
}).parse(process.env);

if (env.NODE_ENV === 'production' && (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY)) {
  throw new Error('Supabase URL and server-only service role key must be configured in production');
}

const pool = new Pool({ connectionString: env.DATABASE_URL, options: '-c search_path=android_store,public', max: 15, idleTimeoutMillis: 30_000 });
const app = Fastify({ logger: true, trustProxy: false, bodyLimit: 1_048_576 });
await app.register(helmet);
await app.register(cors, { origin: env.CORS_ORIGIN.split(',').map(v => v.trim()), credentials: true });
await app.register(rateLimit, { max: 100, timeWindow: '1 minute' });
await app.register(jwt, { secret: env.JWT_SECRET, sign: { expiresIn: '2h' } });

type AuthUser = { id: string; role: 'user' | 'admin' };
const auth = async (req: any, reply: any) => {
  try { await req.jwtVerify(); }
  catch { return reply.code(401).send({ error: 'UNAUTHORIZED' }); }
  const { rows } = await pool.query(
    "SELECT u.status,COALESCE(bool_or(r.name='admin'),false) AS is_admin FROM users u LEFT JOIN user_roles ur ON ur.user_id=u.id LEFT JOIN roles r ON r.id=ur.role_id WHERE u.id=$1 GROUP BY u.id",
    [req.user.id]
  );
  if (!rows[0] || rows[0].status !== 'active') return reply.code(401).send({ error: 'ACCOUNT_DISABLED' });
  req.user.role = rows[0].is_admin ? 'admin' : 'user';
};
const admin = async (req: any, reply: any) => {
  await auth(req, reply);
  if (reply.sent) return;
  if (req.user.role !== 'admin') return reply.code(403).send({ error: 'ADMIN_REQUIRED' });
};
const audit = async (actorId: string | null, action: string, entityType: string, entityId: string | null, result = 'success', metadata: object = {}) => {
  await pool.query(
    'INSERT INTO audit_logs(actor_id,actor_user_id,action,entity_type,entity_id,result,metadata,details) VALUES($1,$1,$2,$3,$4,$5,$6,$6)',
    [actorId, action, entityType, entityId, result, JSON.stringify(metadata)]
  ).catch(error => app.log.error({ error, action }, 'audit log write failed'));
};
const securityLog = async (userId: string | null, event: string, ip: string, metadata: object = {}) => {
  await pool.query('INSERT INTO security_logs(user_id,event,event_type,ip,metadata,details) VALUES($1,$2,$2,$3,$4,$4)', [userId, event, ip, JSON.stringify(metadata)]).catch(() => {});
};
const tokenFor = (user: AuthUser) => app.jwt.sign(user);

function storageObjectPath(key: string) {
  return key.split('/').map(encodeURIComponent).join('/');
}
function absoluteStorageUrl(value: string) {
  if (/^https?:\\/\\//i.test(value)) return value;
  const origin = env.SUPABASE_URL!.replace(/\\/$/, '');
  const path = value.startsWith('/storage/v1/') ? value : `/storage/v1${value.startsWith('/') ? value : `/${value}`}`;
  return origin + path;
}
async function storageRequest(path: string, init: RequestInit = {}) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) throw new Error('STORAGE_NOT_CONFIGURED');
  const response = await fetch(new URL(path, env.SUPABASE_URL), {
    ...init,
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  });
  const payload: any = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.message || payload.error || 'STORAGE_REQUEST_FAILED');
  return payload;
}
async function signedUploadUrl(key: string) {
  const result = await storageRequest(`/storage/v1/object/upload/sign/${env.STORAGE_BUCKET}/${storageObjectPath(key)}`, {
    method: 'POST', body: JSON.stringify({ upsert: false }),
  });
  const value = result.signedURL || result.signedUrl || result.url;
  if (!value) throw new Error('STORAGE_SIGNED_UPLOAD_URL_MISSING');
  return absoluteStorageUrl(value);
}
async function signedDownloadUrl(key: string, expiresIn: number) {
  const result = await storageRequest(`/storage/v1/object/sign/${env.STORAGE_BUCKET}/${storageObjectPath(key)}`, {
    method: 'POST', body: JSON.stringify({ expiresIn }),
  });
  const value = result.signedURL || result.signedUrl;
  if (!value) throw new Error('STORAGE_SIGNED_DOWNLOAD_URL_MISSING');
  return new URL(value, env.SUPABASE_URL).toString();
}

function awsEncode(value: string) {
  return encodeURIComponent(value).replace(/[!'()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}
function hmac(key: Buffer | string, value: string): Buffer;
function hmac(key: Buffer | string, value: string, encoding: 'hex'): string;
function hmac(key: Buffer | string, value: string, encoding?: 'hex'): Buffer | string {
  const digest = createHmac('sha256', key).update(value);
  return encoding ? digest.digest(encoding) : digest.digest();
}
function signingKey(secret: string, date: string, region: string) {
  const kDate = hmac(`AWS4${secret}`, date) as Buffer;
  const kRegion = hmac(kDate, region) as Buffer;
  const kService = hmac(kRegion, 's3') as Buffer;
  return hmac(kService, 'aws4_request') as Buffer;
}
function presignS3(method: 'GET' | 'PUT', objectKey: string, expiresSeconds: number) {
  if (!env.STORAGE_ENDPOINT || !env.STORAGE_ACCESS_KEY || !env.STORAGE_SECRET_KEY) throw new Error('STORAGE_NOT_CONFIGURED');
  const endpoint = new URL(env.STORAGE_ENDPOINT);
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const date = amzDate.slice(0, 8);
  const scope = `${date}/${env.STORAGE_REGION}/s3/aws4_request`;
  const path = `/${env.STORAGE_BUCKET}/${objectKey.split('/').map(awsEncode).join('/')}`;
  const params: Record<string,string> = {
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${env.STORAGE_ACCESS_KEY}/${scope}`,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': String(expiresSeconds),
    'X-Amz-SignedHeaders': 'host',
  };
  const canonicalQuery = Object.keys(params).sort().map(k => `${awsEncode(k)}=${awsEncode(params[k])}`).join('&');
  const canonicalRequest = [method, path, canonicalQuery, `host:${endpoint.host}\n`, 'host', 'UNSIGNED-PAYLOAD'].join('\n');
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, createHash('sha256').update(canonicalRequest).digest('hex')].join('\n');
  const signature = hmac(signingKey(env.STORAGE_SECRET_KEY, date, env.STORAGE_REGION), stringToSign, 'hex') as string;
  return `${endpoint.origin}${path}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}
function validateSourceUrl(value: string) {
  const url = new URL(value);
  if (url.protocol !== 'https:') throw new Error('SOURCE_HTTPS_REQUIRED');
  const host = url.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') ||
      /^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) || host === '::1' || host.startsWith('fc') || host.startsWith('fd')) {
    throw new Error('SOURCE_PRIVATE_HOST_BLOCKED');
  }
  return url.toString();
}

async function bootstrapAdmin() {
  if (!env.ADMIN_EMAIL || !env.ADMIN_PASSWORD) return;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      'INSERT INTO users(email,password_hash,display_name) VALUES($1,$2,$3) ON CONFLICT(email) DO UPDATE SET updated_at=now() RETURNING id',
      [env.ADMIN_EMAIL, await bcrypt.hash(env.ADMIN_PASSWORD, 12), 'Store Owner']
    );
    await client.query("INSERT INTO user_roles(user_id,role_id) SELECT $1,id FROM roles WHERE name='admin' ON CONFLICT DO NOTHING", [rows[0].id]);
    await client.query('COMMIT');
    app.log.info('Configured bootstrap admin account');
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}

app.get('/health', async () => ({ ok: true, service: 'android-store-api', serverTime: new Date().toISOString() }));

app.post('/api/auth/register', { config: { rateLimit: { max: 5, timeWindow: '1 hour' } } }, async (req, reply) => {
  const body = z.object({ email: z.string().email().max(254), password: z.string().min(10).max(128), displayName: z.string().trim().min(2).max(80) }).parse(req.body);
  const passwordHash = await bcrypt.hash(body.password, 12);
  try {
    const { rows } = await pool.query('INSERT INTO users(email,password_hash,display_name) VALUES($1,$2,$3) RETURNING id,email,display_name', [body.email, passwordHash, body.displayName]);
    const user: AuthUser = { id: rows[0].id, role: 'user' };
    return reply.code(201).send({ user: rows[0], token: tokenFor(user) });
  } catch (error: any) {
    if (error.code === '23505') return reply.code(409).send({ error: 'EMAIL_EXISTS' });
    throw error;
  }
});

app.post('/api/auth/login', { config: { rateLimit: { max: 8, timeWindow: '15 minutes' } } }, async (req: any, reply) => {
  const body = z.object({ email: z.string().email(), password: z.string().min(1).max(128) }).parse(req.body);
  const { rows } = await pool.query(
    "SELECT u.id,u.email,u.display_name,u.password_hash,u.status,COALESCE(bool_or(r.name='admin'),false) AS is_admin FROM users u LEFT JOIN user_roles ur ON ur.user_id=u.id LEFT JOIN roles r ON r.id=ur.role_id WHERE u.email=$1 GROUP BY u.id",
    [body.email]
  );
  const userRow = rows[0];
  if (!userRow || userRow.status !== 'active' || !(await bcrypt.compare(body.password, userRow.password_hash))) {
    await securityLog(userRow?.id ?? null, 'login_failed', req.ip, { email: body.email });
    return reply.code(401).send({ error: 'INVALID_CREDENTIALS' });
  }
  const user: AuthUser = { id: userRow.id, role: userRow.is_admin ? 'admin' : 'user' };
  return { user: { id: userRow.id, email: userRow.email, displayName: userRow.display_name, role: user.role }, token: tokenFor(user) };
});

app.get('/api/auth/me', { preHandler: auth }, async (req: any) => {
  const { rows } = await pool.query('SELECT id,email,display_name,status FROM users WHERE id=$1', [req.user.id]);
  const { rows: subs } = await pool.query("SELECT CASE WHEN s.status='active' AND s.ends_at<=now() THEN 'expired' ELSE s.status END status,s.starts_at,s.ends_at,p.name plan_name FROM subscriptions s JOIN subscription_plans p ON p.id=s.plan_id WHERE s.user_id=$1 ORDER BY s.ends_at DESC LIMIT 1", [req.user.id]);
  return { user: rows[0], subscription: subs[0] ?? null };
});

app.get('/api/subscriptions/me', { preHandler: auth }, async (req: any) => {
  const { rows } = await pool.query("SELECT s.id,s.status,s.starts_at,s.ends_at,p.name plan_name,p.duration_days FROM subscriptions s JOIN subscription_plans p ON p.id=s.plan_id WHERE s.user_id=$1 ORDER BY s.created_at DESC", [req.user.id]);
  return { items: rows };
});

app.post('/api/subscriptions/redeem', { preHandler: auth, config: { rateLimit: { max: 5, timeWindow: '5 minutes' } } }, async (req: any, reply) => {
  const body = z.object({ code: z.string().trim().min(8).max(64) }).parse(req.body);
  const client: PoolClient = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      "SELECT c.id,c.status,c.starts_at,c.expires_at,c.redeemed_by,p.id plan_id,p.duration_days,p.active FROM activation_codes c JOIN subscription_plans p ON p.id=c.plan_id WHERE c.code_hash=$1 FOR UPDATE OF c",
      [hashActivationCode(body.code)]
    );
    const code = rows[0];
    if (!code || code.status !== 'available' || !code.active || (code.starts_at && new Date(code.starts_at) > new Date()) || (code.expires_at && new Date(code.expires_at) <= new Date())) {
      await client.query('ROLLBACK');
      await securityLog(req.user.id, 'activation_code_rejected', req.ip);
      return reply.code(400).send({ error: 'INVALID_OR_UNAVAILABLE_CODE' });
    }
    await client.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [req.user.id]);
    const { rows: active } = await client.query("SELECT id,ends_at FROM subscriptions WHERE user_id=$1 AND status='active' AND ends_at>now() ORDER BY ends_at DESC LIMIT 1 FOR UPDATE", [req.user.id]);
    const startsAt = active[0]?.ends_at ?? new Date();
    const { rows: inserted } = await client.query(
      "INSERT INTO subscriptions(user_id,plan_id,activation_code_id,status,starts_at,ends_at) VALUES($1,$2,$3,'active',GREATEST(now(),$4::timestamptz),GREATEST(now(),$4::timestamptz)+($5::int * interval '1 day')) RETURNING id,starts_at,ends_at",
      [req.user.id, code.plan_id, code.id, startsAt, code.duration_days]
    );
    await client.query("UPDATE activation_codes SET status='redeemed',redeemed_by=$1,redeemed_at=now() WHERE id=$2", [req.user.id, code.id]);
    await client.query('COMMIT');
    await audit(req.user.id, 'subscription.redeem', 'subscription', inserted[0].id);
    return { ok: true, subscription: inserted[0] };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
});

app.get('/api/apps', async (req) => {
  const q = z.object({ search: z.string().max(100).optional(), featured: z.coerce.boolean().optional(), category: z.string().max(80).optional() }).parse(req.query);
  const values: any[] = [];
  const where = ['a.published=true'];
  if (q.search) { values.push(`%${q.search}%`); where.push(`(a.name ILIKE $${values.length} OR a.description ILIKE $${values.length})`); }
  if (q.featured !== undefined) { values.push(q.featured); where.push(`a.featured=$${values.length}`); }
  if (q.category) { values.push(q.category); where.push(`c.slug=$${values.length}`); }
  const { rows } = await pool.query(
    `SELECT a.id,a.slug,a.name,a.developer,a.description,a.icon_url,a.featured,c.name category,c.slug category_slug,
      (SELECT json_build_object('id',v.id,'versionName',v.version_name,'versionCode',v.version_code,'sizeBytes',v.file_size_bytes,'sha256',v.sha256,'minAndroidSdk',v.min_android_sdk)
       FROM application_versions v WHERE v.application_id=a.id AND v.published=true ORDER BY v.version_code DESC LIMIT 1) latest_version
     FROM applications a LEFT JOIN application_categories c ON c.id=a.category_id WHERE ${where.join(' AND ')}
     ORDER BY a.featured DESC,a.updated_at DESC LIMIT 100`, values
  );
  return { items: rows };
});

app.get('/api/apps/:slug', async (req: any, reply) => {
  const { rows } = await pool.query(
    'SELECT a.id,a.slug,a.name,a.developer,a.description,a.icon_url,a.featured,c.name category,c.slug category_slug,(SELECT json_agg(json_build_object(\'id\',v.id,\'versionName\',v.version_name,\'versionCode\',v.version_code,\'sizeBytes\',v.file_size_bytes,\'minAndroidSdk\',v.min_android_sdk) ORDER BY v.version_code DESC) FROM application_versions v WHERE v.application_id=a.id AND v.published=true) versions FROM applications a LEFT JOIN application_categories c ON c.id=a.category_id WHERE a.slug=$1 AND a.published=true',
    [req.params.slug]
  );
  if (!rows[0]) return reply.code(404).send({ error: 'APP_NOT_FOUND' });
  return rows[0];
});

app.post('/api/downloads/:versionId', { preHandler: auth }, async (req: any, reply) => {
  const { rows: subs } = await pool.query("SELECT id FROM subscriptions WHERE user_id=$1 AND status='active' AND starts_at<=now() AND ends_at>now() ORDER BY ends_at DESC LIMIT 1", [req.user.id]);
  if (!subs[0]) return reply.code(402).send({ error: 'ACTIVE_SUBSCRIPTION_REQUIRED' });
  const { rows } = await pool.query(
    "SELECT v.id,v.file_key,v.file_size_bytes,v.sha256,a.id application_id FROM application_versions v JOIN applications a ON a.id=v.application_id WHERE v.id=$1 AND v.published=true AND a.published=true",
    [req.params.versionId]
  );
  if (!rows[0]) return reply.code(404).send({ error: 'VERSION_NOT_FOUND' });
  let downloadUrl: string;
  try { downloadUrl = await signedDownloadUrl(rows[0].file_key, 120); }
  catch (error) { app.log.error({ error }, 'signed download URL failed'); return reply.code(503).send({ error: 'DOWNLOAD_STORAGE_UNAVAILABLE' }); }
  await pool.query('INSERT INTO downloads(user_id,application_id,version_id,application_version_id,subscription_id,ip) VALUES($1,$2,$3,$3,$4,$5)', [req.user.id, rows[0].application_id, rows[0].id, subs[0].id, req.ip]);
  return { downloadUrl, expiresInSeconds: 120, sizeBytes: rows[0].file_size_bytes, sha256: rows[0].sha256 };
});

app.get('/api/admin/stats', { preHandler: admin }, async () => {
  const { rows } = await pool.query(
    "SELECT (SELECT count(*) FROM users) users,(SELECT count(*) FROM subscriptions WHERE status='active' AND starts_at<=now() AND ends_at>now()) active_subscriptions,(SELECT count(*) FROM applications) applications,(SELECT count(*) FROM downloads) downloads,(SELECT count(*) FROM activation_codes WHERE status='available') available_codes,(SELECT count(*) FROM sources WHERE enabled=true) active_sources"
  );
  return rows[0];
});

app.get('/api/admin/plans', { preHandler: admin }, async () => {
  const { rows } = await pool.query('SELECT * FROM subscription_plans ORDER BY duration_days');
  return { items: rows };
});
app.post('/api/admin/plans', { preHandler: admin }, async (req: any, reply) => {
  const body = z.object({ name: z.string().trim().min(2).max(50), durationDays: z.number().int().positive().max(3650) }).parse(req.body);
  const { rows } = await pool.query('INSERT INTO subscription_plans(name,duration_days) VALUES($1,$2) RETURNING *', [body.name, body.durationDays]);
  await audit(req.user.id, 'plan.create', 'subscription_plan', rows[0].id);
  return reply.code(201).send(rows[0]);
});

app.post('/api/admin/codes/generate', { preHandler: admin, config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req: any, reply) => {
  const body = z.object({ planId: z.coerce.number().int().positive(), count: z.number().int().min(1).max(500), label: z.string().max(100).optional(), expiresAt: z.string().datetime().optional() }).parse(req.body);
  const client = await pool.connect();
  const codes: string[] = [];
  try {
    await client.query('BEGIN');
    const { rows: plans } = await client.query('SELECT id FROM subscription_plans WHERE id=$1 AND active=true FOR SHARE', [body.planId]);
    if (!plans[0]) { await client.query('ROLLBACK'); return reply.code(404).send({ error: 'PLAN_NOT_FOUND' }); }
    const { rows: batches } = await client.query('INSERT INTO activation_code_batches(plan_id,quantity,label,created_by) VALUES($1,$2,$3,$4) RETURNING id', [body.planId, body.count, body.label ?? null, req.user.id]);
    for (let i = 0; i < body.count; i++) {
      let code = generateActivationCode();
      let attempts = 0;
      while (attempts++ < 5) {
        try {
          await client.query('INSERT INTO activation_codes(code_hash,plan_id,batch_id,expires_at,created_by) VALUES($1,$2,$3,$4,$5)', [hashActivationCode(code), body.planId, batches[0].id, body.expiresAt ?? null, req.user.id]);
          break;
        } catch (error: any) {
          if (error.code !== '23505' || attempts >= 5) throw error;
          code = generateActivationCode();
        }
      }
      codes.push(code);
    }
    await client.query('COMMIT');
    await audit(req.user.id, 'activation_codes.generate', 'activation_code_batch', batches[0].id, 'success', { count: codes.length, planId: body.planId });
    return reply.code(201).send({ batchId: batches[0].id, count: codes.length, codes, warning: 'These codes are shown once. Copy or export them now; only hashes are stored.' });
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
});

app.get('/api/admin/codes', { preHandler: admin }, async (req: any) => {
  const q = z.object({ status: z.enum(['available','redeemed','expired','revoked']).optional(), limit: z.coerce.number().int().min(1).max(200).default(100) }).parse(req.query);
  const values: any[] = [];
  const where = [];
  if (q.status) { values.push(q.status); where.push(`c.status=$${values.length}`); }
  values.push(q.limit);
  const { rows } = await pool.query(
    `SELECT c.id,c.status,c.created_at,c.redeemed_at,c.expires_at,u.email redeemed_by,p.name plan_name,b.label batch_label FROM activation_codes c JOIN subscription_plans p ON p.id=c.plan_id LEFT JOIN users u ON u.id=c.redeemed_by LEFT JOIN activation_code_batches b ON b.id=c.batch_id ${where.length ? 'WHERE '+where.join(' AND ') : ''} ORDER BY c.created_at DESC LIMIT $${values.length}`, values
  );
  return { items: rows };
});
app.post('/api/admin/codes/:id/revoke', { preHandler: admin }, async (req: any, reply) => {
  const id = z.string().uuid().parse(req.params.id);
  const { rows } = await pool.query("UPDATE activation_codes SET status='revoked' WHERE id=$1 AND status='available' RETURNING id", [id]);
  if (!rows[0]) return reply.code(409).send({ error: 'CODE_NOT_AVAILABLE' });
  await audit(req.user.id, 'activation_code.revoke', 'activation_code', id);
  return { ok: true };
});

app.get('/api/admin/apps', { preHandler: admin }, async () => {
  const { rows } = await pool.query("SELECT a.*,c.name category,(SELECT json_build_object('id',v.id,'version_name',v.version_name,'version_code',v.version_code,'published',v.published,'file_size_bytes',v.file_size_bytes) FROM application_versions v WHERE v.application_id=a.id ORDER BY v.version_code DESC LIMIT 1) latest_version FROM applications a LEFT JOIN application_categories c ON c.id=a.category_id ORDER BY a.created_at DESC");
  return { items: rows };
});
app.get('/api/admin/versions', { preHandler: admin }, async () => {
  const { rows } = await pool.query('SELECT v.*,a.name application_name FROM application_versions v JOIN applications a ON a.id=v.application_id ORDER BY v.created_at DESC LIMIT 300');
  return { items: rows };
});
app.patch('/api/admin/versions/:id', { preHandler: admin }, async (req: any, reply) => {
  const id = z.string().uuid().parse(req.params.id);
  const body = z.object({ published: z.boolean() }).parse(req.body);
  const { rows } = await pool.query('UPDATE application_versions SET published=$2 WHERE id=$1 RETURNING id,application_id,published', [id, body.published]);
  if (!rows[0]) return reply.code(404).send({ error: 'VERSION_NOT_FOUND' });
  await audit(req.user.id, 'application.version.publish', 'application_version', id, 'success', { published: body.published });
  return rows[0];
});
app.post('/api/admin/apps', { preHandler: admin }, async (req: any, reply) => {
  const body = z.object({ name: z.string().trim().min(2).max(120), slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(140), developer: z.string().min(2).max(120), description: z.string().min(10).max(5000), iconUrl: z.string().url().optional(), categoryId: z.string().uuid().optional(), featured: z.boolean().default(false), published: z.boolean().default(false) }).parse(req.body);
  const { rows } = await pool.query('INSERT INTO applications(slug,name,developer,description,icon_url,category_id,featured,published) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *', [body.slug, body.name, body.developer, body.description, body.iconUrl ?? null, body.categoryId ?? null, body.featured, body.published]);
  await audit(req.user.id, 'application.create', 'application', rows[0].id);
  return reply.code(201).send(rows[0]);
});
app.patch('/api/admin/apps/:id', { preHandler: admin }, async (req: any, reply) => {
  const id = z.string().uuid().parse(req.params.id);
  const body = z.object({ name: z.string().min(2).max(120).optional(), developer: z.string().min(2).max(120).optional(), description: z.string().min(10).max(5000).optional(), iconUrl: z.string().url().nullable().optional(), featured: z.boolean().optional(), published: z.boolean().optional() }).parse(req.body);
  const fields: string[] = []; const values: any[] = [];
  for (const [key,column] of Object.entries({ name:'name', developer:'developer', description:'description', iconUrl:'icon_url', featured:'featured', published:'published' })) {
    if ((body as any)[key] !== undefined) { values.push((body as any)[key]); fields.push(`${column}=$${values.length}`); }
  }
  if (!fields.length) return reply.code(400).send({ error: 'NO_CHANGES' });
  values.push(id);
  const { rows } = await pool.query(`UPDATE applications SET ${fields.join(',')},updated_at=now() WHERE id=$${values.length} RETURNING *`, values);
  if (!rows[0]) return reply.code(404).send({ error: 'APP_NOT_FOUND' });
  await audit(req.user.id, 'application.update', 'application', id);
  return rows[0];
});
app.post('/api/admin/apps/:id/versions', { preHandler: admin }, async (req: any, reply) => {
  const body = z.object({ versionName: z.string().min(1).max(40), versionCode: z.number().int().positive(), fileKey: z.string().min(5).max(500), fileSizeBytes: z.number().int().positive().max(500*1024*1024), sha256: z.string().regex(/^[a-f0-9]{64}$/i), minAndroidSdk: z.number().int().min(21).max(40).optional(), published: z.boolean().default(false) }).parse(req.body);
  const { rows } = await pool.query('INSERT INTO application_versions(application_id,version_name,version_code,file_key,storage_path,file_size_bytes,sha256,min_android_sdk,published) VALUES($1,$2,$3,$4,$4,$5,$6,$7,$8) RETURNING *', [req.params.id, body.versionName, body.versionCode, body.fileKey, body.fileSizeBytes, body.sha256.toLowerCase(), body.minAndroidSdk ?? null, body.published]);
  await audit(req.user.id, 'application.version.create', 'application_version', rows[0].id);
  return reply.code(201).send(rows[0]);
});

app.post('/api/admin/uploads/sign', { preHandler: admin }, async (req: any, reply) => {
  const body = z.object({ fileName: z.string().min(1).max(180), contentType: z.literal('application/vnd.android.package-archive'), sizeBytes: z.number().int().positive().max(500*1024*1024) }).parse(req.body);
  const safeName = body.fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
  const key = `apps/${randomBytes(16).toString('hex')}/${safeName}`;
  let uploadUrl: string;
  try { uploadUrl = await signedUploadUrl(key); }
  catch (error) { app.log.error({ error }, 'signed upload URL failed'); return reply.code(503).send({ error: 'UPLOAD_STORAGE_UNAVAILABLE' }); }
  return { key, uploadUrl, expiresInSeconds: 300, requiredHeaders: { 'Content-Type': body.contentType }, maxSizeBytes: 500*1024*1024 };
});

app.get('/api/admin/sources', { preHandler: admin }, async () => {
  const { rows } = await pool.query('SELECT id,name,url,source_type,description,icon_url,enabled,last_synced_at,created_at FROM sources ORDER BY created_at DESC');
  return { items: rows };
});
app.post('/api/admin/sources', { preHandler: admin }, async (req: any, reply) => {
  const body = z.object({ name: z.string().min(2).max(100), url: z.string().url(), sourceType: z.enum(['json','fdroid-index','custom-api']), description: z.string().max(1000).optional(), iconUrl: z.string().url().optional(), enabled: z.boolean().default(false) }).parse(req.body);
  const safeUrl = validateSourceUrl(body.url);
  const { rows } = await pool.query('INSERT INTO sources(name,url,source_type,description,icon_url,enabled) VALUES($1,$2,$3,$4,$5,$6) RETURNING *', [body.name, safeUrl, body.sourceType, body.description ?? null, body.iconUrl ?? null, body.enabled]);
  await audit(req.user.id, 'source.create', 'source', rows[0].id);
  return reply.code(201).send(rows[0]);
});
app.patch('/api/admin/sources/:id', { preHandler: admin }, async (req: any, reply) => {
  const id = z.string().uuid().parse(req.params.id);
  const body = z.object({ name: z.string().min(2).max(100).optional(), url: z.string().url().optional(), description: z.string().max(1000).nullable().optional(), enabled: z.boolean().optional() }).parse(req.body);
  if (body.url) validateSourceUrl(body.url);
  const { rows } = await pool.query('UPDATE sources SET name=COALESCE($2,name),url=COALESCE($3,url),description=COALESCE($4,description),enabled=COALESCE($5,enabled) WHERE id=$1 RETURNING *', [id, body.name ?? null, body.url ?? null, body.description ?? null, body.enabled ?? null]);
  if (!rows[0]) return reply.code(404).send({ error: 'SOURCE_NOT_FOUND' });
  await audit(req.user.id, 'source.update', 'source', id);
  return rows[0];
});
app.delete('/api/admin/sources/:id', { preHandler: admin }, async (req: any, reply) => {
  const id = z.string().uuid().parse(req.params.id);
  const { rowCount } = await pool.query('DELETE FROM sources WHERE id=$1', [id]);
  if (!rowCount) return reply.code(404).send({ error: 'SOURCE_NOT_FOUND' });
  await audit(req.user.id, 'source.delete', 'source', id);
  return { ok: true };
});

app.get('/api/admin/users', { preHandler: admin }, async (req: any) => {
  const q = z.object({ search: z.string().max(100).optional(), limit: z.coerce.number().int().min(1).max(200).default(100) }).parse(req.query);
  const values: any[] = []; let where = '';
  if (q.search) { values.push(`%${q.search}%`); where = `WHERE email::text ILIKE $${values.length} OR display_name ILIKE $${values.length}`; }
  values.push(q.limit);
  const { rows } = await pool.query(`SELECT id,email,display_name,status,created_at FROM users ${where} ORDER BY created_at DESC LIMIT $${values.length}`, values);
  return { items: rows };
});
app.get('/api/admin/subscriptions', { preHandler: admin }, async () => {
  const { rows } = await pool.query('SELECT s.id,s.status,s.starts_at,s.ends_at,u.email,u.display_name,p.name plan_name FROM subscriptions s JOIN users u ON u.id=s.user_id JOIN subscription_plans p ON p.id=s.plan_id ORDER BY s.created_at DESC LIMIT 300');
  return { items: rows };
});
app.post('/api/admin/subscriptions/:id/extend', { preHandler: admin }, async (req: any, reply) => {
  const id = z.string().uuid().parse(req.params.id);
  const body = z.object({ days: z.number().int().min(1).max(3650) }).parse(req.body);
  const { rows } = await pool.query("UPDATE subscriptions SET ends_at=GREATEST(ends_at,now())+($2::int * interval '1 day'),status='active',updated_at=now() WHERE id=$1 RETURNING id,user_id,ends_at,status", [id, body.days]);
  if (!rows[0]) return reply.code(404).send({ error: 'SUBSCRIPTION_NOT_FOUND' });
  await audit(req.user.id, 'subscription.extend', 'subscription', id, 'success', { days: body.days });
  return rows[0];
});
app.post('/api/admin/subscriptions/:id/revoke', { preHandler: admin }, async (req: any, reply) => {
  const id = z.string().uuid().parse(req.params.id);
  const { rows } = await pool.query("UPDATE subscriptions SET status='revoked',updated_at=now() WHERE id=$1 AND status='active' RETURNING id,user_id", [id]);
  if (!rows[0]) return reply.code(404).send({ error: 'ACTIVE_SUBSCRIPTION_NOT_FOUND' });
  await audit(req.user.id, 'subscription.revoke', 'subscription', id);
  return { ok: true };
});
app.patch('/api/admin/users/:id/status', { preHandler: admin }, async (req: any, reply) => {
  const id = z.string().uuid().parse(req.params.id);
  const body = z.object({ status: z.enum(['active','suspended','banned']) }).parse(req.body);
  const { rows } = await pool.query('UPDATE users SET status=$2,updated_at=now() WHERE id=$1 RETURNING id,email,status', [id, body.status]);
  if (!rows[0]) return reply.code(404).send({ error: 'USER_NOT_FOUND' });
  await audit(req.user.id, 'user.status.update', 'user', id, 'success', { status: body.status });
  return rows[0];
});

app.get('/api/admin/audit', { preHandler: admin }, async () => {
  const { rows } = await pool.query('SELECT a.*,u.email actor_email FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_id ORDER BY a.created_at DESC LIMIT 300');
  return { items: rows };
});

app.setErrorHandler((error: any, _request, reply) => {
  if (error instanceof z.ZodError) return reply.code(400).send({ error: 'VALIDATION_ERROR', details: error.issues });
  if (error.code === '23505') return reply.code(409).send({ error: 'DUPLICATE_RESOURCE' });
  app.log.error(error);
  return reply.code(500).send({ error: 'INTERNAL_ERROR' });
});

await bootstrapAdmin();
app.listen({ port: env.PORT, host: '0.0.0.0' }).catch(error => { app.log.error(error); process.exit(1); });
