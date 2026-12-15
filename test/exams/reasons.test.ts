import { describe, expect, it } from 'vitest';
import { reasonItems } from '../../src/features/exams/reasons';

describe('reasonItems', () => {
  it('splits sentences and shortens the ones it knows', () => {
    expect(
      reasonItems([
        'Existuje přihlášení na termín stejného druhu, ze kterého se lze odhlásit. Tento termín je již obsazený.',
        'Na tento termín se již nelze přihlašovat.',
      ]).map((r) => r.label),
    ).toEqual(['Máš jiný termín stejného druhu', 'Plno', 'Přihlašování skončilo']);
  });

  it('keeps the IS text for the tooltip and shows unknown sentences as they are', () => {
    const [known, unknown] = reasonItems([
      'Jste přihlášeni na termínu stejného druhu, ze kterého se nemůžete odhlásit.',
      'Kapacita fakulty je vyčerpána.',
    ]);
    expect(known).toEqual({ label: 'Máš jiný termín stejného druhu, odhlásit už nejde', text: 'Jste přihlášeni na termínu stejného druhu, ze kterého se nemůžete odhlásit.' });
    expect(unknown).toEqual({ label: 'Kapacita fakulty je vyčerpána.', text: 'Kapacita fakulty je vyčerpána.' });
  });
});
