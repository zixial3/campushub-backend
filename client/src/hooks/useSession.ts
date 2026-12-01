import { useCallback, useState } from 'react';
import { clearSession, loadSession, parseSession, saveSession } from '../api/session';
import type { Session } from '../api/session';

export type SessionState = {
  session: Session | null;
  /** Resolves to an error message, or null when the token was accepted. */
  signIn: (token: string) => string | null;
  signOut: () => void;
};

export function useSession(): SessionState {
  const [session, setSession] = useState<Session | null>(loadSession);

  const signIn = useCallback((token: string): string | null => {
    const next: Session | null = parseSession(token);
    if (next === null) {
      return 'That is not a valid, unexpired access token.';
    }
    saveSession(next);
    setSession(next);
    return null;
  }, []);

  const signOut = useCallback((): void => {
    clearSession();
    setSession(null);
  }, []);

  return { session, signIn, signOut };
}
