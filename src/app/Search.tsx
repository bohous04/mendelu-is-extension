// One search over IS: the student's IS pages (their own IS menu, src/lib/ispages.ts) first, then people
// (IS's own name suggest). Opens on the #hledat hash (search-nav.ts), so Back and the Android back button
// close it, from the search button in every view's header, the one content/search.ts adds to classic IS
// pages, or Ctrl/Cmd+K. A native modal <dialog>: the page under it is inert, Escape closes it.
// Other people's details live only while the sheet is open.
import { useEffect, useRef, useState } from 'preact/hooks';
import { assertOpenableIsPage, IsPageError, SessionExpiredError } from '../lib/is';
import { isStale, matchPages, readIndex, refreshIndex, suggestedPages, type IsPage, type PageIndex } from '../lib/ispages';
import { MIN_QUERY, personUrl, searchPeople, type Person } from '../lib/people';
import { currentUid } from '../lib/uid';
import { closeSearch, watchSearch } from './search-nav';
import { useScrollLock } from './scroll-lock';
import { useSheetDrag } from './sheet-drag';
import { BACKGROUND_REFRESH_MS, refreshPagesInBackground } from './search-refresh';

export { SEARCH_HASH } from './search-nav';

/** Waits this long after the last keystroke, so typing a name sends one request, not one per letter. */
const DEBOUNCE_MS = 350;
/** Page titles are matched locally, so a shorter query is fine, but one letter matches half the menu. */
const MIN_PAGE_QUERY = 2;
/** Before typing: this many of the student's own IS menu pages (suggestedPages). */
const SUGGESTED = 7;

type PeopleState =
  | { kind: 'idle' }
  | { kind: 'loading'; query: string }
  | { kind: 'done'; query: string; people: Person[]; more: boolean }
  | { kind: 'error'; query: string; message: string };

type PagesState = { index?: PageIndex; loading: boolean; error?: string };

function errorText(e: unknown): string {
  if (e instanceof SessionExpiredError) return 'Přihlášení do IS vypršelo. Přihlas se znovu a obnov stránku.';
  if (e instanceof IsPageError) return `${e.message}. IS možná změnil stránku.`;
  return 'IS teď neodpovídá.';
}

/** The dashboard's search: content/app.tsx renders it inside the dashboard. */
export function Search() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const stop = watchSearch(setOpen);
    const timer = setTimeout(refreshPagesInBackground, BACKGROUND_REFRESH_MS);
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, []);
  return open ? <SearchSheet close={closeSearch} /> : null;
}

/** The stored page index right away, rebuilt when it is older than a day (the student asked: no back-off). */
function usePageIndex(): PagesState {
  const [state, setState] = useState<PagesState>({ loading: true });
  useEffect(() => {
    const ctl = new AbortController();
    const set = (s: PagesState) => ctl.signal.aborted || setState(s);
    (async () => {
      let uid: string;
      let index: PageIndex | undefined;
      try {
        uid = await currentUid();
        index = await readIndex(uid);
      } catch (e) {
        set({ loading: false, error: e instanceof IsPageError ? errorText(e) : `Úložiště rozšíření nejde přečíst (${(e as Error).message}). Obnov stránku.` });
        return;
      }
      if (!isStale(index)) return set({ index, loading: false });
      set({ index, loading: true });
      try {
        set({ index: await refreshIndex(uid), loading: false });
      } catch (e) {
        set({ index, loading: false, error: errorText(e) });
      }
    })();
    return () => ctl.abort();
  }, []);
  return state;
}

const plural = (n: number, one: string, few: string, many: string) => `${n} ${n === 1 ? one : n >= 2 && n <= 4 ? few : many}`;

export function SearchSheet({ close }: { close: () => void }) {
  const [query, setQuery] = useState('');
  const [people, setPeople] = useState<PeopleState>({ kind: 'idle' });
  const pages = usePageIndex();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const d = dialog.current!;
    d.showModal();
    input.current?.focus();
    return () => d.open && d.close();
  }, []);
  // Full screen on a phone: a swipe down closes it like Zavřít.
  useSheetDrag(dialog, close);
  useScrollLock();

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
        (r) => ctl.signal.aborted || setPeople({ kind: 'done', query: q, ...r }),
        (e) => ctl.signal.aborted || setPeople({ kind: 'error', query: q, message: errorText(e) }),
      );
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      ctl.abort();
    };
  }, [q]);

  const searching = q.length >= MIN_PAGE_QUERY;
  const found = searching && pages.index ? matchPages(q, pages.index.pages) : [];
  // Enter opens the best page, as a launcher does; checked again against today's rules before it opens.
  const onSubmit = (e: Event) => {
    e.preventDefault();
    if (!found[0]) return;
    assertOpenableIsPage(new URL(found[0].url));
    // Followed as the row's own link, so whatever stops a tap on it (the apps' demo does) stops Enter too.
    dialog.current?.querySelector<HTMLAnchorElement>('.ps-row')?.click();
  };

  // Read out once per change instead of the whole result lists on every keystroke.
  const status = !searching
    ? ''
    : [
        pages.index && plural(found.length, 'stránka', 'stránky', 'stránek'),
        people.kind === 'done' && plural(people.people.length, 'člověk', 'lidé', 'lidí'),
        found[0] && `Enter otevře ${found[0].title}`,
      ]
        .filter(Boolean)
        .join(', ');

  return (
    <dialog
      ref={dialog}
      class="ps"
      aria-label="Hledat v IS"
      // Escape: close through the history, like every other way out.
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      // The dialog element itself is hit only outside its content, on the backdrop.
      onClick={(e) => e.target === e.currentTarget && close()}
    >
      <div class="ps-in">
        <div class="sheet-handle" aria-hidden="true" />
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
          <button type="button" class="btn ps-close" onClick={close}>
            Zavřít
          </button>
        </form>
        <p class="ps-sr" role="status">
          {status}
        </p>
        <div class="ps-body">
          {!searching ? (
            <>
              <p class="ps-note">Aplikace a stránky z tvého menu IS, studenti a zaměstnanci MENDELU.</p>
              {pages.index && pages.index.pages.length > 0 && (
                <>
                  <h2 class="ps-section">Z tvého menu IS</h2>
                  <PageList pages={suggestedPages(pages.index.pages, SUGGESTED)} />
                </>
              )}
            </>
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
    </dialog>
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
        <PageList pages={found} enter />
      ) : (
        <p class="ps-note">V menu IS nic jako „{query}“ není.</p>
      )}
      {state.error && <p class="ps-note ps-error">Seznam stránek se nepodařilo obnovit: {state.error}</p>}
    </>
  );
}

/** enter: the first row is what Enter opens, and says so. */
function PageList({ pages, enter }: { pages: IsPage[]; enter?: boolean }) {
  return (
    <ul class="ps-list">
      {pages.map((p, i) => (
        <li key={p.url}>
          <a class="ps-row" href={p.url}>
            <span class="ps-name">
              {p.title}
              {enter && i === 0 && (
                <kbd class="ps-enter" aria-hidden="true">
                  Enter
                </kbd>
              )}
            </span>
            {p.path.length > 0 && <span class="ps-info">{p.path.join(' › ')}</span>}
          </a>
        </li>
      ))}
    </ul>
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
