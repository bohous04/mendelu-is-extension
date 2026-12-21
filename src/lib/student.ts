// The signed-in student's IS person id as a hook (the id itself: src/lib/uid.ts).
import { useEffect, useState } from 'preact/hooks';
import { watchStorageOwner } from './personal';
import { currentUid } from './uid';

export { uidFromPage } from './uid';

export function useStudentUid(): { uid: string | undefined; error: Error | undefined } {
  const [uid, setUid] = useState<string>();
  const [error, setError] = useState<Error>();
  useEffect(() => {
    currentUid().then(setUid, (e) => setError(e instanceof Error ? e : new Error(String(e))));
  }, []);
  return { uid, error };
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
