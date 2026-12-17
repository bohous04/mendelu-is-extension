// Which IS notices the floating notification still shows, and how hiding one is remembered.
import { describe, expect, it } from 'vitest';
import type { Notice } from '../../src/app/home';
import { hideNotice, noticeId, visibleNotices } from '../../src/app/notices';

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
});
