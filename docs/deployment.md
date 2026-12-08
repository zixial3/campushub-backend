# Deployment

CampusHub runs as three parts: a React static site, an Express API, and
MongoDB. Locally they run in Docker Compose; in production they run on Render
(static site plus a Docker web service), backed by MongoDB Atlas.

## Live production

| What                  | URL                    |
| --------------------- | ---------------------- |
| Live application      | _pending first deploy_ |
| Live API health check | _pending first deploy_ |

Live end-to-end confirmation: _pending first deploy_ (see
[Verify the live deployment](#verify-the-live-deployment)).

```
Browser ──HTTPS──> Render static site (React bundle)
   │
   └──HTTPS + Bearer token──> Render web service (Docker: Express API) ──TLS──> MongoDB Atlas
        CORS: only the static site's origin is allowed
```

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

The cluster is an M0 (free) cluster on AWS `us-east-1`, the same region as the
Render service. Its database user has read/write access to `campushub` only.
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
