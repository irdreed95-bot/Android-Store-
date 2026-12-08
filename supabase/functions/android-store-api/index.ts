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
async function securityLog(userId: string | null, event: string, req: Request, metadata = {}) {
  const ip = req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for")?.split(",")[0] || null;
  await db`INSERT INTO android_store.security_logs(user_id,event,event_type,ip,metadata,details) VALUES(${userId},${event},${event},${ip},${db.json(metadata)},${db.json(metadata)})`.catch(() => {});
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

function sourceText(value: any): string {
  if (typeof value === "string") return value.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  if (value && typeof value === "object") {
    const preferred = value["en-US"] ?? value.en ?? Object.values(value)[0];
    return typeof preferred === "string" ? preferred.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim() : "";
  }
  return "";
}
function safeSourceUrl(value: string): URL {
  const u = new URL(value);
  const h = u.hostname.toLowerCase().replace(/^\\[|\\]$/g, "");
  const ipv4 = h.match(/^(\\d{1,3})\\.(\\d{1,3})\\.(\\d{1,3})\\.(\\d{1,3})$/);
  let privateV4 = false;
  if (ipv4) {
    const [a,b] = ipv4.slice(1).map(Number);
    privateV4 = a===0 || a===10 || a===127 || a>=224 ||
      (a===169 && b===254) || (a===172 && b>=16 && b<=31) ||
      (a===192 && b===168);
  }
  const privateV6 = h === "::" || h === "::1" ||
    /^f[cd][0-9a-f:]*$/i.test(h) || /^fe[89ab][0-9a-f:]*$/i.test(h) ||
    /^::ffff:(?:127|10|192\\.168)[:.]/i.test(h);
  if (u.protocol !== "https:" || u.username || u.password ||
      h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") ||
      privateV4 || privateV6) throw new Error("SOURCE_URL_BLOCKED");
  return u;
}
async function fetchSourceJson(source: any): Promise<{apps:any[], baseUrl:string}> {
  const original = safeSourceUrl(String(source.url || ""));
  const base = new URL(original.toString().endsWith("/") ? original.toString() : original.toString() + "/");

  const parseFdroidV1 = (data:any) => {
    const rawPackages = data?.packages;
    if (!rawPackages || typeof rawPackages !== "object") throw new Error("FDROID_V1_FORMAT_UNSUPPORTED");
    const metadataRows = Array.isArray(data?.apps) ? data.apps : [];
    const metadataByPackage = new Map<string,any>();
    for (const app of metadataRows) {
      const packageName = String(app.packageName || app.package_name || "").trim();
      if (packageName) metadataByPackage.set(packageName, app);
    }
    const versionRows: Array<{packageName:string; version:any}> = [];
    if (Array.isArray(rawPackages)) {
      for (const item of rawPackages) {
        const packageName = String(item?.packageName || item?.package_name || "").trim();
        if (packageName) versionRows.push({packageName,version:item});
      }
    } else {
      for (const [packageName, versions] of Object.entries(rawPackages)) {
        const rows = Array.isArray(versions) ? versions : [versions];
        for (const version of rows) if (version && typeof version === "object") {
          versionRows.push({packageName,version});
        }
      }
    }
    const newest = new Map<string,any>();
    for (const {packageName,version} of versionRows) {
      const previous = newest.get(packageName);
      if (!previous || Number(version.versionCode || 0) > Number(previous.versionCode || 0)) newest.set(packageName,version);
    }
    const apps = Array.from(newest.entries()).map(([packageName,version]:[string,any]) => {
      const metadata = metadataByPackage.get(packageName) || {};
      const localized = metadata.localized || {};
      const english = localized["en-US"] || localized.en || Object.values(localized)[0] || {};
      const iconRaw = metadata.iconName || metadata.icon || english.icon || "";
      const icon = typeof iconRaw === "string" ? iconRaw.trim() : "";
      const iconUrl = /^https:\/\//i.test(icon) ? icon :
        icon ? new URL("icons-640/" + icon.replace(/^\/+/, "").split("/").map(encodeURIComponent).join("/"), base).toString()
        : new URL("icons-640/" + encodeURIComponent(packageName) + ".png", base).toString();
      const name = sourceText(metadata.name || english.name || metadata.title) || packageName;
      const summary = sourceText(metadata.short_description || metadata.summary || english.summary);
      const description = sourceText(metadata.full_description || metadata.description || english.description);
      return {
        name, packageName,
        developer: sourceText(metadata.authorName || metadata.author_name || metadata.author || english.author) || "Unknown",
        description: description || summary || ("Open-source Android application: " + packageName),
        shortDescription: summary || name,
        iconUrl,
        versionName: version.versionName || null,
        versionCode: Number(version.versionCode || 0) || null,
        apkName: version.apkName || null,
        apkHash: String(version.hash || ""),
        apkSize: Number(version.size || 0) || null
      };
    });
    return {apps,baseUrl:base.toString()};
  };

  if (source.source_type === "fdroid-index") {
    // Prefer the compact v1 JSON index. Large v2 indexes can exceed the
    // memory/time budget of a single Edge Function invocation.
    let lastError: any = null;
    for (const indexName of ["index-v1.json","index-v2.json"]) {
      try {
        const candidate = new URL(indexName, base);
        const response = await fetch(candidate, {
          headers: { "Accept": "application/json", "Accept-Encoding": "gzip" },
          signal: AbortSignal.timeout(45000),
          redirect: "follow"
        });
        if (!response.ok) throw new Error("SOURCE_HTTP_" + response.status);
        safeSourceUrl(response.url || candidate.toString());
        const length = Number(response.headers.get("content-length") || 0);
        if (length > 256 * 1024 * 1024) throw new Error("SOURCE_TOO_LARGE_" + indexName);
        const raw = await response.text();
        if (raw.length > 256 * 1024 * 1024) throw new Error("SOURCE_TOO_LARGE_" + indexName);
        const data = JSON.parse(raw);
        if (indexName === "index-v1.json") return parseFdroidV1(data);
        const packages = data?.packages;
        if (!packages || typeof packages !== "object" || Array.isArray(packages)) throw new Error("FDROID_V2_FORMAT_UNSUPPORTED");
        const apps = Object.entries(packages).map(([packageName, entry]: [string, any]) => {
          const metadata = entry?.metadata || entry || {};
          const versions = entry?.versions && typeof entry.versions === "object" ? Object.values(entry.versions) as any[] : [];
          versions.sort((a:any,b:any)=>Number(b?.manifest?.versionCode||0)-Number(a?.manifest?.versionCode||0));
          const manifest = versions[0]?.manifest || {};
          const icon = metadata.icon;
          const iconName = typeof icon === "string" ? icon : (icon?.["en-US"] || icon?.en || Object.values(icon || {})[0]);
          const iconUrl = iconName && /^https:\/\//i.test(String(iconName))
            ? String(iconName)
            : iconName ? new URL(String(iconName).replace(/^\/+/, ""), base).toString()
            : new URL("icons-640/" + encodeURIComponent(packageName) + ".png", base).toString();
          return {
            name: sourceText(metadata.name) || packageName,
            packageName,
            developer: sourceText(metadata.author_name || metadata.authorName || metadata.author) || "Unknown",
            description: sourceText(metadata.description) || sourceText(metadata.summary) || ("Open-source Android application: " + packageName),
            shortDescription: sourceText(metadata.summary) || sourceText(metadata.name) || packageName,
            iconUrl,
            versionName: manifest.versionName || null,
            versionCode: Number(manifest.versionCode || 0) || null,
            apkName: manifest.apkName || null,
            apkHash: manifest.hash || null,
            apkSize: Number(manifest.size || 0) || null
          };
        });
        return {apps,baseUrl:base.toString()};
      } catch (error:any) {
        lastError = error;
        // A too-large v1 index should not trigger an even larger v2 fetch.
        if (String(error?.message || "").startsWith("SOURCE_TOO_LARGE")) break;
      }
    }
    throw lastError || new Error("FDROID_INDEX_UNAVAILABLE");
  }

  const response = await fetch(original, { headers: { "Accept": "application/json" }, signal: AbortSignal.timeout(45000), redirect: "follow" });
  if (!response.ok) throw new Error("SOURCE_HTTP_" + response.status);
  safeSourceUrl(response.url || original.toString());
  const length = Number(response.headers.get("content-length") || 0);
  if (length > 12 * 1024 * 1024) throw new Error("SOURCE_TOO_LARGE");
  const raw = await response.text();
  if (raw.length > 12 * 1024 * 1024) throw new Error("SOURCE_TOO_LARGE");
  let data: any;
  try { data = JSON.parse(raw); } catch { throw new Error("SOURCE_NOT_JSON"); }
  const list = Array.isArray(data) ? data :
    [data?.items, data?.apps, data?.packages, data?.results, data?.data].find(Array.isArray);
  if (!Array.isArray(list)) throw new Error("JSON_CATALOG_ARRAY_NOT_FOUND");
  const apps = list.map((item:any) => ({
    name: sourceText(item?.name || item?.title || item?.app_name),
    packageName: String(item?.packageName || item?.package_name || item?.package || item?.id || "").trim() || null,
    developer: sourceText(item?.developer || item?.author || item?.publisher) || "Unknown",
    description: sourceText(item?.description || item?.summary) || "Imported application",
    shortDescription: sourceText(item?.summary || item?.short_description || item?.description) || "Imported application",
    iconUrl: item?.iconUrl || item?.icon_url || item?.icon || item?.image || null
  })).filter((item:any) => item.name.length >= 2);
  return { apps, baseUrl: original.toString() };
}
function sourceSlug(name: string, packageName: string | null): string {
  const base = (packageName || name).toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"").slice(0,120);
  return base || ("imported-" + crypto.randomUUID().slice(0,8));
}

