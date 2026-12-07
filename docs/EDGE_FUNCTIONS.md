# Supabase Edge API

The Android Store API is deployed as a Supabase Edge Function in the existing `Ai-kom` project.

- Function: `android-store-api`
- Base URL: `https://oiqoylfqlmgubgxugvxb.supabase.co/functions/v1/android-store-api`
- Health check: `GET /health`
- Runtime: Deno Edge Runtime
- Database: the existing `android_store` schema through the project's server-side `SUPABASE_DB_URL`
- Storage: the existing private `android-store` bucket; signed download links are short-lived.
- Authentication: custom HS256 JWTs; the signing key is derived server-side from the Supabase secret key and is never sent to clients.
- Gateway JWT verification is disabled only because this function verifies its own application JWTs on protected routes. Public catalogue and health routes remain public.

## Implemented routes

Public and account routes:
- `GET /health`
- `POST /api/auth/register`
- `POST /api/auth/login`
- `GET /api/auth/me`
- `GET /api/subscriptions/me`
- `POST /api/subscriptions/redeem`
- `GET /api/apps`
- `GET /api/apps/:slug`
- `POST /api/downloads/:versionId` (requires a currently active subscription)

Admin routes (all require a valid application JWT and admin role):
- `GET /api/admin/stats`
- `GET|POST /api/admin/plans`
- `GET /api/admin/codes`
- `POST /api/admin/codes/generate`
- `POST /api/admin/codes/:id/revoke`
- `GET /api/admin/apps`
- `POST /api/admin/apps`
- `PATCH /api/admin/apps/:id`
- `GET /api/admin/versions`
- `PATCH /api/admin/versions/:id`
- `POST /api/admin/apps/:id/versions`
- `POST /api/admin/uploads/sign`
- `GET|POST /api/admin/sources`
- `PATCH|DELETE /api/admin/sources/:id`
- `GET /api/admin/users`
- `PATCH /api/admin/users/:id/status`
- `GET /api/admin/subscriptions`
- `POST /api/admin/subscriptions/:id/extend`
- `POST /api/admin/subscriptions/:id/revoke`
- `GET /api/admin/audit`

## Rollout and verification

All 32 routes declared by the former Fastify implementation have been ported to the Deno-compatible Edge Function. The admin console and Android client now default to the deployed Edge Function URL. This is not a claim of successful end-to-end use: the live health route, real admin login, APK upload, and subscription-gated download still require runtime checks with a valid admin account and a test APK.

No database schema was moved or recreated by this deployment. The Edge Function continues to use the existing `android_store` schema and private `android-store` bucket. The Fastify source remains in the branch as a reference during review.

The previous Fastify API source remains in `apps/api` as the reference implementation. No database schema was moved or recreated by this deployment.
