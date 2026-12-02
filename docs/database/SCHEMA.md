# TRACCI Database Schema & Row-Level Security (V1)

> **Source of Truth:** `supabase/migrations/0001_initial_v1.sql`  
> **RLS Verification Script:** `supabase/tests/rls_verification.sql`

## Tables Overview

All 7 application tables enable **`ENABLE ROW LEVEL SECURITY`** and **`FORCE ROW LEVEL SECURITY`**, and revoke privileges from `anon`.

1. **`public.profiles`**
   - Primary key `id` (`uuid`, FK to `auth.users(id) ON DELETE CASCADE`)
   - Stores `email`, `display_name`, `onboarding_completed`, `theme_preference`, timestamps.
   - Auto-provisioned on signup via `handle_new_user` trigger; `auth.uid() = id` policies.

2. **`public.user_workspaces`**
   - Primary key `user_id` (`uuid`, FK to `auth.users(id) ON DELETE CASCADE`)
   - Stores workspace ordering (`goal_order`), `sample_goal_ids`, `active_goal_id`, `workspace_revision`, `schema_version`, timestamps.
   - Policy restricts read/write strictly to `auth.uid() = user_id`.

3. **`public.goals`**
   - Composite identity `(user_id, id)` unique constraint + `id` column (`text`)
   - Stores normalized Goal Tree metadata: `root_node_id`, `title`, `revision`, `is_sample`, timestamps.
   - Policy enforces `auth.uid() = user_id`.

4. **`public.goal_nodes`**
   - Normalized row per node inside a goal (`user_id`, `goal_id`, `id`, `parent_id`, `kind`, `title`, `description`, `status`, `is_required`, `order_index`, `priority`, `deadline`, `requires_approval`, `restricted_approval`, `reviewer_user_id`, `prerequisites` JSONB, `rejection_reason`, `rejection_history` JSONB, timestamps).
   - Foreign-key cascade when parent `goals` row is deleted.
   - Policy enforces `auth.uid() = user_id`.

5. **`public.goal_audit_events`**
   - Append-style audit log for user goal actions, lifecycle transitions, approvals, rejections, and deletions (`id`, `user_id`, `goal_id`, `node_id`, `event_type`, `actor_user_id`, `details` JSONB, `created_at`).
   - Policy enforces `auth.uid() = user_id`.

6. **`public.idempotency_keys`**
   - Composite key `(user_id, idempotency_key)` storing request method/path/response hash so offline retry replay never duplicates mutations.
   - Policy enforces `auth.uid() = user_id`.

7. **`public.feedback_reports`**
   - Beta bug reports & user feedback (`id`, `user_id`, `category`, `subject`, `description`, `app_version`, `platform`, `created_at`).
   - Policy restricts `INSERT`/`SELECT` to `auth.uid() = user_id`.

## Applying & Verifying Against Live Supabase

1. Run `supabase/migrations/0001_initial_v1.sql` in the Supabase SQL Editor or via `supabase db push`.
2. Execute `supabase/tests/rls_verification.sql` inside a rollback-wrapped SQL transaction to verify User A cannot read/mutate User B's rows and `anon` has zero table access.
