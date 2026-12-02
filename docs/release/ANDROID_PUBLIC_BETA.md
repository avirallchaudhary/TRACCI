# TRACCI Android Public Beta Release & Distribution Guide

## 1. Application Identity

- **App Name:** TRACCI
- **Package ID:** `com.tracci.app`
- **URL Scheme:** `tracci://`
- **Version:** `1.0.0` (`versionCode: 1` in `apps/mobile/app.json`)
- **Minimal Android Permissions:** `INTERNET` (no camera, location, contacts, or intrusive background permissions requested in V1).
- **EAS Build Profiles (`apps/mobile/eas.json`):**
  - `preview`: `distribution: "internal"`, `android.buildType: "apk"` — produces the direct-install Android Public Beta APK.
  - `production`: `distribution: "store"`, `android.buildType: "app-bundle"` (`.aab` for Google Play).

## 2. Environment Separation (`Staging` vs `Production`)

Do **NOT** commit `.env` files with live keys. Configure separate environment scopes (local `.env` or EAS Secrets / Environments):
- **Client Public Env (`apps/mobile/.env.example`):**
  - `EXPO_PUBLIC_SUPABASE_URL`
  - `EXPO_PUBLIC_SUPABASE_ANON_KEY` *(public anon key ONLY — never service_role)*
  - `EXPO_PUBLIC_API_URL`
  - `EXPO_PUBLIC_SUPPORT_EMAIL`, `EXPO_PUBLIC_APP_ENV`
- **Server Private Env (`apps/api/.env.example`):**
  - `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_JWT_SECRET`, `SUPABASE_JWKS_URL`
  - `SUPABASE_SERVICE_ROLE_KEY` *(server-only; used only for account deletion)*
  - `TRACCI_ENV`, `TRACCI_STORAGE_BACKEND=supabase`, `TRACCI_CORS_ORIGINS`, `TRACCI_RATE_LIMIT_REQUESTS`, `TRACCI_RATE_LIMIT_WINDOW_SECONDS`

## 3. Building the Android Release APK (Local vs. EAS)

### Option A: Local Signed Release APK Build (`TRACCI-v1.0.0.apk`)
TRACCI v1.0.0 was built and signed locally using Gradle `assembleRelease`:
1. Generate native Android project if needed:
   ```powershell
   cd apps\mobile
   npx expo prebuild --platform android
   ```
2. Keep the release `.jks` keystore and credentials strictly outside Git (never commit `.jks` or credential files) and export `TRACCI_UPLOAD_STORE_FILE`, `TRACCI_UPLOAD_STORE_PASSWORD`, `TRACCI_UPLOAD_KEY_ALIAS`, and `TRACCI_UPLOAD_KEY_PASSWORD` in your shell before building.
3. Run Gradle release build:
   ```powershell
   cd apps\mobile\android
   .\gradlew.bat assembleRelease --console=plain --no-configuration-cache
   ```
   See [docs/setup/ENVIRONMENT_AND_TROUBLESHOOTING.md](../setup/ENVIRONMENT_AND_TROUBLESHOOTING.md) for Windows `pnpm` `MAX_PATH` path-staging guidance.

### Option B: Cloud / CI Builds via EAS (Optional)

1. Authenticate with Expo:
   ```powershell
   npx eas-cli@latest login
   npx eas-cli@latest whoami
   ```
2. Link/configure project & keystore (first build):
   ```powershell
   cd apps\mobile
   npx eas-cli@latest build:configure
   ```
3. **Keystore Safety:** Let EAS manage the Android Upload/Signing Keystore, or back up any manually generated keystore offline outside Git. Losing the signing key prevents seamless upgrades for installed users.
4. Set EAS environment variables for `preview` if enabling cloud sync in a future release.
5. Run the APK build:
   ```powershell
   npx eas-cli@latest build --platform android --profile preview
   ```
   Download the signed `.apk` from the EAS build URL upon completion.

## 4. Direct APK Install & Upgrade Guide (Android Testers)

1. Download **`TRACCI-v1.0.0.apk`** on an Android 7.0+ (`minSdkVersion 24`, recommended Android 10+ 64-bit ARM) device.
2. When prompted, allow **Install unknown apps** for the browser or Files app used to open the `.apk`.
3. Install **TRACCI**.
4. **Upgrading Future Releases:** Sign subsequent builds with the **same release keystore** and increment `android.versionCode` in `apps/mobile/app.json`. Users can install newer `.apk` releases directly over existing installations while preserving on-device `local_guest` storage.

## 5. Crash & Error Monitoring Recommendation

V1 logs structured non-PII server errors and surfaces explicit client error banners without swallowing exceptions. Before wide public or cloud-backed distribution, integrate an opted-in crash reporter alongside uptime checks on `GET /health`.

## 6. Known V1 Limitations

- **Guest-First Local Scope:** TRACCI v1.0.0 has been locally built into a signed release APK (`TRACCI-v1.0.0.apk`). Cloud Sign Up/Login, cross-device sync, live Supabase deployment, and exhaustive multi-device matrix testing remain deferred outside V1, and on-device testing of the rebuilt APK requires installing it on Android hardware.
- **Post-V1 Features:** AI Coach, Push Notifications, Discipline/Hell Mode, Partner Invites, and Achievements show explicit Post-V1 roadmap notices.

## 7. Distribution Page Checklist

When publishing externally via GitHub Releases or a download page:
- Upload the verified **`TRACCI-v1.0.0.apk`** to your release assets (`3c93faf6e8e62c7e9382c7439ac71e1a6d52c4e8e14cba74bd01e396bae657a6`).
- Publish the SHA-256 checksum (`(Get-FileHash .\TRACCI-v1.0.0.apk -Algorithm SHA256).Hash.ToLower()`) alongside version `1.0.0 (versionCode 1)` and link to [docs/legal/PRIVACY_AND_TERMS.md](../legal/PRIVACY_AND_TERMS.md).
