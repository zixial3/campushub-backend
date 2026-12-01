// Access tokens for the E2E scenarios. The E2E API server is started with
// E2E_JWT_SECRET (playwright.config.ts), so tokens signed here are accepted by
// it. Issuer and audience match the API's defaults in src/config/env.ts.

import jwt from 'jsonwebtoken';

/** Test-only signing key for the isolated E2E stack; never a real secret. */
export const E2E_JWT_SECRET = 'e2e-only-jwt-secret-0123456789-abcdefghijklmn';

export type Role = 'student' | 'admin';

export function tokenFor(userId: string, role: Role = 'student'): string {
  return jwt.sign({ role }, E2E_JWT_SECRET, {
    algorithm: 'HS256',
    subject: userId,
    issuer: 'campushub',
    audience: 'campushub-api',
    expiresIn: '1h',
  });
}

export function bearer(userId: string, role: Role = 'student'): string {
  return `Bearer ${tokenFor(userId, role)}`;
}
