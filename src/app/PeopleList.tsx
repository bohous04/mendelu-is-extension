// "Kdo jde se mnou": a collapsed list of the people on an exam term, in a subject or in a seminar group.
// Nothing is fetched until the student opens it; long lists come 40 at a time as IS pages them, and the
// rest only on request, one page after another. Other people's names live in this component's state only.
import { useEffect, useRef, useState } from 'preact/hooks';
import { isDemo } from '../lib/platform';
import { initials, personUrl, photoUrl, type PeoplePage, type Person } from '../lib/people';

type Props = {
  title: string;
  /** How many people, when it is known before the list is loaded (an exam term's "obsazeno"). */
  count?: number;
  load: (page: number, signal: AbortSignal) => Promise<PeoplePage>;
  /** Shown as it is, without the fold, loading its first page at once (the Předměty detail's Spolužáci tab, where
   * picking the list is the student's request). */
  inline?: boolean;
};

type State = { people: Person[]; loaded: number; pages: number; total: number };

/** Pause between pages when loading a whole long list, so a 700-name subject does not hit IS in a burst. */
const PAGE_GAP_MS = 300;
const SEARCH_FROM = 12;

/** The person's IS photo; their initials until it loads, and for good when IS has none (or in the apps' demo). */
function Face({ person }: { person: Person }) {
  const [photo, setPhoto] = useState<'loading' | 'shown' | 'none'>(isDemo() ? 'none' : 'loading');
  return (
    <span class="pl-ava" aria-hidden="true">
      {photo !== 'shown' && initials(person.name)}
      {photo !== 'none' && (
        <img src={photoUrl(person.id)} alt="" loading="lazy" decoding="async" onLoad={() => setPhoto('shown')} onError={() => setPhoto('none')} />
      )}
    </span>
  );
}

export function PeopleList({ title, count, load, inline }: Props) {
  const [open, setOpen] = useState(!!inline);
  const [state, setState] = useState<State>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [query, setQuery] = useState('');
  const run = useRef<AbortController | undefined>(undefined);
  /** The page the last load was to stop before, so "Zkusit znovu" carries on with what was asked ("Načíst všech"). */
  const goal = useRef(0);
  useEffect(() => {
    if (inline) fetchPages(0, 1);
    return () => run.current?.abort();
  }, []);

  const fetchPages = async (from: number, to: number) => {
    run.current?.abort();
    const ac = (run.current = new AbortController());
    goal.current = to;
    setBusy(true);
    setError(undefined);
    try {
      for (let page = from; page < to; page++) {
        if (page > from) await new Promise((r) => setTimeout(r, PAGE_GAP_MS));
        const got = await load(page, ac.signal);
        if (ac.signal.aborted) return;
        setState((prev) => {
          const seen = new Set(prev?.people.map((p) => p.id));
          return { people: [...(prev?.people ?? []), ...got.people.filter((p) => !seen.has(p.id))], loaded: page + 1, pages: got.pages, total: got.total };
        });
        to = Math.min(to, got.pages);
      }
    } catch (e) {
      if (!ac.signal.aborted) setError((e as Error).message);
    } finally {
      if (run.current === ac) setBusy(false);
    }
  };

  const toggle = () => {
    if (open) {
      run.current?.abort();
      setBusy(false);
    } else if (!state) fetchPages(0, 1);
    setOpen(!open);
  };

  const total = state?.total ?? count;
  const q = query.trim().toLocaleLowerCase('cs');
  const shown = state ? (q ? state.people.filter((p) => p.name.toLocaleLowerCase('cs').includes(q)) : state.people) : [];
  const more = state ? state.pages - state.loaded : 0;
  return (
    <div class={`pl${open ? ' is-open' : ''}${inline ? ' pl-inline' : ''}`} aria-label={inline ? title : undefined} role={inline ? 'region' : undefined}>
      {!inline && (
        <button type="button" class="pl-toggle" aria-expanded={open} onClick={toggle}>
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true">
            <path d="m9 6 6 6-6 6" />
          </svg>
          <span>{title}</span>
          {total !== undefined && <span class="pl-count">{total}</span>}
        </button>
      )}
      {open && (
        <div class="pl-body">
          {state && state.total >= SEARCH_FROM && (
            <input
              class="pl-search"
              type="search"
              placeholder={more ? `Hledat v načtených (${state.people.length} z ${state.total})` : 'Hledat jméno'}
              value={query}
              onInput={(e) => setQuery((e.target as HTMLInputElement).value)}
              aria-label="Hledat jméno"
            />
          )}
          {inline && state && state.people.length > 0 && <p class="pl-note pl-total">Celkem {state.total}</p>}
          {state && !state.people.length && <p class="pl-note">Nikdo tu zatím není.</p>}
          {state && state.people.length > 0 && !shown.length && <p class="pl-note">V načtených jménech nikdo takový není.</p>}
          {shown.length > 0 && (
            <ul class="pl-list">
              {shown.map((p) => (
                <li key={p.id}>
                  <a href={personUrl(p.id)} target="_blank">
                    <Face person={p} />
                    <span class="pl-text">
                      <span class="pl-name">{p.name}</span>
                      {p.info && <span class="pl-info">{p.info}</span>}
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          )}
          {q && more > 0 && !busy && (
            <p class="pl-note">
              Hledám jen v načtených {state!.people.length} z {state!.total}.
            </p>
          )}
          {busy && <p class="pl-note">Načítám{state ? ` (${state.people.length} z ${state.total})` : ''}…</p>}
          {error && (
            <p class="pl-note pl-error">
              Seznam se nepodařilo načíst ({error}).{' '}
              <button type="button" class="pl-more" onClick={() => fetchPages(state?.loaded ?? 0, Math.max(goal.current, (state?.loaded ?? 0) + 1))}>
                Zkusit znovu
              </button>
            </p>
          )}
          {!busy && !error && more > 0 && (
            <p class="pl-actions">
              <button type="button" class="pl-more" onClick={() => fetchPages(state!.loaded, state!.loaded + 1)}>
                Načíst dalších {Math.min(40, state!.total - state!.people.length)}
              </button>
              <button type="button" class="pl-more" onClick={() => fetchPages(state!.loaded, state!.pages)}>
                Načíst všech {state!.total}
              </button>
            </p>
          )}
        </div>
      )}
    </div>
  );
}
