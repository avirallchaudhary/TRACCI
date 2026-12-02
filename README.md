# TRACCI

**FOCUS. EXECUTE. UNLOCK.**

TRACCI is a goal execution and structured progression platform built with **Expo / React Native**, **TypeScript**, **React Native Skia**, **Python FastAPI**, and **Supabase**. It helps you organize multi-goal workspaces into hierarchical **Main Goals**, **Milestones**, and **Tasks**, enforce prerequisite unlocking and approval gates deterministically, and track verifiable progress bottom-up without manual overrides.

> **V1.0.0 Scope (Guest-First):** TRACCI v1.0.0 launches with **Guest Mode** as the primary, fully functional offline workspace stored locally on your device (`local_guest`). Cloud Login, Sign Up, email verification, password recovery, and cross-device sync exist in dormant repository modules (`apps/api`, `supabase/`, `apps/mobile/src/auth/`, `apps/mobile/src/sync/`) for future activation and are deferred from V1.
> **Release Readiness Status:** A signed local Android release APK (`TRACCI-v1.0.0.apk`, package `com.tracci.app`) has been built and verified (`apksigner` / `aapt2` / SHA-256 / bundle checks; prior build received basic physical-device install verification, and the rebuilt APK awaits on-device smoke-testing prior to publishing). Exhaustive cross-device compatibility testing and live cloud Supabase activation are not claimed in V1.

---

## Core V1 Features

- **Deterministic Goal Engine (`@tracci/goal-engine` & `@tracci/validation` & `tracci_api.engine`):**
  - Unlimited simultaneously active independent **Main Goals**, each maintaining an isolated hierarchy, status, and bottom-up progress calculation (`completed required children / total required children`).
  - Lifecycle workflow: `locked` → `available` → `in_progress` → `submitted` → `completed` (with optional `requires_approval`, explicit rejection reasons, and audit history).
  - Structural invariants: rejects `EMPTY_PARENT_GOAL`, `NO_REQUIRED_CHILDREN`, prerequisite cycles (cross-hierarchy and multi-hop), hierarchy deadlocks, cross-goal prerequisites, and silent data repair.
- **Interactive Horizontal Goal Tree Canvas (`@tracci/graph-layout` + Skia):**
  - Reingold-Tilford-inspired horizontal tree layout with zero overlapping branches and curved cubic Bezier hierarchy & prerequisite edges.
  - Pan, pinch zoom, mouse wheel zoom, zoom controls (`Zoom Out`, `Fit`, `Zoom In`), and desktop keyboard shortcuts (`/` Search, `f` Focus Mode, `+`/`-`/`0` camera, `Escape` clear).
  - **Focus Mode** (toolbar toggle or long-press on any node) isolates a node's ancestors, descendants, prerequisites, and dependents.
  - **Search & Status Filtering** filters nodes by text query and any of the 7 lifecycle statuses (`available`, `in_progress`, `submitted`, `rejected`, `completed`, `locked`, `approved`).
  - **Floating Minimap** shows status-colored tree topology and live viewport bounds for fast navigation.
  - **Safe Node & Main Goal Authoring:** Create Main Goals (empty starter tree or template), Milestones, and Tasks; add/remove same-goal prerequisites with readable cycle/deadlock messages; inspect deletion impacts before cascade/detach or Main Goal deletion.
- **Multi-Tab Mobile & Web Shell (`apps/mobile`):**
  - **Today:** Active, available, and rejected tasks prioritized in a clean execution queue.
  - **Goals:** Workspace dashboard, progress overview, sample workspace loader, and goal creation.
  - **AI Tab:** Honest **Post-V1 Roadmap** preview (no fabricated AI responses).
  - **Inbox / Review Queue:** Pending `submitted` approvals and actionable `rejected` items.
  - **More:** Schedule, Analytics (derived strictly from real graph state), Quick Guide (`/onboarding`), Settings, Help & Feedback (external tester checklist/issues in V1 Guest Mode; cloud API submission `POST /api/v1/feedback` in cloud builds), Privacy/Terms, and Post-V1 feature notices (Notifications, Discipline/Hell Mode, Accountability Partners, Achievements).
- **Full Light, Dark & System Themes (`@tracci/design-tokens`):**
  - Complete **Obsidian Dark** and crisp **Slate Light** palettes with **Mana Violet** and **Electric Cyan** accents and WCAG-friendly contrast across every screen, modal, badge, and canvas node.
  - Supports **Light**, **Dark**, and **System** preferences persisted locally per workspace scope (`local_guest` or user ID).
