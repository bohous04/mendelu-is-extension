export type Prices = { student?: number; employee?: number; external?: number };

export type Dish = {
  name: string;
  /** Source category as shown to the student ("Polévka", "Hlavní jídlo", "Gril bar burger X"). */
  category: string;
  allergens: number[];
  prices?: Prices;
  /** Portion size when the source states it separately ("120g"). */
  weight?: string;
  /** Menu letter at S-klub (A, B, C). */
  label?: string;
};

/** date is a local calendar day, YYYY-MM-DD. */
export type DayMenu = { date: string; dishes: Dish[] };

/** A pizza with its regular and gluten-free ("BZL") variant merged into one row. */
export type Pizza = { name: string; allergens: number[]; prices?: Prices; glutenFree?: Prices };

export type SkmOutletId = 'x' | 'jak' | 'ka';

export type SkmMenu = {
  /** undefined = the outlet's section was not found on the SKM page. */
  outlets: Partial<Record<SkmOutletId, DayMenu[]>>;
  /** The pizzeria publishes one standing offer, not a per-day menu. */
  pizza?: Pizza[];
  /** Allergen number -> full name, as the SKM page spells it in its tooltips. */
  allergenNames: Record<number, string>;
};

export type SklubMenu = {
  /** First and last day of the published menu week, YYYY-MM-DD. */
  from: string;
  to: string;
  days: DayMenu[];
  /** Price of the daily menu (soup + main), only when the page states it unambiguously. */
  menuPrice?: number;
};
