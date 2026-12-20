// Term lists for the swap tests, made from the synthetic fixtures: the student holds term 1002 of
// subject C's "průběžný test 1" (the fixture's 1002 turned into one) and term 1003 of it is free.
import terminy from './fixtures/terminy.html?raw';
import poPrihlaseni from './fixtures/terminy_po_prihlaseni.html?raw';

const asKindOf1003 = (page: string) =>
  page.replace('XYZ-BBB', 'XYZ-CCC').replace('Testovací předmět B</a>', 'Testovací předmět C</a>').replace('zkouška<br/>(písemná)', 'průběžný test 1');

const rowOf = (page: string, id: string) => {
  const row = new RegExp(`<tr[^>]*>(?:(?!</tr>).)*termin=${id};(?:(?!</tr>).)*</tr>`, 's').exec(page);
  if (!row) throw new Error(`row ${id} not in the fixture`);
  return row[0];
};
const withoutRow = (page: string, id: string) => page.replace(rowOf(page, id), '');

/** Registered: 1001, 1002 (the held term of the kind). Available: 1003. */
export const holding = asKindOf1003(terminy);
/** After the swap: 1002 is gone, 1003 is registered. */
export const swapped = withoutRow(asKindOf1003(poPrihlaseni), '1002');
/** IS registered 1003 and kept 1002 too. */
export const keptBoth = swapped.replace(rowOf(swapped, '1001'), (row) => row + rowOf(holding, '1002'));
/** IS lists neither: the held term is gone and 1003 is still only available. */
export const lostBoth = withoutRow(holding, '1002');
/** The held term already took place. */
export const heldOver = holding.replace('5.1.2031 9:30', '5.1.2020 9:30');
