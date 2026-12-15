# Prompt Trajectory Report

How the context file steered an AI coding agent through CampusHub, Labs 1–12.

The project has one context file, [`AGENTS.md`](../AGENTS.md). It plays the
role that `.cursorrules` or `CLAUDE.md` plays in other setups. The agent
loads it at the start of every session. The sources for this report:

- `git log -- AGENTS.md`: 12 revisions;
- the commit bodies, which by rule state which context rule shaped each
  change;
- [`docs/lab4-steering-log.md`](lab4-steering-log.md);
- the instructions given to the agent during each lab.

## 0. Final system audit (Lab 12)

| Layer                | Check                                                           | Result                                                                                                                                                                                                                                                                                                                        |
| -------------------- | --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Architecture         | Imports between layers in `src/`                                | Clean. Each layer calls only the next one: routes → controllers → services → repositories → models. Services import model _types_ only, and only `middleware/auth.ts` reaches into a service. No controller imports a model.                                                                                                  |
| Architecture         | Client consumes typed API interfaces                            | Clean. `client/src/api/campushubApi.ts` is the only `fetch` call. It returns `shared/contract.ts` types checked at runtime by `api/guards.ts`. Hooks and components import those same types.                                                                                                                                  |
| Tests                | `npm test` runs all suites with zero failures and >80% coverage | **Fixed in this lab.** `npm test` ran only Jest. It now runs Jest with coverage, then Playwright. Result: 172 Jest tests and 25 E2E tests passed (2 skipped by design), 0 failed. Coverage: 95.0% statements, 91.8% branches, 95.5% functions, 95.0% lines. A global 80% gate was added next to the service/controller gates. |
| Tests                | CI runs the same suites                                         | **Fixed in this lab.** CI ran only Jest. It now also runs the three-browser Playwright suite and the client lint and build.                                                                                                                                                                                                   |
| Code health          | Dead code                                                       | **Fixed in this lab.** `src/models/User.model.ts` (Lab 3) was never imported, at 0% coverage. Identity comes from the JWT, so the model was removed.                                                                                                                                                                          |
| Security, containers | `docker compose up` builds clean; secrets externalized          | Both images build multi-stage and run as non-root. Compose reads `JWT_SECRET` from the git-ignored `.env` and refuses to start without it. `.dockerignore` keeps every `.env*` file out of the build context. Production secrets exist only in the Render dashboard (`sync: false`).                                          |
| Live system          | Production URLs active                                          | https://campushub-zixial3.onrender.com and https://campushub-api-zixial3.onrender.com/api/v1/health both answer. `npm run test:live` creates and cancels a reservation through the public UI ([`deployment.md`](deployment.md)).                                                                                              |

## 1. Context rules evolution

### Lab 1 vs. final

|                 | Lab 1 (`a1a1852`, 2026-09-21)                                 | Final (Lab 12)                                                                                                    |
| --------------- | ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Size            | 185 lines                                                     | 180 lines. It grew to 353 by Lab 5, and was pruned to 130 in Lab 6.                                               |
| Scope           | Backend only                                                  | Backend, client, shared contract, tests, E2E, CI, security, deployment                                            |
| Architecture    | `Route → Controller → Service → Model`; services touch models | `Route → Controller → Service → Repository → Model`; repositories own atomicity, services own rules               |
| Source of truth | The prose in the file                                         | `docs/openapi.yaml`; code follows the spec, never the reverse                                                     |
| Tenancy         | Every schema and query must carry `tenantId`                  | Multi-tenancy explicitly deferred: "do not add or fake it"                                                        |
| Verification    | "Run `npm run typecheck` and report the real result"          | Typecheck, lint, the full suite, and coverage gates. Tests must be adversarial and shown to fail against the bug. |
| History         | An in-file changelog                                          | Removed: "History lives in `git log`; this file holds only current rules"                                         |

