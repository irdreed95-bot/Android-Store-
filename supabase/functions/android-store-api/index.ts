import postgres from "npm:postgres@3.4.7";
import bcrypt from "npm:bcryptjs@2.4.3";
import { SignJWT, jwtVerify } from "npm:jose@5.9.6";

const projectUrl = Deno.env.get("SUPABASE_URL")!;
const dbUrl = Deno.env.get("SUPABASE_DB_URL")!;
const secretKeys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || secretKeys.default;
if (!projectUrl || !dbUrl || !serviceKey) throw new Error("Supabase server configuration missing");
const db = postgres(dbUrl, { max: 1, prepare: false, idle_timeout: 20 });
const jwtKey = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(serviceKey + ":android-store-api-v1")));
const encoder = new TextEncoder();
const corsHeaders = {
  "Access-Control-Allow-Origin": Deno.env.get("CORS_ORIGIN") || "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
};
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: corsHeaders });
const fail = (error: string, status = 400) => json({ error }, status);
const bodyOf = async (req: Request) => await req.json().catch(() => ({}));
const uuid = (value: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const tokenFor = async (id: string, role: string) => await new SignJWT({ role }).setProtectedHeader({ alg: "HS256" }).setSubject(id).setIssuedAt().setExpirationTime("2h").sign(jwtKey);
async function auth(req: Request, admin = false) {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) throw new Response(JSON.stringify({ error: "UNAUTHORIZED" }), { status: 401, headers: corsHeaders });
  let claims: any;
  try { ({ payload: claims } = await jwtVerify(token, jwtKey)); } catch { throw new Response(JSON.stringify({ error: "UNAUTHORIZED" }), { status: 401, headers: corsHeaders }); }
  const rows = await db`SELECT u.id,u.status,COALESCE(bool_or(r.name='admin'),false) is_admin FROM android_store.users u LEFT JOIN android_store.user_roles ur ON ur.user_id=u.id LEFT JOIN android_store.roles r ON r.id=ur.role_id WHERE u.id=${claims.sub} GROUP BY u.id`;
  if (!rows[0] || rows[0].status !== "active") throw new Response(JSON.stringify({ error: "ACCOUNT_DISABLED" }), { status: 401, headers: corsHeaders });
  if (admin && !rows[0].is_admin) throw new Response(JSON.stringify({ error: "ADMIN_REQUIRED" }), { status: 403, headers: corsHeaders });
  return { id: rows[0].id as string, role: rows[0].is_admin ? "admin" : "user" };
}
async function audit(actor: string | null, action: string, entity: string, id: string | null, metadata = {}) {
  await db`INSERT INTO android_store.audit_logs(actor_id,actor_user_id,action,entity_type,entity_id,result,metadata,details) VALUES(${actor},${actor},${action},${entity},${id},'success',${db.json(metadata)},${db.json(metadata)})`.catch(() => {});
}
function randomCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(20));
  const value = [...bytes].map(x => chars[x % chars.length]).join("");
  return "AST-" + value.match(/.{1,5}/g)!.join("-");
}
async function codeHash(code: string) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(code.trim().toUpperCase()));
  return [...new Uint8Array(digest)].map(x => x.toString(16).padStart(2, "0")).join("");
}
async function storage(path: string, init: RequestInit = {}) {
  const response = await fetch(new URL(path, projectUrl), { ...init, headers: { apikey: serviceKey, Authorization: "Bearer " + serviceKey, "Content-Type": "application/json", ...(init.headers || {}) } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((data as any).message || "STORAGE_ERROR");
  return data as any;
}
async function handle(req: Request) {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const url = new URL(req.url);
  const path = url.pathname.replace(/^\/functions\/v1\/android-store-api/, "").replace(/\/$/, "") || "/";
  const method = req.method;
  if (method === "GET" && path === "/health") return json({ ok: true, service: "android-store-api", serverTime: new Date().toISOString() });

  if (method === "POST" && path === "/api/auth/register") {
    const b = await bodyOf(req);
    if (typeof b.email !== "string" || !/^\S+@\S+\.\S+$/.test(b.email) || typeof b.password !== "string" || b.password.length < 10 || b.password.length > 128 || typeof b.displayName !== "string" || b.displayName.trim().length < 2) return fail("VALIDATION_ERROR");
    const hash = await bcrypt.hash(b.password, 12);
    try {
      const rows = await db`INSERT INTO android_store.users(email,password_hash,display_name) VALUES(${b.email.toLowerCase()},${hash},${b.displayName.trim()}) RETURNING id,email,display_name`;
      return json({ user: rows[0], token: await tokenFor(rows[0].id, "user") }, 201);
    } catch (e: any) { if (e.code === "23505") return fail("EMAIL_EXISTS", 409); throw e; }
  }
  if (method === "POST" && path === "/api/auth/login") {
    const b = await bodyOf(req);
    if (typeof b.email !== "string" || typeof b.password !== "string") return fail("VALIDATION_ERROR");
    const rows = await db`SELECT u.id,u.email,u.display_name,u.password_hash,u.status,COALESCE(bool_or(r.name='admin'),false) is_admin FROM android_store.users u LEFT JOIN android_store.user_roles ur ON ur.user_id=u.id LEFT JOIN android_store.roles r ON r.id=ur.role_id WHERE u.email=${b.email.toLowerCase()} GROUP BY u.id`;
    const u = rows[0];
    if (!u || u.status !== "active" || !(await bcrypt.compare(b.password, u.password_hash))) return fail("INVALID_CREDENTIALS", 401);
    const role = u.is_admin ? "admin" : "user";
    return json({ user: { id: u.id, email: u.email, displayName: u.display_name, role }, token: await tokenFor(u.id, role) });
  }
  if (method === "GET" && path === "/api/apps") {
    const q = url.searchParams;
    const term = q.get("search");
    const category = q.get("category");
    const featured = q.get("featured");
    const rows = await db`SELECT a.id,a.slug,a.name,a.developer,a.description,a.icon_url,a.featured,c.name category,c.slug category_slug,(SELECT json_build_object('id',v.id,'versionName',v.version_name,'versionCode',v.version_code,'sizeBytes',v.file_size_bytes,'sha256',v.sha256,'minAndroidSdk',v.min_android_sdk) FROM android_store.application_versions v WHERE v.application_id=a.id AND v.published=true ORDER BY v.version_code DESC LIMIT 1) latest_version FROM android_store.applications a LEFT JOIN android_store.application_categories c ON c.id=a.category_id WHERE a.published=true AND (${term}::text IS NULL OR a.name ILIKE '%'||${term}||'%' OR a.description ILIKE '%'||${term}||'%') AND (${category}::text IS NULL OR c.slug=${category}) AND (${featured}::text IS NULL OR a.featured=(${featured}='true')) ORDER BY a.featured DESC,a.updated_at DESC LIMIT 100`;
    return json({ items: rows });
  }
  const appMatch = path.match(/^\/api\/apps\/([^/]+)$/);
  if (method === "GET" && appMatch) {
    const rows = await db`SELECT a.id,a.slug,a.name,a.developer,a.description,a.icon_url,a.featured,c.name category,c.slug category_slug,(SELECT json_agg(json_build_object('id',v.id,'versionName',v.version_name,'versionCode',v.version_code,'sizeBytes',v.file_size_bytes,'minAndroidSdk',v.min_android_sdk) ORDER BY v.version_code DESC) FROM android_store.application_versions v WHERE v.application_id=a.id AND v.published=true) versions FROM android_store.applications a LEFT JOIN android_store.application_categories c ON c.id=a.category_id WHERE a.slug=${decodeURIComponent(appMatch[1])} AND a.published=true`;
    return rows[0] ? json(rows[0]) : fail("APP_NOT_FOUND", 404);
  }

  if (path.startsWith("/api/")) {
    const user = await auth(req);
    if (method === "GET" && path === "/api/auth/me") {
      const u = await db`SELECT id,email,display_name,status FROM android_store.users WHERE id=${user.id}`;
      const s = await db`SELECT CASE WHEN s.status='active' AND s.ends_at<=now() THEN 'expired' ELSE s.status END status,s.starts_at,s.ends_at,p.name plan_name FROM android_store.subscriptions s JOIN android_store.subscription_plans p ON p.id=s.plan_id WHERE s.user_id=${user.id} ORDER BY s.ends_at DESC LIMIT 1`;
      return json({ user: u[0], subscription: s[0] || null });
    }
    if (method === "GET" && path === "/api/subscriptions/me") {
      const rows = await db`SELECT s.id,s.status,s.starts_at,s.ends_at,p.name plan_name,p.duration_days FROM android_store.subscriptions s JOIN android_store.subscription_plans p ON p.id=s.plan_id WHERE s.user_id=${user.id} ORDER BY s.created_at DESC`;
      return json({ items: rows });
    }
    if (method === "POST" && path === "/api/subscriptions/redeem") {
      const b = await bodyOf(req); if (typeof b.code !== "string" || b.code.length < 8) return fail("VALIDATION_ERROR");
      const result = await db.begin(async tx => {
        const c = await tx`SELECT c.id,c.status,c.starts_at,c.expires_at,p.id plan_id,p.duration_days,p.active FROM android_store.activation_codes c JOIN android_store.subscription_plans p ON p.id=c.plan_id WHERE c.code_hash=${await codeHash(b.code)} FOR UPDATE OF c`;
        const code = c[0];
        if (!code || code.status !== "available" || !code.active || (code.starts_at && new Date(code.starts_at) > new Date()) || (code.expires_at && new Date(code.expires_at) <= new Date())) throw new Error("INVALID_OR_UNAVAILABLE_CODE");
        await tx`SELECT id FROM android_store.users WHERE id=${user.id} FOR UPDATE`;
        const active = await tx`SELECT id,ends_at FROM android_store.subscriptions WHERE user_id=${user.id} AND status='active' AND ends_at>now() ORDER BY ends_at DESC LIMIT 1 FOR UPDATE`;
        const start = active[0]?.ends_at ?? new Date();
        const inserted = await tx`INSERT INTO android_store.subscriptions(user_id,plan_id,activation_code_id,status,starts_at,ends_at) VALUES(${user.id},${code.plan_id},${code.id},'active',GREATEST(now(),${start}),GREATEST(now(),${start})+(${code.duration_days}::int * interval '1 day')) RETURNING id,starts_at,ends_at`;
        await tx`UPDATE android_store.activation_codes SET status='redeemed',redeemed_by=${user.id},redeemed_at=now() WHERE id=${code.id}`;
        return inserted[0];
      });
      await audit(user.id, "subscription.redeem", "subscription", result.id);
      return json({ ok: true, subscription: result });
    }
    const downloadMatch = path.match(/^\/api\/downloads\/([^/]+)$/);
    if (method === "POST" && downloadMatch) {
      const subs = await db`SELECT id FROM android_store.subscriptions WHERE user_id=${user.id} AND status='active' AND starts_at<=now() AND ends_at>now() ORDER BY ends_at DESC LIMIT 1`;
      if (!subs[0]) return fail("ACTIVE_SUBSCRIPTION_REQUIRED", 402);
      const rows = await db`SELECT v.id,v.file_key,v.file_size_bytes,v.sha256,a.id application_id FROM android_store.application_versions v JOIN android_store.applications a ON a.id=v.application_id WHERE v.id=${downloadMatch[1]} AND v.published=true AND a.published=true`;
      if (!rows[0]) return fail("VERSION_NOT_FOUND", 404);
      const key = String(rows[0].file_key).split("/").map(encodeURIComponent).join("/");
      const signed = await storage(`/storage/v1/object/sign/android-store/${key}`, { method: "POST", body: JSON.stringify({ expiresIn: 120 }) });
      const signedPath = signed.signedURL || signed.signedUrl;
      if (!signedPath) return fail("DOWNLOAD_STORAGE_UNAVAILABLE", 503);
      await db`INSERT INTO android_store.downloads(user_id,application_id,version_id,application_version_id,subscription_id,ip) VALUES(${user.id},${rows[0].application_id},${rows[0].id},${rows[0].id},${subs[0].id},${req.headers.get("x-forwarded-for")?.split(",")[0] || null})`;
      const downloadUrl = /^https?:\\/\\//i.test(signedPath) ? signedPath : new URL(signedPath.startsWith("/storage/v1/") ? signedPath : "/storage/v1" + (signedPath.startsWith("/") ? signedPath : "/" + signedPath), projectUrl).toString();\n      return json({ downloadUrl, expiresInSeconds: 120, sizeBytes: rows[0].file_size_bytes, sha256: rows[0].sha256 });
    }

    const adminUser = await auth(req, true);
    if (method === "GET" && path === "/api/admin/stats") {
      const rows = await db`SELECT (SELECT count(*) FROM android_store.users) users,(SELECT count(*) FROM android_store.subscriptions WHERE status='active' AND starts_at<=now() AND ends_at>now()) active_subscriptions,(SELECT count(*) FROM android_store.applications) applications,(SELECT count(*) FROM android_store.downloads) downloads,(SELECT count(*) FROM android_store.activation_codes WHERE status='available') available_codes,(SELECT count(*) FROM android_store.sources WHERE enabled=true) active_sources`;
      return json(rows[0]);
    }
    if (method === "GET" && path === "/api/admin/plans") return json({ items: await db`SELECT * FROM android_store.subscription_plans ORDER BY duration_days` });
    if (method === "POST" && path === "/api/admin/plans") {
      const b = await bodyOf(req); if (typeof b.name !== "string" || !Number.isInteger(b.durationDays) || b.durationDays < 1 || b.durationDays > 3650) return fail("VALIDATION_ERROR");
      const rows = await db`INSERT INTO android_store.subscription_plans(name,duration_days) VALUES(${b.name.trim()},${b.durationDays}) RETURNING *`;
      await audit(adminUser.id, "plan.create", "subscription_plan", rows[0].id); return json(rows[0], 201);
    }
    if (method === "POST" && path === "/api/admin/codes/generate") {
      const b = await bodyOf(req); if (!Number.isInteger(b.planId) || !Number.isInteger(b.count) || b.count < 1 || b.count > 500) return fail("VALIDATION_ERROR");
      const created = await db.begin(async tx => {
        const p = await tx`SELECT id FROM android_store.subscription_plans WHERE id=${b.planId} AND active=true FOR SHARE`;
        if (!p[0]) throw new Error("PLAN_NOT_FOUND");
        const batch = await tx`INSERT INTO android_store.activation_code_batches(plan_id,quantity,label,created_by) VALUES(${b.planId},${b.count},${b.label || null},${adminUser.id}) RETURNING id`;
        const codes = [];
        for (let i=0;i<b.count;i++) {
          const code = randomCode();
          await tx`INSERT INTO android_store.activation_codes(code_hash,plan_id,batch_id,expires_at,created_by) VALUES(${await codeHash(code)},${b.planId},${batch[0].id},${b.expiresAt ? new Date(b.expiresAt) : null},${adminUser.id})`;
          codes.push(code);
        }
        return { batchId: batch[0].id, codes };
      });
      await audit(adminUser.id, "activation_codes.generate", "activation_code_batch", created.batchId, { count: created.codes.length, planId: b.planId });
      return json({ ...created, count: created.codes.length, warning: "These codes are shown once. Copy or export them now; only hashes are stored." }, 201);
    }
  }
  return fail("NOT_FOUND", 404);
}

Deno.serve(async (req: Request) => {
  try { return await handle(req); }
  catch (error: any) {
    if (error instanceof Response) return new Response(error.body, { status: error.status, headers: corsHeaders });
    console.error("android-store-api error", error);
    const message = String(error?.message || "");
    if (message.includes("INVALID_OR_UNAVAILABLE_CODE")) return fail("INVALID_OR_UNAVAILABLE_CODE");
    if (message.includes("PLAN_NOT_FOUND")) return fail("PLAN_NOT_FOUND", 404);
    if (error?.code === "23505") return fail("DUPLICATE_RESOURCE", 409);
    return fail("INTERNAL_ERROR", 500);
  }
});
