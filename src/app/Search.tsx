// One search over IS: the student's IS pages (their own IS menu, src/lib/ispages.ts) first, then people
// (IS's own name suggest). Opens on the #hledat hash, so Back and the Android back button close it, from
// the search button in every view's header, the one restyle adds to classic IS pages (content/search.tsx),
// or Ctrl/Cmd+K. Other people's details live only while the sheet is open.
import { useEffect, useRef, useState } from 'preact/hooks';
import { IsPageError, SessionExpiredError } from '../lib/is';
import { isStale, matchPages, readIndex, refreshIndex, type IsPage, type PageIndex } from '../lib/ispages';
import { MIN_QUERY, personUrl, searchPeople, type Person } from '../lib/people';

export const SEARCH_HASH = '#hledat';

/** Waits this long after the last keystroke, so typing a name sends one request, not one per letter. */
const DEBOUNCE_MS = 350;
/** Page titles are matched locally, so a shorter query is fine, but one letter matches half the menu. */
const MIN_PAGE_QUERY = 2;
/** The background refresh of a stale page index waits until the page itself has loaded what it needs. */
const BACKGROUND_REFRESH_MS = 4000;

type PeopleState =
  | { kind: 'idle' }
  | { kind: 'loading'; query: string }
  | { kind: 'done'; query: string; people: Person[]; more: boolean }
  | { kind: 'error'; query: string; message: string };

type PagesState = { index?: PageIndex; loading: boolean; error?: string };

function errorText(e: unknown): string {
  if (e instanceof SessionExpiredError) return 'Přihlášení do IS vypršelo. Přihlas se znovu a obnov stránku.';
  if (e instanceof IsPageError) return `${e.message}. IS možná změnil hledání.`;
  return 'IS teď neodpovídá.';
}

const isShortcut = (e: KeyboardEvent) => e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey;

export function Search() {
  // Opens only on a hash change: a reload with #hledat lands on the dashboard (App rewrites the hash).
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const sync = () => setOpen(location.hash === SEARCH_HASH);
    const onKey = (e: KeyboardEvent) => {
      if (!isShortcut(e)) return;
      e.preventDefault();
      if (location.hash !== SEARCH_HASH) location.hash = SEARCH_HASH;
    };
    addEventListener('hashchange', sync);
    addEventListener('popstate', sync);
    addEventListener('keydown', onKey);
    // A failed background refresh is only logged: opening the search retries it and shows the error.
    const timer = setTimeout(() => {
      readIndex()
        .then((index): unknown => isStale(index) && refreshIndex())
        .catch((e) => console.warn('IS Mendelu+: seznam stránek IS se nepodařilo obnovit', e));
    }, BACKGROUND_REFRESH_MS);
    return () => {
      clearTimeout(timer);
      removeEventListener('hashchange', sync);
      removeEventListener('popstate', sync);
      removeEventListener('keydown', onKey);
    };
  }, []);
  // The link pushed #hledat onto the history, so closing steps back to what was under it.
  const close = () => (location.hash === SEARCH_HASH ? history.back() : setOpen(false));
  return open ? <SearchSheet close={close} /> : null;
}

/** The stored page index right away, refreshed in the background when it is older than a day. */
function usePageIndex(): PagesState {
  const [state, setState] = useState<PagesState>({ loading: true });
  useEffect(() => {
    const ctl = new AbortController();
    (async () => {
      let index: PageIndex | undefined;
      try {
        index = await readIndex();
      } catch (e) {
        setState({ loading: false, error: `Úložiště rozšíření nejde přečíst (${(e as Error).message}). Obnov stránku.` });
        return;
      }
      if (!isStale(index)) {
        setState({ index, loading: false });
        return;
      }
      setState({ index, loading: true });
      try {
        const fresh = await refreshIndex();
        if (!ctl.signal.aborted) setState({ index: fresh, loading: false });
      } catch (e) {
        if (!ctl.signal.aborted) setState({ index, loading: false, error: errorText(e) });
      }
    })();
    return () => ctl.abort();
  }, []);
  return state;
}

function SearchSheet({ close }: { close: () => void }) {
  const [query, setQuery] = useState('');
  const [people, setPeople] = useState<PeopleState>({ kind: 'idle' });
  const pages = usePageIndex();
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);

  const q = query.trim().replace(/\s+/g, ' ');
  useEffect(() => {
    if (q.length < MIN_QUERY) {
      setPeople({ kind: 'idle' });
      return;
    }
    const ctl = new AbortController();
    const timer = setTimeout(() => {
      setPeople({ kind: 'loading', query: q });
      searchPeople(q, ctl.signal).then(
        (r) => setPeople({ kind: 'done', query: q, ...r }),
        (e) => ctl.signal.aborted || setPeople({ kind: 'error', query: q, message: errorText(e) }),
      );
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      ctl.abort();
    };
  }, [q]);

  const found = q.length >= MIN_PAGE_QUERY && pages.index ? matchPages(q, pages.index.pages) : [];
  // Enter opens the best page, as a launcher does.
  const onSubmit = (e: Event) => {
    e.preventDefault();
    if (found[0]) location.href = found[0].url;
  };

  return (
    <div class="ps-wrap" onKeyDown={(e) => e.key === 'Escape' && close()}>
      <div class="ps-backdrop" onClick={close} />
      <div class="ps" role="dialog" aria-modal="true" aria-label="Hledat v IS">
        <form class="ps-head" onSubmit={onSubmit}>
          <label class="ps-field">
            <SearchIcon />
            <input
              ref={input}
              type="search"
              placeholder="Stránka IS nebo jméno"
              aria-label="Stránka IS nebo jméno"
              autocomplete="off"
              enterkeyhint="go"
              spellcheck={false}
              value={query}
              onInput={(e) => setQuery(e.currentTarget.value)}
            />
          </label>
          <button type="button" class="btn btn-ghost ps-close" onClick={close}>
            Zavřít
          </button>
        </form>
        <div class="ps-body" aria-live="polite">
          {q.length < MIN_PAGE_QUERY ? (
            <p class="ps-note">Aplikace a stránky z tvého menu IS, studenti a zaměstnanci MENDELU.</p>
          ) : (
            <>
              <h2 class="ps-section">Stránky IS</h2>
              <PageResults query={q} found={found} state={pages} />
              <h2 class="ps-section">Lidé</h2>
              <PeopleResults state={people} />
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function PageResults({ query, found, state }: { query: string; found: IsPage[]; state: PagesState }) {
  if (!state.index) {
    if (state.loading) return <p class="ps-note">Načítám stránky z tvého menu IS…</p>;
    return <p class="ps-note ps-error">Stránky IS nejde načíst: {state.error}</p>;
  }
  return (
    <>
      {found.length ? (
        <ul class="ps-list">
          {found.map((p) => (
            <li key={p.url}>
              <a class="ps-row" href={p.url}>
                <span class="ps-name">{p.title}</span>
                {p.path.length > 0 && <span class="ps-info">{p.path.join(' › ')}</span>}
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p class="ps-note">V menu IS nic jako „{query}“ není.</p>
      )}
      {state.error && <p class="ps-note ps-error">Seznam stránek se nepodařilo obnovit: {state.error}</p>}
    </>
  );
}

function PeopleResults({ state }: { state: PeopleState }) {
  if (state.kind === 'idle') return <p class="ps-note">Lidi hledám od {MIN_QUERY} písmen.</p>;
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
