import jwt from 'jsonwebtoken';
import type { JwtPayload, SignOptions } from 'jsonwebtoken';
import { appConfig, requireJwtSecret } from '../config/env';
import { UnauthorizedError } from '../errors/domainErrors';
import { AUTH_ROLES } from '../types/auth';
import type { AuthContext, AuthRole } from '../types/auth';

// Pinning the algorithm rejects `alg: none` and RS/HS key-confusion tokens.
const ALGORITHM = 'HS256';
const IDENTIFIER = /^\S{1,128}$/;
type TokenLifetime = NonNullable<SignOptions['expiresIn']>;
const DEFAULT_TTL: TokenLifetime = '8h';

function isAuthRole(value: unknown): value is AuthRole {
  return AUTH_ROLES.some((role: AuthRole): boolean => role === value);
}

/** Signs an access token for `userId`. Used by `npm run token` and tests. */
export function issueAccessToken(
  context: AuthContext,
  expiresIn: TokenLifetime = DEFAULT_TTL,
): string {
  if (!IDENTIFIER.test(context.userId)) {
    throw new Error('userId must be 1-128 characters with no whitespace.');
  }
  return jwt.sign({ role: context.role }, requireJwtSecret(), {
    algorithm: ALGORITHM,
    subject: context.userId,
    issuer: appConfig.jwtIssuer,
    audience: appConfig.jwtAudience,
    expiresIn,
  });
}

/**
 * Verifies signature, algorithm, issuer, audience and expiry, then the claims
 * this API relies on. Every failure is the same UnauthorizedError, so the
 * response never says which check a forged token failed.
 */
export function verifyAccessToken(token: string): AuthContext {
  let payload: string | JwtPayload;
  try {
    payload = jwt.verify(token, requireJwtSecret(), {
      algorithms: [ALGORITHM],
      issuer: appConfig.jwtIssuer,
      audience: appConfig.jwtAudience,
    });
  } catch {
    // Deliberately uniform: the reason (expired, bad signature...) stays server-side.
    throw new UnauthorizedError('The bearer token is invalid or expired.');
  }
  if (typeof payload === 'string') {
    throw new UnauthorizedError('The bearer token is invalid or expired.');
  }
  // jsonwebtoken accepts tokens with no `exp`; such a token would never expire.
  const { sub, role, exp } = payload as JwtPayload & { role?: unknown };
  if (typeof exp !== 'number' || typeof sub !== 'string' || !IDENTIFIER.test(sub)) {
    throw new UnauthorizedError('The bearer token is invalid or expired.');
  }
  if (!isAuthRole(role)) {
    throw new UnauthorizedError('The bearer token is invalid or expired.');
  }
  return { userId: sub, role };
}
