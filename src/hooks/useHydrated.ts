import { useEffect, useState } from 'react';
import { useNotes } from '../stores/notes';
import { useSettings } from '../stores/settings';

const allHydrated = () => useSettings.persist.hasHydrated() && useNotes.persist.hasHydrated();

/** True once settings and notes have been read from disk. */
export function useHydrated(): boolean {
  const [hydrated, setHydrated] = useState(allHydrated);
  useEffect(() => {
    const check = () => setHydrated(allHydrated());
    const offA = useSettings.persist.onFinishHydration(check);
    const offB = useNotes.persist.onFinishHydration(check);
    check();
    return () => {
      offA();
      offB();
    };
  }, []);
  return hydrated;
}
