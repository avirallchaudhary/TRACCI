-- TRACCI V1 RLS Verification Script (run inside a rolled-back transaction against PostgreSQL/Supabase)
-- Verifies strict user isolation between User A, User B, and anon across all 7 protected tables,
-- plus append-only immutability on public.goal_audit_events.

BEGIN;

-- Create two isolated synthetic auth users in Supabase auth.users
-- Trigger on_auth_user_created automatically provisions User A & User B rows in profiles and user_workspaces.
INSERT INTO auth.users (id, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, aud, role)
VALUES
  ('11111111-1111-1111-1111-111111111111', 'user_a@example.com', 'hash', now(), '{}', '{"display_name":"User A"}', 'authenticated', 'authenticated'),
  ('22222222-2222-2222-2222-222222222222', 'user_b@example.com', 'hash', now(), '{}', '{"display_name":"User B"}', 'authenticated', 'authenticated')
ON CONFLICT (id) DO NOTHING;

-- 1. Act as User A and populate/verify records across all 7 protected tables
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);
SELECT set_config('request.jwt.claim.role', 'authenticated', true);
SELECT set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);

-- Ensure User A can update own profile & workspace provisioned on signup
UPDATE public.profiles
SET display_name = 'User A Verified'
WHERE id = '11111111-1111-1111-1111-111111111111';

UPDATE public.user_workspaces
SET active_goal_id = 'goal-alpha',
    goal_order = ARRAY['goal-alpha']
WHERE user_id = '11111111-1111-1111-1111-111111111111';

INSERT INTO public.goals (id, user_id, goal_id, title, status, progress_ratio, graph)
VALUES (
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  '11111111-1111-1111-1111-111111111111',
  'goal-alpha',
  'Alpha Goal',
  'available',
  0,
  '{"mainGoalIds":["mg-alpha"],"nodes":{"mg-alpha":{"id":"mg-alpha","goalId":"goal-alpha","parentId":null,"kind":"main_goal","title":"Alpha Goal","order":0,"status":"available","prerequisiteIds":[],"requiresApproval":false,"isRequired":true,"progress":0}}}'::jsonb
);

INSERT INTO public.goal_nodes (
  user_id,
  goal_row_id,
  goal_id,
  node_id,
  parent_id,
  kind,
  title,
  status,
  order_index,
  is_required,
  requires_approval,
  progress
)
VALUES (
  '11111111-1111-1111-1111-111111111111',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  'goal-alpha',
  'mg-alpha',
  NULL,
  'main_goal',
  'Alpha Goal',
  'available',
  0,
  true,
  false,
  0
);

INSERT INTO public.goal_audit_events (user_id, actor_user_id, goal_id, node_id, event_type, details)
VALUES (
  '11111111-1111-1111-1111-111111111111',
  '11111111-1111-1111-1111-111111111111',
  'goal-alpha',
  'mg-alpha',
  'CREATE_GOAL',
  '{"title":"Alpha Goal"}'::jsonb
);

INSERT INTO public.idempotency_keys (
  user_id,
  idempotency_key,
  endpoint,
  request_hash,
  status_code,
  response_body
)
VALUES (
  '11111111-1111-1111-1111-111111111111',
  'idem-alpha-1',
  'POST:/api/v1/goals',
  'sha256-alpha',
  201,
  '{"goalId":"goal-alpha"}'::jsonb
);

INSERT INTO public.feedback_reports (user_id, category, subject, description)
VALUES ('11111111-1111-1111-1111-111111111111', 'feedback', 'Private Note', 'Only User A can read this');

-- Verify User A sees own records in all 7 tables and goal_audit_events is append-only (no UPDATE/DELETE)
DO $$
DECLARE
  cnt int;
