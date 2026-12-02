# Security Policy

## Scope

This security policy applies to the TRACCI monorepo (`apps/mobile`, `apps/api`, `packages/*`, and `supabase/`).

## Supported Versions

| Version | Supported |
| :--- | :--- |
| V1.0.0 (`1.0.x`) | Active V1 release (Guest-First offline mode + preserved cloud backend controls) |

## Reporting a Vulnerability

Please **do not** disclose security vulnerabilities in public GitHub issues, pull requests, or discussions while they remain unpatched.

- **If private reporting is enabled on the repository:** Use GitHub Security Advisories (**Security → Report a vulnerability**) on this repository.
- **Contact:** [avirallchaudhary.a@gmail.com](mailto:avirallchaudhary.a@gmail.com)

Include in your report:
1. Affected component (`apps/mobile`, `apps/api`, `supabase/migrations`, or package name).
2. Clear reproduction steps or proof-of-concept request/payload.
3. Potential impact (e.g., cross-tenant access, privilege escalation, auth bypass, secret exposure).

## Implemented V1 Security Controls

- **Client Secret Hygiene:** `apps/mobile` only bundles public `EXPO_PUBLIC_*` settings. `SUPABASE_SERVICE_ROLE_KEY`, database credentials, and JWT signing secrets never appear in client code or `eas.json`.
- **Native Token Storage:** Native Android/iOS builds persist Supabase auth sessions inside `expo-secure-store` rather than plaintext `AsyncStorage`.
- **Server-Side Identity Derivation:** `apps/api` verifies Supabase Bearer JWTs via HS256 secret or JWKS endpoint and derives `user_id` exclusively from the verified `sub` claim — never from request bodies or headers.
- **Reviewer Enforcement & Invariant Authority:** All goal mutations, dependency updates, approvals, rejections, and deletions validate server-side in `apps/api/src/tracci_api/engine/` with reviewer authorization checks (`restricted_approval` / `reviewer_user_id`).
- **Guest Mode Isolation & Release Signing Hygiene:** V1 operates offline under isolated `local_guest` device storage without requiring cloud tokens or storing keys in Git. All Android release signing keystores (`.jks`) and credentials remain stored strictly outside the repository (`%USERPROFILE%\.android\`) and excluded by `.gitignore`.
- **PostgreSQL Row-Level Security (Cloud Release Layer):** Every table in `supabase/migrations/0001_initial_v1.sql` enables `ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY` scoped by `auth.uid()` and revokes all table privileges from `anon`. `goal_audit_events` is append-only (`SELECT`/`INSERT` only for authenticated users; purged only on full account deletion via `auth.users` `ON DELETE CASCADE`).
- **Log Redaction & Rate Limiting:** Server logging uses `RedactingLogFilter` (`apps/api/src/tracci_api/security.py`) to strip Bearer tokens, keys, and passwords; per-IP/user sliding-window rate limits guard API routes.
