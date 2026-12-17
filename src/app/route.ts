export type Route<Id extends string> = { tab: Id; param: string | undefined };

/** "#predmety:12345" → { tab: 'predmety', param: '12345' }; undefined for an unknown tab or a hash that is not valid percent-encoding. */
export function parseHash<Id extends string>(hash: string, ids: readonly Id[]): Route<Id> | undefined {
  let decoded: string;
  try {
    decoded = decodeURIComponent(hash.replace(/^#/, ''));
  } catch {
    // A stray '%' from a hand-typed or truncated link: open the dashboard on its default tab.
    return undefined;
  }
  const [tab, ...rest] = decoded.split(':');
  if (!ids.includes(tab as Id)) return undefined;
  return { tab: tab as Id, param: rest.length ? rest.join(':') : undefined };
}

/** "#predmety:12345" for { tab: 'predmety', param: '12345' }. */
export const hashOf = <Id extends string>(r: Route<Id>) => `#${r.tab}${r.param ? `:${encodeURIComponent(r.param)}` : ''}`;

/** push: a new browser history entry, so Back returns to the previous view. */
export type NavigateOptions = { push?: boolean };

/**
 * Whether a navigation gets its own history entry. A link into another view (a room from Rozvrh to
 * Mapa) does, so Back returns where the student came from; a plain tab switch replaces the entry.
 * A view can ask for an entry explicitly (picking a building or a room on the map).
 */
export function pushesHistory<Id extends string>(from: Route<Id>, to: Route<Id>, opts?: NavigateOptions): boolean {
  if (hashOf(from) === hashOf(to)) return false;
  return opts?.push ?? (to.tab !== from.tab && to.param !== undefined);
}

/** history.state key of an entry made by navigate: the hash of the view it was opened from. */
export const FROM_STATE = 'isplusFrom';

/** Whether the current history entry was opened from `hash`, so Back returns there. */
export const cameFrom = (hash: string, state: unknown = history.state) =>
  typeof state === 'object' && state !== null && (state as Record<string, unknown>)[FROM_STATE] === hash;