BEGIN
  SELECT count(*) INTO cnt FROM public.profiles WHERE id = '11111111-1111-1111-1111-111111111111';
  IF cnt <> 1 THEN RAISE EXCEPTION 'User A missing own profiles row'; END IF;

  SELECT count(*) INTO cnt FROM public.user_workspaces WHERE user_id = '11111111-1111-1111-1111-111111111111';
  IF cnt <> 1 THEN RAISE EXCEPTION 'User A missing own user_workspaces row'; END IF;

  SELECT count(*) INTO cnt FROM public.goals WHERE user_id = '11111111-1111-1111-1111-111111111111';
  IF cnt <> 1 THEN RAISE EXCEPTION 'User A missing own goals row'; END IF;

  SELECT count(*) INTO cnt FROM public.goal_nodes WHERE user_id = '11111111-1111-1111-1111-111111111111';
  IF cnt <> 1 THEN RAISE EXCEPTION 'User A missing own goal_nodes row'; END IF;

  SELECT count(*) INTO cnt FROM public.goal_audit_events WHERE user_id = '11111111-1111-1111-1111-111111111111';
  IF cnt <> 1 THEN RAISE EXCEPTION 'User A missing own goal_audit_events row'; END IF;

  SELECT count(*) INTO cnt FROM public.idempotency_keys WHERE user_id = '11111111-1111-1111-1111-111111111111';
  IF cnt <> 1 THEN RAISE EXCEPTION 'User A missing own idempotency_keys row'; END IF;

  SELECT count(*) INTO cnt FROM public.feedback_reports WHERE user_id = '11111111-1111-1111-1111-111111111111';
  IF cnt <> 1 THEN RAISE EXCEPTION 'User A missing own feedback_reports row'; END IF;

  BEGIN
    UPDATE public.goal_audit_events SET event_type = 'TAMPERED' WHERE user_id = '11111111-1111-1111-1111-111111111111';
    RAISE EXCEPTION 'AUDIT UPDATE SUCCEEDED UNEXPECTEDLY';
  EXCEPTION
    WHEN insufficient_privilege THEN
      NULL;
  END;

  BEGIN
    DELETE FROM public.goal_audit_events WHERE user_id = '11111111-1111-1111-1111-111111111111';
    RAISE EXCEPTION 'AUDIT DELETE SUCCEEDED UNEXPECTEDLY';
  EXCEPTION
    WHEN insufficient_privilege THEN
      NULL;
  END;

  PERFORM set_config('tracci.rls_step1', 'ok', true);
END;
$$;

-- 2. Switch session identity to User B and verify User A data is invisible, unmodifiable, and unspoofable across all 7 tables
SELECT set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', true);
SELECT set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', true);

DO $$
DECLARE
  leaked_profiles int;
  leaked_workspaces int;
  leaked_goals int;
  leaked_nodes int;
  leaked_audit int;
  leaked_idem int;
  leaked_feedback int;
  affected_rows int;
