// Static facts about each outlet. The SKM opening hours come from the outlet pages under
// skm.mendelu.cz/stravovani/28560-stravovaci-zarizeni (checked 2026-12-15); S-klub's from the contact
// block on sklubpixie.cz ("FRRMS MENDELU, tř. Gen. Píky 2005/7"). SKM places FRRMS and kolej Akademie
// in the same building Z at that address, so S-klub and Výdejna Akademie share it. They change rarely, so they are hard-coded instead of fetched on every load.
import { addDays, dayOn, isoDate, weekday } from './dates';

export type OutletId = 'x' | 'jak' | 'ka' | 'sklub' | 'pizza';

/** Minutes after midnight; index 0 = Monday. undefined = closed that day. */
type Hours = ([number, number] | undefined)[];

export type Outlet = {
  id: OutletId;
  name: string;
  /** The short code reIS and the SKM site use, when the name does not already show it. */
  code?: string;
  place: string;
  address: string;
  hours: Hours;
  hoursLabel: string;
  source: string;
  /** Where the food comes from, when it matters for reading the menu (from the SKM outlet pages). */
  note?: string;
};

const h = (from: string, to: string): [number, number] => {
  const m = (s: string) => Number(s.split(':')[0]) * 60 + Number(s.split(':')[1]);
  return [m(from), m(to)];
};

export const SKM_MENU_URL = 'https://skm.mendelu.cz/stravovani/28603-jidelni-listek';
export const SKLUB_MENU_URL = 'https://sklubpixie.cz/page-4';
// Listed in the contact block on sklubpixie.cz.
export const SKLUB_INSTAGRAM_URL = 'https://www.instagram.com/sklub_pixie/';

export const OUTLETS: Outlet[] = [
  {
    id: 'x',
    name: 'Výdejna X',
    place: 'Budova X, kampus Zemědělská',
    address: 'Zemědělská 1665/1, Brno',
    hours: [h('11:00', '15:00'), h('11:00', '15:00'), h('11:00', '15:00'), h('11:00', '15:00'), h('11:00', '13:30')],
    hoursLabel: 'Po–Čt 11:00–15:00, Pá 11:00–13:30',
    source: SKM_MENU_URL,
    note: 'Obědy vozí z Menzy JAK, přílohy, minutky a saláty dělají přímo tady.',
  },
  {
    id: 'jak',
    name: 'Menza JAK',
    place: 'Koleje J. A. Komenského',
    address: 'Kohoutova 1537/5, Brno',
    hours: [h('11:00', '14:00'), h('11:00', '14:00'), h('11:00', '14:00'), h('11:00', '14:00'), h('11:00', '13:30')],
    hoursLabel: 'Po–Čt 11:00–14:00, Pá 11:00–13:30',
    source: SKM_MENU_URL,
  },
  {
    id: 'ka',
    name: 'Výdejna Akademie',
    code: 'KA',
    place: 'Budova Z, kolej Akademie',
    address: 'tř. Generála Píky 2005/7, Brno',
    hours: [h('11:30', '14:00'), h('11:30', '14:00'), h('11:30', '14:00'), h('11:30', '14:00'), h('11:30', '13:30')],
    hoursLabel: 'Po–Čt 11:30–14:00, Pá 11:30–13:30',
    source: SKM_MENU_URL,
    note: 'Obědy vozí z Menzy JAK.',
  },
  {
    id: 'sklub',
    name: 'S-klub',
    place: 'Budova Z, FRRMS',
    address: 'tř. Generála Píky 2005/7, Brno',
    hours: [h('8:00', '18:00'), h('8:00', '18:00'), h('8:00', '18:00'), h('8:00', '18:00'), h('8:00', '18:00')],
    hoursLabel: 'Po–Pá 8:00–18:00',
    source: SKLUB_MENU_URL,
  },
  {
    id: 'pizza',
    name: 'Pizzerie',
    place: 'Budova O, přízemí',
    address: 'Zemědělská 1665/1, Brno',
    // Pizza is served 10:30–14:30 (Fri –13:00); the room itself opens at 8:00.
    hours: [h('10:30', '14:30'), h('10:30', '14:30'), h('10:30', '14:30'), h('10:30', '14:30'), h('10:30', '13:00')],
    hoursLabel: 'Výdej pizzy Po–Čt 10:30–14:30, Pá 10:30–13:00',
    source: SKM_MENU_URL,
  },
];

export const outletById = (id: string | undefined) => OUTLETS.find((o) => o.id === id);

export const clock = (min: number) => `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`;

export type OpenState = { state: 'open' | 'soon' | 'closed'; text: string };

/** Open/closed by the posted hours (public holidays are not known here). */
export function openState(hours: Hours, now: Date): OpenState {
  const today = isoDate(now);
  const minute = now.getHours() * 60 + now.getMinutes();
  const slot = hours[weekday(today) - 1];
  if (slot && minute >= slot[0] && minute < slot[1]) {
    return { state: 'open', text: `Otevřeno do ${clock(slot[1])}` };
  }
  if (slot && minute < slot[0]) {
    return { state: slot[0] - minute <= 60 ? 'soon' : 'closed', text: `Otevírá dnes v ${clock(slot[0])}` };
  }
  for (let i = 1; i <= 7; i++) {
    const day = addDays(today, i);
    const next = hours[weekday(day) - 1];
    if (next) return { state: 'closed', text: `Zavřeno, otevírá ${i === 1 ? 'zítra' : dayOn(day)} v ${clock(next[0])}` };
  }
  return { state: 'closed', text: 'Zavřeno' };
}
