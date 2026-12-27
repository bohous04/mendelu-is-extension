// Czech wording of dates and counts shared by the map's search and cards.

/** "17. 12. 2026" from "2026-12-17". */
export const czDate = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d}. ${m}. ${y}`;
};

/** "1 místo", "3 místa", "170 míst" */
export const seats = (n: number) => `${n} ${n === 1 ? 'místo' : n >= 2 && n <= 4 ? 'místa' : 'míst'}`;
export const roomsWord = (n: number) => `${n} ${n === 1 ? 'místnost' : n >= 2 && n <= 4 ? 'místnosti' : 'místností'}`;