BEGIN
  -- 2a. SELECT isolation on all 7 tables
  SELECT count(*) INTO leaked_profiles FROM public.profiles WHERE id = '11111111-1111-1111-1111-111111111111';
  SELECT count(*) INTO leaked_workspaces FROM public.user_workspaces WHERE user_id = '11111111-1111-1111-1111-111111111111';
  SELECT count(*) INTO leaked_goals FROM public.goals WHERE user_id = '11111111-1111-1111-1111-111111111111';
  SELECT count(*) INTO leaked_nodes FROM public.goal_nodes WHERE user_id = '11111111-1111-1111-1111-111111111111';
  SELECT count(*) INTO leaked_audit FROM public.goal_audit_events WHERE user_id = '11111111-1111-1111-1111-111111111111';
  SELECT count(*) INTO leaked_idem FROM public.idempotency_keys WHERE user_id = '11111111-1111-1111-1111-111111111111';
  SELECT count(*) INTO leaked_feedback FROM public.feedback_reports WHERE user_id = '11111111-1111-1111-1111-111111111111';

  IF leaked_profiles > 0 OR leaked_workspaces > 0 OR leaked_goals > 0 OR leaked_nodes > 0
     OR leaked_audit > 0 OR leaked_idem > 0 OR leaked_feedback > 0 THEN
    RAISE EXCEPTION 'RLS LEAK DETECTED for User B';
  END IF;

  -- 2b. UPDATE isolation on mutable tables
  UPDATE public.profiles SET display_name = 'Tampered' WHERE id = '11111111-1111-1111-1111-111111111111';
  GET DIAGNOSTICS affected_rows = ROW_COUNT;
  IF affected_rows > 0 THEN RAISE EXCEPTION 'RLS UPDATE BYPASS: profiles'; END IF;

  UPDATE public.user_workspaces SET active_goal_id = 'tampered' WHERE user_id = '11111111-1111-1111-1111-111111111111';
  GET DIAGNOSTICS affected_rows = ROW_COUNT;
  IF affected_rows > 0 THEN RAISE EXCEPTION 'RLS UPDATE BYPASS: user_workspaces'; END IF;

  UPDATE public.goals SET title = 'Tampered' WHERE user_id = '11111111-1111-1111-1111-111111111111';
  GET DIAGNOSTICS affected_rows = ROW_COUNT;
  IF affected_rows > 0 THEN RAISE EXCEPTION 'RLS UPDATE BYPASS: goals'; END IF;

  UPDATE public.goal_nodes SET title = 'Tampered' WHERE user_id = '11111111-1111-1111-1111-111111111111';
  GET DIAGNOSTICS affected_rows = ROW_COUNT;
  IF affected_rows > 0 THEN RAISE EXCEPTION 'RLS UPDATE BYPASS: goal_nodes'; END IF;

  UPDATE public.idempotency_keys SET request_hash = 'tampered' WHERE user_id = '11111111-1111-1111-1111-111111111111';
  GET DIAGNOSTICS affected_rows = ROW_COUNT;
  IF affected_rows > 0 THEN RAISE EXCEPTION 'RLS UPDATE BYPASS: idempotency_keys'; END IF;

  UPDATE public.feedback_reports SET subject = 'Tampered' WHERE user_id = '11111111-1111-1111-1111-111111111111';
  GET DIAGNOSTICS affected_rows = ROW_COUNT;
  IF affected_rows > 0 THEN RAISE EXCEPTION 'RLS UPDATE BYPASS: feedback_reports'; END IF;

  -- Append-only check as User B on goal_audit_events (privilege denied)
  BEGIN
    UPDATE public.goal_audit_events SET event_type = 'Tampered' WHERE user_id = '11111111-1111-1111-1111-111111111111';
    RAISE EXCEPTION 'AUDIT UPDATE BYPASS DETECTED for User B';
  EXCEPTION
    WHEN insufficient_privilege THEN
      NULL;
  END;

  -- 2c. DELETE isolation on mutable tables
  DELETE FROM public.feedback_reports WHERE user_id = '11111111-1111-1111-1111-111111111111';
  GET DIAGNOSTICS affected_rows = ROW_COUNT;
  IF affected_rows > 0 THEN RAISE EXCEPTION 'RLS DELETE BYPASS: feedback_reports'; END IF;

  DELETE FROM public.idempotency_keys WHERE user_id = '11111111-1111-1111-1111-111111111111';
  GET DIAGNOSTICS affected_rows = ROW_COUNT;
  IF affected_rows > 0 THEN RAISE EXCEPTION 'RLS DELETE BYPASS: idempotency_keys'; END IF;

  DELETE FROM public.goal_nodes WHERE user_id = '11111111-1111-1111-1111-111111111111';
  GET DIAGNOSTICS affected_rows = ROW_COUNT;
  IF affected_rows > 0 THEN RAISE EXCEPTION 'RLS DELETE BYPASS: goal_nodes'; END IF;

  DELETE FROM public.goals WHERE user_id = '11111111-1111-1111-1111-111111111111';
  GET DIAGNOSTICS affected_rows = ROW_COUNT;
  IF affected_rows > 0 THEN RAISE EXCEPTION 'RLS DELETE BYPASS: goals'; END IF;

  DELETE FROM public.user_workspaces WHERE user_id = '11111111-1111-1111-1111-111111111111';
  GET DIAGNOSTICS affected_rows = ROW_COUNT;
  IF affected_rows > 0 THEN RAISE EXCEPTION 'RLS DELETE BYPASS: user_workspaces'; END IF;

  DELETE FROM public.profiles WHERE id = '11111111-1111-1111-1111-111111111111';
  GET DIAGNOSTICS affected_rows = ROW_COUNT;
  IF affected_rows > 0 THEN RAISE EXCEPTION 'RLS DELETE BYPASS: profiles'; END IF;

  -- Append-only DELETE check as User B on goal_audit_events (privilege denied)
  BEGIN
    DELETE FROM public.goal_audit_events WHERE user_id = '11111111-1111-1111-1111-111111111111';
    RAISE EXCEPTION 'AUDIT DELETE BYPASS DETECTED for User B';
  EXCEPTION
    WHEN insufficient_privilege THEN
      NULL;
  END;

  -- 2d. Spoofed INSERT attempts claiming User A's identity must fail WITH CHECK on all 7 tables
  BEGIN
    INSERT INTO public.profiles (id, email)
    VALUES ('11111111-1111-1111-1111-111111111111', 'spoof@example.com');
    RAISE EXCEPTION 'RLS INSERT SPOOF SUCCEEDED: profiles';
  EXCEPTION
    WHEN insufficient_privilege THEN
      NULL;
  END;

  BEGIN
    INSERT INTO public.user_workspaces (user_id, active_goal_id)
    VALUES ('11111111-1111-1111-1111-111111111111', 'goal-spoof');
    RAISE EXCEPTION 'RLS INSERT SPOOF SUCCEEDED: user_workspaces';
  EXCEPTION
    WHEN insufficient_privilege THEN
      NULL;
  END;

  BEGIN
    INSERT INTO public.goals (user_id, goal_id, title, status, progress_ratio, graph)
    VALUES ('11111111-1111-1111-1111-111111111111', 'goal-spoof', 'Spoofed', 'available', 0, '{}'::jsonb);
    RAISE EXCEPTION 'RLS INSERT SPOOF SUCCEEDED: goals';
  EXCEPTION
    WHEN insufficient_privilege THEN
      NULL;
  END;

  BEGIN
    INSERT INTO public.goal_nodes (user_id, goal_row_id, goal_id, node_id, kind, title, status)
    VALUES ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'goal-alpha', 'node-spoof', 'task', 'Spoofed Task', 'available');
    RAISE EXCEPTION 'RLS INSERT SPOOF SUCCEEDED: goal_nodes';
  EXCEPTION
    WHEN insufficient_privilege THEN
      NULL;
  END;

  BEGIN
    INSERT INTO public.goal_audit_events (user_id, actor_user_id, goal_id, event_type)
    VALUES ('11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222', 'goal-alpha', 'SPOOF_EVENT');
    RAISE EXCEPTION 'AUDIT RLS INSERT SPOOF SUCCEEDED';
  EXCEPTION
    WHEN insufficient_privilege THEN
      NULL;
  END;

  -- Actor spoofing check: User B must not insert an event with own user_id and User A actor_user_id
  BEGIN
    INSERT INTO public.goal_audit_events (user_id, actor_user_id, goal_id, event_type)
    VALUES ('22222222-2222-2222-2222-222222222222', '11111111-1111-1111-1111-111111111111', 'goal-beta', 'ACTOR_SPOOF_EVENT');
    RAISE EXCEPTION 'AUDIT RLS ACTOR SPOOF SUCCEEDED: goal_audit_events';
  EXCEPTION
    WHEN insufficient_privilege THEN
      NULL;
  END;

  BEGIN
    INSERT INTO public.idempotency_keys (user_id, idempotency_key, endpoint, request_hash, status_code, response_body)
    VALUES ('11111111-1111-1111-1111-111111111111', 'idem-spoof', 'POST:/api/v1/goals', 'hash-spoof', 200, '{}'::jsonb);
    RAISE EXCEPTION 'RLS INSERT SPOOF SUCCEEDED: idempotency_keys';
  EXCEPTION
    WHEN insufficient_privilege THEN
      NULL;
  END;

  BEGIN
    INSERT INTO public.feedback_reports (user_id, category, subject, description)
    VALUES ('11111111-1111-1111-1111-111111111111', 'feedback', 'Spoofed', 'Spoofed feedback');
    RAISE EXCEPTION 'RLS INSERT SPOOF SUCCEEDED: feedback_reports';
  EXCEPTION
    WHEN insufficient_privilege THEN
      NULL;
  END;

  PERFORM set_config('tracci.rls_step2', 'ok', true);
