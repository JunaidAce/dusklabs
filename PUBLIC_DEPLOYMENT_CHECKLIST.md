# StrawLabs Public Deployment Checklist

This checklist is for making StrawLabs ready for a **public internet-facing CTF**.  
Work through it top-to-bottom. Test each item before moving on.

## Status Legend
- `[x]` Done in code/repo
- `[ ]` Must do before public launch
- `[~]` Recommended / event-dependent

---

## 1. Code & Config Guardrails (repo changes)

- [x] **Production env guardrails** - `apps/api/src/config/env.ts` rejects unsafe production defaults (placeholder secrets, example flag key, default Rust internal token, SQLite `DATABASE_URL`, localhost `CORS_ORIGIN`).
- [x] **TRUST_PROXY support** - `TRUST_PROXY=true` supported in env and Fastify (`apps/api/src/app.ts`) for deployments behind Nginx/Caddy/Traefik.
- [x] **Secure session cookie in production** - auth cookies set `httpOnly`, `sameSite=lax`, `secure=isProduction` (`apps/api/src/modules/auth/auth.routes.ts`).
- [x] **Cookie clear consistency** - `clearCookie` now uses same attributes as `setCookie` (path/sameSite/secure/httpOnly) in `apps/api/src/modules/auth/auth.routes.ts`.
- [x] **Admin bootstrap/management scripts** - `apps/api/scripts/`: `admin:create`, `admin:promote`, `admin:list`, `admin:delete` (use `admin:list`/`admin:delete --confirm <username>` to remove test accounts before public deploy).
- [x] **TOTP MFA with recovery codes** - users can enable two-factor auth at `/account/security` (TOTP + 10 single-use recovery codes; two-step login; 5-attempt challenge lock; replay protection; secrets encrypted with `FLAG_ENCRYPTION_KEY`; audit events `AUTH_MFA_*`; tests in `apps/api/tests/auth.mfa.test.ts`).
- [x] **Production startup docs** - README first-deploy section, root build/start scripts, PM2 example (`deploy/ecosystem.config.cjs`), and systemd/Caddy/Nginx examples documented.
- [~] **Remove test/dev accounts from production DB** - tooling added (`admin:list`, `admin:delete`); must still be performed on the production DB before launch.
- [ ] **CI smoke gate** - run `build`, `typecheck`, and API tests in CI before deploy.

## 2. Secrets & Environment (must do)

- [ ] **Generate strong secrets** (never use `.env.example` values):
  - `SESSION_SECRET`: 64+ random hex chars
  - `FLAG_HMAC_PEPPER`: 64+ random hex chars
  - `FLAG_ENCRYPTION_KEY`: 64 hex chars (32-byte key)
  - `RUST_INTERNAL_TOKEN`: strong random token if Rust attachment service is used
- [ ] **Set production env**:
  - `NODE_ENV=production`
  - `TRUST_PROXY=true` (if behind reverse proxy)
  - `CORS_ORIGIN=https://your-domain.example`
  - `DATABASE_URL=postgresql://...` (PostgreSQL)
  - `UPLOAD_DIR` points to persistent storage
- [ ] **Do not commit `.env`** or secrets. Use host secret manager/env vars.

## 3. Infrastructure (must do for public internet)

- [ ] **Domain + DNS** - point domain/subdomain to your server.
- [ ] **HTTPS/TLS** - Caddy/Nginx/Traefik + Let's Encrypt. Redirect HTTP->HTTPS.
- [ ] **Reverse proxy** - proxy public HTTPS to API/web as configured; forward real IP headers; keep Node private.
- [ ] **PostgreSQL** - managed or self-hosted Postgres; not SQLite.
- [ ] **Persistent uploads** - `UPLOAD_DIR` on persistent disk/volume; backups. For multi-instance, move to object storage (requires code change).
- [ ] **Firewall** - only expose 80/443 (and SSH from trusted IPs). DB should not be public.
- [ ] **Process manager** - systemd/PM2/Docker app container (app-only; no challenge hosting containers implied).
- [ ] **Backups + restore test** - automated DB backups, upload backups, and a tested restore procedure.

## 4. App Security & Abuse Protection (must do)

