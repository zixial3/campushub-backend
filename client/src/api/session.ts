// The signed-in user's access token. The client only decodes the token to show
// who is signed in; it never trusts it. The server verifies the signature on
// every request.
//
// Kept in localStorage so a reload stays signed in. That makes the token
// readable by any script on the page (an XSS risk accepted for this dev token
// flow; see docs/security-audit.md). An httpOnly cookie is the production fix.

const STORAGE_KEY = 'campushub.accessToken';

export type Session = {
  token: string;
  userId: string;
  role: string;
  /** Milliseconds since the epoch. */
  expiresAt: number;
};

function decodePayload(token: string): Record<string, unknown> | null {
  const parts: string[] = token.split('.');
  if (parts.length !== 3 || parts[1] === undefined) {
    return null;
  }
  try {
    const json: string = atob(parts[1].replace(/-/g, '+').replace(/_/g, '/'));
    const payload: unknown = JSON.parse(json);
    return typeof payload === 'object' && payload !== null
      ? (payload as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/** The session a token describes, or null when it is malformed or expired. */
export function parseSession(token: string, now: number = Date.now()): Session | null {
  const trimmed: string = token.trim();
  const payload: Record<string, unknown> | null = decodePayload(trimmed);
  if (payload === null) {
    return null;
  }
  const { sub, role, exp } = payload;
  if (typeof sub !== 'string' || typeof role !== 'string' || typeof exp !== 'number') {
    return null;
  }
  const expiresAt: number = exp * 1000;
  return expiresAt > now ? { token: trimmed, userId: sub, role, expiresAt } : null;
}

function readStorage(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    // Storage can be blocked (private mode, disabled cookies): stay signed out.
    return null;
  }
}

export function loadSession(): Session | null {
  const token: string | null = readStorage();
  return token === null ? null : parseSession(token);
}

export function saveSession(session: Session): void {
  try {
    localStorage.setItem(STORAGE_KEY, session.token);
  } catch {
    // Not persisted; the session still works until the page reloads.
  }
}

export function clearSession(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Nothing stored to clear.
  }
}

/** The token to send, or null when signed out or expired. */
export function currentToken(): string | null {
  return loadSession()?.token ?? null;
}
