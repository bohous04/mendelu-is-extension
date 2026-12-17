// Which of the manifest's content scripts run on a page, by Chrome's match-pattern rules, so the app
// injects exactly what the extension would (manifest.json stays the one source of truth).

export type ContentScript = { matches: string[]; exclude_matches?: string[]; css?: string[]; js?: string[]; run_at?: string };

/** Chrome match pattern (scheme://host/path, `*` in the path only) against a URL's path and query. */
export function matchPattern(pattern: string, url: URL): boolean {
  const m = /^(https?):\/\/([^/*]+)(\/.*)$/.exec(pattern);
  if (!m) throw new Error(`unsupported match pattern: ${pattern}`);
  if (url.protocol !== `${m[1]}:` || url.host !== m[2]) return false;
  const path = new RegExp(`^${m[3].replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`);
  return path.test(url.pathname + url.search);
}

export function scriptsFor(url: URL, scripts: ContentScript[]): ContentScript[] {
  return scripts.filter((s) => s.matches.some((p) => matchPattern(p, url)) && !(s.exclude_matches ?? []).some((p) => matchPattern(p, url)));
}
