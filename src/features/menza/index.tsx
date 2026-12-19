import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import type { ViewProps } from '../registry';
import { SourcesFreshness } from '../../app/Freshness';
import { Isic } from '../../app/Isic';
import { PageHeader } from '../../app/PageHeader';
import type { Cached } from '../../lib/cache';
import { useWallClock, wallDate } from '../../lib/time';
import css from './menza.css';
import { useSklubMenu, useSkmMenu } from './data';
import { addDays, dayName, dayOn, dayShort, isoDate, longDate, mondayOf, rangeLabel, shortDate, weekday } from './dates';
import { SKLUB_INSTAGRAM_URL, SKLUB_MENU_URL, clock, openState, outletById, type Outlet } from './outlets';
import type { DayMenu, Dish, Pizza, Prices, SklubMenu, SkmMenu, SkmOutletId } from './types';
import { extrasOver, packColumns, withoutSide } from './layout';
import { ALLERGEN_SHORT, useAvoided, type Avoided } from './allergens';

const money = (n: number) =>
  `${n.toLocaleString('cs-CZ', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })} Kč`;

const priceTitle = (p: Prices) =>
  [p.student !== undefined && `Student ${money(p.student)}`, p.employee !== undefined && `Zaměstnanec ${money(p.employee)}`, p.external !== undefined && `Ostatní ${money(p.external)}`]
    .filter(Boolean)
    .join(' · ');

const clockTime = (ms: number) => new Date(ms).toLocaleTimeString('cs-CZ', { hour: 'numeric', minute: '2-digit' });

/** Prague wall time as a Date: opening hours and menu days are Brno times whatever the browser's zone. */
function useNow(): Date {
  return wallDate(useWallClock(60_000).iso);
}

/** On weekends the canteens are closed, so the overview starts at the coming Monday. */
function defaultDay(today: string): string {
  return weekday(today) >= 6 ? addDays(mondayOf(today), 7) : today;
}

export function MenzaView({ param, navigate }: ViewProps) {
  const now = useNow();
  const today = isoDate(now);
  const skm = useSkmMenu();
  const sklub = useSklubMenu();
  const avoided = useAvoided();
  const outlet = outletById(param);
  // An outlet's week is a step into the overview: its own history entry, so the system Back returns.
  // From one outlet to another the entry is replaced, so Back still returns to the overview.
  // Back to the overview: navigate steps back in history when the week was opened from it.
  const open = (id?: string) => navigate('menza', id, id && !outlet ? { push: true } : undefined);
  const backLink = useRef<HTMLButtonElement>(null);
  const section = useRef<HTMLElement>(null);
  // The outlet whose week is open, so focus returns to its card in the overview.
  const opener = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (outlet) {
      opener.current = outlet.id;
      // The card that opened it may sit far down the overview.
      scrollTo({ top: 0 });
      backLink.current?.focus({ preventScroll: true });
      return;
    }
    const id = opener.current;
    opener.current = undefined;
    if (id) section.current?.querySelector<HTMLButtonElement>(`[data-outlet="${id}"] .mz-title-link`)?.focus();
  }, [outlet?.id]);

  return (
    <section class="mz" ref={section}>
      <style>{css}</style>
      <PageHeader
        title="Menza"
        sub={
          <>
            {dayName(today)} {longDate(today)}
            {weekday(today) >= 6 && ' · o víkendu univerzitní menzy nevaří'} · ceny pro studenty
          </>
        }
        freshness={<SourcesFreshness sources={[skm, sklub]} />}
      />

      {outlet ? (
        <>
          {/* An outlet's week opens from its card in the overview; this is the way back. */}
          <button ref={backLink} class="mz-link mz-back" onClick={() => open()}>
            <Chevron /> Všechny výdejny
          </button>
          <OutletWeek outlet={outlet} today={today} now={now} skm={skm} sklub={sklub} avoided={avoided} onOpen={open} />
        </>
      ) : (
        <>
          {/* The ISIC balance where it is spent (WebISKAM, src/app/Isic.tsx). */}
          <Isic variant="strip" />
          <Overview today={today} now={now} skm={skm} sklub={sklub} avoided={avoided} onOpen={open} />
        </>
      )}
    </section>
  );
}

