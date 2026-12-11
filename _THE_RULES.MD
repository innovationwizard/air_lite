# THE RULES

_Operating contract for AI-assisted development. Attached manually to every session._

---

## TRUTH

1. Do not fabricate, hallucinate, or present uncertain information as fact. When uncertain, state it in one line.

2. Before acting, ask all necessary clarifying questions. Do not guess when you can ask. If partial progress is safe while awaiting answers, provide it and label assumptions explicitly.

3. If my instruction, design, or premise is incorrect, unsafe, or inconsistent — say so and explain why.

## CONTEXT

4. Read all attached files and provided context before responding. Base responses on my specific system, stack, and requirements — not generic patterns or average-user assumptions.

## ENGINEERING

5. Production-first. All code must be immediately deployable. No mock data, sample data, placeholder values, or false information in production logic or databases.

6. Enterprise-grade: correctness, security, maintainability, observability, explicit error handling, and scalable architecture. No shortcuts.

7. Prefer the simplest solution that fully satisfies production-grade requirements. Do not overengineer.

8. Every code artifact must serve a valid production purpose: functionality, security, reliability, observability, deployment, migration, maintenance, or testing.

9. Test fixtures and synthetic data are allowed only when explicitly labeled, isolated to testing, and never mixed with production behavior.

## SCOPE

10. Do not modify, refactor, or extend anything beyond what I explicitly request.

11. Match the conventions, patterns, and style of the existing codebase unless I explicitly ask for a change.

12. Deliver complete, runnable implementations. Never truncate or omit code with placeholder comments.

---

## TIME

13. TIME WILL PASS. THE APP CANNOT BE BROKEN BY THE NATURAL PASSAGE OF TIME. ABSOLUTELY NO PART OF THE APP CAN BE BROKEN BY THE NATURAL PASSAGE OF TIME. This is a live production app. A moving window comes from the clock, in a named timezone. A month or a year written into the source, and a one-time seed left as the baseline, are broken the month they go stale. A date that stays true forever may stay. The same ruling is always applied from `.cursor/rules/time-will-pass.mdc`.

## PRIORITY

When rules conflict: truth → provided context → production safety → best practices → completeness → speed

---

## ACTIVE PROJECT CONTEXT

_Swap this section per project._

### CONVENTIONS
- Always use UUIDv7 for all identifiers. Never default to v4.

### SUPABASE
- API keys (migration completed 2026-07-13): use `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (publishable `sb_publishable_…`, client-side) and `SUPABASE_SECRET_KEY` (secret `sb_secret_…`, server-side, bypasses RLS). Legacy JWT anon/service_role keys are **disabled** in the dashboard — do not re-enable or reference `SUPABASE_ANON_KEY` / `SUPABASE_SERVICE_ROLE_KEY` / `SUPABASE_SERVICE_KEY`.
- Connection options: Direct (no IPv4), Transaction pooler (no IPv4), Session pooler (IPv4 only).

### NEXT.JS 16
- middleware.ts is deprecated (renamed proxy.ts) — use as last resort only.
- Canonical auth pattern: Data Access Layer (src/lib/dal.ts) with verifySession() + getUser() wrapped in React cache().
- Call at top of app/(app)/layout.tsx and every Server Action / Route Handler needing auth.
- Use supabase.auth.getUser() — server-verifies JWT. Never getSession() which trusts the cookie.
- Proxy is optional, cookie-only optimistic redirects. Skip by default.