# Security Audit & Threat Model: CampusHub API

Audit of the Express + MongoDB API (`src/`) and its React client against the
OWASP Top 10 (2021), done for Lab 10. The automated scan output is in
[security-scan-results.md](security-scan-results.md).

**Summary.** The API had **no authentication**: anyone who could reach it could
cancel, confirm, or read any student's reservations and book in anyone's name
(SEC-01 to SEC-05). Input handling was already sound: every field is
type-checked by a validator before it reaches Mongoose, so no NoSQL injection
path was found. All findings rated Critical, High, or Medium are fixed and
covered by regression tests. Remaining risks are listed in section 5.

## 1. Scope and method

| In scope                                                                                                | How it was examined                                                                 |
| ------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `src/routes`, `src/controllers`, `src/services`, `src/validators`, `src/middleware`, `src/repositories` | Manual data-flow review: each request field traced from `req` to the Mongoose query |
| Dependencies (backend and client lockfiles)                                                             | `npm audit`                                                                         |
| Source                                                                                                  | `eslint-plugin-security` (recommended rules)                                        |
| Client token handling                                                                                   | Manual review                                                                       |
| CI auto-heal workflow                                                                                   | Manual review (untrusted model output)                                              |

Severity uses impact × ease of exploitation for this system: a campus booking
service with no payment or personal data beyond a user ID.

## 2. Threat model

**Assets:** reservation records (who holds which room, when), resource
availability, and the integrity of a student's bookings.

**Actors:** an anonymous network client; an authenticated student acting
against other students; an administrator (staff); CI automation.

**Trust boundaries:** browser → Vite proxy → Express (all input untrusted);
Express → MongoDB (only typed, validated values may cross); CI model output →
repository (untrusted until verified and reviewed).

