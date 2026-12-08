import type { Server } from 'node:http';
import type { Express } from 'express';
import { initializeApp } from './app';
import { appConfig } from './config/env';
import { disconnectDatabase } from './config/database';
import { seedResourcesIfEmpty } from './scripts/seed';

function listen(app: Express): Server {
  return app.listen(appConfig.port, (): void => {
    console.log(
      `${appConfig.serviceName} listening on http://localhost:${appConfig.port}${appConfig.apiPrefix}`,
    );
  });
}

function registerShutdown(server: Server): void {
  const shutdown = (signal: string): void => {
    console.log(`Received ${signal}, closing server.`);
    server.close((): void => {
      disconnectDatabase()
        .then((): void => {
          process.exit(0);
        })
        .catch((err: unknown): void => {
          console.error('Failed to close database connection:', err);
          process.exit(1);
        });
    });
  };
  process.on('SIGINT', (): void => {
    shutdown('SIGINT');
  });
  process.on('SIGTERM', (): void => {
    shutdown('SIGTERM');
  });
}

// A rejection or exception that escaped every handler leaves the process in an
// unknown state; log it and exit so the supervisor restarts a clean instance.
function registerCrashHandlers(): void {
  process.on('unhandledRejection', (reason: unknown): void => {
    console.error('Unhandled promise rejection:', reason);
    process.exit(1);
  });
  process.on('uncaughtException', (err: Error): void => {
    console.error('Uncaught exception:', err);
    process.exit(1);
  });
}

async function main(): Promise<void> {
  registerCrashHandlers();
  const app: Express = await initializeApp();
  if (appConfig.seedIfEmpty) {
    const inserted: number = await seedResourcesIfEmpty();
    console.log(`SEED_IF_EMPTY: inserted ${inserted} seed resources.`);
  }
  registerShutdown(listen(app));
}

main().catch((err: unknown): void => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
