// The signed-in student's IS person id as a hook (the id itself: src/lib/uid.ts).
import { useEffect, useState } from 'preact/hooks';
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