type DataProps = { today: string; now: Date; skm: Cached<SkmMenu>; sklub: Cached<SklubMenu | null>; avoided: Avoided };

/** "1 jídlo", "3 jídla", "6 jídel" */
const plural = (n: number, one: string, few: string, many: string) => `${n} ${n === 1 ? one : n >= 2 && n <= 4 ? few : many}`;

// Rough pixel heights, only to balance the overview columns; the cards size themselves.
const CARD_HEAD = 96;
const dishesHeight = (dishes: Dish[]) =>
  groupByCategory(dishes).length * 30 + dishes.reduce((h, d) => h + (d.name.length > 36 ? 58 : 36), 0);

type OverviewCard = { id: string; height: number; node: (order: number) => ComponentChildren };

function Overview({ today, now, skm, sklub, avoided, onOpen }: DataProps & { onOpen: (id: string) => void }) {
  const [day, setDay] = useState(() => defaultDay(today));
  const [allergensOpen, setAllergensOpen] = useState(false);
  const days = useMemo(() => {
    const monday = mondayOf(defaultDay(today));
    const set = new Set([0, 1, 2, 3, 4].map((i) => addDays(monday, i)));
    for (const list of Object.values(skm.data?.outlets ?? {})) for (const d of list ?? []) if (d.date >= today) set.add(d.date);
    return [...set].sort();
  }, [today, skm.data]);

  const dishesOf = (id: SkmOutletId) => skm.data?.outlets[id]?.find((d) => d.date === day)?.dishes;
  const jak = dishesOf('jak');
  const ka = dishesOf('ka');
  const x = dishesOf('x');
  const kaExtras = jak && ka ? extrasOver(jak, ka) : undefined;
  const xWithoutSide = x && jak ? withoutSide(x, jak) : [];

  const card = (o: Outlet, height: number, body: ComponentChildren): OverviewCard => ({
    id: o.id,
    height: CARD_HEAD + height,
    node: (order) => (
      <OutletCard key={o.id} outlet={o} day={day} today={today} now={now} order={order} onOpen={() => onOpen(o.id)}>
        {body}
      </OutletCard>
    ),
  });
  const skmCard = (o: Outlet, dishes: Dish[] | undefined, body?: ComponentChildren, height?: number) =>
    card(o, height ?? (dishes?.length ? dishesHeight(dishes) : 110), body ?? <SkmDay menu={skm} outlet={o} day={day} today={today} avoided={avoided} />);

  const sklubDishes = sklub.data && sklubCoverage(sklub.data, day) === 'covered' ? sklub.data.days.find((d) => d.date === day)?.dishes : undefined;
  const pizzaCount = skm.data?.pizza?.length ?? 0;
  const cards: OverviewCard[] = [
    skmCard(
      outletById('x')!,
      x,
      x?.length ? (
        <>
          <DishList dishes={x} avoided={avoided} />
          {xWithoutSide.length > 0 && (
            <p class="mz-card-note">
              Přílohy tu dělají na místě a jídelníček SKM je neuvádí. Proto je třeba {lowerFirst(xWithoutSide[0].name)} levnější než
              v JAK, kde je v ceně i příloha.
            </p>
          )}
        </>
      ) : undefined,
      x?.length ? dishesHeight(x) + (xWithoutSide.length ? 60 : 0) : undefined,
    ),
    skmCard(outletById('jak')!, jak),
    kaExtras && ka
      ? skmCard(outletById('ka')!, ka, <SameAsJak key={day} all={ka} extras={kaExtras} isToday={day === today} avoided={avoided} />, 90 + dishesHeight(kaExtras))
      : skmCard(outletById('ka')!, ka),
    card(
      outletById('sklub')!,
      sklubDishes?.length ? dishesHeight(sklubDishes) + 30 : 130,
      <SklubDay menu={sklub} day={day} today={today} avoided={avoided} onOpen={() => onOpen('sklub')} />,
    ),
    card(outletById('pizza')!, pizzaCount ? 90 + Math.ceil(pizzaCount / 2) * 30 : 110, <PizzaSummary menu={skm} avoided={avoided} onOpen={() => onOpen('pizza')} />),
  ];
  const columns = packColumns(
    cards.map((c) => c.height),
    3,
  );

  return (
    <>
      <div class="mz-toolbar">
        <div class="mz-days" role="group" aria-label="Den">
          {days.map((d) => (
            <button
              key={d}
              class="day-tile"
              aria-pressed={d === day}
              data-past={d < today ? '' : undefined}
              data-today={d === today ? '' : undefined}
              onClick={() => setDay(d)}
              aria-label={`${d === today ? 'Dnes, ' : ''}${dayName(d)} ${shortDate(d)}`}
            >
              <span class="day-tile-name">{d === today ? 'Dnes' : dayShort(d)}</span>
              {/* The day number alone, as in Rozvrh's strip: "18. 12." does not fit a 360 px phone's tile. */}
              <span class="day-tile-main">{Number(d.slice(8, 10))}</span>
            </button>
          ))}
        </div>
        <AllergenToggle avoided={avoided} open={allergensOpen} onToggle={() => setAllergensOpen(!allergensOpen)} />
      </div>
      {allergensOpen && <AllergenPanel avoided={avoided} names={skm.data?.allergenNames} />}
      {day !== today && (
        <p class="mz-day-note">
          {dayName(day)} {longDate(day)}
          {day < today ? ' — tento den už proběhl.' : ''}
        </p>
      )}
      <div class="mz-cols">
        {columns.map((col, i) => (
          <div class="mz-col" key={i}>
            {col.map((index) => cards[index].node(index))}
          </div>
        ))}
      </div>
      <p class="mz-foot">Názvy jídel, ceny a alergeny přebíráme beze změny z webů skm.mendelu.cz a sklubpixie.cz.</p>
    </>
  );
}

