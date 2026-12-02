-- TRACCI V1 Public Beta — Initial PostgreSQL & Supabase RLS Schema
-- Enforces strict user ownership, multi-user isolation, and atomic goal/node persistence.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. User profiles (auto-provisioned from auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text,
  display_name text,
  onboarding_completed boolean NOT NULL DEFAULT false,
  theme_preference text NOT NULL DEFAULT 'system'
    CHECK (theme_preference IN ('dark', 'light', 'system')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 2. Per-user workspace envelope metadata
CREATE TABLE IF NOT EXISTS public.user_workspaces (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  schema_version integer NOT NULL DEFAULT 1,
  active_goal_id text,
  goal_order text[] NOT NULL DEFAULT '{}',
  sample_goal_ids text[] NOT NULL DEFAULT '{}',
  revision bigint NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 3. Authoritative independent Main Goal trees (one row per goal_id per user)
CREATE TABLE IF NOT EXISTS public.goals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  goal_id text NOT NULL,
  title text NOT NULL CHECK (char_length(btrim(title)) > 0),
  description text,
  status text NOT NULL
    CHECK (status IN ('locked', 'available', 'in_progress', 'submitted', 'approved', 'rejected', 'completed')),
  priority text
    CHECK (priority IS NULL OR priority IN ('low', 'medium', 'high', 'critical')),
  deadline date,
  progress_ratio double precision NOT NULL DEFAULT 0
    CHECK (progress_ratio >= 0 AND progress_ratio <= 1),
  is_sample boolean NOT NULL DEFAULT false,
  graph jsonb NOT NULL,
  revision bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, goal_id)
);

-- 4. Normalized Goal Nodes projection (kept atomically synced with goals.graph for schedule/audit/queries)
CREATE TABLE IF NOT EXISTS public.goal_nodes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  goal_row_id uuid NOT NULL REFERENCES public.goals(id) ON DELETE CASCADE,
  goal_id text NOT NULL,
  node_id text NOT NULL,
  parent_id text,
  kind text NOT NULL CHECK (kind IN ('main_goal', 'milestone', 'task')),
  title text NOT NULL CHECK (char_length(btrim(title)) > 0),
  description text,
  status text NOT NULL
    CHECK (status IN ('locked', 'available', 'in_progress', 'submitted', 'approved', 'rejected', 'completed')),
  priority text
    CHECK (priority IS NULL OR priority IN ('low', 'medium', 'high', 'critical')),
  deadline date,
  order_index integer NOT NULL DEFAULT 0,
  is_required boolean NOT NULL DEFAULT true,
  requires_approval boolean NOT NULL DEFAULT false,
  restricted_approval boolean NOT NULL DEFAULT false,
  reviewer_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  submitted_by_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  progress double precision NOT NULL DEFAULT 0
    CHECK (progress >= 0 AND progress <= 1),
  prerequisite_ids text[] NOT NULL DEFAULT '{}',
  rejection_reason text,
  rejection_history text[] NOT NULL DEFAULT '{}',
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, goal_id, node_id)
);

-- 5. Append-only Goal Engine audit trail
CREATE TABLE IF NOT EXISTS public.goal_audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  actor_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  goal_id text NOT NULL,
  node_id text,
  event_type text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 6. Mutation idempotency cache (prevents duplicate mutations on retry/double-tap)
CREATE TABLE IF NOT EXISTS public.idempotency_keys (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  idempotency_key text NOT NULL,
  endpoint text NOT NULL,
  request_hash text NOT NULL,
  status_code integer NOT NULL,
  response_body jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '24 hours'),
  PRIMARY KEY (user_id, idempotency_key, endpoint)
);

-- 7. User bug reports & beta feedback
CREATE TABLE IF NOT EXISTS public.feedback_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  category text NOT NULL CHECK (category IN ('bug', 'feature', 'feedback', 'security')),
  subject text NOT NULL CHECK (char_length(btrim(subject)) > 0),
  description text NOT NULL CHECK (char_length(btrim(description)) > 0),
  app_version text,
  platform text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Performance indexes scoped by user_id
