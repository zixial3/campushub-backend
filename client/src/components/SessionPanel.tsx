import { useState } from 'react';
import type { FormEvent, JSX } from 'react';
import type { Session } from '../api/session';
import styles from './SessionPanel.module.css';

export interface SessionPanelProps {
  session: Session | null;
  onSignIn: (token: string) => string | null;
  onSignOut: () => void;
}

/** Shows who is signed in, or a form to sign in with an access token. */
export function SessionPanel({
  session,
  onSignIn,
  onSignOut,
}: SessionPanelProps): JSX.Element {
  const [draft, setDraft] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  if (session !== null) {
    return (
      <div className={styles.panel}>
        <p className={styles.identity} role="status">
          Signed in as <strong>{session.userId}</strong>
          <span className={styles.role}>{session.role}</span>
        </p>
        <button type="button" className={styles.button} onClick={onSignOut}>
          Sign out
        </button>
      </div>
    );
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const message: string | null = onSignIn(draft);
    setError(message);
    if (message === null) {
      setDraft('');
    }
  };

  return (
    <form className={styles.panel} onSubmit={handleSubmit}>
      <label htmlFor="access-token" className={styles.label}>
        Access token
      </label>
      <input
        id="access-token"
        type="password"
        className={styles.input}
        value={draft}
        onChange={(event): void => setDraft(event.target.value)}
        aria-invalid={error !== null}
        aria-describedby="access-token-help"
        autoComplete="off"
        spellCheck={false}
      />
      <button type="submit" className={styles.button} disabled={draft.trim() === ''}>
        Sign in
      </button>
      <p id="access-token-help" className={error === null ? styles.help : styles.error}>
        {error ?? 'Get one with: npm run token -- <your-id>'}
      </p>
    </form>
  );
}
