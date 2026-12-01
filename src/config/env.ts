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
};

/** The signing secret, or a startup-time error naming the missing variable. */
export function requireJwtSecret(): string {
  if (appConfig.jwtSecret === undefined) {
    throw new Error('Environment variable JWT_SECRET is required; see .env-example.');
  }
  return appConfig.jwtSecret;
}