| Entry point                        | Before this audit                        | Threats considered                             |
| ---------------------------------- | ---------------------------------------- | ---------------------------------------------- |
| `GET /resources?type&isAvailable`  | Public                                   | Injection via query, parameter pollution       |
| `POST /reservations`               | **Public; `userId` taken from the body** | Impersonation, injection, mass assignment, DoS |
| `GET /reservations/user/{userId}`  | **Public**                               | IDOR (read another user's bookings)            |
| `PATCH /reservations/{id}/confirm` | **Public**                               | Broken access control (anyone approves)        |
| `PATCH /reservations/{id}/cancel`  | **Public**                               | IDOR (cancel another user's booking)           |
| `GET /health`                      | Public                                   | Information disclosure                         |

## 3. Findings (prioritized)

| ID     | Severity                      | OWASP 2021                                   | Finding                                                                                                                                                             | Status                          |
| ------ | ----------------------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| SEC-01 | **Critical**                  | A07 Identification & Authentication Failures | No authentication on any reservation endpoint; identity was whatever `userId` the caller typed.                                                                     | Fixed                           |
| SEC-02 | **High**                      | A01 Broken Access Control (IDOR)             | `PATCH /reservations/{id}/cancel` cancelled any reservation by ID, so any client could cancel every booking.                                                        | Fixed                           |
| SEC-03 | **High**                      | A01 Broken Access Control (IDOR)             | `GET /reservations/user/{userId}` returned any student's schedule.                                                                                                  | Fixed                           |
| SEC-04 | **High**                      | A01 Broken Access Control                    | `POST /reservations` booked in any `userId`, so a caller could fill another student's schedule or hold resources in their name.                                     | Fixed                           |
| SEC-05 | **Medium**                    | A01 Broken Access Control (RBAC)             | `PATCH .../confirm` had no role check; approval is a staff action.                                                                                                  | Fixed                           |
| SEC-06 | **Medium** (defense in depth) | A03 Injection                                | No central guard against operator (`$`), dotted, or `__proto__` keys. Not exploitable today (see 3.1), but one future route that skips its validator would be open. | Fixed                           |
| SEC-07 | Low                           | A04 Insecure Design                          | No process-level handler for an unhandled rejection or uncaught exception escaping the request pipeline.                                                            | Fixed                           |
| SEC-08 | Low                           | A06 Vulnerable Components / DoS              | `eslint-plugin-security` flagged the date-time regex as ReDoS-prone. Measured linear (1,000,000 digits in 1.43 ms), so a false positive.                            | Hardened                        |
| SEC-09 | Low                           | A06 Vulnerable & Outdated Components         | 27 moderate dev-dependency advisories; 0 high/critical (Mongoose highs fixed in Lab 9).                                                                             | 8 fixed, 19 accepted (dev-only) |

### 3.1 NoSQL injection audit (`src/services/reservation.service.ts`)

Every request value was traced to the query that uses it:

| Input                            | Validation before the service                                                                                                            | Reaches Mongoose as                   |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| `body.resourceId`, `params.id`   | `parseIdentifier`: must be a non-empty string; the repository then requires a valid ObjectId (`isObjectIdOrHexString`), else "not found" | `ObjectId` / hex string               |
| `body.userId`, `params.userId`   | `parseIdentifier`: string, 1–128 characters, no whitespace                                                                               | `string`                              |
| `body.startTime`, `body.endTime` | `parseDateTime`: strict RFC 3339 with offset and calendar checks                                                                         | `Date`                                |
| `query.type`                     | Must be one string (arrays rejected); unknown types short-circuit to `[]`                                                                | `string` from the `ResourceType` enum |
| `query.isAvailable`              | Exactly `"true"` or `"false"`                                                                                                            | `boolean`                             |
| Status transitions               | Never from input: `ALLOWED_FROM` constants                                                                                               | `string[]` constants                  |

An operator object such as `{"userId": {"$ne": null}}` can never reach a
query, because every validator rejects non-string values with 400. Two extra
facts close other routes in:

- Express 5's default ("simple") query parser does not expand `type[$ne]=x`
  into an object.
- `rejectUnknownKeys` blocks mass assignment: `{"status": "CONFIRMED"}` is a 400.

**Verdict: not vulnerable.** SEC-06 adds a second layer anyway (section 4.2).

### 3.2 Authorization & RBAC audit (`src/routes/reservation.routes.ts`)

Before: no route had any middleware besides `asyncHandler`, and controllers
passed `req.body.userId` / `req.params` straight to services (SEC-01 to
SEC-05). Ownership was never compared with anything, because there was no
caller identity to compare it with.

### 3.3 OWASP review of `src/controllers/reservation.controller.ts`

| Concern               | Result                                                                                                                                                                                                                                                                                       |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unhandled exceptions  | Sound. Every async handler is wrapped in `asyncHandler`; `errorHandler` maps domain errors to 400/404/409 and returns a generic `Internal server error` for anything else in production. Malformed ObjectIds cannot raise a Mongoose `CastError` 500. Process-level handlers added (SEC-07). |
| Parameter pollution   | Sound. `?type=ROOM&type=LAB` (parsed as an array) is a 400; duplicate JSON keys resolve to the last value before validation.                                                                                                                                                                 |
| Broken access control | **Vulnerable**: SEC-01 to SEC-05.                                                                                                                                                                                                                                                            |
| Mass assignment       | Sound: unknown body keys rejected (`additionalProperties: false`).                                                                                                                                                                                                                           |
| Error detail leakage  | Sound in production; development responses include the internal message (`NODE_ENV` must be `production` when deployed).                                                                                                                                                                     |

## 4. Remediation

### 4.1 Authentication and authorization (SEC-01 to SEC-05)

- **Contract first:** `docs/openapi.yaml` gained a `bearerAuth` JWT security
  scheme on the four reservation operations, with `401 UNAUTHORIZED` (plus
  `WWW-Authenticate: Bearer`) and `403 FORBIDDEN` responses. Resources and
  health stay public.
- **Tokens** (`src/services/auth.service.ts`): HS256 JWTs carrying `sub` (the
  user ID), `role` (`student` or `admin`), `iss`, `aud`, and `exp`.
  Verification **pins the algorithm** (rejecting `alg: none` and HS512), checks
  issuer and audience, and **requires `exp`** (jsonwebtoken accepts tokens
  without one by default, and they would never expire). Every failure returns
  the same message, so a forger learns nothing about which check failed.
  `JWT_SECRET` must be at least 32 characters, and the server refuses to start
  without it. `.env-example` leaves it blank on purpose, so a copied example
  cannot ship a known key.
- **Middleware** (`src/middleware/auth.ts`). Identity always comes from the
  verified token, never from the body, path, or query.

| Route                             | Rule                                                                                                                                                                | Middleware                       |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| `POST /reservations`              | Book only in your own name; admins may book for anyone                                                                                                              | `requireBodyUserIsSelfOrAdmin`   |
| `GET /reservations/user/{userId}` | Read only your own list; admins read any                                                                                                                            | `requireSelfOrAdmin`             |
| `PATCH .../cancel`                | Owner or admin. The owner is **read from the database**, not trusted from the request; it cannot change after creation, so checking before the cancel is race-free. | `requireReservationOwnerOrAdmin` |
| `PATCH .../confirm`               | Admins (staff) only                                                                                                                                                 | `requireRole('admin')`           |

- **Issuing tokens:** there is no identity provider yet, so
  `npm run token -- <userId> [--role admin]` signs a development token. The
  client's "Student ID" switcher, which let anyone act as anyone, was replaced
  by an "Access token" sign-in that shows the token's user and role. The server
  still verifies every request.

### 4.2 Input sanitization (SEC-06): `src/middleware/sanitize.ts`

Mounted globally, after `express.json()`. It rejects (400 `VALIDATION_ERROR`,
naming the offending path) any body or query key that:

- contains `$` anywhere. Not just as a prefix: `type[$ne]` is a literal key
  under Express 5's simple parser, but would become an operator under the qs
  parser.
- contains `.`.
- is `__proto__`, `constructor`, or `prototype`.
- is nested more than 10 levels deep.

It rejects instead of stripping, because silently deleting keys changes what
a request means. `express-mongo-sanitize` (suggested by the lab) was not used:
it sanitizes by assigning to `req.query`, which in Express 5 is a getter with no
setter. Verified on Express 5.2.1: the assignment is silently ignored outside
strict mode, so query strings would pass through unsanitized. Zod/Joi were not
added either: the existing validators already implement each schema from the
OpenAPI contract, and a second schema layer would duplicate them.

### 4.3 Other fixes

- **SEC-07:** `src/server.ts` logs `unhandledRejection` / `uncaughtException`
  and exits, so a supervisor restarts a clean process.
- **SEC-08:** date-time strings longer than 40 characters are rejected before
  the regex runs, bounding its work whatever the input. A regression test sends
  a 100,000-digit fraction and requires a 400 in under a second.
- **SEC-09:** `npm audit fix` within semver ranges (27 to 19 moderate); see the
  scan results for the accepted remainder.
- **Static-analysis gate:** `npm run lint` now runs with `--max-warnings 0`, and
  CI has a `security` job running `npm audit --audit-level=high` on both
  lockfiles.

### 4.4 Verification

- **45 new Jest tests** (160 total, all passing):
  - **Tokens:** expired, missing `exp`, wrong secret, issuer, or audience,
    `alg: none`, HS512, a tampered payload, and bad roles or subjects.
  - **Authentication:** 401 on every protected route.
  - **IDOR:** cross-user cancel, read, and book are rejected; a student cannot
    confirm their own booking; owners and admins succeed.
  - **Sanitization:** operator, dotted, and prototype keys; nesting depth; the
    query-string cases.
  - **ReDoS:** a long date-time value is rejected fast.
- **Mutation check:** re-introducing each flaw fails the test written for it
  (ownership check removed, algorithm unpinned, tokens without `exp` accepted,
  sanitizer unmounted, prototype keys allowed).
- **Playwright E2E:** passes in Chromium, Firefox, and WebKit with real token
  sign-in, plus a new "signed-out visitor must sign in to book" scenario.

## 5. Residual risks and recommendations

| Risk                                                                                                               | Severity            | Recommendation                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------------ | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| No rate limiting: booking spam can exhaust slots, and contention on the per-resource lock can turn into 500s.      | Medium              | Add `express-rate-limit` (per user for `POST /reservations`, per IP elsewhere), behind the dependency-approval rule in AGENTS.md.          |
| No real identity provider: development tokens are minted by a script, with no revocation; the lifetime is 8 hours. | Medium              | Integrate the university SSO (OIDC) and issue short-lived tokens with refresh and revocation.                                              |
| Client stores the token in `localStorage`, readable by any script if an XSS bug appears.                           | Medium              | In production, use an `httpOnly`, `Secure`, `SameSite=Strict` cookie, with CSRF protection on mutating routes.                             |
| No security headers (CSP, HSTS, `X-Content-Type-Options`).                                                         | Low                 | Add `helmet`, or set them at the reverse proxy. Lower impact for a JSON-only API.                                                          |
| Development error responses include internal messages.                                                             | Low                 | Deployments must set `NODE_ENV=production` (already enforced in code; operational check).                                                  |
| Multi-tenancy still deferred.                                                                                      | Low (single campus) | Add `tenantId` from the token, never from input, per AGENTS.md.                                                                            |
| Auto-heal CI applies model-written patches.                                                                        | Low                 | Already constrained: edits only to `src/**`, never tests; the full suite must pass; fork PRs excluded; human review recorded before merge. |
| 19 moderate advisories in Jest's `glob`/`minimatch`.                                                               | Low (dev-only)      | Upgrade when Jest releases on a patched `glob`.                                                                                            |
