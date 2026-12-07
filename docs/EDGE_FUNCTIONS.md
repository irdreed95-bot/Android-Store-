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

- `POST /api/auth/register`
- `POST /api/auth/login`
- `GET /api/auth/me`
- `GET /api/subscriptions/me`
- `POST /api/subscriptions/redeem`
- `GET /api/apps`
- `GET /api/apps/:slug`
- `POST /api/downloads/:versionId` (requires a currently active subscription)
- `GET /api/admin/stats`
- `GET /api/admin/plans`
- `POST /api/admin/plans`
- `POST /api/admin/codes/generate`

## Important rollout note

This Edge Function is the first Deno-compatible API deployment. It does not yet implement every management endpoint from the former Fastify API (notably application editing, APK upload signing, source management, user management, subscription administration, and audit listing). Do not point the production Android app or admin dashboard at this function until those endpoints are ported and end-to-end checks pass.

The previous Fastify API source remains in `apps/api` as the reference implementation. No database schema was moved or recreated by this deployment.
