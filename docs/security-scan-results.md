# Security Scan Results

Scans run on 2026-12-01 (UTC) with Node v22.19.0 and npm 10.9.3, against
`main` plus the Lab 10 changes. The results below are the tools' own output.

**Result: zero high or critical findings** in dependencies (backend and
client) and in static analysis. CI now enforces both: the `security` job fails
on any high or critical advisory, and `npm run lint` fails on any warning.

## 1. Dependency audit (`npm audit`)

| Scope                     | Command                        | Before                          | After                               |
| ------------------------- | ------------------------------ | ------------------------------- | ----------------------------------- |
| Backend, all dependencies | `npm audit`                    | 27 moderate, 0 high, 0 critical | **19 moderate, 0 high, 0 critical** |
| Backend, production only  | `npm audit --omit=dev`         | `found 0 vulnerabilities`       | **`found 0 vulnerabilities`**       |
| Client (`client/`)        | `npm audit`                    | `found 0 vulnerabilities`       | **`found 0 vulnerabilities`**       |
| CI gate                   | `npm audit --audit-level=high` | exit 0                          | **exit 0**                          |

Four high-severity Mongoose advisories (GHSA-gg4r-jv3p-qx3c,
GHSA-wr5m-5jph-8m96, GHSA-8332-j7wj-wjw4, GHSA-6972-9mcm-vhwj) had already been
fixed in Lab 9 by moving to `mongoose@9.13.0`. That is why "before" here shows
no high findings.

**What changed:** `npm audit fix` (without `--force`, so within declared
version ranges) updated the ESLint toolchain's `minimatch`/`glob`, which
removed 8 of the 27 moderate findings. Typecheck, lint, and all 160 Jest tests
pass after the update.

**What remains (accepted, dev-only):** 19 moderate findings, all from three
advisories in the `glob`/`minimatch` copies that Jest uses to find test files:

| Advisory                                                                                                                  | Package                                                            | Why accepted                                             |
| ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | -------------------------------------------------------- |
| [GHSA-3g3m-2fjr-6pw4](https://github.com/advisories/GHSA-3g3m-2fjr-6pw4): AbortSignal cancellation bypass                 | `glob` 13.0.7 via `@jest/reporters`, `jest-config`, `jest-runtime` | Test tooling only; never shipped or run on request data. |
| [GHSA-qxr8-q827-836c](https://github.com/advisories/GHSA-qxr8-q827-836c): `ignore` patterns lack the braceExpandMax limit | `glob` via Jest                                                    | Patterns come from `jest.config.ts`, not from users.     |
| [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249): globparts amplification DoS                     | `minimatch` via `test-exclude` (Jest coverage)                     | Same: repository-controlled patterns.                    |

npm's only offered fix is `npm audit fix --force`, which **downgrades** Jest
(30.5.2 to 30.4.2, flagged `isSemVerMajor`). That trades a supported test runner
for a moderate, dev-only issue, so it was not applied. Revisit when Jest ships
a release on `glob` ≥ 14.0.6.

## 2. Static analysis (`eslint-plugin-security` 4.2.1)

Enabled in `eslint.config.mjs` as `security.configs.recommended`, alongside
the existing `typescript-eslint` type-checked rules.

### Before: 24 findings, all warnings (no errors)

| Rule                             | Count | Locations                                                                                                                                                     |
| -------------------------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `detect-non-literal-fs-filename` | 12    | `.github/scripts/auto-heal.ts` (11), `e2e/reservation.spec.ts` (1)                                                                                            |
| `detect-object-injection`        | 9     | `src/config/env.ts` (3), `src/services/reservation.service.ts` (2), `.github/scripts/auto-heal.ts` (1), `src/routes/__tests__/reservation.routes.test.ts` (3) |
| `detect-non-literal-regexp`      | 2     | `e2e/support/campushub-page.ts`, `e2e/support/time.ts`                                                                                                        |
| `detect-unsafe-regex`            | 1     | `src/validators/common.ts` (date-time pattern)                                                                                                                |

### Triage and disposition

| Finding                                                                                  | Verdict                                                                                                                                                                                                                         | Action                                                                                                                                                                         |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `src/config/env.ts`: `process.env[name]` (3)                                             | False positive (names were code literals), but avoidable                                                                                                                                                                        | **Refactored**: each variable is read with a literal key at the call site. Finding gone.                                                                                       |
| `src/validators/common.ts`: date-time regex                                              | False positive: `\d+` is always followed by a required non-digit, so no catastrophic backtracking. Measured: 1,000,000 fractional digits match in 1.43 ms.                                                                      | **Hardened anyway**: input over 40 characters is rejected before the regex runs. Justified inline suppression; a Jest test sends a 100,000-digit value and asserts a fast 400. |
| `src/services/reservation.service.ts`: `ALLOWED_FROM[target]`, `TRANSITION_VERB[target]` | False positive: `target` is the closed union `'CONFIRMED' \| 'CANCELLED'`, passed only as a literal by `confirmReservation`/`cancelReservation`.                                                                                | Justified inline suppressions (2).                                                                                                                                             |
| `.github/scripts/auto-heal.ts`: fs paths, `process.env[name]` (12)                       | Reviewed. This script handles **untrusted model output**, but every path is checked by `isEditable()` (only `src/**/*.ts`, no `..`, never tests) and against the allowlist of files sent to the model before any read or write. | Rules off for CI tooling, with that reasoning in `eslint.config.mjs`.                                                                                                          |
| Tests and E2E (6)                                                                        | Not attack surface: keys, paths, and regexes come from test constants and repository files.                                                                                                                                     | Rules off for `**/__tests__/**`, `src/test/**`, `e2e/**`, `playwright.config.ts`.                                                                                              |

Production code in `src/` (outside tests) keeps **every** security rule.

### After: 0 findings

```
$ npx eslint src shared .github/scripts e2e playwright.config.ts -f json
total findings: 0
$ npm run lint      # eslint --max-warnings 0 ...
(no output, exit 0)
```

The three remaining suppressions in `src/`, each preceded by a comment giving
the reason:

```
src/services/reservation.service.ts:127  // eslint-disable-next-line security/detect-object-injection
src/services/reservation.service.ts:145  // eslint-disable-next-line security/detect-object-injection
src/validators/common.ts:19              // eslint-disable-next-line security/detect-unsafe-regex
```

`--max-warnings 0` was added to `npm run lint`. The security plugin reports
warnings, and plain ESLint exits 0 on warnings, so without it a new finding
would never fail CI.

## 3. Verification after remediation

| Check                                                        | Result                                                                                                                                                                                                          |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm test` (Jest + Supertest, in-memory MongoDB)             | 160 passed (was 115; 45 new security tests)                                                                                                                                                                     |
| `npm run test:coverage`                                      | services 98.8% statements / 96.7% branches; controllers 100% / 100%                                                                                                                                             |
| `npm run test:e2e` (Playwright, Chromium + Firefox + WebKit) | 25 passed, 2 skipped (the feature-file sync check runs once, in Chromium)                                                                                                                                       |
| `npm run lint:api` (Redocly)                                 | valid; the same 4 pre-existing warnings                                                                                                                                                                         |
| Security mutation check                                      | Re-introducing each fixed flaw fails the test written for it: cancel without the ownership check, algorithm not pinned, tokens without `exp` accepted, sanitizer not mounted, sanitizer missing prototype keys. |

## 4. Reproduce

```bash
npm audit
npm audit --omit=dev
npm --prefix client audit
npm run audit:security   # npm audit --audit-level=high (the CI gate)
npm run lint             # includes eslint-plugin-security, zero warnings allowed
```
