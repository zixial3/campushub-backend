// Issues a development access token signed with JWT_SECRET:
//   npm run token -- <userId> [--role admin] [--expires-in 8h]
// There is no login service yet, so this stands in for one. Paste the printed
// token into the client's "Access token" field.

import type { SignOptions } from 'jsonwebtoken';
import { issueAccessToken } from '../services/auth.service';
import { AUTH_ROLES } from '../types/auth';
import type { AuthRole } from '../types/auth';

const USAGE = 'Usage: npm run token -- <userId> [--role student|admin] [--expires-in 8h]';

function optionValue(args: readonly string[], flag: string): string | undefined {
  const index: number = args.indexOf(flag);
  return index === -1 ? undefined : args.at(index + 1);
}

function parseRole(raw: string | undefined): AuthRole {
  const role: AuthRole | undefined = AUTH_ROLES.find(
    (candidate: AuthRole): boolean => candidate === (raw ?? 'student'),
  );
  if (role === undefined) {
    throw new Error(`--role must be one of ${AUTH_ROLES.join(', ')}.`);
  }
  return role;
}

function main(args: readonly string[]): void {
  const userId: string | undefined = args[0];
  if (userId === undefined || userId.startsWith('--')) {
    throw new Error(USAGE);
  }
  const role: AuthRole = parseRole(optionValue(args, '--role'));
  const expiresIn = (optionValue(args, '--expires-in') ?? '8h') as NonNullable<
    SignOptions['expiresIn']
  >;
  console.log(issueAccessToken({ userId, role }, expiresIn));
}

try {
  main(process.argv.slice(2));
} catch (err: unknown) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
}
