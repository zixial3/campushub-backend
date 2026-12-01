import type { NextFunction, Request, Response } from 'express';
import { ValidationError } from '../errors/domainErrors';

// Defense in depth against NoSQL injection and prototype pollution. The
// validators already accept only strings, booleans and dates for every field,
// so an operator object like {"$ne": null} never reaches a query; this
// middleware rejects such shapes up front, for every route, including any
// route that might one day skip its validator.
//
// It rejects instead of stripping: silently deleting keys changes what the
// request means. express-mongo-sanitize is not used: it sanitizes by assigning
// to req.query, which in Express 5 is a getter with no setter, so that
// assignment throws in strict mode and is silently ignored otherwise, leaving
// the query string unsanitized.

const MAX_DEPTH = 10;
const PROTOTYPE_KEYS: ReadonlySet<string> = new Set([
  '__proto__',
  'constructor',
  'prototype',
]);

function isUnsafeKey(key: string): boolean {
  // `$` marks a MongoDB operator and `.` reaches into nested fields. `$` is
  // rejected anywhere, not only as a prefix: Express 5's simple query parser
  // keeps `type[$ne]` as one literal key, which would become {type: {$ne}} if
  // the app ever switched to the extended (qs) parser.
  return key.includes('$') || key.includes('.') || PROTOTYPE_KEYS.has(key);
}

/** The path of the first unsafe key under `value`, or undefined if it is clean. */
function findUnsafeKey(value: unknown, path: string, depth: number): string | undefined {
  if (depth > MAX_DEPTH) {
    return `${path} (nested more than ${MAX_DEPTH} levels)`;
  }
  if (Array.isArray(value)) {
    for (const [index, item] of value.entries()) {
      const found: string | undefined = findUnsafeKey(
        item,
        `${path}[${index}]`,
        depth + 1,
      );
      if (found !== undefined) {
        return found;
      }
    }
    return undefined;
  }
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }
  // JSON.parse turns a "__proto__" key into an own property, so entries() sees it.
  for (const [key, child] of Object.entries(value)) {
    const childPath: string = `${path}.${key}`;
    if (isUnsafeKey(key)) {
      return childPath;
    }
    const found: string | undefined = findUnsafeKey(child, childPath, depth + 1);
    if (found !== undefined) {
      return found;
    }
  }
  return undefined;
}

/**
 * Rejects bodies and query strings containing operator (`$`), dotted, or
 * prototype keys. Route params need no check: Express always parses them as
 * plain strings.
 */
export function sanitizeRequest(req: Request, _res: Response, next: NextFunction): void {
  const sources: readonly (readonly [string, unknown])[] = [
    ['body', req.body as unknown],
    ['query', req.query],
  ];
  for (const [source, value] of sources) {
    const found: string | undefined = findUnsafeKey(value, source, 0);
    if (found !== undefined) {
      throw new ValidationError(
        `Request contains a disallowed key at ${found}; operator ($), dotted and prototype keys are rejected.`,
      );
    }
  }
  next();
}