END;
$$;

-- 3. Switch to anon and verify unauthenticated SELECT, INSERT, UPDATE, and DELETE access are denied across all 7 tables
RESET ROLE;
SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claim.sub', '', true);
SELECT set_config('request.jwt.claim.role', 'anon', true);
SELECT set_config('request.jwt.claims', '{}', true);

DO $$
DECLARE
  spec text[];
  protected_table text;
  owner_col text;
  row_cnt int;
BEGIN
  FOREACH spec SLICE 1 IN ARRAY ARRAY[
    ARRAY['profiles', 'id'],
    ARRAY['user_workspaces', 'user_id'],
    ARRAY['goals', 'user_id'],
    ARRAY['goal_nodes', 'user_id'],
    ARRAY['goal_audit_events', 'user_id'],
    ARRAY['idempotency_keys', 'user_id'],
    ARRAY['feedback_reports', 'user_id']
  ]
  LOOP
    protected_table := spec[1];
    owner_col := spec[2];

    BEGIN
      EXECUTE format('SELECT count(*) FROM public.%I', protected_table) INTO row_cnt;
      RAISE EXCEPTION 'ANON READ SUCCEEDED UNEXPECTEDLY on public.%', protected_table;
    EXCEPTION
      WHEN insufficient_privilege THEN
        NULL;
    END;

    BEGIN
      EXECUTE format('INSERT INTO public.%I (%I) VALUES (%L::uuid)', protected_table, owner_col, '11111111-1111-1111-1111-111111111111');
      RAISE EXCEPTION 'ANON INSERT SUCCEEDED UNEXPECTEDLY on public.%', protected_table;
    EXCEPTION
      WHEN insufficient_privilege THEN
        NULL;
    END;

    BEGIN
      EXECUTE format('UPDATE public.%I SET %I = %I WHERE false', protected_table, owner_col, owner_col);
      RAISE EXCEPTION 'ANON UPDATE SUCCEEDED UNEXPECTEDLY on public.%', protected_table;
    EXCEPTION
      WHEN insufficient_privilege THEN
        NULL;
    END;

    BEGIN
      EXECUTE format('DELETE FROM public.%I WHERE false', protected_table);
      RAISE EXCEPTION 'ANON DELETE SUCCEEDED UNEXPECTEDLY on public.%', protected_table;
    EXCEPTION
      WHEN insufficient_privilege THEN
        NULL;
    END;
  END LOOP;

  PERFORM set_config('tracci.rls_step3', 'ok', true);
