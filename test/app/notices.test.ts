// Which IS notices the floating notification still shows, and how hiding one is remembered.
import { describe, expect, it } from 'vitest';
import type { Notice } from '../../src/app/home';
import { hiddenNotices, hideNotice, noticeId, visibleNotices } from '../../src/app/notices';

const crit: Notice = { level: 'crit', parts: [{ text: 'Změna distribučního serveru', href: 'https://is.mendelu.cz/x' }], opensInIs: false };
const warn: Notice = { level: 'warning', parts: [{ text: 'Registrace předmětů do LS 2026/2027' }], opensInIs: true };

describe('IS notices', () => {
  it('shows every notice nobody hid, in IS order', () => {
    expect(visibleNotices([crit, warn], [])).toEqual([crit, warn]);
    expect(visibleNotices([crit, warn], [noticeId(crit)])).toEqual([warn]);
  });

  it('remembers a hidden notice and forgets ids IS no longer shows', () => {
    const hidden = hideNotice(['crit:old notice'], warn, [crit, warn]);
    expect(hidden).toEqual([noticeId(warn)]);
    expect(visibleNotices([crit, warn], hidden)).toEqual([crit]);
  });

  it('shows a notice again once IS changes its text or link', () => {
    const hidden = [noticeId(crit)];
    expect(visibleNotices([{ ...crit, parts: [{ text: 'Změna distribučního serveru 2' }] }], hidden)).toHaveLength(1);
    expect(visibleNotices([{ ...crit, parts: [{ text: crit.parts[0].text, href: 'https://is.mendelu.cz/y' }] }], hidden)).toHaveLength(1);
  });

  it('keeps a notice hidden that an earlier version hid by its text alone', () => {
    const legacy = 'crit:Změna distribučního serveru';
    expect(visibleNotices([crit, warn], [legacy])).toEqual([warn]);
    // Hiding another notice must not forget the old id while IS still shows that notice.
    expect(hideNotice([legacy], warn, [crit, warn])).toEqual([legacy, noticeId(warn)]);
    expect(hideNotice([legacy], warn, [warn])).toEqual([noticeId(warn)]);
  });

  it('lists the dismissed notices IS still shows, legacy ids included, for the board', () => {
    expect(hiddenNotices([crit, warn], [])).toEqual([]);
    expect(hiddenNotices([crit, warn], [noticeId(warn), 'crit:Změna distribučního serveru'])).toEqual([crit, warn]);
    expect(hiddenNotices([warn], [noticeId(crit)])).toEqual([]);
  });
});
