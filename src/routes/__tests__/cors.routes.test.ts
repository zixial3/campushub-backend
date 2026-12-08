import type { Express } from 'express';
import request from 'supertest';
import type { Response } from 'supertest';
import { createApp } from '../../app';
import { appConfig } from '../../config/env';

// Production serves the frontend and the API from different origins, so the
// API must grant CORS to its own frontend, and to nothing else.

const FRONTEND = 'https://campushub-web.example.com';
const API = '/api/v1';

function appAllowing(origins: readonly string[]): Express {
  jest.replaceProperty(appConfig, 'clientOrigins', origins);
  return createApp();
}

afterEach((): void => {
  jest.restoreAllMocks();
});

describe('CORS', () => {
  it('grants the configured frontend origin on a simple request', async (): Promise<void> => {
    const res: Response = await request(appAllowing([FRONTEND]))
      .get(`${API}/resources`)
      .set('Origin', FRONTEND);
    expect(res.status).toBe(200);
    expect(res.headers['access-control-allow-origin']).toBe(FRONTEND);
    expect(res.headers['vary']).toMatch(/Origin/);
    // Bearer tokens, not cookies: credentials mode stays off.
    expect(res.headers['access-control-allow-credentials']).toBeUndefined();
  });

  it('answers the preflight for an authenticated PATCH before auth runs', async (): Promise<void> => {
    const res: Response = await request(appAllowing([FRONTEND]))
      .options(`${API}/reservations/0000000000000000000009ff/cancel`)
      .set('Origin', FRONTEND)
      .set('Access-Control-Request-Method', 'PATCH')
      .set('Access-Control-Request-Headers', 'authorization,content-type');
    expect(res.status).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBe(FRONTEND);
    expect(res.headers['access-control-allow-methods']).toContain('PATCH');
    expect(res.headers['access-control-allow-headers']).toContain('Authorization');
  });

  it.each([
    ['an unlisted origin', 'https://evil.example.com'],
    ['a look-alike subdomain', 'https://campushub-web.example.com.evil.com'],
    ['the right host over http', 'http://campushub-web.example.com'],
    ['the literal string null', 'null'],
  ])(
    'sends no CORS headers to %s',
    async (_case: string, origin: string): Promise<void> => {
      const app: Express = appAllowing([FRONTEND]);
      const simple: Response = await request(app)
        .get(`${API}/resources`)
        .set('Origin', origin);
      expect(simple.headers['access-control-allow-origin']).toBeUndefined();

      const preflight: Response = await request(app)
        .options(`${API}/reservations`)
        .set('Origin', origin)
        .set('Access-Control-Request-Method', 'POST');
      expect(preflight.headers['access-control-allow-origin']).toBeUndefined();
      expect(preflight.headers['access-control-allow-methods']).toBeUndefined();
    },
  );

  it('grants nothing cross-origin when no origins are configured', async (): Promise<void> => {
    const res: Response = await request(appAllowing([]))
      .get(`${API}/resources`)
      .set('Origin', FRONTEND);
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('allows several configured origins independently', async (): Promise<void> => {
    const other = 'http://localhost:3000';
    const app: Express = appAllowing([FRONTEND, other]);
    for (const origin of [FRONTEND, other]) {
      const res: Response = await request(app).get(`${API}/health`).set('Origin', origin);
      expect(res.headers['access-control-allow-origin']).toBe(origin);
    }
  });
});
