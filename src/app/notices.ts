// Which IS home notices the dashboard still shows. Hiding is remembered per notice text and links,
// so a new or changed notice always appears again.
import type { Notice } from './home';

export const noticeId = (n: Notice) => `${n.level}:${n.parts.map((p) => (p.href ? `${p.text}<${p.href}>` : p.text)).join('')}`;

/** The id earlier versions stored (text only), so a notice a student hid before still counts as hidden. */
const legacyId = (n: Notice) => `${n.level}:${n.parts.map((p) => p.text).join('')}`;

const isHidden = (n: Notice, hidden: string[]) => hidden.includes(noticeId(n)) || hidden.includes(legacyId(n));

// Two notices with identical text and links share an id, so hiding one hides both; IS does not repeat notices.
export const visibleNotices = (notices: Notice[], hidden: string[]) => notices.filter((n) => !isHidden(n, hidden));

/** The notices the student dismissed and IS still shows, in IS order: the board lists them to read again. */
export const hiddenNotices = (notices: Notice[], hidden: string[]) => notices.filter((n) => isHidden(n, hidden));

/** The hidden list after hiding `n`, keeping only ids of notices IS still shows, so it cannot grow forever. */
export const hideNotice = (hidden: string[], n: Notice, notices: Notice[]) =>
  [...hidden, noticeId(n)].filter(
    (id, i, all) => all.indexOf(id) === i && notices.some((x) => noticeId(x) === id || legacyId(x) === id),
  );
