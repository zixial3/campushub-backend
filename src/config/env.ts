import { config } from 'dotenv';

// quiet: dotenv's banner goes to stdout, which would corrupt `npm run token` output.
config({ quiet: true });

// HS256 is only as strong as its key; shorter secrets are brute-forceable.
const MIN_JWT_SECRET_LENGTH = 32;

export interface AppConfig {
  readonly nodeEnv: string;
  readonly port: number;
  readonly apiPrefix: string;
  readonly serviceName: string;
  readonly mongodbUri: string;
  /** Undefined only for tools that never touch tokens (e.g. `npm run seed`). */
  readonly jwtSecret: string | undefined;
  readonly jwtIssuer: string;
  readonly jwtAudience: string;
  /**
   * Browser origins allowed to call the API cross-origin (CORS). Empty means
   * same-origin only, which is all the dev proxy and Docker Compose need.
   */
  readonly clientOrigins: readonly string[];
  /** Insert the seed resources at startup when the collection is empty. */
  readonly seedIfEmpty: boolean;
}

// Each reader takes the variable's value, read at the call site with a literal
// key, rather than looking up process.env[name] with a dynamic key.
function readString(raw: string | undefined, fallback: string): string {
  return raw === undefined || raw.trim() === '' ? fallback : raw.trim();
}

function readRequiredString(name: string, raw: string | undefined): string {
  if (raw === undefined || raw.trim() === '') {
    throw new Error(`Environment variable ${name} is required; see .env-example.`);
  }
  return raw.trim();
}

function readPort(name: string, raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw.trim() === '') {
    return fallback;
  }
  const parsed: number = Number.parseInt(raw, 10);
  if (!Number.isInteger(parsed) || parsed <= 0 || parsed > 65535) {
    throw new Error(
      `Environment variable ${name} must be a valid port, received "${raw}"`,
    );
  }
  return parsed;
}

function readOptionalSecret(name: string, raw: string | undefined): string | undefined {
  if (raw === undefined || raw.trim() === '') {
    return undefined;
  }
  const secret: string = raw.trim();
  if (secret.length < MIN_JWT_SECRET_LENGTH) {
    // The value itself is never echoed.
    throw new Error(
      `Environment variable ${name} must be at least ${MIN_JWT_SECRET_LENGTH} characters.`,
    );
  }
  return secret;
}

/** CLIENT_ORIGIN: comma-separated origins such as https://app.example.com. */
function readOrigins(name: string, raw: string | undefined): readonly string[] {
  if (raw === undefined || raw.trim() === '') {
    return [];
  }
  return raw.split(',').map((entry: string): string => {
    const value: string = entry.trim();
    let origin: string;
    try {
      origin = new URL(value).origin;
    } catch {
      throw new Error(`Environment variable ${name} has an invalid origin: "${value}".`);
    }
    // An origin is scheme://host[:port] only; a path or trailing slash would
    // never equal the browser's Origin header, so it is a configuration error.
    if (origin !== value) {
      throw new Error(
        `Environment variable ${name} must list bare origins like ${origin}, got "${value}".`,
      );
    }
    return origin;
  });
}

function readFlag(raw: string | undefined): boolean {
  return raw !== undefined && ['1', 'true', 'yes'].includes(raw.trim().toLowerCase());
}

export const appConfig: AppConfig = {
  nodeEnv: readString(process.env['NODE_ENV'], 'development'),
  port: readPort('PORT', process.env['PORT'], 3000),
  apiPrefix: readString(process.env['API_PREFIX'], '/api/v1'),
  serviceName: readString(process.env['SERVICE_NAME'], 'campushub-backend'),
  // No fallback: a default URI would silently point production at localhost.
  mongodbUri: readRequiredString('MONGODB_URI', process.env['MONGODB_URI']),
  // No fallback either: a default secret would let anyone mint valid tokens.
  jwtSecret: readOptionalSecret('JWT_SECRET', process.env['JWT_SECRET']),
  jwtIssuer: readString(process.env['JWT_ISSUER'], 'campushub'),
  jwtAudience: readString(process.env['JWT_AUDIENCE'], 'campushub-api'),
  clientOrigins: readOrigins('CLIENT_ORIGIN', process.env['CLIENT_ORIGIN']),
  seedIfEmpty: readFlag(process.env['SEED_IF_EMPTY']),
};

/** The signing secret, or a startup-time error naming the missing variable. */
export function requireJwtSecret(): string {
  if (appConfig.jwtSecret === undefined) {
    throw new Error('Environment variable JWT_SECRET is required; see .env-example.');
  }
  return appConfig.jwtSecret;
}
