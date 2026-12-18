// The appearance setting: follow the system, or always light / always dark. It applies to the dashboard
// and to the restyled IS pages alike. Kept in the IS origin's localStorage like the dashboard's other
// per-viewer preferences, not in chrome.storage: restyle.ts reads it synchronously at document_start so a
// page never paints in the wrong scheme first, and purgePersonalData (which clears chrome.storage on
// every logout) would otherwise reset it.

export type ThemePref = 'system' | 'light' | 'dark';
export type Scheme = 'light' | 'dark';

export const THEME_KEY = 'isplus:theme';
/** Fired on window when this page changes the setting; other pages hear it as a `storage` event. */
const CHANGE_EVENT = 'isplus:theme';

export const THEME_PREFS: { value: ThemePref; label: string }[] = [
  { value: 'system', label: 'Podle systému' },
  { value: 'light', label: 'Světlý' },
  { value: 'dark', label: 'Tmavý' },
];

export type ThemeWindow = Pick<Window, 'matchMedia' | 'localStorage' | 'addEventListener' | 'removeEventListener' | 'dispatchEvent'>;

/** Another page's write to this setting; key null is a clear() of the whole store. */
const isThemeWrite = (e: Event) => {
  const key = (e as StorageEvent).key;
  return key === THEME_KEY || key === null;
};

export function resolveScheme(pref: ThemePref, systemDark: boolean): Scheme {
  return pref === 'system' ? (systemDark ? 'dark' : 'light') : pref;
}

/** Unset, unknown or unreadable (blocked site data): follow the system, as before the setting existed. */
export function readThemePref(w: Pick<Window, 'localStorage'> = window): ThemePref {
  let v: string | null;
  try {
    v = w.localStorage.getItem(THEME_KEY);
  } catch {
    return 'system';
  }
  return v === 'light' || v === 'dark' ? v : 'system';
}

/** Throws when the page cannot store it (blocked site data); the caller shows the setting unchanged. */
export function setThemePref(pref: ThemePref, w: ThemeWindow = window): void {
  if (pref === 'system') w.localStorage.removeItem(THEME_KEY);
  else w.localStorage.setItem(THEME_KEY, pref);
  w.dispatchEvent(new Event(CHANGE_EVENT));
}

/** Calls `apply` with the scheme now and whenever the setting or the system scheme changes. */
export function watchScheme(apply: (scheme: Scheme) => void, w: ThemeWindow = window): () => void {
  const mq = w.matchMedia('(prefers-color-scheme: dark)');
  const update = () => apply(resolveScheme(readThemePref(w), mq.matches));
  const onStorage = (e: Event) => isThemeWrite(e) && update();
  // A page restored from the back-forward cache missed the storage events while it was cached.
  const onShow = (e: Event) => (e as PageTransitionEvent).persisted && update();
  update();
  mq.addEventListener('change', update);
  w.addEventListener('storage', onStorage);
  w.addEventListener(CHANGE_EVENT, update);
  w.addEventListener('pageshow', onShow);
  return () => {
    mq.removeEventListener('change', update);
    w.removeEventListener('storage', onStorage);
    w.removeEventListener(CHANGE_EVENT, update);
    w.removeEventListener('pageshow', onShow);
  };
}

/** Design exploration: the candidate colour palettes and background systems in src/app/palettes.css, tried
    with `localStorage.setItem('isplus:palette', 'svestka')` and `localStorage.setItem('isplus:bg', 'oled')`
    in an IS tab's console and a reload. */
export const PALETTES = ['mendelu', 'inkoust', 'svestka', 'zne'] as const;
export const BACKGROUNDS = ['bila', 'seda', 'oled', 'papir', 'nadech', 'barva'] as const;
export const PALETTE_KEY = 'isplus:palette';
export const BG_KEY = 'isplus:bg';

/** Set by hand in the IS origin's localStorage; unset, unknown or unreadable means the current look. */
function readChoice<T extends string>(key: string, allowed: readonly T[], w: Pick<Window, 'localStorage'>): T | undefined {
  let v: string | null;
  try {
    v = w.localStorage.getItem(key);
  } catch {
    return undefined;
  }
  return allowed.find((p) => p === v);
}

export const readPalette = (w: Pick<Window, 'localStorage'> = window) => readChoice(PALETTE_KEY, PALETTES, w);
export const readBackground = (w: Pick<Window, 'localStorage'> = window) => readChoice(BG_KEY, BACKGROUNDS, w);

/** Marks a dashboard root with the explored palette and background, when one is set. */
export function applyExploration(root: HTMLElement, w: Pick<Window, 'localStorage'> = window): void {
  const palette = readPalette(w);
  if (palette) root.dataset.palette = palette;
  const bg = readBackground(w);
  if (bg) root.dataset.bg = bg;
}
