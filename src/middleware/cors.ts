import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { HttpStatus } from '../types/http';

// Cross-origin access for a frontend hosted on another origin (production:
// the static site and the API are separate Render services). Only origins in
// the allowlist get CORS headers; any other origin gets none, so the browser
// refuses to hand it the response. Bearer tokens travel in the Authorization
// header, not cookies, so credentials mode is not enabled.

const ALLOWED_METHODS = 'GET, POST, PATCH, OPTIONS';
const ALLOWED_HEADERS = 'Authorization, Content-Type';
// Browsers cache a successful preflight for this long (seconds).
const PREFLIGHT_MAX_AGE = '600';

export function createCors(allowedOrigins: readonly string[]): RequestHandler {
  const allowed: ReadonlySet<string> = new Set(allowedOrigins);

  return (req: Request, res: Response, next: NextFunction): void => {
    const origin: string | undefined = req.headers.origin;
    // The response differs by Origin, so shared caches must key on it.
    res.vary('Origin');
    if (origin === undefined || !allowed.has(origin)) {
      next();
      return;
    }
    res.setHeader('Access-Control-Allow-Origin', origin);
    if (req.method === 'OPTIONS') {
      // Answer the preflight here, before authentication: a browser never
      // sends credentials on a preflight, so it would otherwise fail with 401.
      res.setHeader('Access-Control-Allow-Methods', ALLOWED_METHODS);
      res.setHeader('Access-Control-Allow-Headers', ALLOWED_HEADERS);
      res.setHeader('Access-Control-Max-Age', PREFLIGHT_MAX_AGE);
      res.status(HttpStatus.NO_CONTENT).end();
      return;
    }
    next();
  };
}