async function handle(req: Request) {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const url = new URL(req.url);
  const marker = "/android-store-api";
  const markerIndex = url.pathname.indexOf(marker);
  const routedPath = markerIndex >= 0 ? url.pathname.slice(markerIndex + marker.length) : url.pathname;
  const path = routedPath.replace(/\/$/, "") || "/";
  const method = req.method;
  if (method === "GET" && path === "/health") return json({ ok: true, service: "android-store-api", serverTime: new Date().toISOString() });

  // Emergency mode blocks storefront and customer operations, while keeping health and admin recovery available.
  if (path !== "/api/auth/login" && !path.startsWith("/api/admin/")) {
    const control = await db`SELECT emergency_mode,reason,changed_at FROM android_store.system_control WHERE id=true`;
    if (control[0]?.emergency_mode) return fail("EMERGENCY_LOCKDOWN", 503);
  }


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
    if (!u || u.status !== "active" || !(await bcrypt.compare(b.password, u.password_hash))) { await securityLog(u?.id ?? null, "login_failed", req, { email: b.email }); return fail("INVALID_CREDENTIALS", 401); }
    const emergency = await db`SELECT emergency_mode FROM android_store.system_control WHERE id=true`;
    if (emergency[0]?.emergency_mode && !u.is_admin) return fail("EMERGENCY_LOCKDOWN", 503);

    const role = u.is_admin ? "admin" : "user";
    return json({ user: { id: u.id, email: u.email, displayName: u.display_name, role }, token: await tokenFor(u.id, role) });
  }
  if (method === "GET" && path === "/api/apps") {
    const q = url.searchParams;
    const term = q.get("search");
    const category = q.get("category");
    const featured = q.get("featured");
    const rows = await db`SELECT a.id,a.slug,a.name,a.developer,a.description,a.icon_url,a.featured,c.name category,c.slug category_slug,(SELECT json_build_object('id',v.id,'versionName',v.version_name,'versionCode',v.version_code,'sizeBytes',v.file_size_bytes,'sha256',v.sha256,'minAndroidSdk',v.min_android_sdk) FROM android_store.application_versions v WHERE v.application_id=a.id AND v.published=true ORDER BY v.version_code DESC LIMIT 1) latest_version FROM android_store.applications a LEFT JOIN android_store.application_categories c ON c.id=a.category_id WHERE a.published=true AND (${term}::text IS NULL OR a.name ILIKE '%'||${term}||'%' OR a.description ILIKE '%'||${term}||'%') AND (${category}::text IS NULL OR c.slug=${category}) AND (${featured}::text IS NULL OR a.featured=(${featured}='true')) ORDER BY a.featured DESC,a.updated_at DESC LIMIT 1000`;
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
      const rows = await db`SELECT v.id,v.file_key,v.file_size_bytes,v.sha256,v.external_download_url,a.id application_id FROM android_store.application_versions v JOIN android_store.applications a ON a.id=v.application_id WHERE v.id=${downloadMatch[1]} AND v.published=true AND a.published=true`;
      if (!rows[0]) return fail("VERSION_NOT_FOUND", 404);
      let downloadUrl:string;
      if(rows[0].external_download_url) {
        const external=new URL(rows[0].external_download_url);
        if(external.protocol!=="https:") return fail("EXTERNAL_DOWNLOAD_BLOCKED",503);
        downloadUrl=external.toString();
      } else {
        const key=String(rows[0].file_key).split("/").map(encodeURIComponent).join("/");
        const signed=await storage(`/storage/v1/object/sign/android-store/${key}`,{method:"POST",body:JSON.stringify({expiresIn:120})});
        const signedPath=signed.signedURL||signed.signedUrl;
        if(!signedPath) return fail("DOWNLOAD_STORAGE_UNAVAILABLE",503);
        downloadUrl=/^https?:\/\//i.test(signedPath)?signedPath:new URL(signedPath.startsWith("/storage/v1/")?signedPath:"/storage/v1"+(signedPath.startsWith("/")?signedPath:"/"+signedPath),projectUrl).toString();
      }
      await db`INSERT INTO android_store.downloads(user_id,application_id,version_id,application_version_id,subscription_id,ip) VALUES(${user.id},${rows[0].application_id},${rows[0].id},${rows[0].id},${subs[0].id},${req.headers.get("x-forwarded-for")?.split(",")[0] || null})`;
      return json({downloadUrl,expiresInSeconds:rows[0].external_download_url?null:120,sizeBytes:rows[0].file_size_bytes,sha256:rows[0].sha256});
    }

    const adminUser = await auth(req, true);
    if (method === "GET" && path === "/api/admin/emergency") {
      const rows = await db`SELECT emergency_mode,reason,changed_at,changed_by FROM android_store.system_control WHERE id=true`;
      return json({ emergency: rows[0] || { emergency_mode: false }, checkedAt: new Date().toISOString() });
    }
    if (method === "POST" && path === "/api/admin/emergency") {
      const b = await bodyOf(req);
      if (typeof b.enabled !== "boolean") return fail("VALIDATION_ERROR");
      const reason = typeof b.reason === "string" ? b.reason.trim().slice(0,500) : "";
      const rows = await db`UPDATE android_store.system_control SET emergency_mode=${b.enabled},reason=${reason || (b.enabled ? "Emergency lockdown enabled by administrator" : null)},changed_by=${adminUser.id},changed_at=now() WHERE id=true RETURNING emergency_mode,reason,changed_at,changed_by`;
      if (!rows[0]) return fail("CONTROL_NOT_INITIALIZED", 503);
      await db`INSERT INTO android_store.system_events(level,source,message,metadata) VALUES(${b.enabled ? "critical" : "warning"},"emergency-control",${b.enabled ? "EMERGENCY LOCKDOWN ENABLED" : "EMERGENCY LOCKDOWN DISABLED"},${db.json({ actorId: adminUser.id, reason })})`;
      await audit(adminUser.id, b.enabled ? "emergency.enable" : "emergency.disable", "system", "emergency", { reason });
      await securityLog(adminUser.id, b.enabled ? "emergency_enabled" : "emergency_disabled", req, { reason });
      return json({ ok: true, emergency: rows[0] });
    }
    if (method === "GET" && path === "/api/admin/terminal") {
      const started = Date.now();
      await db`SELECT 1 AS ok`;
      const latencyMs = Date.now() - started;
      const [state,metrics,events,security,actions] = await Promise.all([
        db`SELECT emergency_mode,reason,changed_at FROM android_store.system_control WHERE id=true`,
        db`SELECT (SELECT count(*) FROM android_store.users) users,(SELECT count(*) FROM android_store.applications WHERE published=true) published_apps,(SELECT count(*) FROM android_store.downloads WHERE downloaded_at>now()-interval '24 hours') downloads_24h,(SELECT count(*) FROM android_store.security_logs WHERE created_at>now()-interval '24 hours' AND event_type='login_failed') failed_logins_24h,(SELECT count(*) FROM android_store.security_logs WHERE created_at>now()-interval '24 hours' AND severity IN ('warning','error','critical')) alerts_24h`,
        db`SELECT id,level,source,message,metadata,created_at FROM android_store.system_events ORDER BY created_at DESC LIMIT 60`,
        db`SELECT s.id,s.event_type,s.severity,s.created_at,s.ip::text ip,s.details,u.email FROM android_store.security_logs s LEFT JOIN android_store.users u ON u.id=s.user_id ORDER BY s.created_at DESC LIMIT 40`,
        db`SELECT a.id,a.action,a.entity_type,a.result,a.created_at,u.email actor_email FROM android_store.audit_logs a LEFT JOIN android_store.users u ON u.id=COALESCE(a.actor_id,a.actor_user_id) ORDER BY a.created_at DESC LIMIT 20`
      ]);
      const emergency = state[0] || { emergency_mode: false };
      const lines = [
        { level: "info", text: "ANDROID STORE SECURE CONSOLE — read-only command environment" },
        { level: "info", text: "API: ONLINE | DATABASE: CONNECTED | DB PING: " + latencyMs + "ms" },
        { level: emergency.emergency_mode ? "critical" : "success", text: "EMERGENCY MODE: " + (emergency.emergency_mode ? "ENABLED — CUSTOMER TRAFFIC BLOCKED" : "DISABLED — NORMAL OPERATIONS") },
        { level: "info", text: "USERS: " + metrics[0].users + " | PUBLISHED APPS: " + metrics[0].published_apps + " | DOWNLOADS/24H: " + metrics[0].downloads_24h },
        { level: Number(metrics[0].failed_logins_24h) > 0 ? "warning" : "success", text: "FAILED LOGINS/24H: " + metrics[0].failed_logins_24h + " | SECURITY ALERTS/24H: " + metrics[0].alerts_24h },
        { level: "info", text: "Last refresh: " + new Date().toISOString() }
      ];
      return json({ api: { ok: true, version: 7 }, database: { ok: true, latencyMs }, emergency, metrics: metrics[0], lines, events, securityEvents: security, recentAdminActions: actions, checkedAt: new Date().toISOString() });
    }

    if (method === "GET" && path === "/api/admin/monitor") {
      const started = Date.now();
      await db`SELECT 1 AS ok`;
      const database = { ok: true, latencyMs: Date.now() - started };
      const [counts, events, auditRows] = await Promise.all([
        db`SELECT (SELECT count(*) FROM android_store.users) users,(SELECT count(*) FROM android_store.applications WHERE published=true) published_apps,(SELECT count(*) FROM android_store.downloads WHERE downloaded_at > now()-interval '24 hours') downloads_24h,(SELECT count(*) FROM android_store.security_logs WHERE created_at > now()-interval '24 hours' AND event_type='login_failed') failed_logins_24h,(SELECT count(*) FROM android_store.security_logs WHERE created_at > now()-interval '24 hours' AND severity IN ('warning','error','critical')) alerts_24h`,
        db`SELECT s.id,s.event_type,s.severity,s.created_at,s.ip::text ip,s.details,u.email FROM android_store.security_logs s LEFT JOIN android_store.users u ON u.id=s.user_id ORDER BY s.created_at DESC LIMIT 50`,
        db`SELECT a.id,a.action,a.entity_type,a.result,a.created_at,u.email actor_email FROM android_store.audit_logs a LEFT JOIN android_store.users u ON u.id=COALESCE(a.actor_id,a.actor_user_id) ORDER BY a.created_at DESC LIMIT 20`
      ]);
      return json({ api: { ok: true, version: 5 }, database, metrics: counts[0], securityEvents: events, recentAdminActions: auditRows, checkedAt: new Date().toISOString() });
    }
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

    if (method === "GET" && path === "/api/admin/codes") {
      const status = url.searchParams.get("status");
      const limit = Math.min(200, Math.max(1, Number(url.searchParams.get("limit") || 100)));
      if (status && !["available","redeemed","expired","revoked"].includes(status)) return fail("VALIDATION_ERROR");
      const rows = await db`SELECT c.id,c.status,c.created_at,c.redeemed_at,c.expires_at,u.email redeemed_by,p.name plan_name,b.label batch_label FROM android_store.activation_codes c JOIN android_store.subscription_plans p ON p.id=c.plan_id LEFT JOIN android_store.users u ON u.id=c.redeemed_by LEFT JOIN android_store.activation_code_batches b ON b.id=c.batch_id WHERE (${status}::text IS NULL OR c.status=${status}) ORDER BY c.created_at DESC LIMIT ${limit}`;
      return json({ items: rows });
    }
    const codeRevoke = path.match(/^\/api\/admin\/codes\/([^/]+)\/revoke$/);
    if (method === "POST" && codeRevoke) {
      if (!uuid(codeRevoke[1])) return fail("VALIDATION_ERROR");
      const rows = await db`UPDATE android_store.activation_codes SET status='revoked' WHERE id=${codeRevoke[1]} AND status='available' RETURNING id`;
      if (!rows[0]) return fail("CODE_NOT_AVAILABLE", 409);
      await audit(adminUser.id, "activation_code.revoke", "activation_code", codeRevoke[1]);
      return json({ ok: true });
    }

    if (method === "GET" && path === "/api/admin/apps") {
      return json({ items: await db`SELECT a.*,c.name category,(SELECT json_build_object('id',v.id,'version_name',v.version_name,'version_code',v.version_code,'published',v.published,'file_size_bytes',v.file_size_bytes) FROM android_store.application_versions v WHERE v.application_id=a.id ORDER BY v.version_code DESC LIMIT 1) latest_version FROM android_store.applications a LEFT JOIN android_store.application_categories c ON c.id=a.category_id ORDER BY a.created_at DESC` });
    }
    if (method === "GET" && path === "/api/admin/versions") {
      return json({ items: await db`SELECT v.*,a.name application_name FROM android_store.application_versions v JOIN android_store.applications a ON a.id=v.application_id ORDER BY v.created_at DESC LIMIT 300` });
    }
    const versionMatch = path.match(/^\/api\/admin\/versions\/([^/]+)$/);
    if (method === "PATCH" && versionMatch) {
      if (!uuid(versionMatch[1])) return fail("VALIDATION_ERROR");
      const b = await bodyOf(req);
      if (typeof b.published !== "boolean") return fail("VALIDATION_ERROR");
      const rows = await db`UPDATE android_store.application_versions SET published=${b.published} WHERE id=${versionMatch[1]} RETURNING id,application_id,published`;
      if (!rows[0]) return fail("VERSION_NOT_FOUND", 404);
      await audit(adminUser.id, "application.version.publish", "application_version", versionMatch[1], { published: b.published });
      return json(rows[0]);
    }

    if (method === "POST" && path === "/api/admin/apps") {
      const b = await bodyOf(req);
      if (typeof b.name !== "string" || b.name.trim().length < 2 || b.name.length > 120 ||
          typeof b.slug !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(b.slug) || b.slug.length > 140 ||
          typeof b.developer !== "string" || b.developer.length < 2 || b.developer.length > 120 ||
          typeof b.description !== "string" || b.description.length < 10 || b.description.length > 5000 ||
          (b.iconUrl !== undefined && b.iconUrl !== null && !/^https:\/\//i.test(b.iconUrl)) ||
          (b.categoryId !== undefined && !uuid(b.categoryId)) ||
          (b.featured !== undefined && typeof b.featured !== "boolean") ||
          (b.published !== undefined && typeof b.published !== "boolean")) return fail("VALIDATION_ERROR");
      const rows = await db`INSERT INTO android_store.applications(slug,name,developer,description,icon_url,category_id,featured,published) VALUES(${b.slug},${b.name.trim()},${b.developer},${b.description},${b.iconUrl ?? null},${b.categoryId ?? null},${b.featured ?? false},${b.published ?? false}) RETURNING *`;
      await audit(adminUser.id, "application.create", "application", rows[0].id);
      return json(rows[0], 201);
    }
    const appAdminMatch = path.match(/^\/api\/admin\/apps\/([^/]+)$/);
    if (method === "PATCH" && appAdminMatch) {
      if (!uuid(appAdminMatch[1])) return fail("VALIDATION_ERROR");
      const b = await bodyOf(req);
      const allowed: Record<string,string> = { name:"name", developer:"developer", description:"description", iconUrl:"icon_url", featured:"featured", published:"published" };
      const fields: string[] = []; const values: unknown[] = [];
      for (const [key,column] of Object.entries(allowed)) {
        if (b[key] !== undefined) {
          if (["featured","published"].includes(key) && typeof b[key] !== "boolean") return fail("VALIDATION_ERROR");
          if (["name","developer"].includes(key) && (typeof b[key] !== "string" || b[key].length < 2 || b[key].length > 120)) return fail("VALIDATION_ERROR");
          if (key === "description" && (typeof b[key] !== "string" || b[key].length < 10 || b[key].length > 5000)) return fail("VALIDATION_ERROR");
          if (key === "iconUrl" && b[key] !== null && (typeof b[key] !== "string" || !/^https:\/\//i.test(b[key]))) return fail("VALIDATION_ERROR");
          values.push(b[key]); fields.push(column);
        }
      }
      if (!fields.length) return fail("NO_CHANGES");
      // v10 hotfix: bind UUID as a positional parameter, never as a SQL integer literal.
      // postgres.js does not expose db.join; use positional parameters and
      // identifiers selected exclusively from the allowlisted map above.
      const assignments = fields.map((column,i) => column + " = $" + (i+1)).join(", ");
      const rows = await db.unsafe(
        `UPDATE android_store.applications SET ${assignments}, updated_at=now() WHERE id=$${values.length+1} RETURNING *`,
        [...values, appAdminMatch[1]]
      );
      if (!rows[0]) return fail("APP_NOT_FOUND", 404);
      await audit(adminUser.id, "application.update", "application", appAdminMatch[1]);
      return json(rows[0]);
    }
    const appVersionsMatch = path.match(/^\/api\/admin\/apps\/([^/]+)\/versions$/);
    if (method === "POST" && appVersionsMatch) {
      if (!uuid(appVersionsMatch[1])) return fail("VALIDATION_ERROR");
      const b = await bodyOf(req);
      if (typeof b.versionName !== "string" || !b.versionName.length || b.versionName.length > 40 ||
          !Number.isInteger(b.versionCode) || b.versionCode < 1 ||
          typeof b.fileKey !== "string" || b.fileKey.length < 5 || b.fileKey.length > 500 ||
          !Number.isInteger(b.fileSizeBytes) || b.fileSizeBytes < 1 || b.fileSizeBytes > 500*1024*1024 ||
          typeof b.sha256 !== "string" || !/^[a-f0-9]{64}$/i.test(b.sha256) ||
          (b.minAndroidSdk !== undefined && (!Number.isInteger(b.minAndroidSdk) || b.minAndroidSdk < 21 || b.minAndroidSdk > 40)) ||
          (b.published !== undefined && typeof b.published !== "boolean")) return fail("VALIDATION_ERROR");
      const rows = await db`INSERT INTO android_store.application_versions(application_id,version_name,version_code,file_key,storage_path,file_size_bytes,sha256,min_android_sdk,published) VALUES(${appVersionsMatch[1]},${b.versionName},${b.versionCode},${b.fileKey},${b.fileKey},${b.fileSizeBytes},${b.sha256.toLowerCase()},${b.minAndroidSdk ?? null},${b.published ?? false}) RETURNING *`;
      await audit(adminUser.id, "application.version.create", "application_version", rows[0].id);
      return json(rows[0], 201);
    }

    if (method === "POST" && path === "/api/admin/icons/sign") {
      const b = await bodyOf(req);
      const allowed = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" } as Record<string,string>;
      if (typeof b.contentType !== "string" || !allowed[b.contentType] || !Number.isInteger(b.sizeBytes) || b.sizeBytes < 1 || b.sizeBytes > 5*1024*1024) return fail("ICON_VALIDATION_ERROR");
      try {
        await storage("/storage/v1/bucket", { method: "POST", body: JSON.stringify({ id: "android-store-icons", name: "android-store-icons", public: true, file_size_limit: 5242880, allowed_mime_types: Object.keys(allowed) }) }).catch(() => ({}));
        const key = "icons/" + crypto.randomUUID() + "." + allowed[b.contentType];
        const signed = await storage("/storage/v1/object/upload/sign/android-store-icons/" + key.split("/").map(encodeURIComponent).join("/"), { method: "POST", body: JSON.stringify({ upsert: false }) });
        const signedPath = signed.signedURL || signed.signedUrl || signed.url;
        if (!signedPath) throw new Error("SIGNED_UPLOAD_URL_MISSING");
        const uploadUrl = /^https?:\/\//i.test(signedPath) ? signedPath : new URL(signedPath.startsWith("/storage/v1/") ? signedPath : "/storage/v1" + (signedPath.startsWith("/") ? signedPath : "/" + signedPath), projectUrl).toString();
        const publicUrl = new URL("/storage/v1/object/public/android-store-icons/" + key.split("/").map(encodeURIComponent).join("/"), projectUrl).toString();
        return json({ key, uploadUrl, publicUrl, expiresInSeconds: 300, requiredHeaders: { "Content-Type": b.contentType } });
      } catch (e) { console.error("icon upload signing failed", e); return fail("ICON_STORAGE_UNAVAILABLE", 503); }
    }

    if (method === "POST" && path === "/api/admin/uploads/sign") {
      const b = await bodyOf(req);
      if (typeof b.fileName !== "string" || !b.fileName.length || b.fileName.length > 180 ||
          b.contentType !== "application/vnd.android.package-archive" ||
          !Number.isInteger(b.sizeBytes) || b.sizeBytes < 1 || b.sizeBytes > 500*1024*1024) return fail("VALIDATION_ERROR");
      const safeName = b.fileName.replace(/[^a-zA-Z0-9._-]/g, "_");
      const key = `apps/${crypto.randomUUID().replace(/-/g,"")}/${safeName}`;
      try {
        const signed = await storage(`/storage/v1/object/upload/sign/android-store/${key.split("/").map(encodeURIComponent).join("/")}`, { method: "POST", body: JSON.stringify({ upsert: false }) });
        const signedPath = signed.signedURL || signed.signedUrl || signed.url;
        if (!signedPath) throw new Error("SIGNED_UPLOAD_URL_MISSING");
        const uploadUrl = /^https?:\/\//i.test(signedPath) ? signedPath : new URL(signedPath.startsWith("/storage/v1/") ? signedPath : "/storage/v1" + (signedPath.startsWith("/") ? signedPath : "/" + signedPath), projectUrl).toString();
        return json({ key, uploadUrl, expiresInSeconds: 300, requiredHeaders: { "Content-Type": b.contentType }, maxSizeBytes: 500*1024*1024 });
      } catch (e) { console.error("signed upload URL failed", e); return fail("UPLOAD_STORAGE_UNAVAILABLE", 503); }
    }


    const sourceSyncMatch = path.match(/^\/api\/admin\/sources\/([^/]+)\/sync$/);
    if (method === "POST" && (path === "/api/admin/sources/sync" || sourceSyncMatch)) {
      const requestedId = sourceSyncMatch?.[1] || null;
      if (requestedId && !uuid(requestedId)) return fail("VALIDATION_ERROR");
      const sources = await db.unsafe(
        "SELECT id,name,url,source_type,enabled FROM android_store.sources WHERE enabled=true AND ($1::uuid IS NULL OR id=$1::uuid) ORDER BY created_at",
        [requestedId]
      );
      if (requestedId && sources.length === 0) return fail("SOURCE_NOT_FOUND_OR_DISABLED",404);
      const results: any[] = [];
      for (const source of sources) {
        const checkedAt = new Date().toISOString();
        try {
          const fetched = await fetchSourceJson(source);
          const rowsToInsert = fetched.apps.filter((app:any)=>app.name && app.name.length<=120).map((app:any)=>{
            const packageName=app.packageName && app.packageName.length<=255 ? app.packageName : null;
            const description=String(app.description || app.shortDescription || "Imported application").slice(0,5000);
            const iconValue=(value:any):string|null=>{
              if(typeof value==="string") return value;
              if(value && typeof value==="object") for(const key of ["en-US","en","en-GB",...Object.keys(value)]) { const found=iconValue(value[key]); if(found) return found; }
              return null;
            };
            const icon=iconValue(app.iconUrl);
            let iconUrl:string|null=null;
            if(icon && /^https:\/\//i.test(icon)) iconUrl=icon;
            else if(icon && source.source_type==="fdroid-index") iconUrl=new URL("icons-640/"+icon.replace(/^\/+/, "").split("/").map(encodeURIComponent).join("/"),fetched.baseUrl).toString();
            else if(packageName && source.source_type==="fdroid-index") iconUrl=new URL("icons-640/"+encodeURIComponent(packageName)+".png",fetched.baseUrl).toString();
            else if(icon) { try { iconUrl=new URL(icon.replace(/^\/+/, ""),fetched.baseUrl).toString(); } catch {} }
            let externalDownloadUrl:string|null=null;
            if(app.apkName && /^[a-f0-9]{64}$/i.test(String(app.apkHash||"")) && Number(app.apkSize)>0) {
              const candidate=new URL(String(app.apkName),fetched.baseUrl), base=new URL(fetched.baseUrl);
              if(candidate.protocol==="https:" && candidate.origin===base.origin) externalDownloadUrl=candidate.toString();
            }
            return {slug:sourceSlug(app.name,packageName),name:app.name.slice(0,120),package_name:packageName,developer:String(app.developer||"Unknown").slice(0,120),short_description:String(app.shortDescription||description).slice(0,500),description,icon_url:iconUrl,source_id:source.id,version_name:String(app.versionName||"1.0").slice(0,40),version_code:Number(app.versionCode||0),apk_hash:String(app.apkHash||"").toLowerCase(),apk_size:Number(app.apkSize||0),external_download_url:externalDownloadUrl};
          });
          let imported = 0;
          // Insert in bounded batches using ordinary parameterized VALUES. This
          // avoids jsonb_to_recordset failures and refreshes metadata for apps
          // already imported from an earlier sync.
          for (let offset = 0; offset < rowsToInsert.length; offset += 40) {
            const batch = rowsToInsert.slice(offset, offset + 40);
            const params: any[] = [];
            const tuples = batch.map((row:any) => {
              const start = params.length;
              params.push(row.slug,row.name,row.package_name,row.developer,row.short_description,row.description,row.icon_url,row.source_id);
              return `(${Array.from({length:8},(_,i)=>"$"+(start+i+1)).join(",")},'published',true,false)`;
            });
            const sql = "INSERT INTO android_store.applications (slug,name,package_name,developer,short_description,description,icon_url,source_id,status,published,featured) VALUES " +
              tuples.join(",") +
              " ON CONFLICT (package_name) DO UPDATE SET name=EXCLUDED.name,developer=EXCLUDED.developer,short_description=EXCLUDED.short_description,description=EXCLUDED.description,icon_url=COALESCE(EXCLUDED.icon_url,android_store.applications.icon_url),source_id=EXCLUDED.source_id,status='published',published=true";
            const result = await db.unsafe(sql, params);
            imported += result.count ?? result.length ?? 0;
          }
          for (const app of rowsToInsert) {
            if (!app.package_name || !app.external_download_url || !app.version_code || !/^[a-f0-9]{64}$/.test(app.apk_hash) || !app.apk_size) continue;
            const found = await db`SELECT id FROM android_store.applications WHERE package_name=${app.package_name} LIMIT 1`;
            if (!found[0]) continue;
            await db`INSERT INTO android_store.application_versions(application_id,version_name,version_code,storage_bucket,storage_path,file_key,sha256,file_size_bytes,release_notes,is_current,published,external_download_url)
              VALUES(${found[0].id},${app.version_name},${app.version_code},NULL,NULL,NULL,${app.apk_hash},${app.apk_size},'Imported from signed repository index',true,true,${app.external_download_url})
              ON CONFLICT (application_id,version_code) DO UPDATE SET version_name=EXCLUDED.version_name,sha256=EXCLUDED.sha256,file_size_bytes=EXCLUDED.file_size_bytes,external_download_url=EXCLUDED.external_download_url,published=true,is_current=true`;
          }
          const skipped=Math.max(0,fetched.apps.length-imported);
          const result = { ok:true, imported, skipped, total:fetched.apps.length, checkedAt };
          await db.unsafe(
            "UPDATE android_store.sources SET last_checked_at=$1,last_synced_at=$1,metadata=jsonb_set(CASE WHEN jsonb_typeof(metadata)='object' THEN metadata ELSE '{}'::jsonb END,'{last_sync_result}',$2::jsonb,true) WHERE id=$3",
            [checkedAt,JSON.stringify(result),source.id]
          );
          await audit(adminUser.id,"source.sync","source",source.id,{ imported, skipped, total:fetched.apps.length });
          results.push({ sourceId:source.id, sourceName:source.name, ...result });
        } catch (error:any) {
          const reason = String(error?.message || "SOURCE_SYNC_FAILED").slice(0,180);
          const result = { ok:false, imported:0, skipped:0, error:reason, checkedAt };
          await db.unsafe(
            "UPDATE android_store.sources SET last_checked_at=$1,metadata=jsonb_set(CASE WHEN jsonb_typeof(metadata)='object' THEN metadata ELSE '{}'::jsonb END,'{last_sync_result}',$2::jsonb,true) WHERE id=$3",
            [checkedAt,JSON.stringify(result),source.id]
          );
          results.push({ sourceId:source.id, sourceName:source.name, ...result });
        }
      }
      return json({ results, totals:{ sources:results.length, imported:results.reduce((n,r)=>n+r.imported,0), failed:results.filter(r=>!r.ok).length } });
    }

    if (method === "GET" && path === "/api/admin/sources") {
      return json({ items: await db`SELECT id,name,url,source_type,description,icon_url,enabled,last_synced_at,created_at FROM android_store.sources ORDER BY created_at DESC` });
    }
    if (method === "POST" && path === "/api/admin/sources") {
      const b = await bodyOf(req);
      if (typeof b.name !== "string" || b.name.length < 2 || b.name.length > 100 ||
          typeof b.url !== "string" || typeof b.sourceType !== "string" || !["json","fdroid-index","custom-api"].includes(b.sourceType) ||
          (b.description !== undefined && (typeof b.description !== "string" || b.description.length > 1000)) ||
          (b.iconUrl !== undefined && !/^https:\/\//i.test(b.iconUrl)) ||
          (b.enabled !== undefined && typeof b.enabled !== "boolean")) return fail("VALIDATION_ERROR");
      let parsed: URL;
      try { parsed = new URL(b.url); } catch { return fail("VALIDATION_ERROR"); }
      const host = parsed.hostname.toLowerCase();
      if (parsed.protocol !== "https:") return fail("SOURCE_HTTPS_REQUIRED");
      if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") ||
          /^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(host) ||
          /^172\.(1[6-9]|2\d|3[01])\./.test(host) || host === "::1" || host.startsWith("fc") || host.startsWith("fd")) return fail("SOURCE_PRIVATE_HOST_BLOCKED");
      const rows = await db`INSERT INTO android_store.sources(name,url,source_type,description,icon_url,enabled) VALUES(${b.name},${parsed.toString()},${b.sourceType},${b.description ?? null},${b.iconUrl ?? null},${b.enabled ?? false}) RETURNING *`;
      await audit(adminUser.id, "source.create", "source", rows[0].id);
      return json(rows[0], 201);
    }
    const sourceMatch = path.match(/^\/api\/admin\/sources\/([^/]+)$/);
    if (sourceMatch && uuid(sourceMatch[1]) && method === "PATCH") {
      const b = await bodyOf(req);
      if ((b.name !== undefined && (typeof b.name !== "string" || b.name.length < 2 || b.name.length > 100)) ||
          (b.url !== undefined && (typeof b.url !== "string" || !/^https:\/\//i.test(b.url))) ||
          (b.description !== undefined && b.description !== null && (typeof b.description !== "string" || b.description.length > 1000)) ||
          (b.enabled !== undefined && typeof b.enabled !== "boolean")) return fail("VALIDATION_ERROR");
      if (b.url) {
        const u = new URL(b.url); const h = u.hostname.toLowerCase();
        if (u.protocol !== "https:" || h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || /^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h) || h === "::1" || /^f[cd][0-9a-f:]*$/i.test(h) || /^fe[89ab][0-9a-f:]*$/i.test(h)) return fail("SOURCE_PRIVATE_HOST_BLOCKED");
      }
      const rows = await db`UPDATE android_store.sources SET name=COALESCE(${b.name ?? null},name),url=COALESCE(${b.url ?? null},url),description=COALESCE(${b.description ?? null},description),enabled=COALESCE(${b.enabled ?? null},enabled) WHERE id=${sourceMatch[1]} RETURNING *`;
      if (!rows[0]) return fail("SOURCE_NOT_FOUND", 404);
      await audit(adminUser.id, "source.update", "source", sourceMatch[1]);
      return json(rows[0]);
    }
    if (method === "DELETE" && sourceMatch && uuid(sourceMatch[1])) {
      const rows = await db`DELETE FROM android_store.sources WHERE id=${sourceMatch[1]} RETURNING id`;
      if (!rows[0]) return fail("SOURCE_NOT_FOUND", 404);
      await audit(adminUser.id, "source.delete", "source", sourceMatch[1]);
      return json({ ok: true });
    }

    if (method === "GET" && path === "/api/admin/users") {
      const search = url.searchParams.get("search");
      const limit = Math.min(200, Math.max(1, Number(url.searchParams.get("limit") || 100)));
      const rows = await db`SELECT id,email,display_name,status,created_at FROM android_store.users WHERE (${search}::text IS NULL OR email::text ILIKE '%' || ${search} || '%' OR display_name ILIKE '%' || ${search} || '%') ORDER BY created_at DESC LIMIT ${limit}`;
      return json({ items: rows });
    }
    if (method === "GET" && path === "/api/admin/subscriptions") {
      return json({ items: await db`SELECT s.id,s.status,s.starts_at,s.ends_at,u.email,u.display_name,p.name plan_name FROM android_store.subscriptions s JOIN android_store.users u ON u.id=s.user_id JOIN android_store.subscription_plans p ON p.id=s.plan_id ORDER BY s.created_at DESC LIMIT 300` });
    }
    const subMatch = path.match(/^\/api\/admin\/subscriptions\/([^/]+)\/(extend|revoke)$/);
    if (subMatch && uuid(subMatch[1]) && method === "POST") {
      if (subMatch[2] === "extend") {
        const b = await bodyOf(req);
        if (!Number.isInteger(b.days) || b.days < 1 || b.days > 3650) return fail("VALIDATION_ERROR");
        const rows = await db`UPDATE android_store.subscriptions SET ends_at=GREATEST(ends_at,now())+(${b.days}::int * interval '1 day'),status='active',updated_at=now() WHERE id=${subMatch[1]} RETURNING id,user_id,ends_at,status`;
        if (!rows[0]) return fail("SUBSCRIPTION_NOT_FOUND", 404);
        await audit(adminUser.id, "subscription.extend", "subscription", subMatch[1], { days: b.days });
        return json(rows[0]);
      }
      const rows = await db`UPDATE android_store.subscriptions SET status='revoked',updated_at=now() WHERE id=${subMatch[1]} AND status='active' RETURNING id,user_id`;
      if (!rows[0]) return fail("ACTIVE_SUBSCRIPTION_NOT_FOUND", 404);
      await audit(adminUser.id, "subscription.revoke", "subscription", subMatch[1]);
      return json({ ok: true });
    }
    const userCredentialsMatch = path.match(/^\/api\/admin\/users\/([^/]+)\/credentials$/);
    if (method === "PATCH" && userCredentialsMatch && uuid(userCredentialsMatch[1])) {
      const b = await bodyOf(req);
      const email = b.email === undefined ? undefined : String(b.email).trim().toLowerCase();
      const password = b.password;
      if (email !== undefined && !/^\S+@\S+\.\S+$/.test(email)) return fail("INVALID_EMAIL");
      if (password !== undefined && (typeof password !== "string" || password.length < 10 || password.length > 128)) return fail("PASSWORD_POLICY");
      if (email === undefined && password === undefined) return fail("NO_CHANGES");
      const rows = await db.begin(async tx => {
        const current = await tx`SELECT id,email FROM android_store.users WHERE id=${userCredentialsMatch[1]} FOR UPDATE`;
        if (!current[0]) return [];
        if (email !== undefined) {
          const duplicate = await tx`SELECT id FROM android_store.users WHERE email=${email} AND id<>${userCredentialsMatch[1]} LIMIT 1`;
          if (duplicate[0]) throw new Error("EMAIL_EXISTS");
        }
        const hash = password === undefined ? null : await bcrypt.hash(password, 12);
        return await tx`UPDATE android_store.users SET email=COALESCE(${email ?? null},email),password_hash=COALESCE(${hash},password_hash),updated_at=now() WHERE id=${userCredentialsMatch[1]} RETURNING id,email,status`;
      });
      if (!rows[0]) return fail("USER_NOT_FOUND", 404);
      await audit(adminUser.id, "user.credentials.update", "user", userCredentialsMatch[1], { emailChanged: email !== undefined, passwordReset: password !== undefined });
      await securityLog(adminUser.id, "admin_user_credentials_updated", req, { targetUserId: userCredentialsMatch[1], emailChanged: email !== undefined, passwordReset: password !== undefined });
      return json({ user: rows[0], emailChanged: email !== undefined, passwordReset: password !== undefined });
    }
    const userStatusMatch = path.match(/^\/api\/admin\/users\/([^/]+)\/status$/);
    if (method === "PATCH" && userStatusMatch && uuid(userStatusMatch[1])) {
      const b = await bodyOf(req);
      if (!["active","suspended","banned"].includes(b.status)) return fail("VALIDATION_ERROR");
      const rows = await db`UPDATE android_store.users SET status=${b.status},updated_at=now() WHERE id=${userStatusMatch[1]} RETURNING id,email,status`;
      if (!rows[0]) return fail("USER_NOT_FOUND", 404);
      await audit(adminUser.id, "user.status.update", "user", userStatusMatch[1], { status: b.status });
      return json(rows[0]);
    }
    if (method === "GET" && path === "/api/admin/audit") {
      return json({ items: await db`SELECT a.*,u.email actor_email FROM android_store.audit_logs a LEFT JOIN android_store.users u ON u.id=a.actor_id ORDER BY a.created_at DESC LIMIT 300` });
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
    if (message.includes("EMAIL_EXISTS")) return fail("EMAIL_EXISTS", 409);
    if (message.includes("EMAIL_EXISTS")) return fail("EMAIL_EXISTS", 409);
    if (error?.code === "23505") return fail("DUPLICATE_RESOURCE", 409);
    return fail("INTERNAL_ERROR", 500);
  }
});