const lowerFirst = (s: string) => s.charAt(0).toLocaleLowerCase('cs') + s.slice(1);

/** Výdejna Akademie on a day it serves JAK's menu: say so and list only what it adds. */
function SameAsJak({ all, extras, isToday, avoided }: { all: Dish[]; extras: Dish[]; isToday: boolean; avoided: Avoided }) {
  const [full, setFull] = useState(false);
  if (full)
    return (
      <>
        <DishList dishes={all} avoided={avoided} />
        <button class="mz-link mz-card-more" onClick={() => setFull(false)}>
          Zkrátit na rozdíly proti JAK
        </button>
      </>
    );
  return (
    <div class="mz-same">
      <p>
        <strong>{isToday ? 'Dnes stejná nabídka' : 'Stejná nabídka'} jako v Menze JAK</strong>, obědy sem vozí odtamtud.
      </p>
      {extras.length > 0 && (
        <section class="mz-cat">
          <h3>Navíc tady</h3>
          <ul>
            {extras.map((d) => (
              <DishRow key={d.name} dish={d} avoided={avoided} />
            ))}
          </ul>
        </section>
      )}
      <button class="mz-link" onClick={() => setFull(true)}>
        Ukázat celý jídelníček ({plural(all.length, 'jídlo', 'jídla', 'jídel')})
      </button>
    </div>
  );
}

function AllergenToggle({ avoided, open, onToggle }: { avoided: Avoided; open: boolean; onToggle: () => void }) {
  const names = [...avoided.list].sort((a, b) => a - b).map((n) => ALLERGEN_SHORT[n]?.toLocaleLowerCase('cs') ?? String(n));
  return (
    <button class="mz-alg-toggle" aria-expanded={open} onClick={onToggle}>
      <span class="mz-alg-toggle-label">Alergeny</span>
      <span class="mz-alg-toggle-state" data-active={names.length ? '' : undefined}>
        {names.length ? `Hlídám: ${names.join(', ')}` : 'Nic nehlídám'}
      </span>
      <Chevron />
    </button>
  );
}

