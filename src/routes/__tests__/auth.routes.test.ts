import type { Express } from 'express';
import { Types } from 'mongoose';
import request from 'supertest';
import type { Response, Test } from 'supertest';
import { createApp } from '../../app';
import { ResourceModel } from '../../models/Resource.model';
import { issueAccessToken } from '../../services/auth.service';
import type { AuthRole } from '../../types/auth';
import type { ErrorCode } from '../../../shared/contract';

// Security regression tests for the findings in docs/security-audit.md:
// authentication, IDOR on every reservation route, and request sanitization.

const app: Express = createApp();
const API = '/api/v1';
const ROOM = '000000000000000000000101';

function bearer(userId: string, role: AuthRole = 'student'): string {
  return `Bearer ${issueAccessToken({ userId, role })}`;
}

const ALICE = bearer('alice');
const BOB = bearer('bob');
const ADMIN = bearer('staff-1', 'admin');

function slot(userId: string, hour: number): object {
  const start = `2026-12-01T${String(hour).padStart(2, '0')}:00:00Z`;
  const end = `2026-12-01T${String(hour + 1).padStart(2, '0')}:00:00Z`;
  return { resourceId: ROOM, userId, startTime: start, endTime: end };
}

function book(auth: string, body: object): Test {
  return request(app).post(`${API}/reservations`).set('Authorization', auth).send(body);
}

async function aliceReservation(): Promise<string> {
  const res: Response = await book(ALICE, slot('alice', 10));
  expect(res.status).toBe(201);
  return (res.body as { id: string }).id;
}

function expectError(res: Response, status: number, code: ErrorCode): void {
  expect(res.status).toBe(status);
  expect(res.body).toEqual({ code, message: expect.any(String) as unknown });
}

beforeEach(async (): Promise<void> => {
  await ResourceModel.create({
    _id: new Types.ObjectId(ROOM),
    name: 'Study Room 302',
    type: 'ROOM',
    location: 'Snell 3',
    isAvailable: true,
  });
});

describe('authentication', () => {
  const routes: readonly (readonly [string, () => Test])[] = [
    [
      'POST /reservations',
      (): Test => request(app).post(`${API}/reservations`).send(slot('alice', 10)),
    ],
    [
      'GET /reservations/user/alice',
      (): Test => request(app).get(`${API}/reservations/user/alice`),
    ],
    [
      'PATCH confirm',
      (): Test => request(app).patch(`${API}/reservations/${ROOM}/confirm`),
    ],
    [
      'PATCH cancel',
      (): Test => request(app).patch(`${API}/reservations/${ROOM}/cancel`),
    ],
  ];

  it.each(routes)(
    '%s without a token is 401 with WWW-Authenticate',
    async (_name, call): Promise<void> => {
      const res: Response = await call();
      expectError(res, 401, 'UNAUTHORIZED');
      expect(res.headers['www-authenticate']).toBe('Bearer realm="campushub"');
    },
  );

  it.each([
    ['a non-Bearer scheme', `Basic ${Buffer.from('alice:pw').toString('base64')}`],
    ['an empty Bearer value', 'Bearer '],
    ['a forged token', 'Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJhZG1pbiJ9.forged'],
    ['two tokens', `${ALICE} ${ALICE}`],
  ])('rejects %s with 401', async (_case: string, header: string): Promise<void> => {
    const res: Response = await request(app)
      .get(`${API}/reservations/user/alice`)
      .set('Authorization', header);
    expectError(res, 401, 'UNAUTHORIZED');
  });

  it('keeps resources and health public', async (): Promise<void> => {
    expect((await request(app).get(`${API}/resources`)).status).toBe(200);
    expect((await request(app).get(`${API}/health`)).status).toBe(200);
  });
});

