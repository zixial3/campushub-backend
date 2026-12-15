# AGENTS.md — CampusHub

Rules for any AI coding agent working in this repository. They are
constraints, not suggestions: if a request conflicts with one, say so and
propose a compliant alternative instead of breaking it silently.

CampusHub is a campus resource reservation system: an Express + MongoDB API
in `src/`, a React client in `client/`, and the API types both share in
`shared/`. **`docs/openapi.yaml` is the authoritative contract**; code
follows the spec, never the reverse. History lives in `git log`; this file
holds only current rules. `.ignore` keeps lockfiles, build output, and logs
out of agent search.

## 1. Stack and dependencies

| Area            | Allowed                                                                                                                                                                         |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Backend         | TypeScript (`.ts` only), Node.js, Express, Mongoose + MongoDB, dotenv, `jsonwebtoken`                                                                                           |
| Backend tooling | `typescript` 5.x, `ts-node`, `@types/*`, `eslint` + `typescript-eslint` + `eslint-plugin-security`, `prettier`, `nodemon`; `@redocly/cli` via pinned `npx` (`npm run lint:api`) |
| Backend testing | `jest` + `ts-jest`, `supertest`, `mongodb-memory-server`                                                                                                                        |
| E2E testing     | `@playwright/test` (Chromium, Firefox, WebKit), Gherkin scenarios in `e2e/scenarios/`                                                                                           |
| Client          | React function components, Vite + `@vitejs/plugin-react`, CSS Modules, `oxlint`                                                                                                 |

- **No new dependencies** without asking first and saying why the platform
  or an allowed package cannot do it. Client packages go in
  `client/package.json`, never the root one.
- Never: raw `.js` in `src/`, axios (use `fetch`), lodash, moment,
  body-parser, another ORM or HTTP framework, raw MongoDB driver calls, or a
  client state library, router, UI kit, or Tailwind.
- Keep `typescript` at 5.x in the backend: `typescript-eslint` does not
  support 7.x, and 7.x removed `"moduleResolution": "node"`.

## 2. Shared contract — `shared/contract.ts`

- The **only** declaration of the API's data types (`components/schemas`),
  their enum values, and the type guards both sides need. Backend and
  client import from it; never redeclare a contract type elsewhere.
- Field names match the spec exactly. Change the spec first, then this file.
- No imports and no runtime dependencies, so both builds can compile it.
- Backend-only types (parsed query params, validated input) live in
  `src/types/`; client-only types live next to the code that uses them.

## 3. Backend architecture — `src/`

```
Route -> Controller -> Service -> Repository -> Model
             |
             +-> Validator (pure input parsing)
```

Never skip a layer or call back up the chain.

- **Routes** (`routes/`): map paths to named controller functions, wrapped
  in `asyncHandler`. No inline handlers, logic, or `try/catch`.
- **Controllers** (`controllers/`): parse `req` with a validator, call one
  service function, send the response with `HttpStatus` constants. Never
  import models or catch errors; rejections reach `errorHandler`.
- **Validators** (`validators/`): `(input: unknown) => TypedDto`, throwing
  `ValidationError`. Implement the spec's schema, including
  `additionalProperties: false`. No Express, no I/O.
- **Services** (`services/`): all business rules, including the
  double-booking rule and the status transitions (`ALLOWED_FROM`). No
  Express imports or HTTP status codes. Throw domain errors from `errors/`.
- **Repositories** (`repositories/`): Mongoose access behind Promise-based
  interfaces. They supply atomicity, not rules: the service runs its
  double-booking check-then-insert inside `runExclusive(resourceId, work)`
  (a per-resource `ResourceLock`, because standalone MongoDB has no
  multi-document transactions). A check-then-insert outside `runExclusive`
  is a race. Status changes use one conditional write (`updateStatusIf`).
  A malformed ObjectId means "not found"; never let it reach Mongoose as a
  `CastError` 500.
- **Models** (`models/`): schema plus its `I`-prefixed interface, indexes,
  and schema-level validation only.
- **Auth** (`middleware/auth.ts`, `services/auth.service.ts`): every
  reservation route runs `authenticate` (HS256 JWT, pinned algorithm,
  `iss`/`aud`/`exp` required) and then one authorization rule. The caller's
  identity comes from `getAuth(req)`, **never** from the body, path, or query.
  Ownership is read from the database. New protected routes must declare
  `security: [bearerAuth]` in the spec and get an IDOR test. Tokens for local
  use: `npm run token -- <userId> [--role admin]`; `JWT_SECRET` (32+ chars) is
  required to start.
- **Sanitization** (`middleware/sanitize.ts`, global): bodies and queries with
  `$`, dotted, or prototype keys are rejected. It is defense in depth;
  validators remain the primary type check.
- **Errors**: `middleware/errorHandler.ts` is the one place that maps domain
  errors to HTTP status codes and `ErrorResponse { code, message }`.
- Seed data lives in `src/scripts/seed.ts`; `npm run seed` resets the
  database with fixed ObjectIds. Scripts set `process.exitCode`;
  `process.exit()` is only allowed in `src/server.ts`.
- Config comes from `process.env` in `src/config/` only. Never commit `.env`;
  mirror new variables into `.env-example`.

## 4. Client architecture — `client/src/`