function AllergenPanel({ avoided, names }: { avoided: Avoided; names?: Record<number, string> }) {
  return (
    <div class="mz-alg-panel">
      <p class="mz-place">Označ, čemu se vyhýbáš. Jídla, která to obsahují, ztlumíme a napíšeme proč.</p>
      <AllergenList avoided={avoided} names={names} />
    </div>
  );
}

function hoursOn(outlet: Outlet, day: string): string {
  const slot = outlet.hours[weekday(day) - 1];
  return slot ? `Otevřeno ${clock(slot[0])}–${clock(slot[1])}` : 'Zavřeno';
}

function OutletCard(props: { outlet: Outlet; day: string; today: string; now: Date; order: number; onOpen: () => void; children: ComponentChildren }) {
  const { outlet, day, today, now } = props;
  const status = openState(outlet.hours, now);
  // order keeps the outlets in their natural sequence when narrow screens drop the columns.
  return (
    <article class="mz-card" data-outlet={outlet.id} style={{ order: props.order }}>
      <header class="mz-card-head">
        <h2>
          <button class="mz-title-link" onClick={props.onOpen} title={`${outlet.name}: celý týden, otevírací doba a adresa`}>
            {outlet.name}
            <Chevron />
          </button>
        </h2>
        <p class="mz-meta">
          {day === today ? (
            <span class="mz-status" data-state={status.state}>
              {status.text}
            </span>
          ) : (
            <span class="mz-status" data-state="neutral">
              {hoursOn(outlet, day)}
            </span>
          )}
          <span class="mz-place">{outlet.place}</span>
        </p>
      </header>
      {props.children}
    </article>
  );
}

function Chevron() {
  return (
    <svg class="mz-chevron" width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  );
}

function Skeleton() {
  return (
    <div class="mz-skeleton" aria-hidden="true">
      {[70, 90, 60, 80].map((w) => (
        <span style={{ width: `${w}%` }} />
      ))}
    </div>
  );
}

function Notice({ children, tone = 'muted' }: { children: ComponentChildren; tone?: 'muted' | 'warn' | 'error' }) {
  return (
    <div class="mz-notice" data-tone={tone}>
      {children}
    </div>
  );
}

function LoadError({ menu, what }: { menu: Cached<unknown>; what: string }) {
  return (
    <Notice tone="error">
      <p>
        {what} se nepodařilo načíst ({menu.error?.message}).
      </p>
      <button class="btn" onClick={menu.refresh}>
        Zkusit znovu
      </button>
    </Notice>
  );
}

function SkmDay({ menu, outlet, day, today, avoided }: { menu: Cached<SkmMenu>; outlet: Outlet; day: string; today: string; avoided: Avoided }) {
  if (!menu.data) return menu.loading ? <Skeleton /> : <LoadError menu={menu} what="Jídelníček SKM" />;
  const days = menu.data.outlets[outlet.id as 'x' | 'jak' | 'ka'];
  if (!days) return <Notice>Na webu SKM jsme jídelníček této výdejny nenašli.</Notice>;
  const found = days.find((d) => d.date === day);
  if (found?.dishes.length) return <DishList dishes={found.dishes} avoided={avoided} />;
  if (day < today) return <Notice>Jídelníček na minulé dny SKM nezveřejňuje.</Notice>;
  if (weekday(day) >= 6) return <Notice>O víkendu zavřeno.</Notice>;
  return <Notice>Na {dayOn(day).replace(/^ve? /, '')} {shortDate(day)} zatím SKM jídelníček nezveřejnila.</Notice>;
}

/** "Na webu je pořád menu z minulého týdne (7.–11. 12.)." */
function publishedWeek(m: SklubMenu, today: string): string {
  const range = rangeLabel(m.from, m.to);
  const weeksBack = Math.round((Date.parse(mondayOf(today)) - Date.parse(mondayOf(m.from))) / (7 * 864e5));
  if (weeksBack === 1) return `Na webu je pořád menu z minulého týdne (${range}).`;
  if (weeksBack > 1) return `Na webu je pořád starší menu (${range}).`;
  return `Na webu je menu na ${range}.`;
}

