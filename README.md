# krikotrip-backend

REST API for the KrikoTrip customer site and super admin panel. Express 5 + TypeScript on Bun, Drizzle ORM, Neon Postgres, Neon Auth and Neon Object Storage.

The architecture, data model and API contract live in the workspace [`docs/ARCHITECTURE.md`](../docs/ARCHITECTURE.md); the module-by-module build order and progress live in [`docs/EXECUTION_PLAN.md`](../docs/EXECUTION_PLAN.md).

## Prerequisites

- Bun 1.4+
- Neon CLI (`neon --version`), signed in with `neon login`

## Setup

```bash
bun install
neon env pull
```

`neon env pull` writes the Neon-managed variables (`DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `NEON_AUTH_BASE_URL`, `NEON_AUTH_JWKS_URL`, `AWS_*`) into `.env.local`. Add the app settings listed in `.env.example` (`CORS_ALLOWED_ORIGINS`, `STORAGE_PUBLIC_BUCKET`, `STORAGE_PRIVATE_BUCKET`, …) to the same file. Bun loads it automatically. Never commit it.

The project is linked through `.neon` (org, project, branch) and its services are declared in `neon.ts` (Neon Auth plus the `krikotrip-public` and `krikotrip-private` buckets). Preview infrastructure changes with `neon config plan` and apply them with `neon deploy`.

## Scripts

| Command | Purpose |
|---|---|
| `bun dev` | Start the API with watch mode on `PORT` (default 4000) |
| `bun start` | Start the API |
| `bun run build` / `bun run typecheck` | Type-check |
| `bun run lint` | ESLint |
| `bun test` | Tests |
| `bun run db:generate` | Generate a SQL migration from `src/db/schema` |
| `bun run db:migrate` | Apply migrations (uses `DATABASE_URL_UNPOOLED`) |
| `bun run db:studio` | Drizzle Studio |

## Database Roles

- `neondb_owner`: Database owner role used for DDL migrations (`DATABASE_URL_UNPOOLED`) and administrative bootstrap.
- `krikotrip_app`: Least-privilege role used for application queries (`DATABASE_URL` via connection pooler). Restricted to DML (`SELECT`, `INSERT`, `UPDATE`, `DELETE`) on `public` schema tables, `USAGE` on sequences, and `SELECT` on `neon_auth."user"`, with `statement_timeout = 10s`. DDL statements are blocked.

## Health

- `GET /health/live` — process is up
- `GET /health/ready` — database, Neon Auth JWKS and both storage buckets are reachable
