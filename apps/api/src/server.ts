import Fastify from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import jwt from '@fastify/jwt';
import { Pool } from 'pg';
import bcrypt from 'bcryptjs';
import { z } from 'zod';

const env = z.object({ PORT:z.coerce.number().default(4000), DATABASE_URL:z.string().default('postgresql://android_store:change-me@localhost:5432/android_store'), JWT_SECRET:z.string().min(16).default('development-only-change-me'), CORS_ORIGIN:z.string().default('http://localhost:5173') }).parse(process.env);
const pool = new Pool({ connectionString: env.DATABASE_URL });
const app = Fastify({ logger:true, trustProxy:true });
await app.register(helmet);
await app.register(cors, { origin: env.CORS_ORIGIN, credentials:true });
await app.register(rateLimit, { max:100, timeWindow:'1 minute' });
await app.register(jwt, { secret:env.JWT_SECRET, sign:{ expiresIn:'2h' } });

type AuthUser = { id:string; role:'user'|'admin' };
const auth = async (req:any, reply:any) => { try { await req.jwtVerify(); } catch { return reply.code(401).send({error:'UNAUTHORIZED'}); } };
const admin = async (req:any, reply:any) => { await auth(req,reply); if (reply.sent) return; if (req.user.role !== 'admin') return reply.code(403).send({error:'ADMIN_REQUIRED'}); };

app.get('/health', async () => ({ ok:true, service:'android-store-api', serverTime:new Date().toISOString() }));
app.post('/api/auth/register', async (req, reply) => { const body=z.object({email:z.string().email(),password:z.string().min(10),displayName:z.string().min(2).max(80)}).parse(req.body); const hash=await bcrypt.hash(body.password,12); try { const {rows}=await pool.query('INSERT INTO users(email,password_hash,display_name) VALUES($1,$2,$3) RETURNING id,email,display_name',[body.email,hash,body.displayName]); const user={id:rows[0].id,role:'user'}; return reply.code(201).send({user,token:app.jwt.sign(user)}); } catch(e:any) { if(e.code==='23505') return reply.code(409).send({error:'EMAIL_EXISTS'}); throw e; } });
app.post('/api/auth/login', async (req, reply) => { const body=z.object({email:z.string().email(),password:z.string()}).parse(req.body); const {rows}=await pool.query('SELECT u.id,u.email,u.password_hash,u.status,COALESCE(r.name,\'user\') role FROM users u LEFT JOIN user_roles ur ON ur.user_id=u.id LEFT JOIN roles r ON r.id=ur.role_id WHERE u.email=$1',[body.email]); const u=rows[0]; if(!u || u.status!=='active' || !(await bcrypt.compare(body.password,u.password_hash))) return reply.code(401).send({error:'INVALID_CREDENTIALS'}); const user={id:u.id,role:u.role==='admin'?'admin':'user'} as AuthUser; return {user,token:app.jwt.sign(user)}; });
app.get('/api/apps', async (req) => { const q=z.object({search:z.string().optional(),featured:z.coerce.boolean().optional(),category:z.string().optional()}).parse(req.query); const values:any[]=[]; const where=['a.published=true']; if(q.search){values.push(`%${q.search}%`);where.push(`(a.name ILIKE $${values.length} OR a.description ILIKE $${values.length})`)} if(q.featured!==undefined){values.push(q.featured);where.push(`a.featured=$${values.length}`)} const {rows}=await pool.query(`SELECT a.id,a.slug,a.name,a.developer,a.description,a.icon_url,a.featured,c.name category,(SELECT json_build_object('versionName',v.version_name,'versionCode',v.version_code,'sizeBytes',v.file_size_bytes) FROM application_versions v WHERE v.application_id=a.id AND v.published=true ORDER BY v.version_code DESC LIMIT 1) latest_version FROM applications a LEFT JOIN application_categories c ON c.id=a.category_id WHERE ${where.join(' AND ')} ORDER BY a.featured DESC,a.updated_at DESC`,values); return {items:rows}; });
app.get('/api/apps/:slug', async (req, reply) => { const {rows}=await pool.query('SELECT a.*,c.name category,(SELECT json_agg(v ORDER BY v.version_code DESC) FROM application_versions v WHERE v.application_id=a.id AND v.published=true) versions FROM applications a LEFT JOIN application_categories c ON c.id=a.category_id WHERE a.slug=$1 AND a.published=true',[ (req.params as any).slug ]); if(!rows[0]) return reply.code(404).send({error:'APP_NOT_FOUND'}); return rows[0]; });
app.post('/api/downloads/:versionId', {preHandler:auth}, async (req:any, reply) => { const {rows:s}=await pool.query("SELECT 1 FROM subscriptions WHERE user_id=$1 AND status='active' AND ends_at>now() LIMIT 1",[req.user.id]); if(!s[0]) return reply.code(402).send({error:'ACTIVE_SUBSCRIPTION_REQUIRED'}); const {rows:v}=await pool.query("SELECT id,file_key FROM application_versions WHERE id=$1 AND published=true",[req.params.versionId]); if(!v[0]) return reply.code(404).send({error:'VERSION_NOT_FOUND'}); await pool.query('INSERT INTO downloads(user_id,application_version_id,ip) VALUES($1,$2,$3)',[req.user.id,v[0].id,req.ip]); return {downloadUrl:`/api/downloads/signed/${v[0].id}`,expiresInSeconds:300}; });
app.post('/api/admin/plans', {preHandler:admin}, async (req:any, reply) => { const b=z.object({name:z.string().min(2),durationDays:z.number().int().positive()}).parse(req.body); const {rows}=await pool.query('INSERT INTO subscription_plans(name,duration_days) VALUES($1,$2) RETURNING *',[b.name,b.durationDays]); return reply.code(201).send(rows[0]); });
app.get('/api/admin/stats', {preHandler:admin}, async () => { const {rows}=await pool.query("SELECT (SELECT count(*) FROM users) users,(SELECT count(*) FROM subscriptions WHERE status='active' AND ends_at>now()) active_subscriptions,(SELECT count(*) FROM applications) applications,(SELECT count(*) FROM downloads) downloads,(SELECT count(*) FROM activation_codes WHERE status='available') available_codes"); return rows[0]; });
app.setErrorHandler((error,_,reply)=>{ if(error instanceof z.ZodError) return reply.code(400).send({error:'VALIDATION_ERROR',details:error.issues}); app.log.error(error); return reply.code(500).send({error:'INTERNAL_ERROR'}); });
app.listen({port:env.PORT,host:'0.0.0.0'}).catch(err=>{app.log.error(err);process.exit(1)});
