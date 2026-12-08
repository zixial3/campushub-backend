import express, { type Express } from 'express';
import { appConfig, requireJwtSecret } from './config/env';
import { connectDatabase } from './config/database';
import { createCors } from './middleware/cors';
import { errorHandler } from './middleware/errorHandler';
import { notFoundHandler } from './middleware/notFoundHandler';
import { sanitizeRequest } from './middleware/sanitize';
import { apiRouter } from './routes';

export function createApp(): Express {
  const app: Express = express();

  app.disable('x-powered-by');
  // First: CORS preflights must be answered before body parsing and auth.
  app.use(createCors(appConfig.clientOrigins));
  app.use(express.json());
  // Before any route: operator, dotted and prototype keys never reach a handler.
  app.use(sanitizeRequest);

  app.use(appConfig.apiPrefix, apiRouter);

  // Registered last: unmatched routes, then centralized error handling.
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

// Connects before the app is built, so no request is served without a database.
export async function initializeApp(): Promise<Express> {
  // Fail at startup, not on the first authenticated request.
  requireJwtSecret();
  await connectDatabase(appConfig.mongodbUri);
  return createApp();
}
