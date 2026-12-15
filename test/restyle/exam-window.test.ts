import { describe, expect, it } from 'vitest';
import { dueState, parseIsDateTime, registrationWindowLabels, stripBulletGlyph } from '../../src/content/restyle';

describe('registrationWindowLabels', () => {
  it('recognises the three-line exam window header in Czech and English', () => {
    // textContent of "Přihlašování od<br/>Přihlašování do<br/>Odhlašování do" has no separators
    expect(registrationWindowLabels('Přihlašování odPřihlašování doOdhlašování do')).toEqual(['od', 'do', 'odhl. do']);
    expect(registrationWindowLabels('Registration fromRegister untilUnregister until')).toEqual([
      'reg. from',
      'until',
      'unreg. until',
    ]);
  });

  it('ignores other headers', () => {
    for (const text of ['Datum termínu', 'Přihlášeno', 'Přihlašování od', 'Odhlásit', '']) {
      expect(registrationWindowLabels(text)).toBeNull();
    }
  });
});

describe('parseIsDateTime', () => {
  it('reads IS date and time in local time', () => {
    expect(parseIsDateTime('15.12.2026 12:00')).toBe(new Date(2026, 11, 15, 12, 0).getTime());
    expect(parseIsDateTime(' 3.2.2027\u00a09:05 ')).toBe(new Date(2027, 1, 3, 9, 5).getTime());
    expect(parseIsDateTime('03.02.2027')).toBe(new Date(2027, 1, 3).getTime());
  });

  it('reads the month-first dates of the English UI', () => {
    expect(parseIsDateTime('12/15/2026 12:00')).toBe(new Date(2026, 11, 15, 12, 0).getTime());
    expect(parseIsDateTime('01/05/2027 13:00')).toBe(new Date(2027, 0, 5, 13, 0).getTime());
  });

  it('returns null for "no limit" and other text', () => {
    for (const text of ['--', '', 'zítra', '2026-12-15 12:00']) expect(parseIsDateTime(text)).toBeNull();
  });
});

describe('dueState', () => {
  const now = new Date(2026, 11, 15, 22, 0).getTime();

  it('splits dates into past, within three days, and later', () => {
    expect(dueState('15.12.2026 12:00', now)).toBe('past');
    expect(dueState('16.12.2026 12:00', now)).toBe('soon');
    expect(dueState('18.12.2026 21:59', now)).toBe('soon');
    expect(dueState('18.12.2026 22:01', now)).toBe('later');
    expect(dueState('--', now)).toBe('none');
  });
});

describe('stripBulletGlyph', () => {
  it('drops the literal "::" bullet IS puts before home alerts and noticeboard items', () => {
    expect(stripBulletGlyph('::\u00a0\u00a0')).toBe('');
    expect(stripBulletGlyph('::Nabídka brigády')).toBe('Nabídka brigády');
    expect(stripBulletGlyph('  :: text')).toBe('text');
  });

  it('keeps text that does not start with the bullet', () => {
    expect(stripBulletGlyph('Čas 12:00 :: konec')).toBe('Čas 12:00 :: konec');
  });
});
