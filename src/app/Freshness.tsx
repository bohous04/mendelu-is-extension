// How fresh the data on a view is, and the one way to reload it. Every view shows it in the same
// place (the page header's end), with the same wording and the same button.
import { createContext, type ComponentChildren } from 'preact';
import { useContext, useEffect, useState } from 'preact/hooks';
import type { Cached } from '../lib/cache';
import { SessionExpiredError } from '../lib/is';

/** 'právě teď', 'před 5 min', 'před 3 h', 'před 2 dny'. A timestamp in the future (clock skew) reads as now. */
export function agoText(fetchedAt: number, nowMs: number): string {
  const min = Math.floor(Math.max(0, nowMs - fetchedAt) / 60_000);
  if (min < 1) return 'právě teď';
  if (min < 60) return `před ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `před ${h} h`;
  const d = Math.floor(h / 24);
  return `před ${d} ${d === 1 ? 'dnem' : 'dny'}`;
}

export type FreshnessState = { loading: boolean; fetchedAt?: number; error?: Error };

/** Younger data needs no age on a phone's header: it is shown only while loading, after an error or once older. */
export const QUIET_AGE_MS = 60 * 60_000;

/** Whether the line only says the data is recent (under QUIET_AGE_MS), which a phone's header leaves out. */
export function isQuiet({ loading, fetchedAt, error }: FreshnessState, nowMs: number): boolean {
  return !loading && !error && fetchedAt !== undefined && nowMs - fetchedAt < QUIET_AGE_MS;
}

/** The status line: loading wins over an older error, an error says how old the data on screen is. */
export function freshnessText({ loading, fetchedAt, error }: FreshnessState, nowMs: number): string {
  if (loading) return 'Načítám…';
  const age = fetchedAt === undefined ? '' : agoText(fetchedAt, nowMs);
  if (error) {
    const what = error instanceof SessionExpiredError ? 'Přihlášení do IS vypršelo' : 'Obnovení selhalo';
    return age ? `${what} · data ${age}` : what;
  }
  return age ? `Aktualizováno ${age}` : '';
}

/**
 * Several sources shown together: loading while any loads, the age of the oldest one, the first error.
 * A source that has never loaded has no age; while it loads or fails, the line says so instead.
 */
export function combine(sources: Pick<Cached<unknown>, 'loading' | 'fetchedAt' | 'error'>[]): FreshnessState {
  const times = sources.map((s) => s.fetchedAt).filter((t): t is number => t !== undefined);
  return {
    loading: sources.some((s) => s.loading),
    fetchedAt: times.length ? Math.min(...times) : undefined,
    error: sources.find((s) => s.error)?.error,
  };
}

const RefreshIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M21 12a9 9 0 1 1-2.64-6.36" />
    <path d="M21 4v5h-5" />
  </svg>
);

/**
 * What the page header puts right after the refresh button (its search button): the two stay one group,
 * so on a narrow phone they wrap together instead of one button ending up alone on a line.
 */
export const FreshnessTail = createContext<ComponentChildren>(null);

/**
 * onRefresh undefined (nothing to reload yet) disables the button. `busy` (default: `loading`) is whether
 * any load is still running: it keeps the button disabled even when the text no longer says "Načítám…".
 */
export function Freshness(props: FreshnessState & { busy?: boolean; onRefresh?: () => void }) {
  const [nowMs, setNowMs] = useState(Date.now);
  useEffect(() => {
    setNowMs(Date.now());
    const t = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(t);
  }, [props.fetchedAt]);
  const tail = useContext(FreshnessTail);
  const failed = !!props.error && !props.loading;
  return (
    <div class={`fresh${failed ? ' fresh-error' : ''}`}>
      <span class="fresh-text" role="status" title={failed ? props.error!.message : undefined} data-quiet={isQuiet(props, nowMs) || undefined}>
        {freshnessText(props, nowMs)}
      </span>
      <div class="fresh-tools">
        <button
          class="btn fresh-btn"
          onClick={props.onRefresh}
          disabled={(props.busy ?? props.loading) || !props.onRefresh}
          title="Načíst data znovu"
          aria-label="Obnovit"
          data-loading={(props.busy ?? props.loading) || undefined}
        >
          <RefreshIcon />
          <span class="btn-label">Obnovit</span>
        </button>
        {tail}
      </div>
    </div>
  );
}

type Source = Pick<Cached<unknown>, 'loading' | 'fetchedAt' | 'error'>;

/**
 * `primary` are the sources the view's main content waits for: only they make the line say "Načítám…",
 * so slow extras loading behind content already on screen don't read as the whole view still loading.
 * The age and the error still cover every source, and `busy` (the refresh button) every load: a refresh
 * while an extra is still loading would abort it and ask IS for it again.
 */
export function sourcesState(sources: Source[], primary?: Source[]): FreshnessState & { busy: boolean } {
  const state = combine(sources);
  return { ...state, busy: state.loading, loading: primary ? primary.some((s) => s.loading) : state.loading };
}

/** Freshness of several cached sources (see sourcesState), refreshing all of them (or calling onRefresh instead). */
export function SourcesFreshness({ sources, primary, onRefresh }: { sources: Cached<unknown>[]; primary?: Cached<unknown>[]; onRefresh?: () => void }) {
  return <Freshness {...sourcesState(sources, primary)} onRefresh={onRefresh ?? (() => sources.forEach((s) => s.refresh()))} />;
}
