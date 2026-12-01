import jwt from 'jsonwebtoken';
import { UnauthorizedError } from '../../errors/domainErrors';
import { issueAccessToken, verifyAccessToken } from '../auth.service';

// The secret globalSetup.ts puts in JWT_SECRET for every test run.
const SECRET: string = process.env['JWT_SECRET'] ?? '';
const CLAIMS = { iss: 'campushub', aud: 'campushub-api' } as const;

function forge(
  payload: object,
  options: jwt.SignOptions = {},
  secret: string = SECRET,
): string {
  return jwt.sign(payload, secret, { algorithm: 'HS256', ...options });
}

function expectRejected(token: string): void {
  expect(() => verifyAccessToken(token)).toThrow(UnauthorizedError);
  // Every failure carries the same message, so a forger learns nothing.
  expect(() => verifyAccessToken(token)).toThrow(
    'The bearer token is invalid or expired.',
  );
}

describe('issueAccessToken / verifyAccessToken', () => {
  it('round-trips a student and an admin', (): void => {
    expect(
      verifyAccessToken(issueAccessToken({ userId: 'alice', role: 'student' })),
    ).toEqual({
      userId: 'alice',
      role: 'student',
    });
    expect(
      verifyAccessToken(issueAccessToken({ userId: 'staff-1', role: 'admin' })),
    ).toEqual({
      userId: 'staff-1',
      role: 'admin',
    });
  });

  it('refuses to issue a token for a userId with whitespace', (): void => {
    expect(() => issueAccessToken({ userId: 'a b', role: 'student' })).toThrow(
      /no whitespace/,
    );
  });

  it.each([
    [
      'signed with another secret',
      forge(
        { role: 'student' },
        { subject: 'alice', expiresIn: '1h', ...asOptions() },
        'x'.repeat(40),
      ),
    ],
    [
      'expired',
      forge(
        { role: 'student', exp: Math.floor(Date.now() / 1000) - 60 },
        { subject: 'alice', ...asOptions() },
      ),
    ],
    [
      'without an exp claim (would never expire)',
      forge({ role: 'student' }, { subject: 'alice', ...asOptions() }),
    ],
    [
      'for another audience',
      forge(
        { role: 'student' },
        { subject: 'alice', expiresIn: '1h', issuer: CLAIMS.iss, audience: 'other-api' },
      ),
    ],
    [
      'from another issuer',
      forge(
        { role: 'student' },
        { subject: 'alice', expiresIn: '1h', issuer: 'evil', audience: CLAIMS.aud },
      ),
    ],
    [
      'with an unknown role',
      forge({ role: 'root' }, { subject: 'alice', expiresIn: '1h', ...asOptions() }),
    ],
    ['with no role', forge({}, { subject: 'alice', expiresIn: '1h', ...asOptions() })],
    ['with no subject', forge({ role: 'admin' }, { expiresIn: '1h', ...asOptions() })],
    [
      'with a whitespace subject',
      forge({ role: 'admin' }, { subject: 'a b', expiresIn: '1h', ...asOptions() }),
    ],
  ])('rejects a token %s', (_case: string, token: string): void => {
    expectRejected(token);
  });

  it('rejects an unsigned alg:none token claiming to be an admin', (): void => {
    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString(
      'base64url',
    );
    const payload = Buffer.from(
      JSON.stringify({ sub: 'mallory', role: 'admin', ...CLAIMS, exp: 9_999_999_999 }),
    ).toString('base64url');
    expectRejected(`${header}.${payload}.`);
  });

  it('rejects a token signed with another HMAC algorithm', (): void => {
    expectRejected(
      jwt.sign({ role: 'admin' }, SECRET, {
        algorithm: 'HS512',
        subject: 'mallory',
        expiresIn: '1h',
        ...asOptions(),
      }),
    );
  });

  it('rejects a tampered payload', (): void => {
    const [header, , signature] = issueAccessToken({
      userId: 'alice',
      role: 'student',
    }).split('.');
    const elevated = Buffer.from(
      JSON.stringify({ sub: 'alice', role: 'admin', ...CLAIMS, exp: 9_999_999_999 }),
    ).toString('base64url');
    expectRejected(`${header ?? ''}.${elevated}.${signature ?? ''}`);
  });

  it.each(['', 'not-a-jwt', 'a.b.c'])('rejects garbage %j', (token: string): void => {
    expectRejected(token);
  });
});

function asOptions(): Pick<jwt.SignOptions, 'issuer' | 'audience'> {
  return { issuer: CLAIMS.iss, audience: CLAIMS.aud };
}