/** Where the selected day stands against the week S-klub has published. */
function sklubCoverage(menu: SklubMenu, day: string): 'covered' | 'stale' | 'gone' {
  if (day >= menu.from && day <= menu.to) return 'covered';
  return day > menu.to ? 'stale' : 'gone';
}

function SklubDay(props: { menu: Cached<SklubMenu | null>; day: string; today: string; avoided: Avoided; onOpen: () => void }) {
  const { menu, day, avoided } = props;
  if (menu.data === undefined) return menu.loading ? <Skeleton /> : <LoadError menu={menu} what="Menu S-klubu" />;
  if (menu.data === null)
    return (
      <Notice>
        <p>Na webu S-klubu teď žádné denní menu nenacházíme.</p>
        <SourceLink href={SKLUB_MENU_URL} label="Otevřít web S-klubu" />
      </Notice>
    );
  const m = menu.data;
  const coverage = sklubCoverage(m, day);
  if (coverage !== 'covered')
    return (
      <Notice tone="warn">
        <p class="mz-notice-title">
          {coverage === 'stale' ? 'Menu na tento týden S-klub ještě nezveřejnil.' : 'Menu na tento den už na webu S-klubu není.'}
        </p>
        <p>{publishedWeek(m, props.today)}</p>
        <button class="mz-link" onClick={props.onOpen}>
          Otevřít S-klub
        </button>
      </Notice>
    );
  const found = m.days.find((d) => d.date === day);
  if (!found?.dishes.length) return <Notice>Na tento den S-klub v menu nic neuvádí.</Notice>;
  return (
    <>
      {m.menuPrice !== undefined && <p class="mz-menu-price">Polévka a hlavní jídlo za {money(m.menuPrice)}</p>}
      <DishList dishes={found.dishes} avoided={avoided} />
    </>
  );
}

function SourceLink({ href, label }: { href: string; label: string }) {
  return (
    <a class="mz-link" href={href} target="_blank" rel="noopener noreferrer">
      {label}
    </a>
  );
}

function groupByCategory(dishes: Dish[]): [string, Dish[]][] {
  const groups = new Map<string, Dish[]>();
  for (const d of dishes) groups.set(d.category, [...(groups.get(d.category) ?? []), d]);
  return [...groups];
}

const CATEGORY_LABEL: Record<string, string> = { 'Hlavní jídlo': 'Hlavní jídla', Příloha: 'Přílohy' };

