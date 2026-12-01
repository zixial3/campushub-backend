import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { ForbiddenError, NotFoundError, UnauthorizedError } from '../errors/domainErrors';
import { verifyAccessToken } from '../services/auth.service';
import { getReservationOwner } from '../services/reservation.service';
import type { AuthContext, AuthRole } from '../types/auth';
import {
  parseReservationIdParam,
  parseUserIdParam,
} from '../validators/reservation.validators';

// Authentication (who is calling) and authorization (may they do this).
// Identity always comes from the verified token, never from the request body,
// path, or query, which is what closes the IDOR gaps listed in
// docs/security-audit.md.

const contexts = new WeakMap<Request, AuthContext>();

/** The caller's identity; only valid after `authenticate` has run. */
export function getAuth(req: Request): AuthContext {
  const context: AuthContext | undefined = contexts.get(req);
  if (context === undefined) {
    // A route reached an authorization check without `authenticate`: a wiring bug.
    throw new Error('getAuth() called on a route without authenticate().');
  }
  return context;
}

function bearerToken(req: Request): string {
  const header: string | undefined = req.headers.authorization;
  const match: RegExpExecArray | null =
    header === undefined ? null : /^Bearer ([\w.~+/-]+=*)$/i.exec(header.trim());
  if (match?.[1] === undefined) {
    throw new UnauthorizedError();
  }
  return match[1];
}

/** Verifies the bearer JWT and records the caller for later checks. */
export function authenticate(req: Request, _res: Response, next: NextFunction): void {
  contexts.set(req, verifyAccessToken(bearerToken(req)));
  next();
}

function isAdmin(context: AuthContext): boolean {
  return context.role === 'admin';
}

/** Allows only callers with `role`. */
export function requireRole(role: AuthRole): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (getAuth(req).role !== role) {
      throw new ForbiddenError(`This action requires the ${role} role.`);
    }
    next();
  };
}

/** GET /reservations/user/{userId}: students may only read their own list. */
export function requireSelfOrAdmin(
  req: Request,
  _res: Response,
  next: NextFunction,
): void {
  const userId: string = parseUserIdParam(req.params['userId']);
  const caller: AuthContext = getAuth(req);
  if (!isAdmin(caller) && caller.userId !== userId) {
    throw new ForbiddenError('You can only view your own reservations.');
  }
  next();
}

/** POST /reservations: students may only book in their own name. */
export function requireBodyUserIsSelfOrAdmin(
  req: Request,
  _res: Response,
  next: NextFunction,
): void {
  const caller: AuthContext = getAuth(req);
  const requested: unknown = (req.body as { userId?: unknown } | undefined)?.userId;
  // A missing or non-string userId is left to the validator's 400.
  if (!isAdmin(caller) && typeof requested === 'string' && requested !== caller.userId) {
    throw new ForbiddenError('You can only make reservations for yourself.');
  }
  next();
}

/**
 * PATCH /reservations/{id}/cancel: the token's user must own the reservation.
 * The owner is read from the database, never taken from the request. An
 * owner cannot change after creation, so checking before the cancel is not a
 * race.
 */
export async function requireReservationOwnerOrAdmin(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  const id: string = parseReservationIdParam(req.params['id']);
  const caller: AuthContext = getAuth(req);
  const owner: string | undefined = await getReservationOwner(id);
  if (owner === undefined) {
    throw new NotFoundError('RESERVATION_NOT_FOUND', `Reservation ${id} does not exist.`);
  }
  if (!isAdmin(caller) && owner !== caller.userId) {
    throw new ForbiddenError('You can only cancel your own reservations.');
  }
  next();
}
