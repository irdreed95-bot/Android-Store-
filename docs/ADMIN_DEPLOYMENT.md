# Android Store Admin Console

The administrator console is a separate web application in `apps/admin`. It is deployed independently from the Android APK so catalog edits, APK uploads, publishing, subscription-code generation, and user management do not require rebuilding the Android client.

## Cloudflare Pages

- Project: `android-store-control`
- Build root: `/apps/admin`
- Build command: `npm install && npm run build`
- Output directory: `dist`
- API: `https://oiqoylfqlmgubgxugvxb.supabase.co/functions/v1/android-store-api`

The console uses the Android Store custom API and requires an account with the `admin` role. No service-role key or storage secret belongs in the browser.

## Release behavior

- Adding or editing catalog entries is a server/database operation; it does not rebuild the Android app.
- Uploading a new APK creates an application version in private Storage; it does not rebuild the Android app.
- Rebuild the Android APK only when native Android client code, assets, or build configuration changes.

Before production use, verify the Edge API health route, admin login, private APK upload, and subscription-gated download end to end.
