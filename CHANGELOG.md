# Changelog

All notable changes to TRACCI are documented in this file.

## [1.0.0] — V1 Guest-First Release Candidate (Staged)

### Added
- **Guest-First V1 Entry & Persistence (`apps/mobile`):**
  - Launches cleanly in offline **Guest Mode** with zero sign-up friction, persistent `local_guest` state across restarts/reloads, clear local-data retention warnings, and Quick Guide walkthrough (`Settings → Open Quick Guide`).
  - Preserves complete Supabase Auth, FastAPI, cloud-sync outbox, and isolated `user:<id>` namespaces intact in the repository for next-release cloud activation.
- **Goal Engine & Validation Core (`@tracci/shared-types`, `@tracci/validation`, `@tracci/goal-engine`):**
  - Hierarchical tree model (`main_goal` → nested `milestone` → `task`) supporting unlimited independent simultaneous Main Goals.
  - Strict dependency validation (DAG cycle detection, cross-goal prerequisite rejection, hierarchy deadlock prevention), optional/required child progress math, approval gates, and atomic safe deletion previews (blockers, detach, cascade).
- **Horizontal Skia Goal Tree Canvas (`@tracci/graph-layout`, `apps/mobile`):**
  - Deterministic horizontal tree layout with curved hierarchy and prerequisite dependency edges.
  - Pan, pinch zoom, wheel zoom, camera controls (`Zoom Out`, `Fit`, `Zoom In`), long-press branch focus, Focus Mode toggle, Search & 7-status Filtering bar, floating interactive Minimap, and Web keyboard shortcuts (`/` search, `f` focus, `+`/`-`/`0` camera, `Escape` clear).
  - Modal authoring dialogs (`MainGoalModal`, `NodeFormModal`, `DeleteNodeDialog`, `NodeDetailSheet`) with Android hardware back-press safety during active mutations.
- **Full 5-Tab V1 Application Shell & Navigation:**
  - Quick Guide (`/onboarding`) plus tabs: **Home** (`/`), **Goals**, **Schedule**, **AI** (honest deferred preview), and **More** (`Analytics`, `Reviews & History`, `Help & Feedback`, `Settings`, `Privacy & Terms`, and honest deferred feature notices).
- **Complete Light, Dark & System Theme System (`@tracci/design-tokens`, `src/theme/`):**
  - Distinct Obsidian Dark and Slate Light palettes with Mana Violet and Electric Cyan accents across every screen, card, badge, modal, and Skia canvas surface.
  - Persisted preference (`light` / `dark` / `system`) scoped cleanly per workspace (`local_guest` or user ID).
- **Preserved Cloud Foundation (`apps/api`, `supabase/`):**
  - FastAPI REST API (`/health`, `/api/v1/workspace`, `/api/v1/goals`, lifecycle/CRUD/prerequisite/delete mutations, `/api/v1/me`, `/api/v1/account/delete`, `/api/v1/feedback`) enforcing identical Goal Engine invariants and reviewer permissions server-side.
  - PostgreSQL migration (`0001_initial_v1.sql`) with `FORCE ROW LEVEL SECURITY` (`auth.uid()`) across all 7 tables, append-only `goal_audit_events` (`SELECT`/`INSERT` only + `ON DELETE CASCADE`), and complete 7-table `anon`/cross-user RLS verification script (`rls_verification.sql`).
- **Documentation & Testing Package:**
  - Architecture, database schema, environment/troubleshooting guide, privacy/terms template, Android beta build & release notes draft, contributor guidelines, security policy, and non-technical tester guide & checklist.
