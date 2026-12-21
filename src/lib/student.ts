// The signed-in student's IS person id as a hook (the id itself: src/lib/uid.ts).
import { useEffect, useState } from 'preact/hooks';
import { watchStorageOwner } from './personal';
import { currentUid, provisionalUid } from './uid';

export { uidFromPage } from './uid';

/**
 * The student, at once when this page has the same IS login as when the header last confirmed them
 * (provisionalUid), else once the header confirms them. The header's answer always replaces the early one: another
 * student is a new id (the views remount on it), no student is the error. `waitForHeader`: only the header's answer,
 * for what acts in IS on its own ("Přihlásit automaticky").
 */
export function useStudentUid({ waitForHeader = false } = {}): { uid: string | undefined; error: Error | undefined } {
  const [state, setState] = useState<{ uid?: string; error?: Error }>({});
  useEffect(() => {
    let confirmed = false;
    if (!waitForHeader) {
      provisionalUid().then((uid) => {
        if (uid && !confirmed) setState({ uid });
      });
    }
    currentUid().then(
      (uid) => {
        confirmed = true;
        setState({ uid });
      },
      (e) => {
        confirmed = true;
        setState({ error: e instanceof Error ? e : new Error(String(e)) });
      },
    );
  }, []);
  return { uid: state.uid, error: state.error };
}

/** True once the storage stopped belonging to this page's student (see watchStorageOwner). */
export function useSignInChanged(): boolean {
  const [changed, setChanged] = useState(false);
  useEffect(() => {
    let live = true;
    let stop: (() => void) | undefined;
    // A missing student id is shown by the views themselves (useStudentUid).
    currentUid().then((uid) => live && (stop = watchStorageOwner(uid, () => setChanged(true))), () => undefined);
    return () => {
      live = false;
      stop?.();
    };
  }, []);
  return changed;
}
