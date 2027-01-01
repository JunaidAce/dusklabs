<div align="center">

<img src="apps/web/public/strawlabs-mark.svg" width="112" alt="StrawLabs mark" />

# StrawLabs

### Where curiosity meets exploitation.

A Jeopardy-style Capture The Flag platform for learning, building challenges, and competing with a community.

<br />

![Node.js](https://img.shields.io/badge/Node.js-20%2B-339933?logo=nodedotjs&logoColor=white)
![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![Fastify](https://img.shields.io/badge/API-Fastify-000000?logo=fastify&logoColor=white)
![Database](https://img.shields.io/badge/Database-PostgreSQL%20%7C%20SQLite-4169E1?logo=postgresql&logoColor=white)

</div>

## Platform Highlights

| | |
|---|---|
| 🏁 **CTF competitions** | Challenges, teams, submissions, scoring, and live leaderboards |
| 🧩 **Challenge authoring** | Admin tools for challenge content, categories, hints, and attachments |
| 👥 **Community features** | Profiles, achievements, announcements, and team play |
| 🛡️ **Platform security** | Session and CSRF protections, optional TOTP MFA, audit events, and moderation |
| 📊 **Operations** | Admin dashboard, analytics, settings, and configurable pages |
| ⚙️ **Flexible stack** | PostgreSQL for deployment, SQLite for local evaluation, optional Rust attachment service |

## Contents

- [Technology](#technology)
- [Project layout](#project-layout)
- [Prerequisites](#prerequisites)
- [Local development](#local-development)
- [Environment configuration](#environment-configuration)
- [Scripts and operations](#scripts-and-operations)
- [Production deployment](#production-deployment)
- [Optional Rust attachment service](#optional-rust-attachment-service)
- [Security notes](#security-notes)

## Technology

- **Web:** React 18, Vite, TypeScript, React Router
- **API:** Fastify, TypeScript, Prisma
- **Database:** PostgreSQL (production/default schema) or SQLite (local evaluation)
- **Shared:** `@strawlabs/shared` workspace for schemas and types
- **Optional service:** Rust attachment processor (`services/rust`) with a TypeScript fallback

## Project Layout

```text
.
├── apps/
│   ├── api/                # Fastify API, Prisma schemas, tests
│   └── web/                # React + Vite frontend and StrawLabs favicon
├── packages/
│   └── shared/             # Shared schemas/types
├── services/
│   └── rust/               # Optional Rust attachment microservice
├── .env.example            # Environment variable template
└── package.json            # Workspace scripts
```

## Prerequisites

- **Node.js** 20+ (LTS recommended)
- **npm** 9+
- **Git**
- **PostgreSQL** (only if using PostgreSQL locally/production)
- **Rust/Cargo** (only if running the optional Rust attachment service)

## Local Development

Run commands from the repository root.

### 1) Install dependencies

```bash
npm install
```

For a clean lockfile install:

```bash
npm ci
```

### 2) Configure environment

Copy the example env file and edit `.env`:

```bash
# Windows PowerShell
Copy-Item .env.example .env

# macOS/Linux
cp .env.example .env
```

For local SQLite development, set:

```env
DATABASE_URL="file:./dev.db"
```

Set required secrets in `.env` (replace placeholder values):

- `SESSION_SECRET` — at least 32 characters
- `FLAG_ENCRYPTION_KEY` — 64-character hex string (256-bit)
- `FLAG_HMAC_PEPPER` — at least 32 characters

> **Do not commit `.env` or real secrets.**

### 3) Build shared package and prepare SQLite database

```bash
npm run -w packages/shared build
npm run db:generate:sqlite
npm run db:push:sqlite
npm run db:seed
```

`npm run db:seed` is optional; run it only if you want initial seed data.

### 4) Start the API (Terminal 1)

```bash
npm run dev:api
```

Default API: `http://127.0.0.1:4000`

### 5) Start the web app (Terminal 2)

```bash
npm run dev:web
```

Default web: `http://localhost:5173`  
The Vite dev server proxies `/api` requests to `http://localhost:4000`.

## Environment Configuration

See `.env.example` for the full list. Important values:

| Variable | Description |
|---|---|
| `NODE_ENV` | `development`, `test`, or `production` |
| `PORT` / `HOST` | API bind port/host |
| `CORS_ORIGIN` | Allowed frontend origin(s), comma-separated |
| `DATABASE_URL` | PostgreSQL URL or SQLite `file:` URL |
| `SESSION_SECRET` | Session signing secret (32+ chars) |
| `FLAG_ENCRYPTION_KEY` | 64-char hex key for flag encryption |
| `FLAG_HMAC_PEPPER` | Pepper for flag hashing/HMAC (32+ chars) |
| `UPLOAD_DIR` | Attachment storage directory (persistent in production) |
| `MAX_ATTACHMENT_BYTES` | Max attachment upload size |
| `RUST_ATTACHMENT_URL` | Optional Rust attachment service URL |
| `ALLOW_TS_ATTACHMENT_FALLBACK` | Whether TS attachment fallback is allowed |

## Scripts and Operations

Run from repository root unless noted.

### Development

```bash
npm run dev:api                 # Start API in watch mode
npm run dev:web                 # Start Vite web dev server
```

### Build

```bash
npm run build                      # Build shared + API + web
npm run build:shared               # Build shared package only
npm run build:api                  # Build API (TypeScript -> apps/api/dist)
npm run build:web                  # Build web (TypeScript + Vite -> apps/web/dist)
```

### Production Start

```bash
npm run build                      # Build all workspaces first
npm run start:api                  # Start API from apps/api/dist/server.js
```

> The web app is a static build (`apps/web/dist`). In production, serve it with Nginx/Caddy and proxy `/api` to the API. `npm --workspace=apps/web run preview` is for local preview only, not public hosting.

### Typecheck

```bash
npm run typecheck --workspace=apps/api
npm run typecheck --workspace=apps/web
```

### Tests

```bash
npm run test:api                   # Run API tests (Vitest)
```

> API tests require a correctly configured test database/environment. Do not run migrations/reset/seed against production data.

### Admin and User Management

```bash
npm --workspace=apps/api run admin:create -- --username <u> --email <e> --password <p> [--display-name <n>]
npm --workspace=apps/api run admin:promote -- --email <e>   # or --username <u>
npm --workspace=apps/api run admin:list -- --limit 50
npm --workspace=apps/api run admin:delete -- --email <e> --confirm <username>
```

> `admin:delete` is destructive and requires `--confirm <username>`. Use it to remove test accounts before public deployment.

### Database (SQLite evaluation)

```bash
npm run db:sync:sqlite             # Sync SQLite schema from Prisma schema
npm run db:generate:sqlite         # Generate Prisma Client for SQLite schema
npm run db:push:sqlite             # Push SQLite schema to DB
```

### Database (PostgreSQL)

```bash
npm run db:generate:pg             # Generate Prisma Client for PostgreSQL schema
npm run db:migrate:pg              # Run Prisma dev migration (local/dev)
npm run db:seed                    # Seed database (review before use)
```

For production deployments, use `prisma migrate deploy` with the PostgreSQL schema instead of development migration flows:

```bash
npx prisma migrate deploy --schema=apps/api/prisma/schema.prisma
```

## Production Deployment

Read **`PUBLIC_DEPLOYMENT_CHECKLIST.md`** before exposing the app publicly. This section is the minimal technical deploy flow; the checklist covers security/ops/CTF readiness.

### 1. Prepare infrastructure

- A Linux VPS (or equivalent) with Node.js 20+, PostgreSQL, and persistent disk for uploads.
- A domain name and DNS pointing to the server.
- Reverse proxy with TLS (Caddy or Nginx + Let's Encrypt).
- Firewall: expose only `80/443` (and SSH from trusted IPs).

### 2. Configure environment

Create `.env` on the server (do not commit it). Use `.env.example` as a template and set production values:

```bash
NODE_ENV=production
PORT=4000
HOST=127.0.0.1
TRUST_PROXY=true
CORS_ORIGIN=https://ctf.yourdomain.com
DATABASE_URL="postgresql://USER:PASSWORD@DB_HOST:5432/strawlabs?schema=public"
SESSION_SECRET="<64+ random hex chars>"
FLAG_ENCRYPTION_KEY="<64 hex chars / 32-byte key>"
FLAG_HMAC_PEPPER="<64+ random hex chars>"
UPLOAD_DIR="/var/lib/strawlabs/uploads"
RUST_INTERNAL_TOKEN="<strong random token if using Rust service>"
ALLOW_TS_ATTACHMENT_FALLBACK=false
```

The API refuses to start in production with known default/example secrets, SQLite `DATABASE_URL`, or localhost `CORS_ORIGIN`.

### 3. Build and migrate

```bash
npm ci
npm run build
npm run db:generate:pg
npx prisma migrate deploy --schema=apps/api/prisma/schema.prisma
npm run db:seed   # optional: roles/categories/achievements/default settings
```

Create the first admin (after roles exist):

```bash
npm --workspace=apps/api run admin:create -- --username admin --email admin@yourdomain.com --password "StrongPasswordHere"
```

### 4. Start the API (process manager)

**PM2 example** (`deploy/ecosystem.config.cjs`):

```bash
pm2 start deploy/ecosystem.config.cjs
pm2 save
pm2 startup
```

**systemd example** (`/etc/systemd/system/strawlabs-api.service`):

```ini
[Unit]
Description=StrawLabs API
After=network.target

[Service]
Type=simple
User=strawlabs
WorkingDirectory=/opt/strawlabs
EnvironmentFile=/opt/strawlabs/.env
ExecStart=/usr/bin/node apps/api/dist/server.js
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
```

Then:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now strawlabs-api
```

### 5. Serve web + proxy API

Serve `apps/web/dist` as static files and proxy `/api/*` to `http://127.0.0.1:4000`.

**Caddy example** (simple HTTPS):

```caddy
ctf.yourdomain.com {
  encode gzip
  handle /api/* {
    reverse_proxy 127.0.0.1:4000
  }
  handle {
    root * /opt/strawlabs/apps/web/dist
    try_files {path} /index.html
    file_server
  }
}
```

**Nginx example** (snippet):

```nginx
server {
  listen 443 ssl http2;
  server_name ctf.yourdomain.com;
  # ssl_certificate / ssl_certificate_key ...

  root /opt/strawlabs/apps/web/dist;
  index index.html;

  location /api/ {
    proxy_pass http://127.0.0.1:4000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
  }

  location / {
    try_files $uri /index.html;
  }
}
```

### 6. Post-deploy checks

- Confirm HTTPS, login/logout, CSRF-protected actions, registration, challenge submit, scoreboard, admin settings.
- Confirm `TRUST_PROXY=true` and secure cookies work behind proxy.
- Set up DB/upload backups and a restore test.
- Review `PUBLIC_DEPLOYMENT_CHECKLIST.md` before opening registration publicly.

## Optional Rust Attachment Service

The `services/rust` directory contains an optional attachment processor. See `services/rust/README.md` for Rust-specific setup. If not using Rust, configure the API according to your environment and fallback policy (`ALLOW_TS_ATTACHMENT_FALLBACK`).

## Security Notes

- Never commit `.env`, secrets, local DB files, or uploaded attachments.
- Use strong random production secrets (replace all `.env.example` placeholders).
- Run behind HTTPS in production.
- Review CORS, cookie, CSRF, rate-limit, and attachment-handling settings before deployment.

### Two-factor authentication (MFA)

Users can enable TOTP-based MFA from **Account Settings → Account Security** (`/account/security`).

- Enrollment requires the account password, then a valid 6-digit code from an authenticator app (QR code or manual setup key).
- Sign-in becomes two-step: `POST /api/v1/auth/login` returns `{ mfaRequired: true, challengeToken }` without issuing a session cookie, and `POST /api/v1/auth/login/mfa` verifies either a TOTP code or a single-use recovery code before creating the session.
- Each login challenge expires after 5 minutes and locks after 5 invalid codes. TOTP codes are single-use per time step (replay is rejected).
- Enabling MFA returns 10 single-use recovery codes once; they can be regenerated or MFA disabled only with the password plus a valid TOTP or recovery code.
- TOTP secrets are stored encrypted at rest with AES-256-GCM using `FLAG_ENCRYPTION_KEY`; recovery codes are stored as keyed HMAC hashes. Rotating `FLAG_ENCRYPTION_KEY` requires affected users to re-enroll in MFA.
- All MFA lifecycle events are written to the audit log (`AUTH_MFA_*`).