END;
$$;

-- 4. Switch back to caller role and verify FK ON DELETE CASCADE removes goal_audit_events when synthetic User A is deleted
RESET ROLE;

DO $$
DECLARE
  audit_cnt_before int;
  audit_cnt_after int;
BEGIN
  SELECT count(*) INTO audit_cnt_before
  FROM public.goal_audit_events
  WHERE user_id = '11111111-1111-1111-1111-111111111111'
     OR actor_user_id = '11111111-1111-1111-1111-111111111111';

  IF audit_cnt_before < 1 THEN
    RAISE EXCEPTION 'Expected synthetic User A goal_audit_events row before cascade delete check';
  END IF;

  DELETE FROM auth.users WHERE id = '11111111-1111-1111-1111-111111111111';

  SELECT count(*) INTO audit_cnt_after
  FROM public.goal_audit_events
  WHERE user_id = '11111111-1111-1111-1111-111111111111'
     OR actor_user_id = '11111111-1111-1111-1111-111111111111';

  IF audit_cnt_after <> 0 THEN
    RAISE EXCEPTION 'ACCOUNT DELETE CASCADE FAILED: goal_audit_events rows remain for deleted user';
  END IF;

  PERFORM set_config('tracci.rls_step4', 'ok', true);
END;
$$;

-- Completion check inside active transaction (never returns COMPLETED if any step was skipped or aborted)
SELECT
  CASE
    WHEN current_setting('tracci.rls_step1', true) = 'ok'
     AND current_setting('tracci.rls_step2', true) = 'ok'
     AND current_setting('tracci.rls_step3', true) = 'ok'
     AND current_setting('tracci.rls_step4', true) = 'ok'
    THEN 'TRACCI_RLS_VERIFICATION_COMPLETED'
    ELSE 'INCOMPLETE_OR_PARTIAL_EXECUTION'
  END AS verification_status,
  now() AS verified_at;

ROLLBACK;
