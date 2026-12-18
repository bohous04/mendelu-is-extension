// Short labels for the sentences IS gives as the reason a term is closed to you. A sentence we do not
// recognise is shown as IS wrote it; the full original text is always available as the tooltip.

export type ReasonItem = { label: string; text: string };

export const OTHER_ATTEMPT = 'Termín je pro jiný pokus (řádný/opravný)';

const KNOWN: [RegExp, string][] = [
  [/již obsazený|je již plný/i, 'Plno'],
  [/již nelze přihlašovat/i, 'Přihlašování skončilo'],
  [/ještě nelze přihlašovat/i, 'Přihlašování ještě nezačalo'],
  [/stejného druhu, ze kterého se nemůžete odhlásit/i, 'Máš jiný termín stejného druhu, odhlásit už nejde'],
  [/stejného druhu, ze kterého se lze odhlásit/i, 'Máš jiný termín stejného druhu'],
  [/typ termínu|počtu pokusů/i, OTHER_ATTEMPT],
  [/zápočet/i, 'Chybí zápočet'],
];

/** IS reason lines → one item per sentence. */
export function reasonItems(lines: string[]): ReasonItem[] {
  return lines
    .flatMap((l) => l.split(/(?<=\.)\s+(?=\p{Lu})/u))
    .map((text) => text.trim())
    .filter(Boolean)
    .map((text) => ({ label: KNOWN.find(([re]) => re.test(text))?.[1] ?? text, text }));
}