What survived unchanged from Lab 1 is the core of the file: no `any`, explicit types, no new
dependencies without asking, named exports, Conventional Commits whose body
cites the rule that shaped the change, and "if a rule is wrong, say so rather
than work around it". Everything else was either added because an agent
failed without it, or rewritten because it caused a failure.

### Rules added to stop failure loops

| Rule (final wording, abridged)                                                                                                                                  | Added    | Failure it prevents                                                                                                                                                                                                                                |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docs/openapi.yaml` is the authoritative contract; change the spec first                                                                                        | Lab 2    | Field names and status codes drifting between the code, the docs and later the client, with each session "fixing" whichever side it read last.                                                                                                     |
| The double-booking check-then-insert runs inside `runExclusive(resourceId, work)`; a check outside it is a race                                                 | Labs 3–4 | The naive `exists()` + `create()` fix, which compiles, passes every single-request test, and double-books under concurrency (Lab 4 Incident 1).                                                                                                    |
| A malformed ObjectId means "not found"; never let a `CastError` become a 500                                                                                    | Lab 3    | A malformed id in the path reaching Mongoose as a `CastError` and answering 500 instead of 404.                                                                                                                                                    |
| `shared/contract.ts` is the only declaration of API types                                                                                                       | Lab 6    | Types declared twice, once per side. They had already drifted: the client's error-code list was missing `ROUTE_NOT_FOUND`.                                                                                                                         |
| Prune the file; keep only current rules; `.ignore` lockfiles and logs                                                                                           | Lab 6    | Context cost and stale guidance: 353 lines (~4.3k tokens) loaded into every request, including superseded rules. It was cut to 130 lines (~1.7k tokens), and searchable bytes fell from 292 KB to 136 KB.                                          |
| Run Prettier only on files you changed                                                                                                                          | Lab 4    | Formatting a whole directory rewrote CRLF line endings in 10 untouched files, and the first "fix" silently did nothing (Lab 4 Incident 3).                                                                                                         |
| Tests are adversarial: test boundaries 1 ms either side, test concurrency, assert the error `code` **and** message, and show a new test failing against its bug | Lab 7    | Tests that pass because a _different_ rule rejected the request, and generated tests that cannot fail (Lab 4 Incident 2). Applying this rule found a real bug: the service trusted the HTTP validator (`0bea8e3`, 3 of 36 new tests failed first). |
| Auto-heal pull requests are proposals; a human records the review before merging                                                                                | Lab 8    | An automated fixer "fixing" a failure by weakening the code a test protects, with nobody looking.                                                                                                                                                  |
| E2E locators by role, label or text only; if impossible, fix the component's semantics, not the test                                                            | Lab 9    | Test IDs and CSS selectors that make brittle tests and hide accessibility bugs. Following it exposed one: every card's button read just "Book" (`a536428`).                                                                                        |
| Caller identity comes from `getAuth(req)`, never the body, path or query; new protected routes need an IDOR test                                                | Lab 10   | The pre-Lab 10 API trusted a `userId` in the request body, so anyone could book or cancel as anyone.                                                                                                                                               |
| Secrets stay in `.env` or the Render dashboard; CORS only for `CLIENT_ORIGIN`                                                                                   | Lab 11   | A secret committed or baked into an image, and `Access-Control-Allow-Origin: *` added as the quick fix for a browser CORS error.                                                                                                                   |

### Rules that were removed or reversed

- **Multi-tenancy.** Lab 1 required `tenantId` on every schema and query.
  Lab 2 deferred it: the contract has no tenant, and without authentication
  any `tenantId` would come from untrusted input. A rule demanding something
  the system cannot back invites the agent to fake it, with a hard-coded
  tenant and filters that protect nothing. The final rule says it will come
  from the token when it lands.
- **"Services are the only layer allowed to touch models."** In Lab 2 the
  endpoints had to run with no database, and this rule left no compliant
  place for in-memory state. Lab 2 added a repository layer, which Lab 3
  moved onto Mongoose. Its job is explicit: atomicity, not rules.
- **The in-file changelog.** It doubled the file's size, and the agent read
  superseded history as if it were current guidance.

## 2. Steering efficiency analysis

### Feature A: Reservation conflict logic (Labs 3–4)

**How effective the initial prompt was.** The prompt was the lab
specification plus `AGENTS.md`. It was effective on structure and
ineffective on a contradiction:

- **What worked.** The agent produced correct layering and typed errors
  first time. The overlap condition (`existing.start < new.end` and
  `existing.end > new.start`) was also right first time, with back-to-back
  slots allowed.
- **What failed.** Lab 4 asked for the check in the service, while the Lab 3
  context said invariants must be enforced atomically in the repository,
  "not as a check-then-write in the service". The prompt gave no way to
  satisfy both rules.

**Hallucinations and failure loops.**

1. _The race (Lab 4 Incident 1)._ The obvious fix was an `exists()` query
   in the service, then `create()`. It looks correct and passes every
   sequential test. It brings back the double-booking race that the Lab 3
   lock existed to stop.
2. _A test that could not fail (Incident 2)._ The generated race test used
   an undefined `$R104` and redirected to `/tmp/null`. It counted a pass
   whenever setup succeeded, so it could never fail.
3. _A fix that did nothing (Incident 3)._ After Prettier rewrote line
   endings in untouched files, the agent's restore loop rested on an
   unchecked assumption about `git diff`. It restored nothing and reported
   success.

**How it was corrected without writing syntax.** Each correction named the
constraint and the shape of the answer, not the code:

- **The race.** The prompt was to keep atomicity in the repository and the
  rule in the service. The repository exposes `runExclusive(resourceId,
work)` and `existsActiveInRange(...)`, and the service runs the check and
  the insert inside the lock. "Update AGENTS.md so the two rules no longer
  contradict."
- **The test.** The prompt was to rewrite it so it can fail: define every
  ID, give each round its own slot, and assert exactly one 201 per round.
- **The formatting.** The prompt was to restore files by name, prove the
  result with `git status`, and from then on format only changed files.

Acceptance was decided by evidence, not by the agent's claims. 20
concurrent POSTs for one slot gave exactly one 201 and nineteen 409s. Ten
rounds of "cancel, then five parallel rebooks" gave exactly one 201 each
round. Both rules went into `AGENTS.md`, and the conflict did not come back
in later labs.

**Efficiency.**

- The structure took one prompt.
- Correctness under concurrency took three corrective prompts.
- The costliest failure was the one that did not look like a failure. Only
  a deliberately concurrent test could expose it.

### Feature B: Self-healing CI pipeline (Lab 8)

**How effective the initial prompt was.** The prompt was to add a GitHub
Actions job that asks a model to fix failing tests and opens a pull request.
The architecture came out sound on the first pass, because safety was
specified as code rather than as prompt text:

- The model may only return exact find/replace edits to `src/` files it was
  shown.
- Tests can never change.
- Lint, typecheck and the full suite must pass on the patched tree before a
  pull request can open.
- It was rehearsed locally against a planted bug with canned model answers.

The failure was in the agent's assumptions about the outside world.

**Hallucinations and failure loops.** Four consecutive real runs failed,
each differently. In the first two the job went green and opened no pull
request:

| Run | What happened                                                                                                                                                        | Root cause                                                                                                                                    |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | The model endpoint answered every request with plain-text `200 OK`. The script treated the reply as a rejected patch, retried, gave up, and the job ended **green**. | **Stale knowledge.** The agent targeted GitHub Models, retired on 2026-07-30. An unusable reply was handled like a bad patch.                 |
| 2   | Switched to Gemini. The job never reached the model and still ended **green**.                                                                                       | An unset repository variable arrives as `""`, and `??` does not replace an empty string. The resulting error was swallowed by the retry loop. |
| 3   | It failed loudly, as intended, but the only message was `TypeError: fetch failed`.                                                                                   | Node puts the real cause in `err.cause`, and the message dropped it.                                                                          |
| 4   | The first request hung for 5 minutes; the retry got `503 high demand` and stopped.                                                                                   | 5xx was not treated as "try the next model", and there was no per-call timeout.                                                               |

The loop had one root cause. Each fix repaired the symptom in front of it,
while the design still let an infrastructure failure look like success.

**How it was corrected without writing syntax.**

- **The API key.** The human decision point was the question "must I
  provide my own API key?" The answer moved the job to Gemini with a
  repository secret, with no key in the code or the logs.
- **The design rule.** The steering prompts stopped asking for another
  patch and stated a rule instead: a failure must never look like success.
  Retries are allow-listed to `PatchError`, meaning the model's patch was
  unusable. Any provider or network error restores the tree and fails the
  job with exit code 1.
- **Rehearsal.** Each change was rehearsed against the exact condition the
  last run had hit before it was pushed, for example with
  `AUTO_HEAL_MODELS=""` set the way CI sets it.
- **Human review stays.** A rule went into `AGENTS.md`: auto-heal pull
  requests are proposals, and a human records the review before merging.

**Efficiency.**

- The first prompt built a safe design.
- Real-world correctness took four runs and four fix commits (`8135165`,
  `f2f1c00`, `4401887`, `a668885`).
- The lesson for steering: ask the agent to prove how a component _fails_,
  not only how it succeeds. A green job that did nothing is worse than a red
  one.

### Shorter example: Playwright E2E (Lab 9)

The lab text expected the UI to say "Reservation Confirmed". The real
UI creates `PENDING` bookings. The agent wrote the Gherkin scenarios
against the real behaviour, and the commit body records why.

When role-based locators could not tell the resource cards'
identical "Book" buttons apart, the quick fix would have been test IDs. The context rule pointed to
fixing the component's semantics instead (`aria-labelledby`). That also
fixed a screen-reader bug.

Before the tests were accepted, a mutation check was demanded. Removing the
accessible names, inverting the conflict check, or renaming a scenario each
had to make the suite fail, and each did.

## 3. Agentic SDLC reflection

At the start of the semester I treated the agent as a fast typist. I gave
it a task and read the code it produced as I would read my own. That broke
down by Lab 4. Every line the agent wrote compiled and looked reasonable,
and one of them still double-booked rooms under concurrent requests. My job
could not be checking syntax, because the syntax was never the problem. It
had to be deciding what "correct" means and proving that the system meets
it.

My role shifted along three lines.

First, I became the **architect of constraints**. `AGENTS.md` is a design
document the agent reads every session. Its most valuable rules are not
style rules. They are decisions: the OpenAPI spec is authoritative, atomicity
lives in repositories, identity comes from the token, never from the body.
When a new requirement contradicted the file, the agent followed whichever
rule it read first. So the fix was always to resolve the contradiction in
the file, not only in the code.

Second, I became the **context manager**. The file grew to 353 lines, and
the agent started following superseded guidance. Pruning it to 130 lines
made sessions cheaper and more accurate. I learned that context is a budget:
every line costs tokens and attention on every request.

Third, and most important, I became the **verification auditor**. The
failures that cost the most looked like successes: a test that could not
fail, a restore loop that did nothing, a CI job that went green while
reaching no model. So I stopped accepting "it passes". I asked for evidence
that could have come out the other way:

- twenty concurrent bookings with exactly one success;
- mutation checks that break the code and watch the tests fail;
- a rehearsal of each failure condition before pushing;
- a live run against production.

I wrote almost no syntax this semester, but I made more engineering
decisions than in any project before. The agent made implementation cheap.
That made judgment the scarce resource: what to build, what to forbid, and
what proof to demand before believing it works.
