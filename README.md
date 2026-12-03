# StrawLabs

StrawLabs is a Capture The Flag (CTF) competition platform built as a TypeScript monorepo. It includes a React/Vite web frontend, a Fastify API backend, Prisma database schemas (PostgreSQL primary, SQLite evaluation fallback), and an optional Rust attachment-processing microservice.

## Tech Stack

- **Web:** React 18, Vite, TypeScript, React Router
- **API:** Fastify, TypeScript, Prisma
- **Database:** PostgreSQL (production/default schema) or SQLite (local/academic evaluation)
- **Shared:** `@strawlabs/shared` workspace for shared schemas/types
- **Optional service:** Rust attachment processor (`services/rust`) with TypeScript fallback support

## Repository Structure

```text
.
├── apps/
│   ├── api/                # Fastify API, Prisma schemas, tests
│   └── web/                # React + Vite frontend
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

## Quick Start (Local Development, SQLite)

Run commands from the repository root: `D:\openCboy\strawlabs` (or your clone path).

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

## Environment Variables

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

## Common Commands

Run from repository root unless noted.

### Development

```bash
npm run dev:api                 # Start API in watch mode
npm run dev:web                 # Start Vite web dev server
```

### Build

```bash
npm run -w packages/shared build   # Build shared package
npm run -w apps/api run build      # Build API (TypeScript)
npm run -w apps/web run build      # Build web (TypeScript + Vite)
```

### Typecheck

```bash
npm run -w apps/api run typecheck  # API typecheck
npm run -w apps/web run typecheck  # Web typecheck
```

### Tests

```bash
npm run test:api                   # Run API tests (Vitest)
```

> API tests require a correctly configured test database/environment. Do not run migrations/reset/seed against production data.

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

## Production / Hosting Notes

This app is easiest to host with **same-origin** routing (frontend served from same domain as `/api` proxied to the API). The web client uses relative `/api/...` paths.

A minimal production setup:

1. Provision PostgreSQL and persistent storage for `UPLOAD_DIR`.
2. Set production env vars and strong secrets.
3. Build shared, web, and API.
4. Run `db:generate:pg` and `prisma migrate deploy`.
5. Start API: `node apps/api/dist/server.js`.
6. Serve `apps/web/dist` via Nginx/Caddy and proxy `/api` to the API.
7. Enable HTTPS and set `CORS_ORIGIN` to your frontend origin.

For “fully free + persistent uploads as-is”, a single always-free VPS (e.g. Oracle Cloud Always Free, subject to availability/terms) is generally the most practical option. Free PaaS splits may have cold starts and ephemeral disks unless you add object storage integration.

## Optional Rust Attachment Service

The `services/rust` directory contains an optional attachment processor. See `services/rust/README.md` for Rust-specific setup. If not using Rust, configure the API according to your environment and fallback policy (`ALLOW_TS_ATTACHMENT_FALLBACK`).

## Security

- Never commit `.env`, secrets, local DB files, or uploaded attachments.
- Use strong random production secrets (replace all `.env.example` placeholders).
- Run behind HTTPS in production.
- Review CORS, cookie, CSRF, rate-limit, and attachment-handling settings before deployment.