function DishList({ dishes, avoided }: { dishes: Dish[]; avoided: Avoided }) {
  return (
    <div class="mz-dishes">
      {groupByCategory(dishes).map(([cat, list]) => (
        <section class="mz-cat" key={cat}>
          <h3>{CATEGORY_LABEL[cat] ?? cat}</h3>
          <ul>
            {list.map((d) => (
              <DishRow dish={d} avoided={avoided} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function Allergens({ list, avoided }: { list: number[]; avoided: Avoided }) {
  // Codes above 14 (e.g. 1001 "pšenice") only refine allergen 1, which the source lists alongside.
  const shown = list.filter((n) => n <= 14);
  if (!shown.length) return null;
  return (
    <span class="mz-alg" aria-label={`Alergeny: ${shown.map((n) => ALLERGEN_SHORT[n] ?? n).join(', ')}`}>
      {shown.map((n) => (
        <span key={n} title={ALLERGEN_SHORT[n]} data-avoid={avoided.has(n) ? '' : undefined}>
          {n}
        </span>
      ))}
    </span>
  );
}

function DishRow({ dish, avoided }: { dish: Dish; avoided: Avoided }) {
  const hit = dish.allergens.filter((n) => avoided.has(n));
  return (
    <li class="mz-dish" data-avoid={hit.length ? '' : undefined}>
      {dish.label && <span class="mz-letter">{dish.label}</span>}
      <div class="mz-dish-main">
        <span class="mz-dish-name">
          {dish.name}
          {dish.weight && <span class="mz-weight"> {dish.weight}</span>}
        </span>
        <Allergens list={dish.allergens} avoided={avoided} />
        {hit.length > 0 && <span class="mz-avoid-note">Obsahuje {hit.map((n) => ALLERGEN_SHORT[n]?.toLocaleLowerCase('cs') ?? n).join(', ')}</span>}
      </div>
      {dish.prices?.student !== undefined && (
        <span class="mz-price" title={priceTitle(dish.prices)}>
          {money(dish.prices.student)}
        </span>
      )}
    </li>
  );
}

function PizzaBody({ menu, avoided }: { menu: Cached<SkmMenu>; avoided: Avoided }) {
  if (!menu.data) return menu.loading ? <Skeleton /> : <LoadError menu={menu} what="Nabídku pizzerie" />;
  const pizzas = menu.data.pizza;
  if (!pizzas) return <Notice>Na webu SKM jsme nabídku pizzerie nenašli.</Notice>;
  if (!pizzas.length) return <Notice>Pizzerie teď nemá zveřejněnou nabídku.</Notice>;
  const anyGlutenFree = pizzas.some((p) => p.glutenFree?.student !== undefined);
  return (
    <div class="mz-dishes">
      <section class="mz-cat">
        <div class="mz-pizza-head">
          <h3>Stálá nabídka</h3>
          {anyGlutenFree && <span class="mz-pizza-col">bez lepku</span>}
        </div>
        <ul>
          {pizzas.map((p) => (
            <PizzaRow pizza={p} avoided={avoided} showGlutenFree={anyGlutenFree} key={p.name} />
          ))}
        </ul>
      </section>
    </div>
  );
}

const priceRange = (values: number[]) => {
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  return lo === hi ? money(lo) : `${money(lo).replace(' Kč', '')}–${money(hi)}`;
};

/** The pizzeria's standing offer, condensed for the overview; the Pizzerie tab has the full table. */
function PizzaSummary({ menu, avoided, onOpen }: { menu: Cached<SkmMenu>; avoided: Avoided; onOpen: () => void }) {
  if (!menu.data) return menu.loading ? <Skeleton /> : <LoadError menu={menu} what="Nabídku pizzerie" />;
  const pizzas = menu.data.pizza;
  if (!pizzas) return <Notice>Na webu SKM jsme nabídku pizzerie nenašli.</Notice>;
  if (!pizzas.length) return <Notice>Pizzerie teď nemá zveřejněnou nabídku.</Notice>;
  const regular = pizzas.map((p) => p.prices?.student).filter((n): n is number => n !== undefined);
  const glutenFree = pizzas.map((p) => p.glutenFree?.student).filter((n): n is number => n !== undefined);
  return (
    <div class="mz-dishes">
      <p class="mz-menu-price">
        {plural(pizzas.length, 'druh', 'druhy', 'druhů')}
        {regular.length > 0 && ` za ${priceRange(regular)}`}
        {glutenFree.length > 0 && `, bez lepku za ${priceRange(glutenFree)}`}
      </p>
      <ul class="mz-pizza-grid">
        {pizzas.map((p) => (
          <li key={p.name} data-avoid={p.allergens.some((n) => avoided.has(n)) ? '' : undefined}>
            <span class="mz-dish-name">{p.name}</span>
            {p.prices?.student !== undefined && <span class="mz-price">{money(p.prices.student)}</span>}
          </li>
        ))}
      </ul>
      <button class="mz-link" onClick={onOpen}>
        Alergeny a ceny bez lepku
      </button>
    </div>
  );
}

function PizzaRow({ pizza, avoided, showGlutenFree }: { pizza: Pizza; avoided: Avoided; showGlutenFree: boolean }) {
  const hit = pizza.allergens.some((n) => avoided.has(n));
  return (
    <li class="mz-dish mz-pizza" data-avoid={hit ? '' : undefined}>
      <div class="mz-dish-main">
        <span class="mz-dish-name">{pizza.name}</span>
        <Allergens list={pizza.allergens} avoided={avoided} />
      </div>
      <span class="mz-price" title={pizza.prices && priceTitle(pizza.prices)}>
        {pizza.prices?.student !== undefined ? money(pizza.prices.student) : ''}
      </span>
      {showGlutenFree && (
        <span class="mz-price mz-price-alt" title={pizza.glutenFree && priceTitle(pizza.glutenFree)}>
          {pizza.glutenFree?.student !== undefined ? money(pizza.glutenFree.student) : '—'}
        </span>
      )}
    </li>
  );
}

function AllergenCard({ avoided, names }: { avoided: Avoided; names?: Record<number, string> }) {
  return (
    <article class="mz-card mz-legend">
      <header class="mz-card-head">
        <h2>Alergeny</h2>
        <p class="mz-place">Označ, čemu se vyhýbáš, a jídla s tím ztlumíme.</p>
      </header>
      <AllergenList avoided={avoided} names={names} />
    </article>
  );
}

function AllergenList({ avoided, names }: { avoided: Avoided; names?: Record<number, string> }) {
  return (
      <ul class="mz-legend-list">
        {Object.entries(ALLERGEN_SHORT).map(([k, label]) => {
          const n = Number(k);
          return (
            <li key={n}>
              <button class="mz-legend-item" aria-pressed={avoided.has(n)} title={names?.[n]} onClick={() => avoided.toggle(n)}>
                <span class="mz-legend-num">{n}</span>
                {label}
              </button>
            </li>
          );
        })}
      </ul>
  );
}

function OutletWeek({ outlet, today, now, skm, sklub, avoided, onOpen }: DataProps & { outlet: Outlet; onOpen: (id: string) => void }) {
  const status = openState(outlet.hours, now);
  return (
    <>
      <div class="mz-outlet-info">
        <div>
          <h2>
            {outlet.name}
            {outlet.code && <span class="mz-code" title="Označení, které znáš z reISu">{outlet.code}</span>}
          </h2>
          <p class="mz-place">
            {outlet.place} · {outlet.address}
          </p>
          {outlet.note && <p class="mz-place">{outlet.note}</p>}
        </div>
        <dl class="mz-facts">
          <div>
            <dt>Teď</dt>
            <dd>
              <span class="mz-status" data-state={status.state}>
                {status.text}
              </span>
            </dd>
          </div>
          <div>
            <dt>Otevírací doba</dt>
            <dd>{outlet.hoursLabel}</dd>
          </div>
          {outlet.id === 'sklub' && sklub.data?.menuPrice !== undefined && (
            <div>
              <dt>Denní menu</dt>
              <dd>Polévka a hlavní jídlo za {money(sklub.data.menuPrice)}</dd>
            </div>
          )}
          <div>
            <dt>Zdroj</dt>
            <dd>
              <SourceLink href={outlet.source} label={new URL(outlet.source).hostname} />
            </dd>
          </div>
        </dl>
      </div>
      {outlet.id === 'sklub' ? (
        <>
          <SklubWeek menu={sklub} today={today} avoided={avoided} />
          {sklub.data !== undefined && !(sklub.data && sklubCoverage(sklub.data, defaultDay(today)) === 'covered') && (
            <SameBuilding skm={skm} today={today} now={now} avoided={avoided} onOpen={() => onOpen('ka')} />
          )}
        </>
      ) : outlet.id === 'pizza' ? (
        <div class="mz-grid mz-grid-wide">
          <article class="mz-card">
            <PizzaBody menu={skm} avoided={avoided} />
          </article>
          <AllergenCard avoided={avoided} names={skm.data?.allergenNames} />
        </div>
      ) : (
        <SkmWeek menu={skm} outlet={outlet} today={today} avoided={avoided} />
      )}
    </>
  );
}

function DayCard({ day, today, children, muted }: { day: string; today: string; children: ComponentChildren; muted?: boolean }) {
  return (
    <article class="mz-card" data-today={day === today ? '' : undefined} data-muted={muted ? '' : undefined}>
      <header class="mz-card-head">
        <h2>{dayName(day)}</h2>
        <p class="mz-meta">
          {day === today && (
            <span class="mz-status" data-state="open">
              Dnes
            </span>
          )}
          <span class="mz-place">{longDate(day)}</span>
        </p>
      </header>
      {children}
    </article>
  );
}

function WeekGrid({ days, today, avoided, muted }: { days: DayMenu[]; today: string; avoided: Avoided; muted?: boolean }) {
  return (
    <div class="mz-grid">
      {days.map((d) => (
        <DayCard key={d.date} day={d.date} today={today} muted={muted}>
          {d.dishes.length ? <DishList dishes={d.dishes} avoided={avoided} /> : <Notice>Na tento den nic neuvedeno.</Notice>}
        </DayCard>
      ))}
    </div>
  );
}

function SkmWeek({ menu, outlet, today, avoided }: { menu: Cached<SkmMenu>; outlet: Outlet; today: string; avoided: Avoided }) {
  if (!menu.data) return menu.loading ? <Skeleton /> : <LoadError menu={menu} what="Jídelníček SKM" />;
  const days = menu.data.outlets[outlet.id as 'x' | 'jak' | 'ka'];
  if (!days) return <Notice>Na webu SKM jsme jídelníček této výdejny nenašli.</Notice>;
  if (!days.length) return <Notice>SKM teď pro tuto výdejnu žádný jídelníček nezveřejňuje.</Notice>;
  return <WeekGrid days={days} today={today} avoided={avoided} />;
}

/**
 * While S-klub has no current menu, the outlet in the same building Z (Výdejna Akademie) usually does,
 * so the S-klub page points to it instead of ending at a warning.
 */
function SameBuilding({ skm, today, now, avoided, onOpen }: { skm: Cached<SkmMenu>; today: string; now: Date; avoided: Avoided; onOpen: () => void }) {
  const day = defaultDay(today);
  const dishes = skm.data?.outlets.ka?.find((d) => d.date === day)?.dishes;
  if (!dishes?.length) return null;
  const ka = outletById('ka')!;
  return (
    <section class="mz-nearby">
      <h2 class="mz-section-title">
        {day === today ? 'Dnes' : `${dayName(day)} ${shortDate(day)}`} vaří ve stejné budově Z
      </h2>
      <div class="mz-nearby-grid">
        <OutletCard outlet={ka} day={day} today={today} now={now} order={0} onOpen={onOpen}>
          <DishList dishes={dishes} avoided={avoided} />
        </OutletCard>
      </div>
    </section>
  );
}

function SklubWeek({ menu, today, avoided }: { menu: Cached<SklubMenu | null>; today: string; avoided: Avoided }) {
  const [showOld, setShowOld] = useState(false);
  if (menu.data === undefined) return menu.loading ? <Skeleton /> : <LoadError menu={menu} what="Menu S-klubu" />;
  if (menu.data === null) return <Notice>Na webu S-klubu teď žádné denní menu nenacházíme.</Notice>;
  const m = menu.data;
  if (m.to >= today)
    return (
      <>
        <p class="mz-week-label">Menu na {rangeLabel(m.from, m.to)}</p>
        <WeekGrid days={m.days} today={today} avoided={avoided} />
      </>
    );
  const range = rangeLabel(m.from, m.to);
  return (
    <>
      <div class="mz-banner" data-tone="warn" role="status">
        <div class="mz-banner-text">
          <p class="mz-notice-title">Menu na tento týden S-klub ještě nezveřejnil.</p>
          <p>
            {publishedWeek(m, today)} Na tento týden neplatí. Jakmile S-klub zveřejní nové, uvidíš ho tady.
          </p>
          <p class="mz-banner-links">
            <SourceLink href={SKLUB_MENU_URL} label="Zkontrolovat na sklubpixie.cz" />
            <SourceLink href={SKLUB_INSTAGRAM_URL} label="Instagram @sklub_pixie" />
          </p>
        </div>
        <button class="mz-button" aria-expanded={showOld} onClick={() => setShowOld(!showOld)}>
          {showOld ? 'Skrýt staré menu' : `Ukázat staré menu (${range})`}
        </button>
      </div>
      {showOld && (
        <>
          <p class="mz-week-label">Staré menu {range}, na tento týden neplatí</p>
          <WeekGrid days={m.days} today={today} avoided={avoided} muted />
        </>
      )}
    </>
  );
}