describe('authorization (IDOR)', () => {
  it('lets a student book for themselves but not in another name', async (): Promise<void> => {
    expect((await book(ALICE, slot('alice', 10))).status).toBe(201);
    const res: Response = await book(ALICE, slot('bob', 12));
    expectError(res, 403, 'FORBIDDEN');
    // The forbidden request created nothing.
    expect(
      (await request(app).get(`${API}/reservations/user/bob`).set('Authorization', BOB))
        .body,
    ).toEqual([]);
  });

  it('lets an admin book on behalf of a student', async (): Promise<void> => {
    expect((await book(ADMIN, slot('bob', 12))).status).toBe(201);
  });

  it("does not let a student read another student's reservations", async (): Promise<void> => {
    await aliceReservation();
    const own: Response = await request(app)
      .get(`${API}/reservations/user/alice`)
      .set('Authorization', ALICE);
    expect(own.status).toBe(200);
    expect(own.body).toHaveLength(1);

    const res: Response = await request(app)
      .get(`${API}/reservations/user/alice`)
      .set('Authorization', BOB);
    expectError(res, 403, 'FORBIDDEN');

    const asAdmin: Response = await request(app)
      .get(`${API}/reservations/user/alice`)
      .set('Authorization', ADMIN);
    expect(asAdmin.body).toHaveLength(1);
  });

  it("does not let a student cancel another student's reservation", async (): Promise<void> => {
    const id: string = await aliceReservation();
    const res: Response = await request(app)
      .patch(`${API}/reservations/${id}/cancel`)
      .set('Authorization', BOB);
    expectError(res, 403, 'FORBIDDEN');
    // Still active: Bob's attempt changed nothing.
    const list: Response = await request(app)
      .get(`${API}/reservations/user/alice`)
      .set('Authorization', ALICE);
    expect(list.body).toMatchObject([{ id, status: 'PENDING' }]);
  });

  it('lets the owner and an admin cancel', async (): Promise<void> => {
    const id: string = await aliceReservation();
    const own: Response = await request(app)
      .patch(`${API}/reservations/${id}/cancel`)
      .set('Authorization', ALICE);
    expect(own.body).toMatchObject({ id, status: 'CANCELLED' });

    const other: string = ((await book(ALICE, slot('alice', 14))).body as { id: string })
      .id;
    const byAdmin: Response = await request(app)
      .patch(`${API}/reservations/${other}/cancel`)
      .set('Authorization', ADMIN);
    expect(byAdmin.body).toMatchObject({ id: other, status: 'CANCELLED' });
  });

  it('lets only an admin confirm, even the owner cannot', async (): Promise<void> => {
    const id: string = await aliceReservation();
    expectError(
      await request(app)
        .patch(`${API}/reservations/${id}/confirm`)
        .set('Authorization', ALICE),
      403,
      'FORBIDDEN',
    );
    const res: Response = await request(app)
      .patch(`${API}/reservations/${id}/confirm`)
      .set('Authorization', ADMIN);
    expect(res.body).toMatchObject({ id, status: 'CONFIRMED' });
  });

  it('answers 404, not 403, for a reservation that does not exist', async (): Promise<void> => {
    expectError(
      await request(app)
        .patch(`${API}/reservations/0000000000000000000009ff/cancel`)
        .set('Authorization', BOB),
      404,
      'RESERVATION_NOT_FOUND',
    );
  });
});

describe('request sanitization (NoSQL injection, prototype pollution)', () => {
  it.each([
    [
      'an operator object as userId',
      { ...slot('alice', 10), userId: { $ne: null } },
      'body.userId.$ne',
    ],
    [
      'an operator object as resourceId',
      { ...slot('alice', 10), resourceId: { $gt: '' } },
      'body.resourceId.$gt',
    ],
    [
      'a top-level operator key',
      { ...slot('alice', 10), $where: 'sleep(1000)' },
      'body.$where',
    ],
    [
      'a dotted key',
      { ...slot('alice', 10), 'status.value': 'CONFIRMED' },
      'body.status.value',
    ],
    [
      'an operator inside an array',
      { ...slot('alice', 10), tags: [{ $gt: 1 }] },
      'body.tags[0].$gt',
    ],
  ])('rejects %s', async (_case: string, body: object, path: string): Promise<void> => {
    const res: Response = await book(ALICE, body);
    expectError(res, 400, 'VALIDATION_ERROR');
    expect((res.body as { message: string }).message).toContain(
      `disallowed key at ${path}`,
    );
  });

  it('rejects a __proto__ key (prototype pollution)', async (): Promise<void> => {
    const res: Response = await request(app)
      .post(`${API}/reservations`)
      .set('Authorization', ALICE)
      .set('Content-Type', 'application/json')
      .send('{"resourceId":"x","__proto__":{"isAdmin":true}}');
    expectError(res, 400, 'VALIDATION_ERROR');
    expect((res.body as { message: string }).message).toContain('body.__proto__');
    expect(({} as { isAdmin?: unknown }).isAdmin).toBeUndefined();
  });

  it('rejects nesting deeper than 10 levels', async (): Promise<void> => {
    let deep: object = { leaf: true };
    for (let i = 0; i < 12; i += 1) {
      deep = { nested: deep };
    }
    const res: Response = await book(ALICE, { ...slot('alice', 10), deep });
    expectError(res, 400, 'VALIDATION_ERROR');
    expect((res.body as { message: string }).message).toContain(
      'nested more than 10 levels',
    );
  });

  it.each(['type[$ne]=ROOM', 'isAvailable[$exists]=true', 'a.b=1'])(
    'rejects the query string ?%s',
    async (query: string): Promise<void> => {
      expectError(
        await request(app).get(`${API}/resources?${query}`),
        400,
        'VALIDATION_ERROR',
      );
    },
  );

  it('still accepts a clean request', async (): Promise<void> => {
    expect((await book(ALICE, slot('alice', 10))).status).toBe(201);
    expect((await request(app).get(`${API}/resources?type=ROOM`)).status).toBe(200);
  });
});

describe('ReDoS guard on date-time parsing', () => {
  it('rejects a 100,000-digit fraction quickly', async (): Promise<void> => {
    const startedAt: number = Date.now();
    const res: Response = await book(ALICE, {
      ...slot('alice', 10),
      startTime: `2026-12-01T10:00:00.${'1'.repeat(100_000)}!`,
    });
    expectError(res, 400, 'VALIDATION_ERROR');
    expect(Date.now() - startedAt).toBeLessThan(1000);
  });
});
