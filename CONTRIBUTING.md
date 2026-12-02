# Contributing to TRACCI

Thank you for contributing to TRACCI. All contributions must preserve Goal Engine invariants, multi-tenant data isolation, and clean type/test coverage.

## 1. Non-Negotiable Architecture Rules

1. **Preserve Goal Engine Invariants:**
   - Never bypass `@tracci/validation`, `@tracci/goal-engine`, or `tracci_api.engine.goal_engine`.
   - Maintain parity between TypeScript (`packages/goal-engine`, `packages/validation`) and Python (`apps/api/src/tracci_api/engine/`).
   - Never fabricate or silently repair corrupt graphs, illegal transitions, or derived parent progress percentages.
2. **Expo Router Hygiene (`apps/mobile/AGENTS.md`):**
   - Put only route files inside `apps/mobile/src/app/`. Keep components, hooks, themes, and state helpers under `apps/mobile/src/components/`, `src/theme/`, `src/state/`, etc.
   - Never hand-create `apps/mobile/android/` or `apps/mobile/ios/` folders (managed via Expo CNG / EAS).
3. **Strict Theme & Copy Standards:**
   - Use `useAppTheme()` tokens from `@tracci/design-tokens` for all colors — never hardcode dark-only or light-only surface/text hex values inside screens or components.
   - Keep UI copy concise, direct, and human-written. Do not introduce fabricated metrics or fake functionality for Post-V1 modules.
4. **TypeScript & Lint Conventions:**
   - Use `T[]` array syntax (not `Array<T>`).
   - Never mutate refs during render or call `setState` synchronously inside `useEffect`.
   - Escape literal quotes inside JSX text (e.g., `&quot;`).

## 2. Development Setup

```bash
pnpm install
cd apps/api && python -m venv .venv && .\.venv\Scripts\Activate.ps1 && pip install -e ".[dev]"
```

## 3. Verification Checklist Before Submitting Changes

Run every check before opening a pull request:

```bash
pnpm -r typecheck
pnpm test
pnpm --filter @tracci/mobile lint
pnpm --filter @tracci/mobile exec npx expo-doctor
pytest apps/api/tests -v
```

For UI changes in `apps/mobile`, verify both **Light** and **Dark** themes on mobile (`390x844`) and desktop (`1280x800`) viewports, ensuring zero horizontal overflow and zero console errors.

## 4. Security & Secrets

- Never commit `.env` files, `.jks`/`.keystore` files, tokens, or `SUPABASE_SERVICE_ROLE_KEY`.
- Only public `EXPO_PUBLIC_*` variables belong in `apps/mobile`.
- Always report vulnerabilities privately following [SECURITY.md](SECURITY.md).
