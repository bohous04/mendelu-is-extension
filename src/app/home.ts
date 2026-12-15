// What the IS home page (/auth/) carries that the dashboard must not hide: whether it is the normal
// home of a signed-in student at all, and the university's critical and warning notices.
import { uidFromPage } from '../lib/student';

/** True only for the home of a signed-in student; anything else IS serves at /auth/ (login form, outage or other notice page) is shown as IS sent it. */
export function isNormalHome(doc: ParentNode): boolean {
  return uidFromPage(doc) !== undefined && doc.querySelector('#menitko') !== null;
}

export type NoticePart = { text: string; href?: string };
/** opensInIs: a link of the notice only works inside IS (it opens an IS dialog), so the dashboard links to the classic home. */
export type Notice = { level: 'crit' | 'warning'; parts: NoticePart[]; opensInIs: boolean };

const LEVELS = [
  ['crit', '.zasadky-crit'],
  ['warning', '.zasadky-warning'],
] as const;

const SKIP = new Set(['SCRIPT', 'STYLE', 'svg', 'SVG']);

function safeHref(href: string | null, base: string): string | undefined {
  if (!href || !URL.canParse(href, base)) return undefined;
  const url = new URL(href, base);
  return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : undefined;
}

function readNotice(level: Notice['level'], el: Element, base: string): Notice | null {
  const parts: NoticePart[] = [];
  let opensInIs = false;
  const add = (text: string, href?: string) => {
    const last = parts[parts.length - 1];
    if (!href && last && !last.href) last.text += text;
    else parts.push(href ? { text, href } : { text });
  };
  const walk = (node: Node) => {
    for (const child of node.childNodes) {
      if (child.nodeType === 3) add(child.textContent ?? '');
      else if (child.nodeName === 'A') {
        const href = safeHref((child as Element).getAttribute('href'), base);
        if (!href) opensInIs = true;
        add(child.textContent ?? '', href);
      } else if (child.nodeType === 1 && !SKIP.has(child.nodeName)) walk(child);
    }
  };
  walk(el);
  for (const p of parts) p.text = p.text.replace(/\s+/g, ' ');
  if (parts.length) {
    parts[0].text = parts[0].text.replace(/^\s*(::)?\s*/, '');
    parts[parts.length - 1].text = parts[parts.length - 1].text.trimEnd();
  }
  const kept = parts.filter((p) => p.text !== '');
  return kept.length ? { level, parts: kept, opensInIs } : null;
}

/** The critical and warning boxes of the home page, one notice per list item (or per box without a list). */
export function parseHomeNotices(doc: ParentNode, base: string): Notice[] {
  const notices: Notice[] = [];
  for (const [level, selector] of LEVELS) {
    for (const box of doc.querySelectorAll(`.zasadky-container ${selector}`)) {
      const items = box.querySelectorAll('li');
      for (const item of items.length ? items : [box]) {
        const notice = readNotice(level, item, base);
        if (notice) notices.push(notice);
      }
    }
  }
  return notices;
}
