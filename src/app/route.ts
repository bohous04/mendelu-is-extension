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