- [ ] **Verify HTTPS cookies** - login/session works over HTTPS; cookies are `Secure`, `HttpOnly`, `SameSite=Lax`.
- [ ] **CORS locked down** - only your real frontend origin(s).
- [ ] **Rate limits reviewed** - auth/register/reset/contact/flag submit endpoints have appropriate limits.
- [ ] **Captcha/bot protection** (~) - add if public spam/bruteforce appears on register/contact/reset.
- [ ] **Account recovery** - SMTP configured if email verification/reset is enabled; otherwise disable/communicate clearly.
- [ ] **Admin accounts** - create strong admin account, enable least privilege, remove default/test users.
- [ ] **Audit log review** - confirm admin actions and sensitive events are logged.

## 5. CTF Operations (must do before event)

- [ ] **Competition settings** - registration window/code, team size, scoreboard visibility/freeze, challenge visibility.
- [ ] **Challenge review** - flags, points, attachments, hints, visibility, release timing tested.
- [ ] **Flag safety** - never expose flags in logs/exports; verify server-side validation only.
- [ ] **Scoreboard freeze plan** - set freeze time; verify staff can still see live standings.
- [ ] **Maintenance mode plan** - know how to enable maintenance banner/message quickly.
- [ ] **Support/contact path** - contact form/email/Discord for player issues.
- [ ] **Rules/legal** - publish Rules, privacy notice, acceptable use, and reporting process.

## 6. Proper CTF Product Improvements (recommended)

- [x] **Challenge catalog UX** - solved badges, solve counts, category filter chips/dropdown, hide-solved toggle, sort. (API: `isSolved`, `hideSolved`; Web: `ChallengesCatalogPage.tsx`)
- [x] **Solve feed / first blood timeline** - recent solves feed on leaderboard (existing) with first-blood/points.
- [x] **Score progression graph** - top 10 score progression over time on leaderboard (global + competition, freeze-aware).
- [x] **Editable pages/CMS** - admin-editable Rules/FAQ/About/custom pages (`SitePage` model, public/admin API, Admin Pages CMS UI, SafeMarkdown rendering with fallback).
- [ ] **Challenge import/export** - admin backup/import/export (careful with flag secrets).
- [ ] **Team management polish** - captain transfer, invites, roster lock messaging.
- [ ] **Moderation UI** - complete `/admin/moderation` when specs are available.
- [ ] **Monitoring** - uptime, error tracking, DB/disk alerts, log aggregation.

## 7. Pre-Launch Smoke Test (must do)

- [ ] Register/login/logout/password reset/email verify (as configured)
- [ ] Create/join team and verify permissions
- [ ] Publish challenge, submit wrong/right flag, confirm scoring/first blood
- [ ] Verify scoreboard, freeze, and staff bypass
- [ ] Verify attachments download/upload and access control
- [ ] Verify admin settings, audit logs, and maintenance mode
- [ ] Verify backups restore into a clean environment
- [ ] Run load/sanity test for expected player count

---

## Current Local Status (this repo)

- [x] Scoreboard freeze implemented and pushed.
- [x] Production env guardrails + TRUST_PROXY implemented and tested.
- [x] Cookie clear attribute consistency fixed (`apps/api/src/modules/auth/auth.routes.ts`).
- [x] Admin bootstrap script added and tested (`apps/api/scripts/create-admin.ts`).
- [x] Public deployment checklist added (`PUBLIC_DEPLOYMENT_CHECKLIST.md`).
- [x] Production startup/docs hardening: root build/start scripts, README first-deploy section, PM2/systemd/Caddy/Nginx examples, `deploy/ecosystem.config.cjs`.
- [x] Admin/bootstrap hardening: `admin:create`, `admin:promote`, `admin:list`, `admin:delete` scripts added and tested.
- [x] Challenge catalog UX: solved badges, solve counts, category chips, hide-solved toggle (`apps/api/src/modules/challenges/*`, `apps/web/src/pages/ChallengesCatalogPage.tsx`).
- [x] Editable pages/CMS: `SitePage` model + public/admin API + Admin Pages CMS + Rules/About/FAQ render CMS markdown with fallback.
- [x] Leaderboard progression + solve feed: top-10 score progression chart and recent solves/first-blood feed on leaderboard.
- [ ] Not yet deployed publicly; ops/infrastructure items above still required.
