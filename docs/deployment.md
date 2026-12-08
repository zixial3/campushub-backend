# Deployment

CampusHub runs as three parts: a React static site, an Express API, and
MongoDB. Locally they run in Docker Compose; in production they run on Render
(static site plus a Docker web service), backed by MongoDB Atlas.

## Live production

| What                  | URL                                                      |
| --------------------- | -------------------------------------------------------- |
| Live application      | https://campushub-zixial3.onrender.com                   |
| Live API health check | https://campushub-api-zixial3.onrender.com/api/v1/health |

Both run on Render's free tier. After about 15 idle minutes the API sleeps,
and the first request can take up to a minute to wake it.

```
Browser ──HTTPS──> Render static site (React bundle)
   │
   └──HTTPS + Bearer token──> Render web service (Docker: Express API) ──TLS──> MongoDB Atlas
        CORS: only the static site's origin is allowed
```

### Live end-to-end confirmation (2026-12-07)

`npm run test:live` passed 2/2 against the public URLs in Chromium:

1. The API granted CORS to the live frontend and refused another origin.
2. A student signed in on the public site with a production token, booked
   Study Room 302 for 10:00 to 11:00, saw the PENDING confirmation and the
   booking in "My bookings", then cancelled it.

```
$ npm run test:live
  ok 1 [chromium] › e2e/live/production.spec.ts › the live API grants CORS to the live frontend only (581ms)
  ok 2 [chromium] › e2e/live/production.spec.ts › a student creates a reservation through the live web interface (5.5s)
  2 passed (6.7s)
```

Checked by hand with curl the same day:

- `GET /api/v1/health` returned
  `{"status":"ok","service":"campushub-backend",...}`.
- `GET /api/v1/resources` returned the 5 resources that `SEED_IF_EMPTY`
  inserted into the empty Atlas database on first start.
- A preflight from `https://campushub-zixial3.onrender.com` got `204` with
  `Access-Control-Allow-Origin` set to that origin.
- A preflight from `https://evil.example.com` got no
  `Access-Control-Allow-*` headers, so the browser blocks it.

## Local: Docker Compose

```bash
cp .env-example .env    # then set JWT_SECRET (32+ random characters)
docker compose up --build
```

| Service  | URL                                 | Notes                                                                                        |
| -------- | ----------------------------------- | -------------------------------------------------------------------------------------------- |
| frontend | http://localhost:3000               | Nginx serves the bundle and proxies `/api` to the backend, so the browser stays same-origin. |
| backend  | http://localhost:5000/api/v1/health | `NODE_ENV=production`; seeds the 5 resources into an empty database (`SEED_IF_EMPTY`).       |
| mongo    | `127.0.0.1:27017` (host only)       | Data persists in the `mongo-data` volume.                                                    |

Start order is enforced by health checks: mongo, then backend, then frontend.
To sign in, issue a token inside the backend container and paste it into
**Access token**:

```bash
docker compose exec backend node dist/src/scripts/issue-token.js alice
```

`docker compose down` stops the stack; add `-v` to also delete the database
volume.

## Images

| Image  | Dockerfile          | Build                                                     | Result                                                                                                                                                                                                              |
| ------ | ------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API    | `Dockerfile`        | `docker build -t campushub-backend .`                     | Multi-stage: `node:22-alpine` compiles TypeScript, then a runtime stage holds only `dist/` and production dependencies (`npm ci --omit=dev`), runs as the non-root `node` user, with a `HEALTHCHECK`. About 264 MB. |
| Client | `client/Dockerfile` | `docker build -f client/Dockerfile -t campushub-client .` | Multi-stage: Vite build, then `nginx-unprivileged` (non-root, port 8080) with SPA fallback and security headers. About 82 MB. The context is the repo root because the client imports `../shared`.                  |

Choices that differ from the lab text:

