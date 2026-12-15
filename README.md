# CampusHub

CampusHub is a campus resource reservation system. Students browse shared
spaces and equipment (study rooms, labs, 3D printers, laser cutters) and book
time slots. The system guarantees that no two active bookings overlap.

It was built over CS 5500 (Labs 1–12) with an AI coding agent working under
the rules in [`AGENTS.md`](AGENTS.md). The agent wrote the code; the human
role was to define the architecture, steer the agent, and audit every change.
See [`docs/prompt-trajectory-report.md`](docs/prompt-trajectory-report.md).

| Live system        | URL                                                                          |
| ------------------ | ---------------------------------------------------------------------------- |
| Application        | https://campushub-zixial3.onrender.com                                       |
| API health check   | https://campushub-api-zixial3.onrender.com/api/v1/health                     |
| Screencast (5 min) | _link added after recording_                                                 |
| Release            | [`v1.0.0`](https://github.com/zixial3/campushub-backend/releases/tag/v1.0.0) |

> Render's free tier sleeps after about 15 idle minutes. The first request
> after that can take up to a minute while the API wakes up.

## What it does

- **Browse resources** with type, capacity, location and availability.
- **Book a time slot.** New bookings start as `PENDING`. Overlapping
  bookings are rejected with `409 RESERVATION_CONFLICT`, including under
  concurrent requests. Back-to-back slots are allowed.
- **My bookings**: a signed-in student sees their reservations and can
  cancel them, which frees the slot. Admins can confirm bookings.
- **Security**: reservation routes require a signed JWT, and the caller's
  identity comes from the token, never from the request body. Students can
  only read and cancel their own bookings. Input is validated against the
  OpenAPI contract and sanitized against NoSQL operator injection.

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI["React client<br/>components → hooks → api/campushubApi.ts"]
  end
  subgraph API["Express API (src/)"]
    R[Routes] --> C[Controllers] --> S[Services] --> Repo[Repositories] --> M[Mongoose models]
    C --> V[Validators]
    MW["Middleware: CORS, sanitize,<br/>JWT auth, error handler"]
  end
  DB[(MongoDB)]
  Shared["shared/contract.ts<br/>(types from docs/openapi.yaml)"]

  UI -- "HTTPS + Bearer token<br/>/api/v1" --> MW --> R
  M --> DB
  Shared -.-> UI
  Shared -.-> C
```

- **`docs/openapi.yaml` is the source of truth.** `shared/contract.ts`
  declares its types once, and both the API and the client import them.
- **Strict layering in the API.** Each layer calls only the next one
  ([`AGENTS.md` §3](AGENTS.md#3-backend-architecture--src)):
  - Routes map paths only.
  - Controllers handle HTTP only.
  - Services hold every business rule, including the double-booking rule
    and the status transitions.
  - Repositories own database access and atomicity. A per-resource lock
    serializes the check and the insert, so overlapping bookings cannot race.
- **Typed client.** Only `client/src/api/campushubApi.ts` calls `fetch`.
  It checks responses against the contract at runtime. Hooks own all
  server state, and components only render.

Production runs on Render and MongoDB Atlas:

```
Browser ──> Render static site (React bundle, CDN)
   └──────> Render web service (Docker: Express API) ──TLS──> MongoDB Atlas
            CORS allows only the static site's origin
```

## Repository layout

| Path                              | Contents                                                             |
| --------------------------------- | -------------------------------------------------------------------- |
| `src/`                            | Express API: routes, controllers, services, repositories, models     |
| `client/`                         | React + Vite frontend ([`client/README.md`](client/README.md))       |
| `shared/contract.ts`              | API types shared by both sides                                       |
| `e2e/`                            | Gherkin scenarios and the Playwright suite (`e2e/live/`: production) |
| `docs/`                           | OpenAPI spec, deployment, security audit, prompt trajectory report   |
| `Dockerfile`, `client/Dockerfile` | Production images (multi-stage, non-root)                            |
| `docker-compose.yml`              | Local stack: MongoDB + API + Nginx frontend                          |
| `render.yaml`                     | Render Blueprint for production                                      |
| `.github/workflows/ci.yml`        | CI: lint, typecheck, tests, E2E, client build, dependency audit      |

## Run locally

Both options need a `JWT_SECRET` of at least 32 characters. Generate one:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

### Option A: Docker (recommended)

You need Docker Desktop. Nothing else needs to be installed.

```bash
cp .env-example .env          # paste the generated JWT_SECRET into .env
docker compose up --build
```

| Service | URL                                 |
| ------- | ----------------------------------- |
| App     | http://localhost:3000               |
| API     | http://localhost:5000/api/v1/health |
| MongoDB | `127.0.0.1:27017`                   |

The API seeds the 5 sample resources into the empty database. To sign in,
issue a token and paste it into **Access token** in the app:

```bash
docker compose exec backend node dist/src/scripts/issue-token.js alice
```

Stop the stack with `docker compose down` (add `-v` to delete the data).

### Option B: Node.js

You need Node.js 22+ and a MongoDB server on `127.0.0.1:27017`.

```bash
npm ci
cp .env-example .env          # paste the generated JWT_SECRET into .env
npm run seed                  # reset MongoDB to the sample resources
npm run dev                   # API on http://localhost:3000 (auto-reload)
```

In a second terminal:

```bash
cd client
npm ci
npm run dev                   # app on http://localhost:5173, proxies /api
```

To get a token for signing in, run `npm run token -- alice`. Add
`--role admin` to get an admin token, which can confirm bookings.

## Environment variables

### API (`.env`, see [`.env-example`](.env-example))

| Variable        | Required | Default         | Purpose                                                                 |
| --------------- | -------- | --------------- | ----------------------------------------------------------------------- |
| `JWT_SECRET`    | yes      |                 | HS256 signing key, 32+ characters. The API refuses to start without it. |
| `MONGODB_URI`   | yes      |                 | MongoDB connection string, including the database name                  |
| `PORT`          | no       | `3000`          | HTTP port (Docker uses `5000`; Render injects its own)                  |
| `NODE_ENV`      | no       | `development`   | `production` in Docker and on Render                                    |
| `CLIENT_ORIGIN` | no       | empty           | Comma-separated origins allowed by CORS; empty means same-origin only   |
| `SEED_IF_EMPTY` | no       | `false`         | Insert the sample resources at startup if the collection is empty       |
| `API_PREFIX`    | no       | `/api/v1`       | Mount path of the API                                                   |
| `JWT_ISSUER`    | no       | `campushub`     | Required `iss` claim                                                    |
| `JWT_AUDIENCE`  | no       | `campushub-api` | Required `aud` claim                                                    |

### Client (`client/.env.local`, see [`client/.env.example`](client/.env.example))

| Variable               | Default                 | Purpose                                                                |
| ---------------------- | ----------------------- | ---------------------------------------------------------------------- |
| `VITE_API_BASE_URL`    | `/api/v1`               | API base URL, fixed at build time. Production uses the API's full URL. |
| `CAMPUSHUB_API_ORIGIN` | `http://localhost:3000` | Where the Vite dev server proxies `/api`                               |

Secrets are never committed or baked into images. Locally they live in the
git-ignored `.env`. In production, `MONGODB_URI` and `JWT_SECRET` are set
only in the Render dashboard.

## API

All paths are under `/api/v1`. The full contract is in
[`docs/openapi.yaml`](docs/openapi.yaml).

| Method | Path                          | Auth           | Purpose                                         |
| ------ | ----------------------------- | -------------- | ----------------------------------------------- |
| GET    | `/health`                     | none           | Liveness and uptime                             |
| GET    | `/resources`                  | none           | List resources (filters: `type`, `isAvailable`) |
| POST   | `/reservations`               | student        | Book a slot (`409` on overlap)                  |
| GET    | `/reservations/user/{userId}` | owner or admin | A user's reservations                           |
| PATCH  | `/reservations/{id}/confirm`  | admin          | `PENDING` → `CONFIRMED`                         |
| PATCH  | `/reservations/{id}/cancel`   | owner or admin | Cancel and free the slot                        |

## Testing

```bash
npm test               # everything: Jest with coverage, then Playwright E2E
npm run test:unit      # Jest only (fast, while iterating)
npm run test:e2e       # Playwright only: Chromium, Firefox, WebKit
npm run test:live      # Playwright against production (needs .env.production.local)
```

- **Unit and integration tests (Jest, Supertest).** 172 tests across
  services, routes, auth, CORS and seeding. They run against an in-memory
  MongoDB, use the real repositories and lock, and include concurrency and
  boundary cases.
- **Coverage gate.** At least 80% statements, branches, functions and lines,
  both for the whole backend and again for services and controllers. The
  current total is about 94%.
- **E2E (Playwright).** The Gherkin scenarios in `e2e/scenarios/` run in
  three browsers against an isolated stack: the API with an in-memory
  database, and the Vite dev server.
- **Static checks.** `npm run typecheck` and `npm run lint` (ESLint with
  `eslint-plugin-security`, zero warnings allowed). In `client/`:
  `npm run lint` and `npm run build`.

## CI/CD

[GitHub Actions](https://github.com/zixial3/campushub-backend/actions) runs
on every push and pull request to `main`. Its jobs:

- Backend lint, typecheck, and Jest with coverage.
- Client lint and build.
- The Playwright suite in all three browsers.
- `npm audit --audit-level=high` on both lockfiles.
- **Auto-heal**, only when tests fail on a pull request. A model proposes a
  fix to `src/` (never to tests). A fix pull request opens only if lint,
  typecheck and the suite pass on the patch, and a human still reviews it.

Render redeploys both services on every push to `main`. See
[`docs/deployment.md`](docs/deployment.md).

## Documentation

| Document                                                               | What it covers                                           |
| ---------------------------------------------------------------------- | -------------------------------------------------------- |
| [`AGENTS.md`](AGENTS.md)                                               | Rules every AI agent follows in this repository          |
| [`docs/openapi.yaml`](docs/openapi.yaml)                               | API contract                                             |
| [`docs/deployment.md`](docs/deployment.md)                             | Docker, Render + Atlas, environment, live verification   |
| [`docs/security-audit.md`](docs/security-audit.md)                     | Threat model and audit findings                          |
| [`docs/security-scan-results.md`](docs/security-scan-results.md)       | Static analysis and dependency scan results              |
| [`docs/prompt-trajectory-report.md`](docs/prompt-trajectory-report.md) | How the context file steered the agent across the course |
| [`docs/lab4-steering-log.md`](docs/lab4-steering-log.md)               | Failure loops from the reservation engine work           |
