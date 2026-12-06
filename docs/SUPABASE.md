# Android Store — Supabase

Dedicated Supabase project for Android Store only.

- Project name: AndroidStore
- Project ref: lyufznmtqhkmztlusggo
- Region: eu-central-1 (Frankfurt)
- API URL: https://lyufznmtqhkmztlusggo.supabase.co
- Private Storage bucket: android-store
- Allowed upload MIME type: application/vnd.android.package-archive
- Maximum object size: 500 MiB

## Database setup
The initial schema is deployed in the Supabase project. It contains user and role records, subscription plans, activation-code batches and hashes, subscriptions, app categories and metadata, app versions, sources, downloads, favorites, notifications, audit logs, and security logs.

All 17 public tables have Row Level Security enabled. Direct table access is revoked from the anon and authenticated API roles. The trusted backend must perform privileged operations server-side; never ship a service-role key or database password in the Android app or admin browser bundle.

## Storage
The `android-store` bucket is private. APK files must be uploaded and downloaded by the trusted backend using short-lived signed URLs. Do not make this bucket public.

## Runtime integration status
The existing Fastify API currently uses the `pg` driver and a `DATABASE_URL`. The Supabase project and schema are provisioned, but the deployed API still needs its private Supabase Postgres connection string/password configured in the server's secret environment before end-to-end app sign-in, code redemption, admin operations, and downloads can work. Do not commit credentials to GitHub.

## Isolation
Do not reuse or modify the user's other Supabase projects (including Sorad or Ai-kom). This project ref is dedicated to Android Store.
