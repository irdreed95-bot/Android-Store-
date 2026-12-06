# Android Store — Supabase deployment

The Android Store backend uses the existing Supabase project named **Ai-kom** as its database host. The old AI-council application tables and triggers were removed from the database; the GitHub repository named Ai-kom was not changed.

- Supabase project ref: `oiqoylfqlmgubgxugvxb`
- Region: `eu-central-1` (Frankfurt)
- Project URL: `https://oiqoylfqlmgubgxugvxb.supabase.co`
- Dedicated PostgreSQL schema: `android_store`
- Private Storage bucket: `android-store`
- Maximum APK object size: 500 MiB
- Allowed upload MIME type: `application/vnd.android.package-archive`

## Database isolation

All store tables live in `android_store`, not `public`. The API sets PostgreSQL `search_path=android_store,public` and uses the schema's own account, role, app catalogue, subscriptions, activation-code, download, source, audit, and security tables. All store tables have RLS enabled; direct access for `anon` and `authenticated` is revoked. Only the trusted API server should perform privileged operations.

The schema currently contains 17 tables, including the API-owned users table. Weekly, monthly, and annual plans are seeded as 7, 30, and 365 days. The API uses its own account records in `android_store.users`; it does not use or modify the Supabase Auth user directory.

## API environment

Configure these values in the API hosting provider's secret environment. Do not commit actual credentials:

- `DATABASE_URL`: Supabase PostgreSQL connection string with SSL enabled. Use the Supabase connection pooler if the host cannot reach direct database connections.
- `JWT_SECRET`: random secret of at least 32 characters.
- `SUPABASE_URL`: the project URL above.
- `SUPABASE_SERVICE_ROLE_KEY`: service-role secret used only by the API for private Storage signed URLs. Never include it in the admin bundle or Android app.
- `STORAGE_BUCKET=android-store`
- `ADMIN_EMAIL` and `ADMIN_PASSWORD`: optional first-admin bootstrap credentials. Set both privately; the API creates the admin account if they are provided.
- `CORS_ORIGIN`: exact HTTPS origin(s) of the admin dashboard, comma-separated.

The API also requires `NODE_ENV=production`, `PORT`, and a suitable `CORS_ORIGIN` in deployment.

## Private APK storage

The `android-store` bucket is private. The API creates short-lived signed upload and download URLs through Supabase Storage. The dashboard uploads APK bytes directly to the signed upload URL; the Android client receives a 120-second signed download URL only after the API verifies an active subscription. The service-role key remains on the server.

## Current integration boundary

The database and private bucket are provisioned, and the API source has been updated to use this schema and Storage API. The backend still needs deployment with the environment variables above before sign-in, admin login, code redemption, APK upload, and downloads can work end-to-end. Do not claim the store is live until the API has been deployed and tested.

## Isolation

Do not change other Supabase projects, Sorad, UnitedState, or the separate GitHub repository `Ai-kom`. The paused standalone `AndroidStore` Supabase project is not used by this integration.