CREATE INDEX IF NOT EXISTS idx_goals_user_updated
  ON public.goals (user_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_goal_nodes_user_deadline
  ON public.goal_nodes (user_id, deadline)
  WHERE deadline IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_goal_nodes_user_goal
  ON public.goal_nodes (user_id, goal_id);

CREATE INDEX IF NOT EXISTS idx_goal_audit_user_created
  ON public.goal_audit_events (user_id, created_at DESC);

-- Updated-at trigger helper
CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_user_workspaces_updated_at ON public.user_workspaces;
CREATE TRIGGER trg_user_workspaces_updated_at
  BEFORE UPDATE ON public.user_workspaces
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_goals_updated_at ON public.goals;
CREATE TRIGGER trg_goals_updated_at
  BEFORE UPDATE ON public.goals
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_goal_nodes_updated_at ON public.goal_nodes;
CREATE TRIGGER trg_goal_nodes_updated_at
  BEFORE UPDATE ON public.goal_nodes
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- Auto-bootstrap profile & empty workspace row when Supabase Auth creates a user
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, display_name)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data ->> 'display_name', split_part(COALESCE(NEW.email, ''), '@', 1))
  )
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.user_workspaces (user_id)
  VALUES (NEW.id)
  ON CONFLICT (user_id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();

-- Enable AND Force Row Level Security on every user-data table
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles FORCE ROW LEVEL SECURITY;

ALTER TABLE public.user_workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_workspaces FORCE ROW LEVEL SECURITY;

ALTER TABLE public.goals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.goals FORCE ROW LEVEL SECURITY;

ALTER TABLE public.goal_nodes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.goal_nodes FORCE ROW LEVEL SECURITY;

ALTER TABLE public.goal_audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.goal_audit_events FORCE ROW LEVEL SECURITY;

ALTER TABLE public.idempotency_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.idempotency_keys FORCE ROW LEVEL SECURITY;

ALTER TABLE public.feedback_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.feedback_reports FORCE ROW LEVEL SECURITY;

-- Revoke unauthenticated anon access explicitly
REVOKE ALL ON TABLE
  public.profiles,
  public.user_workspaces,
  public.goals,
  public.goal_nodes,
  public.goal_audit_events,
  public.idempotency_keys,
  public.feedback_reports
FROM anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.profiles,
  public.user_workspaces,
  public.goals,
  public.goal_nodes,
  public.idempotency_keys,
  public.feedback_reports
TO authenticated;

-- goal_audit_events is append-only; authenticated roles may only read and append own events.
-- Account deletion purges audit history via REFERENCES auth.users(id) ON DELETE CASCADE.
REVOKE UPDATE, DELETE ON TABLE public.goal_audit_events FROM authenticated;
GRANT SELECT, INSERT ON TABLE public.goal_audit_events TO authenticated;

-- Strict ownership policies (auth.uid() must equal record owner on reads & writes)
DROP POLICY IF EXISTS profiles_owner_policy ON public.profiles;
CREATE POLICY profiles_owner_policy ON public.profiles
  FOR ALL TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS user_workspaces_owner_policy ON public.user_workspaces;
CREATE POLICY user_workspaces_owner_policy ON public.user_workspaces
  FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS goals_owner_policy ON public.goals;
CREATE POLICY goals_owner_policy ON public.goals
  FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS goal_nodes_owner_policy ON public.goal_nodes;
CREATE POLICY goal_nodes_owner_policy ON public.goal_nodes
  FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS goal_audit_events_owner_select ON public.goal_audit_events;
CREATE POLICY goal_audit_events_owner_select ON public.goal_audit_events
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS goal_audit_events_owner_insert ON public.goal_audit_events;
CREATE POLICY goal_audit_events_owner_insert ON public.goal_audit_events
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id AND auth.uid() = actor_user_id);
-- No UPDATE or DELETE policy on goal_audit_events (append-only audit trail).

DROP POLICY IF EXISTS idempotency_keys_owner_policy ON public.idempotency_keys;
CREATE POLICY idempotency_keys_owner_policy ON public.idempotency_keys
  FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS feedback_reports_owner_policy ON public.feedback_reports;
CREATE POLICY feedback_reports_owner_policy ON public.feedback_reports
  FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
