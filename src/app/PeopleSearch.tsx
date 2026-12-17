// People search over IS's own name suggest. Opens on the #lide hash (the search button in every view's
// header links there), so Back and the Android back button close it. Results live only while it is open.
import { useEffect, useRef, useState } from 'preact/hooks';
import { IsPageError, SessionExpiredError } from '../lib/is';
import { MIN_QUERY, personUrl, searchPeople, type Person } from '../lib/people';

export const SEARCH_HASH = '#lide';

/** Waits this long after the last keystroke, so typing a name sends one request, not one per letter. */
const DEBOUNCE_MS = 350;

type State =
  | { kind: 'idle' }
  | { kind: 'loading'; query: string }
  | { kind: 'done'; query: string; people: Person[]; more: boolean }
  | { kind: 'error'; query: string; message: string };

function errorText(e: unknown): string {
  if (e instanceof SessionExpiredError) return 'Přihlášení do IS vypršelo. Přihlas se znovu a obnov stránku.';
  if (e instanceof IsPageError) return `${e.message}. IS možná změnil hledání.`;
  return 'IS teď neodpovídá.';
}

export function PeopleSearch() {
  // Opens only on a hash change: a reload with #lide lands on the dashboard (App rewrites the hash).
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const sync = () => setOpen(location.hash === SEARCH_HASH);
    addEventListener('hashchange', sync);
    addEventListener('popstate', sync);
    return () => {
      removeEventListener('hashchange', sync);
      removeEventListener('popstate', sync);
    };
  }, []);
  // The link pushed #lide onto the history, so closing steps back to the view under it.
  const close = () => (location.hash === SEARCH_HASH ? history.back() : setOpen(false));
  return open ? <SearchSheet close={close} /> : null;
}

function SearchSheet({ close }: { close: () => void }) {
  const [query, setQuery] = useState('');
  const [state, setState] = useState<State>({ kind: 'idle' });
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);

  const q = query.trim().replace(/\s+/g, ' ');
  useEffect(() => {
    if (q.length < MIN_QUERY) {
      setState({ kind: 'idle' });
      return;
    }
    const ctl = new AbortController();
    const timer = setTimeout(() => {
      setState({ kind: 'loading', query: q });
      searchPeople(q, ctl.signal).then(
        (r) => setState({ kind: 'done', query: q, ...r }),
        (e) => ctl.signal.aborted || setState({ kind: 'error', query: q, message: errorText(e) }),
      );
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      ctl.abort();
    };
  }, [q]);

  return (
    <div class="ps-wrap" onKeyDown={(e) => e.key === 'Escape' && close()}>
      <div class="ps-backdrop" onClick={close} />
      <div class="ps" role="dialog" aria-modal="true" aria-label="Hledat lidi">
        <div class="ps-head">
          <label class="ps-field">
            <SearchIcon />
            <input
              ref={input}
              type="search"
              placeholder="Jméno nebo příjmení"
              aria-label="Jméno nebo příjmení"
              autocomplete="off"
              autocapitalize="words"
              enterkeyhint="search"
              spellcheck={false}
              value={query}
              onInput={(e) => setQuery(e.currentTarget.value)}
            />
          </label>
          <button type="button" class="btn btn-ghost ps-close" onClick={close}>
            Zavřít
          </button>
        </div>
        <div class="ps-body" aria-live="polite">
          <Results state={state} />
        </div>
      </div>
    </div>
  );
}

function Results({ state }: { state: State }) {
  if (state.kind === 'idle') return <p class="ps-note">Studenti i zaměstnanci MENDELU. Napiš aspoň {MIN_QUERY} písmena.</p>;
  if (state.kind === 'loading') return <p class="ps-note">Hledám „{state.query}“…</p>;
  if (state.kind === 'error')
    return (
      <p class="ps-note ps-error">
        {state.message}{' '}
        <a href="/auth/lide/index.pl?lang=cz">Hledat v IS</a>
      </p>
    );
  if (!state.people.length) return <p class="ps-note">Nikoho jménem „{state.query}“ IS nenašel.</p>;
  return (
    <>
      <ul class="ps-list">
        {state.people.map((p) => (
          <li key={p.id}>
            <a class="ps-row" href={personUrl(p.id)}>
              <span class="ps-name">{p.name}</span>
              {p.info && <span class="ps-info">{p.info}</span>}
            </a>
          </li>
        ))}
      </ul>
      {state.more && <p class="ps-note">IS našel víc lidí, než ukazuje. Upřesni jméno.</p>}
    </>
  );
}

export const SearchIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true">
    <circle cx="11" cy="11" r="6.5" />
    <path d="M16 16l4.5 4.5" />
  </svg>
);