- **Local-First Guest Mode (V1 Primary) & Preserved Cloud Foundation (Next Release):**
  - **Guest-First V1 Persistence:** Launches cleanly without sign-up (`local_guest` isolated storage), persists Guest Mode and workspaces across app restarts/reloads, and clearly warns users that local data is lost if app data is cleared or the app is uninstalled.
  - **Preserved Cloud Auth & Sync Infrastructure:** Complete Supabase Auth (`apps/mobile/src/auth/`), offline mutation outbox with `409` conflict resolution (`apps/mobile/src/sync/`), FastAPI backend (`apps/api`), and Postgres RLS schema (`supabase/`) remain preserved and tested (`local_guest` data stays isolated from authenticated `user:<id>` namespaces) for activation in the next release.

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| Mobile & Web UI | Expo SDK `~58.1.0`, React `19.3.0`, React Native `0.88.1`, Expo Router `~58.0.33`, `@shopify/react-native-skia` `2.14.0`, `react-native-gesture-handler` `~3.3.0`, `react-native-reanimated` `4.7.1` |
| Shared Domain Packages | TypeScript (`~6.0.3`), `node:test`, zero runtime DB dependencies |
| Execution Backend | Python `>=3.11`, FastAPI `>=0.115.0`, Pydantic `>=2.9.0`, PyJWT (`[crypto]`), `httpx`, `uvicorn`, SQLite (local/test) & Supabase PostgREST (cloud) |
| Database & Auth | Supabase Auth (GoTrue JWT HS256 / JWKS) + PostgreSQL with strict `FORCE ROW LEVEL SECURITY` (`auth.uid()`) |
| Workspace Tooling | `pnpm@12.23.0`, Node.js `>=22`, ESLint `^9.39.5`, `pytest` `>=8.3.0` |

---

## Monorepo Architecture & Directory Layout

```text
Traccki/
├── apps/
│   ├── api/                        # FastAPI authoritative backend (`tracci_api`) & pytest suite
│   ├── mobile/                     # Expo Router app (Android & Web) + Node unit tests (`apps/mobile/test/`)
│   └── desktop/                    # Reserved workspace folder (empty in V1; no desktop runtime shipped)
├── packages/
│   ├── shared-types/               # Canonical TypeScript interfaces (`GoalGraph`, `GoalNode`, `EngineAction`)
│   ├── design-tokens/              # Light & Dark color tokens, status tokens, canvas layout metrics
│   ├── validation/                 # Structural, DAG cycle, deadlock, approval, and progress validation
│   ├── goal-engine/                # Deterministic immutable Goal Engine mutations
│   ├── graph-layout/               # Deterministic horizontal tree layout & hit-testing
│   └── api/                        # Reserved TypeScript folder (authoritative API lives in `apps/api`)
├── supabase/
│   ├── migrations/0001_initial_v1.sql   # Schema, triggers, constraints, and RLS policies
│   ├── tests/rls_verification.sql       # Cross-user & anon RLS isolation test script
│   └── functions/                       # Reserved for future Supabase Edge Functions (empty in V1)
├── docs/
│   ├── architecture/V1_ARCHITECTURE.md
│   ├── database/SCHEMA.md
│   ├── legal/PRIVACY_AND_TERMS.md
│   ├── setup/ENVIRONMENT_AND_TROUBLESHOOTING.md
│   ├── testing/V1_USER_TESTING_GUIDE.md
│   ├── testing/V1_TEST_CHECKLIST_AND_FEEDBACK.md
│   └── release/
│       ├── ANDROID_PUBLIC_BETA.md
│       └── V1_RELEASE_NOTES_DRAFT.md
├── CONTRIBUTING.md
├── CHANGELOG.md
└── SECURITY.md
```

---

## Quick Start

### 1. Prerequisites

- **Node.js** `>= 22` and **pnpm** `12.23.0` (`corepack enable`)
- **Python** `>= 3.11` (for `apps/api`)
- Optional for cloud & Android release builds: **Supabase** project + **Expo / EAS** account (`eas-cli >= 16.0.0`)

### 2. Install Dependencies

```bash
pnpm install
```

### 3. Configure Environment Variables

Copy the example templates (never commit `.env` files):

```bash
cp apps/mobile/.env.example apps/mobile/.env
cp apps/api/.env.example apps/api/.env
```

See [docs/setup/ENVIRONMENT_AND_TROUBLESHOOTING.md](docs/setup/ENVIRONMENT_AND_TROUBLESHOOTING.md) for every variable (`EXPO_PUBLIC_*`, `SUPABASE_*`, `TRACCI_*`) and security rules.

> **Offline Guest Mode:** Running `apps/mobile` without setting `EXPO_PUBLIC_SUPABASE_URL` or `EXPO_PUBLIC_API_URL` works out-of-the-box in local-only mode on device storage (`local_guest`).

### 4. Apply Supabase Database Migrations & Verify RLS

When connecting a Supabase project:

1. Execute [`supabase/migrations/0001_initial_v1.sql`](supabase/migrations/0001_initial_v1.sql) in the Supabase SQL Editor (or `supabase db push`).
2. Run [`supabase/tests/rls_verification.sql`](supabase/tests/rls_verification.sql) inside a rollback-wrapped SQL session to verify `anon` has zero table access and User A cannot access User B rows.
3. In **Supabase Authentication → URL Configuration**, add allowed redirect URLs for Android & Web auth callbacks:
   - `tracci://login`
   - `tracci://reset-password`
   - Your deployed Web origin URLs (for example `http://localhost:8081/*` during local testing)