- `api/campushubApi.ts` is the only module that calls `fetch`. Non-2xx
  responses throw `ApiError` with the HTTP status and `ErrorResponse.code`;
  UI branches on `code`, never on message text. `api/guards.ts` checks
  responses against the contract at runtime.
- `hooks/` owns all async and server state. `useReservations.ts` holds a
  user's reservations, cancellation, and creation; `useBookingForm.ts` holds
  the booking form's state; `useApiQuery.ts` is the shared fetch-on-mount
  primitive. Components never call `api/` directly.
- `components/` render state and raise events. Keep a component under about
  150 lines; move state and handlers into a hook before it grows past that.
- Every async flow exposes `isLoading` and `error` and clears loading on
  every exit path. Fetching effects abort on cleanup.
- Each exported component has an exported `Props` interface and an
  explicit return type. One CSS Module per component; tokens live in
  `index.css`.
- `/api` is proxied by the Vite dev server (and by Nginx in Docker Compose),
  so those setups are same-origin. In production the client calls the API's
  full URL (`VITE_API_BASE_URL`), and the API allows it through CORS.

## 5. Code standards (both sides)

- No `any`, `as any`, `@ts-ignore`, or non-null `!`. Use `unknown` and
  narrow. Never loosen `strict` compiler flags to make code compile.
- Explicit parameter and return types on every function.
- `async`/`await` only; every promise is awaited or explicitly handled. No
  empty `catch {}`.
- Named exports only (tool configs such as `vite.config.ts` excepted).
- Date-times are RFC 3339: input carries an explicit offset, and output and
  requests use `toISOString()`.
- Keep functions under about 40 lines. Comment _why_, not _what_. No
  generated-by banners.
- Multi-tenancy is still deferred (single campus). When it lands, `tenantId`
  comes from the authenticated token, never from request input; until then,
  do not add or fake it.

## 6. Workflow

- Before coding, say which layers you will touch. After coding, run the
  checks and report real results:
  - backend: `npm run typecheck`, `npm run lint`, `npm run test:unit` while
    iterating, and `npm test` (Jest with coverage, then Playwright) before
    committing; `npm run lint:api` after a spec change
  - client: `npm run build` (type-checks) and `npm run lint` in `client/`
- Tests live in `src/**/__tests__/*.test.ts` and run against the in-memory
  MongoDB from `src/test/` (one database per Jest worker, wiped after every
  test). Exercise the real repositories and lock; mock only to inject a
  failure. `npm run test:coverage` enforces 80% statements, branches, functions, and
  lines on the whole backend and again on `src/services/` and
  `src/controllers/`.
- Write tests adversarially: boundaries (1 ms either side), concurrency, and
  bad input that bypasses the HTTP validator. Assert the error `code` **and**
  its message, so a test cannot pass because a different rule rejected the
  request. A new test should be shown to fail against the bug it targets.
- E2E (`npm run test:e2e`): `e2e/scenarios/*.feature` holds the Gherkin
  acceptance criteria and `e2e/*.spec.ts` implements them, one test per
  scenario named after it and one `test.step` per Given/When/Then line. A
  sync test fails if the two drift apart. `playwright.config.ts` boots an
  isolated stack: the API on 3100 against an in-memory MongoDB, and Vite on 5173. Locate elements by role, label, or text only; if that is not
  possible, fix the component's semantics instead of adding CSS selectors or
  test IDs. Set up state through the public API, never the database.
- CI (`.github/workflows/ci.yml`) runs on every push and pull request to
  `main`: backend lint, typecheck, and Jest with coverage; client lint and
  build; the Playwright suite in all three browsers; and the dependency audit. When tests fail on a pull request, the
  `auto-fix` job runs `.github/scripts/auto-heal.ts`: a Gemini model
  (`GEMINI_API_KEY` secret, optional `AUTO_HEAL_MODELS` variable) proposes
  find/replace edits to `src/` only, never tests, and a pull request opens
  only if lint, typecheck, and the full suite then pass. Auto-heal pull
  requests are proposals: a human reviews the diff, confirms the bug was
  fixed rather than a test weakened, and records that review in the pull
  request description before merging.
- Security: `npm run lint` includes `eslint-plugin-security` and allows zero
  warnings. Fix findings in `src/`; suppress only with an inline reason, as in
  `docs/security-scan-results.md`. CI's `security` job runs
  `npm audit --audit-level=high` on both lockfiles. Record new findings and
  their fixes in `docs/security-audit.md`.
- Deployment (`docs/deployment.md`): `Dockerfile` (API) and
  `client/Dockerfile` (Nginx) are multi-stage, non-root images built from the
  repo root; `docker-compose.yml` runs the local stack; `render.yaml` defines
  production on Render with MongoDB Atlas. Secrets (`MONGODB_URI`,
  `JWT_SECRET`) stay in `.env` files or the Render dashboard, never in git or
  the images. Cross-origin access is granted only to origins in
  `CLIENT_ORIGIN`. `npm run test:live` verifies the deployed site.
- Conventional Commits (`type(scope): subject`, imperative, under 72
  characters). The body says what changed, why, and which rule here shaped
  it, in a few lines.
- Never push, amend, `reset --hard`, or rebase unless asked. Never use
  `--no-verify`. Do not stage `node_modules/`, `dist/`, or `.env`.
- Run Prettier only on files you changed; running it on a whole directory
  rewrites line endings in untouched files.
- If a rule here is wrong or blocking, say so; this file is maintained, not
  worked around.
