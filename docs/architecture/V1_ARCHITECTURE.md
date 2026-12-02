# TRACCI V1 Public Beta Architecture

> **Product:** TRACCI — *FOCUS. EXECUTE. UNLOCK.*  
> **Scope:** V1 Public Beta (Android + Expo Web client, FastAPI Execution Backend, Supabase Auth & Postgres RLS)

## 1. Monorepo Layout

| Path | Role |
| :--- | :--- |
| `packages/shared-types` | Canonical TypeScript interfaces (`GoalGraph`, `GoalNode`, `EngineAction`, `ValidationIssue`) |
| `packages/design-tokens` | Obsidian dark theme color tokens, status visual tokens, and canvas dimensions |
| `packages/validation` | Structural, DAG cycle, hierarchy deadlock, approval, and bottom-up progress invariants |
| `packages/goal-engine` | Deterministic Goal Engine mutations (`createGoalGraph`, `addNode`, `addSubtree`, `updateNode`, `deleteNode`, `addPrerequisite`, `removePrerequisite`, transitions) |
| `packages/graph-layout` | Deterministic horizontal tree layout engine & camera hit-testing |
| `apps/mobile` | Expo SDK 58 / React Native + Expo Router app (Android & Web) |
| `apps/api` | Python FastAPI authoritative Execution Backend & REST API (`tracci_api`) |
| `supabase/` | SQL migrations (`0001_initial_v1.sql`) and RLS isolation verification suite (`rls_verification.sql`) |

## 2. End-to-End Request & Auth Flow

1. **Identity (Supabase Auth):**
   - `apps/mobile/src/auth/supabaseAuthClient.ts` talks directly to Supabase GoTrue (`/auth/v1/*`) using ONLY public anon credentials (`EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`).
   - Session tokens are stored in `expo-secure-store` on Android/iOS (`apps/mobile/src/auth/sessionStorage.ts`) and `localStorage` on Web.
   - Automatic token refresh happens inside `AuthContext.tsx` (`getValidAccessToken`) before expiration.

2. **Server Authority (`apps/api`):**
   - `apps/api/src/tracci_api/security.py` verifies Bearer JWTs via HS256 or Supabase JWKS.
   - `user_id` is **always** derived from the verified `sub` claim — never from client payloads.
   - Every mutation runs through `apps/api/src/tracci_api/engine/goal_engine.py`, enforcing the exact same invariants as `@tracci/goal-engine` and `@tracci/validation`, plus reviewer ownership checks (`restrictedApproval` / `reviewerUserId`).

3. **Persistence & Multi-Tenant Isolation:**
   - **Production (`SupabaseWorkspaceStore`):** Forwards the user's verified Bearer JWT to PostgREST so PostgreSQL Row-Level Security (`FORCE ROW LEVEL SECURITY` with `auth.uid()`) protects every table. Only account deletion (`delete_user_account_data`) uses the server-only `SUPABASE_SERVICE_ROLE_KEY`.
   - **Local Dev/Test (`SQLiteWorkspaceStore`):** Scopes every query strictly by `user_id`.

4. **Offline-First Sync & Optimistic Concurrency (`apps/mobile`):**
   - Local storage keys (`storageKeys.ts`) isolate caches, outbox queues, and goal revision maps per `userId`, completely separated from `local_guest`.
   - When offline or unreachable, edits remain locally executable via the deterministic Goal Engine and queue sequentially in `PendingMutation` FIFO order (`sync/outbox.ts`) with `Idempotency-Key` headers.
   - Revision mismatches return HTTP `409` (`CONFLICT_STALE_REVISION`), exposing explicit **`Keep Server`** vs **`Save Local Copy`** resolution in `SyncStatusBanner.tsx` rather than silent data loss.

## 3. Intentional Post-V1 Deferrals

To keep V1 truthful and bug-free without simulated features, the following modules display honest Post-V1 status notices rather than fake data:
- AI Coach & Decomposition (`(tabs)/ai.tsx`)
- Push Notifications (`/more/notifications`)
- Discipline / Hell Mode (`/more/discipline`)
- Shared Accountability Partner Invites (`/more/accountability`)
- Achievements & XP Formulas (`/more/achievements`)