- **`node:22-alpine`, not `node:20-alpine`:** Node 20 reached end-of-life in
  April 2026, and 22 is what the project is developed and tested on.
- **`npm ci --omit=dev`, not `--only=production`:** `--only` is deprecated.
- **`--ignore-scripts`:** skips `mongodb-memory-server`'s ~100 MB mongod
  download, which only the tests use.

## Production: Render + MongoDB Atlas

`render.yaml` is a Render Blueprint that defines both services.

| Service                 | Type                                      | Config                                                                                                                 |
| ----------------------- | ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `campushub-api-zixial3` | Docker web service, free plan, `virginia` | Built from `Dockerfile`; health check `/api/v1/health`; Render injects `PORT`.                                         |
| `campushub-zixial3`     | Static site                               | `cd client && npm ci && npm run build`, publishing `client/dist`, with a rewrite to `index.html` and security headers. |

### Environment variables

| Variable            | Service     | Value                                               | Where it is set                                                                                   |
| ------------------- | ----------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `NODE_ENV`          | API         | `production`                                        | `render.yaml`                                                                                     |
| `MONGODB_URI`       | API         | Atlas connection string                             | Render dashboard (`sync: false`, never in git)                                                    |
| `JWT_SECRET`        | API         | 32+ random characters                               | Render dashboard (`sync: false`); a local copy is kept in the git-ignored `.env.production.local` |
| `CLIENT_ORIGIN`     | API         | `https://campushub-zixial3.onrender.com`            | `render.yaml`                                                                                     |
| `SEED_IF_EMPTY`     | API         | `true`                                              | `render.yaml`                                                                                     |
| `VITE_API_BASE_URL` | Static site | `https://campushub-api-zixial3.onrender.com/api/v1` | `render.yaml` (baked in at build time)                                                            |

### CORS

The static site and the API are different origins, so the API answers CORS
only for the origins in `CLIENT_ORIGIN` (`src/middleware/cors.ts`):

- Allowed origins are matched exactly, so look-alike hosts and `http://` are
  refused.
- Preflights are answered before authentication.
- `Vary: Origin` is set on every response.
- Credentials mode is off: tokens travel in the `Authorization` header, not
  cookies.

Docker Compose needs no CORS, because its Nginx proxies `/api`.

### Atlas

The database lives on an existing M0 (free) cluster on AWS `us-west-2`
(Oregon), next to other course databases. CampusHub uses only the `campushub`
database, and its own database user has read/write access to that database
and nothing else.

The API runs in Render's `virginia` region, so each query crosses the country
(roughly 70 ms per round trip). That is acceptable at this scale. Moving the
API to Render's `oregon` region would remove the delay, but Render cannot
change a service's region, so it would mean recreating the service.

Network access allows `0.0.0.0/0`, because Render's free tier has no static
outbound IPs; the database user's credentials and TLS still apply.

## Verify the live deployment

```bash
curl https://campushub-api-zixial3.onrender.com/api/v1/health
npm run test:live
```

`npm run test:live` (`playwright.live.config.ts`) needs `.env.production.local`
with the production `JWT_SECRET`. In a real browser it:

1. waits for the API, since the free tier sleeps when idle and the first
   request can take a minute;
2. checks that the API grants CORS to the live site and not to another origin;
3. signs in on the public site with a production token;
4. books Study Room 302, then checks the PENDING confirmation and the booking
   in "My bookings";
5. cancels the booking, so nothing active is left behind.

## Operations

- **Tokens for the live site:**
  `JWT_SECRET=<value from .env.production.local> npm run token -- <userId>`.
  There is no login service yet (see `docs/security-audit.md`).
- **Rotating `JWT_SECRET`:** update it in the Render dashboard (the service
  redeploys) and in `.env.production.local`. Existing tokens stop working.
- **Deploys:** pushing to `main` redeploys both services (Render auto-deploy).
- **Cold starts:** free instances spin down after about 15 idle minutes.
