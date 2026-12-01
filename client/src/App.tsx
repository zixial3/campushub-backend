import { useCallback, useMemo, useState } from 'react';
import type { JSX } from 'react';
import type { Resource } from '../../shared/contract';
import { BookingForm } from './components/BookingForm';
import { ResourceList } from './components/ResourceList';
import { SessionPanel } from './components/SessionPanel';
import { UserReservations } from './components/UserReservations';
import { useResources } from './hooks/useResources';
import { useSession } from './hooks/useSession';
import styles from './App.module.css';

export function App(): JSX.Element {
  // Who is signed in comes from the access token; the API enforces it.
  const { session, signIn, signOut } = useSession();
  const userId: string | null = session?.userId ?? null;
  const [selected, setSelected] = useState<Resource | null>(null);
  const [bookingsVersion, setBookingsVersion] = useState<number>(0);
  const { data: allResources } = useResources();

  const resourceNames = useMemo(
    (): ReadonlyMap<string, string> =>
      new Map(
        allResources.map((resource: Resource): [string, string] => [
          resource.id,
          resource.name,
        ]),
      ),
    [allResources],
  );

  const handleBooked = useCallback((): void => {
    setBookingsVersion((version: number): number => version + 1);
  }, []);

  return (
    <div className={styles.shell}>
      <header className={styles.topbar}>
        <div className={styles.brand}>
          <span className={styles.logo} aria-hidden="true" />
          <div>
            <h1 className={styles.title}>CampusHub</h1>
            <p className={styles.subtitle}>Reserve study rooms, equipment, and labs</p>
          </div>
        </div>
        <SessionPanel session={session} onSignIn={signIn} onSignOut={signOut} />
      </header>

      <main className={styles.layout}>
        <div className={styles.primary}>
          <ResourceList
            selectedResourceId={selected?.id ?? null}
            onSelect={setSelected}
          />
        </div>
        <aside className={styles.sidebar}>
          {userId === null ? (
            <p className={styles.hint}>
              Sign in with an access token to book a resource and see your bookings.
            </p>
          ) : (
            <>
              {selected !== null ? (
                <BookingForm
                  key={`${selected.id}:${userId}`}
                  resource={selected}
                  userId={userId}
                  onBooked={handleBooked}
                  onClose={(): void => setSelected(null)}
                />
              ) : (
                <p className={styles.hint}>
                  Choose an available resource to book a time slot.
                </p>
              )}
              <UserReservations
                key={userId}
                userId={userId}
                resourceNames={resourceNames}
                refreshToken={bookingsVersion}
              />
            </>
          )}
        </aside>
      </main>
    </div>
  );
}
