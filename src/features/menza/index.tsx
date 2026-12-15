import { useEffect, useMemo, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import type { ViewProps } from '../registry';
import type { Cached } from '../../lib/cache';
import css from './menza.css';
import { useSklubMenu, useSkmMenu } from './data';
import { addDays, dayName, dayOn, dayShort, isoDate, longDate, mondayOf, rangeLabel, shortDate, weekday } from './dates';
import { OUTLETS, SKLUB_MENU_URL, clock, openState, outletById, type Outlet } from './outlets';
import type { DayMenu, Dish, Pizza, Prices, SklubMenu, SkmMenu } from './types';
import { ALLERGEN_SHORT, useAvoided, type Avoided } from './allergens';

const money = (n: number) =>
  `${n.toLocaleString('cs-CZ', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })} Kč`;

const priceTitle = (p: Prices) =>
  [p.student !== undefined && `Student ${money(p.student)}`, p.employee !== undefined && `Zaměstnanec ${money(p.employee)}`, p.external !== undefined && `Ostatní ${money(p.external)}`]
    .filter(Boolean)
    .join(' · ');

const clockTime = (ms: number) => new Date(ms).toLocaleTimeString('cs-CZ', { hour: 'numeric', minute: '2-digit' });

function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);
  return now;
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
  const open = (id?: string) => navigate('menza', id);

  return (
    <section class="mz">
      <style>{css}</style>
      <header class="mz-head">
        <div>
          <h1>Menza</h1>
          <p class="mz-sub">
            {dayName(today)} {longDate(today)}
            {weekday(today) >= 6 && ' · o víkendu univerzitní menzy nevaří'}
          </p>
        </div>
        <Freshness sources={[skm, sklub]} />
      </header>

      <nav class="mz-places" aria-label="Výdejny">
        <button class="mz-place-tab" aria-current={!outlet ? 'page' : undefined} onClick={() => open()}>
          Všechny výdejny
        </button>
        {OUTLETS.map((o) => (
          <button key={o.id} class="mz-place-tab" aria-current={outlet?.id === o.id ? 'page' : undefined} onClick={() => open(o.id)}>
            {o.name}
          </button>
        ))}
      </nav>

      {outlet ? (
        <OutletWeek outlet={outlet} today={today} now={now} skm={skm} sklub={sklub} avoided={avoided} />
      ) : (
        <Overview today={today} now={now} skm={skm} sklub={sklub} avoided={avoided} onOpen={open} />
      )}
    </section>
  );
}

function Freshness({ sources }: { sources: Cached<unknown>[] }) {
  const loading = sources.some((s) => s.loading);
  const fetched = sources.map((s) => s.fetchedAt).filter((t): t is number => t !== undefined);
  const failedWithData = sources.some((s) => s.error && s.data !== undefined);
  return (
    <div class="mz-fresh">
      <span>Ceny pro studenty</span>
      <span aria-live="polite">
        {loading
          ? 'Načítám jídelníčky…'
          : failedWithData
            ? `Obnovení selhalo, data z ${clockTime(Math.min(...fetched))}`
            : fetched.length
              ? `Aktualizováno ${clockTime(Math.min(...fetched))}`
              : ''}
      </span>
      <button class="mz-link" disabled={loading} onClick={() => sources.forEach((s) => s.refresh())}>
        Obnovit
      </button>
    </div>
  );
}

type DataProps = { today: string; now: Date; skm: Cached<SkmMenu>; sklub: Cached<SklubMenu | null>; avoided: Avoided };

function Overview({ today, now, skm, sklub, avoided, onOpen }: DataProps & { onOpen: (id: string) => void }) {
  const [day, setDay] = useState(() => defaultDay(today));
  const days = useMemo(() => {
    const monday = mondayOf(defaultDay(today));
    const set = new Set([0, 1, 2, 3, 4].map((i) => addDays(monday, i)));
    for (const list of Object.values(skm.data?.outlets ?? {})) for (const d of list ?? []) if (d.date >= today) set.add(d.date);
    return [...set].sort();
  }, [today, skm.data]);

  return (
    <>
      <div class="mz-days" role="group" aria-label="Den">
        {days.map((d) => (
          <button key={d} class="mz-day" aria-pressed={d === day} data-past={d < today ? '' : undefined} onClick={() => setDay(d)}>
            <span class="mz-day-name">{d === today ? 'Dnes' : dayShort(d)}</span>
            <span class="mz-day-date">{shortDate(d)}</span>
          </button>
        ))}
      </div>
      {day !== today && (
        <p class="mz-day-note">
          {dayName(day)} {longDate(day)}
          {day < today ? ' — tento den už proběhl.' : ''}
        </p>
      )}
      <div class="mz-grid">
        {OUTLETS.map((o) => (
          <OutletCard key={o.id} outlet={o} day={day} today={today} now={now} onOpen={() => onOpen(o.id)}>
            {o.id === 'sklub' ? (
              <SklubDay menu={sklub} day={day} today={today} avoided={avoided} onOpen={() => onOpen('sklub')} />
            ) : o.id === 'pizza' ? (
              <PizzaBody menu={skm} avoided={avoided} />
            ) : (
              <SkmDay menu={skm} outlet={o} day={day} today={today} avoided={avoided} />
            )}
          </OutletCard>
        ))}
        <AllergenCard avoided={avoided} names={skm.data?.allergenNames} />
      </div>
    </>
  );
}

function hoursOn(outlet: Outlet, day: string): string {
  const slot = outlet.hours[weekday(day) - 1];
  return slot ? `Otevřeno ${clock(slot[0])}–${clock(slot[1])}` : 'Zavřeno';
}

function OutletCard(props: { outlet: Outlet; day: string; today: string; now: Date; onOpen: () => void; children: ComponentChildren }) {
  const { outlet, day, today, now } = props;
  const status = openState(outlet.hours, now);
  return (
    <article class="mz-card" data-outlet={outlet.id}>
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
      <button class="mz-link" onClick={menu.refresh}>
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
          Ukázat menu {rangeLabel(m.from, m.to)}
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
    </article>
  );
}

function OutletWeek({ outlet, today, now, skm, sklub, avoided }: DataProps & { outlet: Outlet }) {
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
        <SklubWeek menu={sklub} today={today} avoided={avoided} />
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

function SklubWeek({ menu, today, avoided }: { menu: Cached<SklubMenu | null>; today: string; avoided: Avoided }) {
  if (menu.data === undefined) return menu.loading ? <Skeleton /> : <LoadError menu={menu} what="Menu S-klubu" />;
  if (menu.data === null) return <Notice>Na webu S-klubu teď žádné denní menu nenacházíme.</Notice>;
  const m = menu.data;
  const stale = m.to < today;
  return (
    <>
      {stale ? (
        <div class="mz-banner" data-tone="warn" role="status">
          <p class="mz-notice-title">Menu na tento týden S-klub ještě nezveřejnil.</p>
          <p>
            {publishedWeek(m, today)} Ukazujeme ho níže jen pro představu, na tento týden neplatí.{' '}
            <SourceLink href={SKLUB_MENU_URL} label="Zkontrolovat na sklubpixie.cz" />
          </p>
        </div>
      ) : (
        <p class="mz-week-label">Menu na {rangeLabel(m.from, m.to)}</p>
      )}
      <WeekGrid days={m.days} today={today} avoided={avoided} muted={stale} />
    </>
  );
}
