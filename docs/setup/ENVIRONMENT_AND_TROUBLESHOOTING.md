# Environment Configuration & Troubleshooting Guide

This reference documents runtime environments, local Android APK release builds, and common troubleshooting steps for TRACCI V1.

> **V1.0.0 Guest Mode Note:** TRACCI V1 launches in **Guest Mode** with zero `.env` setup or backend services required. Sections 1 and 2 below document the preserved cloud/API configuration reserved for next-release activation.

---

## 1. Mobile / Web Client Environment (`apps/mobile/.env`)

Template: [`apps/mobile/.env.example`](../../apps/mobile/.env.example)

> **Security Rule:** Every `EXPO_PUBLIC_*` variable is embedded into the compiled APK and Web bundle. Never place `SUPABASE_SERVICE_ROLE_KEY`, JWT secrets, or admin passwords in `apps/mobile/.env`.

| Variable | Required for | Notes / Example |
| :--- | :--- | :--- |
| `EXPO_PUBLIC_API_URL` | Cloud Sync, Auth-backed Workspace, Feedback | FastAPI base URL. Use `http://10.0.2.2:8000` on Android emulator pointing to host machine, `http://localhost:8000` for Web, or `https://your-api-domain.example` for Beta APK builds. |
| `EXPO_PUBLIC_SUPABASE_URL` | Supabase Auth | Project URL, e.g. `https://YOUR_PROJECT_REF.supabase.co`. Leaving placeholder values enables offline Local Guest mode. |
| `EXPO_PUBLIC_SUPABASE_ANON_KEY` | Supabase Auth | Public Supabase `anon` key only. |
| `EXPO_PUBLIC_SUPPORT_EMAIL` | Support display / contact notice | Placeholder `support@nuwayx.example` until production domain is set. |
| `EXPO_PUBLIC_APP_ENV` | Runtime environment label | `development`, `staging`, or `production`. |

---

## 2. FastAPI Backend Environment (`apps/api/.env`)

Template: [`apps/api/.env.example`](../../apps/api/.env.example)

| Variable | Required | Default | Description |
| :--- | :--- | :--- | :--- |
| `TRACCI_ENV` | No | `development` | Set to `production` when deploying live; enforces `supabase` backend and JWT config startup checks. |
| `TRACCI_STORAGE_BACKEND` | Conditional | Auto (`supabase` if URL+anon key set, else `sqlite`) | `sqlite` (local/test) or `supabase` (production PostgREST). |
| `TRACCI_SQLITE_PATH` | For `sqlite` | `tracci_local.db` | Local SQLite database file path. |
| `SUPABASE_URL` | For `supabase` / `production` | `None` | Supabase project base URL. |
| `SUPABASE_ANON_KEY` | For `supabase` / `production` | `None` | Supabase public anon key sent with user Bearer JWT to PostgREST. |
| `SUPABASE_JWT_SECRET` | HS256 tokens | `None` | Legacy HS256 JWT secret (leave blank if verifying strictly via JWKS). |
| `SUPABASE_JWKS_URL` | RS256/ES256 tokens | `${SUPABASE_URL}/auth/v1/.well-known/jwks.json` | Supabase public JWKS endpoint used by `JwtVerifier`. |
| `SUPABASE_SERVICE_ROLE_KEY` | Account deletion (`POST /api/v1/account/delete`) | `None` | **Server-only.** Used strictly to purge Supabase Auth user rows after cleaning workspace tables. |
| `TRACCI_CORS_ORIGINS` | Web clients | `http://localhost:8081,http://localhost:8091,http://localhost:19006` | Comma-separated allowed origins (restrict in production). |
| `TRACCI_RATE_LIMIT_REQUESTS` | No | `120` | Requests allowed per window. |
| `TRACCI_RATE_LIMIT_WINDOW_SECONDS` | No | `60` | Rate limiter window in seconds. |

---

## 3. Troubleshooting

### Web bundle shows blank/CORS error talking to FastAPI
- Verify `apps/api` is running (`GET http://localhost:8000/health` returns `200`).
- Confirm the Expo Web port (for example `http://localhost:8081` or `http://localhost:8091`) is listed inside `TRACCI_CORS_ORIGINS`.

### Android Emulator cannot reach local FastAPI (`http://localhost:8000`)
- Inside Android Emulator, `localhost` refers to the emulator itself. Set `EXPO_PUBLIC_API_URL=http://10.0.2.2:8000` in `apps/mobile/.env`.
- On a physical Android device over USB or Wi-Fi, use a reachable HTTPS tunnel or LAN IP, or deploy FastAPI over HTTPS (required for public beta APK testing).

### Sign-up or Login says "Supabase authentication is not configured"
- Check `apps/mobile/.env`: `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` must not still contain template placeholders (`YOUR_PROJECT_REF`, `YOUR_SUPABASE_ANON_KEY`). Rebuild/restart Expo after editing `.env` (`npx expo start -c`).

### Backend fails at startup in `TRACCI_ENV=production`
- Production enforces strict validation (`Settings.validate_runtime_constraints`): `TRACCI_STORAGE_BACKEND` must be `supabase`, and `SUPABASE_URL`, `SUPABASE_ANON_KEY`, plus either `SUPABASE_JWT_SECRET` or `SUPABASE_JWKS_URL` must be configured.

### Sync Banner shows Conflict (`409 CONFLICT_STALE_REVISION`)
- This is expected protection when two devices modified the same Goal revision concurrently.
- Choose **Keep Server** to discard unpushed local edits on that goal, or **Save Local Copy** to inspect/re-apply offline edits safely as a separate copy without losing data.

### Windows `pytest` / Expo CLI Socket or Telemetry Errors in Sandboxed Shells
- FastAPI `pytest` uses `asyncio` loopback sockets, and Expo CLI writes `.expo` metadata in the user profile directory. Run these commands in an unrestricted terminal session with network/loopback permissions enabled.

### Local Android Release APK Signing (`assembleRelease`)
- Never commit `.jks`, `.keystore`, or password files to Git.
- Store the upload keystore outside the repository (for example `%USERPROFILE%\.android\tracci-v1-release.jks`) and supply `TRACCI_UPLOAD_STORE_FILE`, `TRACCI_UPLOAD_STORE_PASSWORD`, `TRACCI_UPLOAD_KEY_ALIAS`, and `TRACCI_UPLOAD_KEY_PASSWORD` via environment variables at build time.
- Generated native build directory `apps/mobile/android` uses Expo SDK 58 defaults (`minSdk 24`, `targetSdk 36`, `compileSdk 37`, `ndk 27.1.12297006`).
- **Windows `pnpm` 260-char CMake/Ninja path limit:** Keep `reactNativeArchitectures=armeabi-v7a,arm64-v8a` in `gradle.properties`, route CMake `buildStagingDirectory` to a short path (`C:/tb/...`), and if `:app:buildCMakeRelWithDebInfo` hits `MAX_PATH` on deep `node_modules/.pnpm` codegen paths, map a short NTFS junction (`mklink /J C:\trn <repo>\node_modules\.pnpm`) before running `.\gradlew.bat assembleRelease --no-configuration-cache` and remove the junction afterwards (`rmdir C:\trn`).
