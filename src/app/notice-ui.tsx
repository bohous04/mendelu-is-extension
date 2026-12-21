// What the floating notice card and the board's "Skrytá upozornění" share: the level labels, how a notice
// renders, and the remembered dismissals, so hiding a notice in the card moves it to the board at once.
import { useEffect, useState } from 'preact/hooks';
import { CLASSIC_HOME_URL } from '../lib/classic';
import type { Notice } from './home';

export const LEVEL_LABEL: Record<Notice['level'], string> = { crit: 'Důležité', warning: 'Upozornění' };

/** A notice's text with IS's links, and "Otevřít v IS" when IS shows the rest only on its classic home. */
export function NoticeText({ n }: { n: Notice }) {
  return (
    <>
      {n.parts.map((p, j) => (p.href ? <a key={j} href={p.href}>{p.text}</a> : p.text))}
      {n.opensInIs && (
        <>
          {' '}
          <a href={CLASSIC_HOME_URL}>Otevřít v IS</a>
        </>
      )}
    </>
  );
}

const HIDDEN_KEY = 'isplus:notices:hidden';
const listeners = new Set<() => void>();

// Set when storage refused the write (full or blocked site data): the dismissal still holds for this visit.
let unsaved: string[] | undefined;

function readHidden(): string[] {
  if (unsaved) return unsaved;
  try {
    const v = JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return []; // unreadable preference: show every notice, which is the safe side
  }
}

/** The ids of dismissed notices, and a setter that stores them and updates every component using this hook. */
export function useHiddenNotices(): [string[], (next: string[]) => void] {
  const [hidden, setHidden] = useState(readHidden);
  useEffect(() => {
    const update = () => setHidden(readHidden());
    listeners.add(update);
    return () => void listeners.delete(update);
  }, []);
  const save = (next: string[]) => {
    try {
      localStorage.setItem(HIDDEN_KEY, JSON.stringify(next));
      unsaved = undefined;
    } catch {
      unsaved = next;
    }
    listeners.forEach((f) => f());
  };
  return [hidden, save];
}