See [docs/database/SCHEMA.md](docs/database/SCHEMA.md) for table details.

### 5. Run the FastAPI Backend (`apps/api`)

Create a virtual environment and start Uvicorn from `apps/api/`:

```bash
cd apps/api
python -m venv .venv
# Windows PowerShell: .\.venv\Scripts\Activate.ps1
# macOS/Linux:        source .venv/bin/activate
pip install -e ".[dev]"
uvicorn tracci_api.main:create_app --factory --host 0.0.0.0 --port 8000 --reload
```

For hosted TLS production deployments behind a reverse proxy (Render, Railway, Fly, Nginx), run without `--reload` and pass `--proxy-headers --forwarded-allow-ips="*"`. Health check: `GET http://localhost:8000/health`.

### 6. Run the Mobile / Web Client (`apps/mobile`)

From the repository root:

```bash
# Web preview
pnpm mobile:web

# Android emulator / connected device
pnpm mobile:android
```

---

## Running Verification Suites

```bash
# 1. Workspace TypeScript typecheck (all TS packages + apps/mobile)
pnpm -r typecheck

# 2. All TypeScript unit & integration tests (validation, goal-engine, graph-layout, mobile)
pnpm test

# 3. Mobile ESLint & Expo project health diagnostics
pnpm --filter @tracci/mobile lint
pnpm --filter @tracci/mobile exec npx expo-doctor

# 4. FastAPI authoritative backend & parity tests
apps/api/.venv/Scripts/python.exe -m pytest apps/api/tests -v   # Windows
# Or: pytest apps/api/tests -v                                  # with venv active
```

---

## Building the Android Release APK (Local vs. EAS)

**Local Signed Release Build (`TRACCI-v1.0.0.apk`):**
```bash
cd apps/mobile
npx expo prebuild --platform android
cd android
# Supply external keystore vars (TRACCI_UPLOAD_STORE_FILE, TRACCI_UPLOAD_STORE_PASSWORD,
# TRACCI_UPLOAD_KEY_ALIAS, TRACCI_UPLOAD_KEY_PASSWORD) from outside the repository, then run:
.\gradlew.bat assembleRelease --console=plain --no-configuration-cache
```

**Cloud / CI Builds via EAS (Optional):**
```bash
cd apps/mobile
npx eas-cli@latest login
npx eas-cli@latest build --platform android --profile preview
```

See [docs/release/ANDROID_PUBLIC_BETA.md](docs/release/ANDROID_PUBLIC_BETA.md), [docs/release/V1_RELEASE_NOTES_DRAFT.md](docs/release/V1_RELEASE_NOTES_DRAFT.md), and [docs/setup/ENVIRONMENT_AND_TROUBLESHOOTING.md](docs/setup/ENVIRONMENT_AND_TROUBLESHOOTING.md) for keystore backup rules, Windows `pnpm` CMake path staging, checksum verification, and tester installation steps.

---

## Known V1 Limitations

- **V1 Guest Storage & Deferred Cloud Accounts:** TRACCI V1 operates in local-only Guest Mode (`local_guest`); clearing app data or uninstalling removes local goals and settings. Cloud login, signup, email verification, password reset, in-app cloud feedback, and cross-device sync exist in dormant code and are deferred to future releases.
- **Verification & Cloud Environment Scope:** `TRACCI-v1.0.0.apk` has been rebuilt and signed locally with updated Legal & Light-default theme updates and verified via automated checks, `apksigner`, `aapt2`, and bundle inspection (install and smoke-test the rebuilt APK on Android hardware prior to release). Exhaustive multi-device matrix testing and live Supabase cloud verification remain deferred outside V1.
- **Post-V1 Roadmap Items:** AI Coach, Push Notifications, Discipline/Hell Mode, Accountability Partners, and Achievements render transparent Post-V1 status notices rather than active V1 functionality.
- **Privacy & Support Information:** See [docs/legal/PRIVACY_AND_TERMS.md](docs/legal/PRIVACY_AND_TERMS.md) and **More → Privacy & Terms** in the app for developer, support email (`avirallchaudhary.a@gmail.com`), and jurisdiction details.

---

## Support & Tester Resources

- **Tester Guide:** [docs/testing/V1_USER_TESTING_GUIDE.md](docs/testing/V1_USER_TESTING_GUIDE.md)
- **Test Checklist & Feedback Template:** [docs/testing/V1_TEST_CHECKLIST_AND_FEEDBACK.md](docs/testing/V1_TEST_CHECKLIST_AND_FEEDBACK.md)
- **Privacy & Terms:** [docs/legal/PRIVACY_AND_TERMS.md](docs/legal/PRIVACY_AND_TERMS.md)
- **Security Policy:** [SECURITY.md](SECURITY.md)
- **Bug & Feedback Channel (V1 Guest Mode):** Use [docs/testing/V1_TEST_CHECKLIST_AND_FEEDBACK.md](docs/testing/V1_TEST_CHECKLIST_AND_FEEDBACK.md), open an issue on GitHub, or email [avirallchaudhary.a@gmail.com](mailto:avirallchaudhary.a@gmail.com).
