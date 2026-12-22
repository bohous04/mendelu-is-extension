// Campus map (#mapa, #mapa:<roomId>, #mapa:b-<building code>, #mapa:trasa-… for the navigation, see nav/param.ts): OSM map with the Černá Pole buildings, a room search over the IS
// room catalogue (bundled, see catalog.ts) and cards for a building and a room. IS has no room positions inside a
// building; for the buildings My MENDELU maps (indoor/), the map draws the room's floor and highlights the room.
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { ViewProps } from '../registry';
import { SourcesFreshness } from '../../app/Freshness';
import { NavIcon } from '../../app/icons';
import { PageHeader } from '../../app/PageHeader';
import { SearchIcon } from '../../app/Search';
import { SHEET_MEDIA, useSheetDrag } from '../../app/sheet-drag';
import { BUILDINGS, FOOTPRINTS, footprintOf, labelOf, metaOf, titleOf } from './buildings';
import { labelPoint } from './geometry';
import { buildingInView, groundFloor, indoorChoice, type BuildingFloor } from './auto-floor';
import { hasIndoor, loadPlan, roomFloor } from './indoor/plan';
import type { IndoorFeature, IndoorPlan } from './indoor/types';
import { CAMPUS_ID, CATALOG_HREF, buildingHref, roomHref, useBuildingInfo, useCampus, useRoomInfo } from './data';
import type { CatalogRoom } from './catalog';
import type { CampusMap, Obscured } from './leaflet-map';
import type { CampusBuilding, RoomInfo } from './parse';
import { catalogText, equipmentItems, queryNamesBuilding, searchBuildings, searchRooms } from './rooms';
import { nextClass, previousClass } from './nextClass';
import { NavPanel } from './nav/NavPanel';
import { navParam, parseNavParam, type NavStart } from './nav/param';
import { useRoute } from './nav/useRoute';
import type { Planned } from './nav/chunk';
import { metresText, minutesText } from './nav/steps';
import navCss from './nav/nav.css';
import { useStudentUid } from '../../lib/student';
import { useWallClock, type WallTime } from '../../lib/time';
import { cachedEvents } from '../schedule/data';
import type { CalEvent } from '../schedule/model';
import { addDays, hm, type DateKey } from '../schedule/time';
import css from './map.css';

type Chunk = typeof import('./leaflet-map');
let chunk: Promise<Chunk> | undefined;
// map.js is a web-accessible file of the extension (see build.mjs and manifest.json). The mobile app has no
// extension files: its isplus.js carries Leaflet inline (the dead branch is dropped from the other build).
const loadChunk = () =>
  (chunk ??= (typeof ISPLUS_MOBILE !== 'undefined' && ISPLUS_MOBILE ? import('./leaflet-map') : import(chrome.runtime.getURL('map.js'))) as Promise<Chunk>);

type Catalog = { rooms?: CatalogRoom[]; date?: string; error?: Error };

/** The room catalogue, which ships in the map chunk with Leaflet, so it loads only with this tab. */
function useCatalog(): Catalog {
  const [state, setState] = useState<Catalog>({});
  useEffect(() => {
    let alive = true;
    loadChunk().then(
      (m) => alive && setState({ rooms: m.CATALOG, date: m.CATALOG_DATE }),
      (e: unknown) => {
        console.error('IS+: seznam místností se nepodařilo načíst', e);
        if (alive) setState({ error: e instanceof Error ? e : new Error(String(e)) });
      },
    );
    return () => {
      alive = false;
    };
  }, []);
  return state;
}

/** "17. 12. 2026" from "2026-12-17". */
const czDate = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d}. ${m}. ${y}`;
};

const RESULTS = 8;
const BUILDING = 'b-';

/** The hash param: "431" is a room, "b-Q" a building (by its IS code). */
function parseParam(param: string | undefined): { roomId?: string; building?: string } {
  if (param && /^\d+$/.test(param)) return { roomId: param };
  if (param?.startsWith(BUILDING) && param.length > BUILDING.length) return { building: param.slice(BUILDING.length) };
  return {};
}

/** Directions to the building in the student's map app (Google Maps opens the app on a phone). */
const directionsHref = (code: string) => {
  const f = footprintOf(code);
  if (!f) return undefined;
  const [lon, lat] = labelPoint(f.ring);
  return `https://www.google.com/maps/dir/?api=1&destination=${lat.toFixed(6)},${lon.toFixed(6)}&travelmode=walking`;
};

/** "1 místo", "3 místa", "170 míst" */
const seats = (n: number) => `${n} ${n === 1 ? 'místo' : n >= 2 && n <= 4 ? 'místa' : 'míst'}`;
const roomsWord = (n: number) => `${n} ${n === 1 ? 'místnost' : n >= 2 && n <= 4 ? 'místnosti' : 'místností'}`;

export function MapView({ param, navigate }: ViewProps) {
  const campus = useCampus();
  const catalog = useCatalog();
  const buildings = campus.data?.buildings;
  const nav = parseNavParam(param);
  const { roomId, building } = parseParam(param);
  // The room in the hash, once its card has loaded it from IS: its building and its detail.
  const [roomBuilding, setRoomBuilding] = useState<{ roomId: string; buildingId: string | undefined; info?: RoomInfo }>();
  const [query, setQuery] = useState('');
  const body = useFitToWindow();
  const top = useRef<HTMLDivElement>(null);
  // The card grows as IS answers: the map then moves what it shows clear of it (MapBox sets this).
  const sheetResized = useRef(() => {});
  useSearchEdge(body, top);
  const now = useWallClock(60_000);
  const events = useTodayEvents(now);
  const next = events === undefined ? undefined : ((events && nextClass(events, { today: now.date, min: now.min })) ?? null);
  const navTarget = nav ? catalog.rooms?.find((r) => r.id === nav.to) : undefined;
  const lastClass = events ? previousClass(events, { today: now.date, min: now.min }) : undefined;
  const [noStairs, setNoStairs] = useState(false);
  const plan = useRoute(nav, catalog.rooms, noStairs, loadChunk);
  const planned = plan && 'planned' in plan ? plan.planned : undefined;
  // The step the student tapped; none until then (the map shows the start's floor).
  const [step, setStep] = useState<number>();
  useEffect(() => setStep(undefined), [planned]);
  // On a phone the card is a sheet over the bottom of the map; swiped down it folds into the summary line, and
  // anything newly opened unfolds it again.
  const [sheetOpen, setSheetOpen] = useState(true);
  useEffect(() => setSheetOpen(true), [param]);
  // A desktop has no folded line to unfold from (a phone turned sideways, say).
  useEffect(() => {
    const mq = matchMedia(SHEET_MEDIA);
    const unfold = () => setSheetOpen(true);
    mq.addEventListener('change', unfold);
    return () => mq.removeEventListener('change', unfold);
  }, []);

  const codeOf = (id: string | undefined) => buildings?.find((b) => b.id === id)?.code;
  // The room's building as IS gives it now (its detail page and the campus list), and as the bundled catalogue had it.
  const liveCode = roomId && roomBuilding?.roomId === roomId ? codeOf(roomBuilding.buildingId) : undefined;
  const catalogCode = roomId ? catalog.rooms?.find((r) => r.id === roomId)?.building : undefined;
  // The catalogue only bridges the wait for IS, so a room lights its building up at once, also from a #mapa:<id> link in
  // Rozvrh or Zkoušky. Once IS has answered, its building wins: the room card, its address and the directions come from
  // IS too, and a room moved since the catalogue was generated must not show two buildings.
  const selectedCode = nav ? navTarget?.building : roomId ? (liveCode ?? catalogCode) : building;
  const selectedPlan = usePlan(roomId ? selectedCode : undefined);
  useEffect(() => {
    if (liveCode && catalogCode && liveCode !== catalogCode)
      console.warn(`IS+: místnost ${roomId} je v IS v budově ${liveCode}, v seznamu místností z ${catalog.date} v budově ${catalogCode}`);
  }, [roomId, liveCode, catalogCode, catalog.date]);
  // Every place on the map gets its own history entry, so Back steps through what the student opened.
  const go = (p?: string) => navigate('mapa', p, { push: true });

  const openRoomId = (id: string) => {
    setQuery('');
    go(id);
  };
  const openRoom = (r: CatalogRoom) => openRoomId(r.id);
  const openBuilding = (code: string) => {
    setQuery('');
    go(`${BUILDING}${code}`);
  };
  const navigateTo = (id: string, from?: NavStart) => {
    setQuery('');
    go(navParam(id, from));
  };
  const catalogRoom = nav ? navTarget : roomId ? catalog.rooms?.find((r) => r.id === roomId) : undefined;
  const summary = nav
    ? (navSummary(planned, step) ?? `Cesta do ${navTarget?.code ?? 'místnosti'}`)
    : (summaryOf(roomId ? (roomBuilding?.roomId === roomId ? roomBuilding.info : undefined) : null, selectedCode, buildings, selectedPlan) ??
      (roomId ? (catalogRoom?.code ?? 'Místnost') : selectedCode && titleOf(selectedCode)));

  const card = query.trim() ? null : nav ? (
    <NavPanel
      target={navTarget}
      targetLoading={!catalog.rooms && !catalog.error}
      from={nav.from}
      rooms={catalog.rooms}
      buildings={FOOTPRINTS.map((f) => f.code)}
      suggestion={lastClass?.roomId ? catalog.rooms?.find((r) => r.id === lastClass.roomId) : undefined}
      plan={plan}
      noStairs={noStairs}
      onNoStairs={setNoStairs}
      active={step}
      onStep={(i) => {
        setStep(i);
        // On a phone the steps cover the map: fold them away, the step stays on the line over the map.
        if (matchMedia(SHEET_MEDIA).matches) setSheetOpen(false);
      }}
      onFrom={(from) => navigateTo(nav.to, from)}
      onClose={() => go(nav.to)}
    />
  ) : roomId ? (
    <RoomCard
      key={roomId}
      roomId={roomId}
      codeOf={buildings && codeOf}
      onLoaded={(info) => setRoomBuilding({ roomId, buildingId: info.building?.id, info })}
      onBack={() => go(selectedCode && `${BUILDING}${selectedCode}`)}
      backLabel={selectedCode ? `Budova ${labelOf(selectedCode)}` : 'Celá mapa'}
      onNavigate={() => navigateTo(roomId)}
    />
  ) : building ? (
    <BuildingCard
      key={building}
      building={buildings?.find((b) => b.code === building)}
      code={building}
      campusLoaded={!!buildings}
      rooms={catalog.rooms}
      roomsDate={catalog.date}
      roomsError={catalog.error}
      onRoom={openRoom}
      onBack={() => go()}
    />
  ) : null;
  const folded = !!card && !sheetOpen;

  return (
    <section class="mp">
      <style>{css}</style>
      <style>{navCss}</style>
      <PageHeader
        title="Mapa"
        sub={
          campus.data
            ? `${campus.data.name} · ${buildings!.length} budov${catalog.rooms ? ` · ${roomsWord(catalog.rooms.length)}` : ''}`
            : 'Areál Brno - Černá Pole'
        }
        freshness={<SourcesFreshness sources={[campus]} />}
      />
      <div class={`mp-body${next === undefined ? ' mp-body--pending' : ''}`} ref={body}>
        {/* Over the map: the search on top, the card under it on a desktop and as a sheet from the bottom on a phone. */}
        <div class="mp-over">
          {/* Hidden until the shortcut is known (a frame or two after the tab opens), so it never pushes the search down. */}
          <div class="mp-top" ref={top}>
            {next && (
              <NextClassLink event={next.event} running={next.running} today={now.date} active={next.event.roomId === roomId} onOpen={openRoomId} />
            )}
            <Search
              query={query}
              onQuery={setQuery}
              catalog={catalog}
              buildings={buildings}
              campusName={campus.data?.name}
              onRoom={openRoom}
              onBuilding={openBuilding}
            />
          </div>
          {card && sheetOpen && <Sheet onFold={() => setSheetOpen(false)} onResize={() => sheetResized.current()}>{card}</Sheet>}
        </div>
        <MapBox
          selected={selectedCode}
          next={next && catalog.rooms?.find((r) => r.id === next.event.roomId)?.building}
          room={catalogRoom}
          route={planned}
          step={step}
          whole={!param}
          sheetResized={sheetResized}
          onPick={openBuilding}
          onRoom={(building, code) => {
            const r = catalog.rooms?.find((x) => x.building === building && x.code === code);
            if (r) openRoomId(r.id);
          }}
          // Only on a phone, and only while the card is folded away: the line it folded into.
          summary={folded ? summary : undefined}
          onSummary={() => setSheetOpen(true)}
          // ‹ › step through the route on the map itself.
          stepper={
            nav && planned && planned.steps.length > 1
              ? {
                  at: step ?? 0,
                  count: planned.steps.length,
                  go: (i) => setStep(Math.max(0, Math.min(planned.steps.length - 1, i))),
                }
              : undefined
          }
        />
      </div>
    </section>
  );
}

/**
 * Today's and tomorrow's lessons and exams as the schedule and the exam list last stored them (the map never fetches
 * the schedule; exams only from a fresh list, see cachedEvents), for the next class and the navigation's start.
 * undefined until that is known: the student identified and the store read; null when there is none.
 */
function useTodayEvents(now: WallTime): CalEvent[] | null | undefined {
  const { uid, error } = useStudentUid();
  const [events, setEvents] = useState<CalEvent[] | null>();
  // Re-read every minute (now.iso): the exam list ages out, and the other tabs may have stored fresher data.
  useEffect(() => {
    if (!uid) return;
    let alive = true;
    cachedEvents(uid, [now.date, addDays(now.date, 1)]).then(
      (e) => alive && setEvents(e ?? null),
      (e: unknown) => {
        // The shortcut is optional; the Rozvrh tab reports storage problems where they matter.
        console.warn('IS+: rozvrh z úložiště nejde přečíst', e);
        if (alive) setEvents(null);
      },
    );
    return () => {
      alive = false;
    };
  }, [uid, now.iso]);
  // Without a known student there is no schedule to read.
  if (error) return null;
  return events;
}

/**
 * "Příští hodina · Algoritmizace · Q01 · dnes 15:00" ("Právě probíhá" for a lesson that has just begun),
 * opening the room like #mapa:<id>: the label above, the event below, where only the subject is ever
 * shortened. Exported for the layout test with a long subject.
 */
export function NextClassLink(props: { event: CalEvent; running: boolean; today: DateKey; active: boolean; onOpen: (roomId: string) => void }) {
  const { event: e } = props;
  const roomId = e.roomId!;
  return (
    <a
      class="mp-next"
      href={`#mapa:${roomId}`}
      aria-current={props.active ? 'location' : undefined}
      onClick={(ev) => {
        ev.preventDefault();
        props.onOpen(roomId);
      }}
    >
      {/* The colour its building has on the map. */}
      <span class="mp-next-key" aria-hidden="true" />
      <span class="mp-next-body">
        <span class="mp-next-label">{props.running ? 'Právě probíhá' : 'Příští hodina'}</span>
        <span class="mp-next-line">
          <span class="mp-next-subj">{e.name}</span>
          <span class="mp-next-rest">
            {' '}
            · {e.room} · {e.date === props.today ? 'dnes' : 'zítra'} {hm(e.start)}
          </span>
        </span>
      </span>
      <svg class="mp-next-chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M9.5 6l6 6-6 6" />
      </svg>
    </a>
  );
}

/** The navigation's line over the phone's map: the step on show, or the route's length before one is picked. */
function navSummary(planned: Planned | undefined, step: number | undefined) {
  if (!planned) return undefined;
  const { steps } = planned;
  if (step === undefined) return `${metresText(planned.route.metres)} · ${minutesText(planned.route.seconds)} chůze`;
  return `${step + 1}/${steps.length} · ${steps[step].text}`;
}

/**
 * One line about the selection, shown over the bottom of the map on a phone, where the card is below
 * the map: "Q02 · Budova Q · přízemí · 170 míst", "Q · Provozně ekonomická fakulta · 42 místností".
 */
function summaryOf(room: RoomInfo | undefined | null, code: string | undefined, buildings: CampusBuilding[] | undefined, plan: IndoorPlan | undefined) {
  // null: no room is open; undefined: its detail is still loading.
  if (room !== null) {
    return room && [room.code, code && `Budova ${labelOf(code)}`, roomFloor(plan, room.code, room.floor).floor, room.capacity !== undefined && seats(room.capacity)].filter(Boolean).join(' · ');
  }
  const building = buildings?.find((b) => b.code === code);
  if (!building) return undefined;
  return [titleOf(building.code), building.roomCount !== undefined && roomsWord(building.roomCount)].filter(Boolean).join(' · ');
}

/**
 * Sets --mp-top on the map area to its distance from the page top and --mp-cover to how much of the map's bottom a phone's
 * floating tab bar and the notice card above it cover,
 * so the map ends at the window's bottom (scrolling the page over a map would zoom the map instead). Content above the map can
 * change height after the first render, which changes the main column's size.
 */
function useFitToWindow() {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      el.style.setProperty('--mp-top', `${Math.round(el.getBoundingClientRect().top + scrollY)}px`);
      // On a phone the map runs on under the glass tab bar: --mp-cover lifts its controls and the sheet clear of the bar
      // and of the notice card (map.css).
      const root = el.getRootNode() as ParentNode;
      const bar = root.querySelector('.nav')?.getBoundingClientRect().top ?? innerHeight;
      const toast = root.querySelector('.toast')?.getBoundingClientRect().top ?? innerHeight;
      // A computer's side nav and its notice card start in the upper half and cover nothing of the map.
      const covers = [bar, toast].filter((top) => top > innerHeight / 2 && top < innerHeight);
      const bottom = el.getBoundingClientRect().bottom;
      el.style.setProperty('--mp-cover', `${covers.length ? Math.max(0, Math.round(bottom - Math.min(...covers) + 8)) : 0}px`);
    };
    fit();
    const ro = new ResizeObserver(fit);
    const main = el.closest('main');
    // The notice card floats on a phone, so its coming and going changes no size: watched as a child of the column.
    const watchCard = () => {
      const card = main?.querySelector(':scope > .toast');
      if (card) ro.observe(card);
      fit();
    };
    const cards = new MutationObserver(watchCard);
    if (main) {
      ro.observe(main);
      cards.observe(main, { childList: true });
      watchCard();
    }
    addEventListener('resize', fit);
    return () => {
      ro.disconnect();
      cards.disconnect();
      removeEventListener('resize', fit);
    };
  }, []);
  return ref;
}

/** The card beside the map on a desktop; on a phone a sheet over the map's bottom that a swipe down folds away. */
function Sheet({ onFold, onResize, children }: { onFold: () => void; onResize: () => void; children: ComponentChildren }) {
  const ref = useRef<HTMLElement>(null);
  // Mounted with each unfolding: the hook leaves a dismissed sheet where the swipe took it.
  useSheetDrag(ref, onFold);
  const resized = useRef(onResize);
  resized.current = onResize;
  // Its height as --mp-sheet on the map area: a phone's map controls (floors, zoom, credits) stay above it (map.css).
  useLayoutEffect(() => {
    const el = ref.current;
    const body = el?.closest<HTMLElement>('.mp-body');
    if (!el || !body) return;
    const ro = new ResizeObserver(() => {
      body.style.setProperty('--mp-sheet', `${el.offsetHeight}px`);
      resized.current();
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      body.style.removeProperty('--mp-sheet');
    };
  }, []);
  return (
    <aside class="mp-panel" ref={ref}>
      <div class="sheet-handle" aria-hidden="true" />
      {children}
    </aside>
  );
}

/**
 * Sets --mp-over on the map area to the bottom edge of the search field over it, so a phone's floor switcher starts
 * under the search (map.css). The next class above the search comes a frame or two late; the results below it do not count.
 */
function useSearchEdge(body: { current: HTMLElement | null }, top: { current: HTMLElement | null }) {
  useLayoutEffect(() => {
    const b = body.current;
    const t = top.current;
    const field = t?.querySelector('.mp-field');
    if (!b || !t || !field) return;
    const ro = new ResizeObserver(() => b.style.setProperty('--mp-over', `${Math.round(field.getBoundingClientRect().bottom - b.getBoundingClientRect().top)}px`));
    ro.observe(t);
    return () => ro.disconnect();
  }, []);
}

/** The indoor leg at `from`, else the next one after it, else the last one before it. */
function indoorLegFrom(route: Planned, from: number) {
  const legs = route.route.legs;
  return legs.slice(from).find((l) => l.kind === 'indoor') ?? legs.slice(0, from).reverse().find((l) => l.kind === 'indoor');
}

/** The buildings whose floor the map can draw. */
const INDOOR_FOOTPRINTS = FOOTPRINTS.filter((f) => hasIndoor(f.code));

function MapBox(props: {
  selected: string | undefined;
  /** The building of the next lesson, marked in the accent. */
  next: string | null | undefined;
  /** The room in the hash, as the catalogue has it: its building and code find it in the indoor plan. */
  room: CatalogRoom | undefined;
  /** Nothing is open ("Celá mapa"): the whole campus in view. */
  whole: boolean;
  /** Set here, called when the card over the map changes its height. */
  sheetResized: { current: () => void };
  onPick: (code: string) => void;
  /** A room of the shown floor that IS knows was clicked: its building and IS code. */
  onRoom: (building: string, code: string) => void;
  summary: string | undefined;
  onSummary: () => void;
  /** The navigation's steps, paged from the summary bar on a phone. */
  stepper?: { at: number; count: number; go: (i: number) => void };
  /** The navigation's route, and the step tapped in its list (its floor shows, its leg is drawn stronger). */
  route?: Planned;
  step?: number;
}) {
  const { selected, whole, onPick, room, route, step } = props;
  // The indoor leg whose floor the map shows: the tapped step's leg (the next indoor one after a floor change or the
  // way outside), else the start's.
  const focusLeg = route ? indoorLegFrom(route, step === undefined ? 0 : route.steps[step].leg) : undefined;
  const focus = focusLeg && focusLeg.kind === 'indoor' ? { building: focusLeg.building, floor: focusLeg.floor.id } : undefined;
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<CampusMap | undefined>(undefined);
  const [error, setError] = useState<string>();
  const pick = useRef(onPick);
  pick.current = onPick;
  const current = useRef(selected);
  current.current = selected;
  // The view as of the last pan or zoom: its zoom and the building with a plan the student is looking at.
  const [view, setView] = useState<{ zoom: number; inView?: string }>({ zoom: 0 });
  const [ready, setReady] = useState(false);
  const [plan, setPlan] = useState<IndoorPlan>();
  // A floor picked in the switcher, and a room without an IS code clicked on the map.
  const [floorPick, setFloorPick] = useState<BuildingFloor>();
  const [localPick, setLocalPick] = useState<IndoorFeature>();

  // The route's indoor legs, the one in focus first: their floors win over the ground floor in their buildings.
  const routeFloors = useMemo(
    () =>
      route &&
      [focus, ...route.route.legs.map((l) => (l.kind === 'indoor' ? { building: l.building, floor: l.floor.id } : undefined))].filter(
        (f): f is BuildingFloor => !!f,
      ),
    [route, focus?.building, focus?.floor],
  );
  const roomFloor = room && plan?.building === room.building ? plan.features.find((f) => f.code === room.code)?.floor : undefined;
  // Whose floor to draw and which (auto-floor.ts): zoomed in, the building in view; else the route's or the selected one.
  const choice = indoorChoice({
    zoom: view.zoom,
    inView: view.inView,
    selected: hasIndoor(selected) ? selected : undefined,
    room: room && roomFloor !== undefined ? { building: room.building!, floor: roomFloor } : undefined,
    route: routeFloors,
    manual: floorPick,
  });
  const indoorCode = choice?.building;
  // Between two buildings the one on show stays (buildingInView's `prefer`).
  const showing = useRef(indoorCode);
  showing.current = indoorCode;
  const [planError, setPlanError] = useState<string>();
  useEffect(() => {
    setPlanError(undefined);
    if (!indoorCode) return;
    let alive = true;
    loadPlan(indoorCode).then(
      (p) => alive && setPlan(p),
      (e: unknown) => {
        console.error(`IS+: plán budovy ${indoorCode} se nepodařilo načíst`, e);
        if (alive) setPlanError('Plán budovy se nepodařilo načíst.');
      },
    );
    return () => {
      alive = false;
    };
  }, [indoorCode]);
  const shown = plan && plan.building === indoorCode ? plan : undefined;

  const roomFeature = shown && room && room.building === shown.building ? shown.features.find((f) => f.code === room.code) : undefined;
  // Both picks reset with the room and the route's step; the floor picked by hand stays while its building is on show.
  useEffect(() => {
    setFloorPick(undefined);
    setLocalPick(undefined);
  }, [room?.id, focus?.floor]);
  useEffect(() => {
    setLocalPick(undefined);
    setFloorPick((p) => (p && p.building !== indoorCode ? undefined : p));
  }, [indoorCode]);
  const floor = shown && (choice?.floor ?? groundFloor(shown));
  const selectedFeature = localPick && localPick.floor === floor ? localPick.id : roomFeature?.id;
  // Fly to a room once, when it is opened (not when its floor is switched back to).
  const fitted = useRef<string | undefined>(undefined);
  // A room of the shown floor clicked: IS's rooms open their card, others are only highlighted.
  const indoorPick = useRef((_: IndoorFeature) => {});
  indoorPick.current = (f) => {
    if (f.code && shown) props.onRoom(shown.building, f.code);
    else setLocalPick(f);
  };

  // What of the map the panels over it cover, so a fit or a pan keeps its target clear of them: the card's column on a
  // desktop; on a phone the search on top, and the sheet or the line it folds into at the bottom.
  const obscured = (): Obscured => {
    const h = host.current;
    const over = h?.parentElement;
    if (!h || !over) return { top: 0, bottom: 0, left: 0 };
    const m = h.getBoundingClientRect();
    const rect = (css: string) => {
      const r = over.querySelector(css)?.getBoundingClientRect();
      return r && r.height ? r : undefined;
    };
    const panel = rect('.mp-panel');
    if (!matchMedia(SHEET_MEDIA).matches) return { top: 0, bottom: 0, left: panel ? panel.right - m.left : 0 };
    const field = rect('.mp-field');
    const below = panel ?? rect('.mp-sum');
    const cover = parseFloat(getComputedStyle(over).getPropertyValue('--mp-cover')) || 0;
    return { top: field ? field.bottom - m.top : 0, bottom: below ? m.bottom - below.top : cover, left: 0 };
  };

  const chunkRef = useRef<Chunk | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    loadChunk().then(
      (m) => {
        if (!alive || !host.current) return;
        chunkRef.current = m;
        // Leaflet owns this div; Preact renders only the summary and the floor switcher next to it.
        const style = document.createElement('style');
        style.textContent = m.leafletCss;
        const el = document.createElement('div');
        el.className = 'mp-leaflet';
        host.current.append(style, el);
        map.current = m.createCampusMap(el, FOOTPRINTS, {
          onPick: (code) => pick.current(code),
          onIndoorPick: (f) => indoorPick.current(f),
          obscured,
          // Once per settled pan or zoom, never during a pinch: the plan changes only when the view has stopped.
          onView: (centre, zoom, bounds) => {
            const inView = buildingInView(INDOOR_FOOTPRINTS, centre, bounds, showing.current ?? current.current);
            setView((v) => (v.zoom === zoom && v.inView === inView ? v : { zoom, inView }));
          },
        });
        map.current.select(current.current);
        setReady(true);
      },
      (e: unknown) => {
        console.error('IS+: mapu se nepodařilo načíst', e);
        if (alive) setError('Mapu se nepodařilo načíst. Obnov stránku.');
      },
    );
    return () => {
      alive = false;
      map.current?.destroy();
      map.current = undefined;
    };
  }, []);
  useEffect(() => {
    if (ready) map.current?.setNext(props.next ?? undefined);
  }, [ready, props.next]);
  useEffect(() => {
    map.current?.select(selected);
    // Its floor right away, also when the map was close to another building with a plan.
    if (hasIndoor(selected)) setView((v) => ({ ...v, inView: selected }));
  }, [selected]);
  // A route is fitted by the effect below.
  props.sheetResized.current = () => {
    if (!route) map.current?.refit();
  };
  // Closing a building or a room zooms back out; the map itself starts with the whole campus.
  const wasWhole = useRef(whole);
  useEffect(() => {
    if (whole && !wasWhole.current) map.current?.showAll();
    wasWhole.current = whole;
  }, [whole]);

  useEffect(() => {
    if (!ready) return;
    const key = roomFeature && `${shown!.building}:${roomFeature.id}`;
    // With a route on the map, the route decides what is in view.
    const fit = !route && !!key && fitted.current !== key;
    if (fit) fitted.current = key;
    if (!roomFeature) fitted.current = undefined;
    map.current?.showIndoor(shown && floor !== undefined ? { plan: shown, floor, selected: selectedFeature, fit } : undefined);
  }, [ready, shown, floor, selectedFeature, roomFeature, route]);

  // The switcher scrolls when a building has more floors than fit: the pressed one in view, and a fade where more are.
  const floorsRef = useRef<HTMLDivElement>(null);
  const markFloorsOverflow = () => {
    const el = floorsRef.current;
    if (!el) return;
    const more = [el.scrollTop > 1 && 'up', el.scrollTop + el.clientHeight < el.scrollHeight - 1 && 'down'].filter(Boolean).join(' ');
    if (more) el.dataset.more = more;
    else delete el.dataset.more;
  };
  useLayoutEffect(() => {
    const el = floorsRef.current;
    if (!el) return;
    const reveal = () => {
      const on = el.querySelector<HTMLElement>('[aria-pressed="true"]');
      if (on) {
        // Not scrollIntoView: it would scroll the page as well.
        if (on.offsetTop < el.scrollTop) el.scrollTop = on.offsetTop - 3;
        else if (on.offsetTop + on.offsetHeight > el.scrollTop + el.clientHeight) el.scrollTop = on.offsetTop + on.offsetHeight - el.clientHeight + 3;
      }
      markFloorsOverflow();
    };
    reveal();
    // The switcher shortens when a phone's sheet opens under it.
    const ro = new ResizeObserver(reveal);
    ro.observe(el);
    return () => ro.disconnect();
  }, [shown, floor]);

  // The route: drawn for the floor on show, redrawn when that or the tapped step changes.
  const activeLeg = route && step !== undefined ? route.steps[step].leg : undefined;
  useEffect(() => {
    const m = chunkRef.current;
    const leaflet = map.current?.leaflet;
    if (!ready || !route || !m || !leaflet) return;
    const layer = m.drawRoute(leaflet, route.route, shown && floor !== undefined ? { building: shown.building, floor } : undefined, activeLeg, room?.code);
    return () => {
      layer.remove();
    };
  }, [ready, route, shown, floor, activeLeg, room?.code]);
  // A new route comes into view whole; a tapped step brings its leg into view.
  useEffect(() => {
    const leaflet = map.current?.leaflet;
    if (ready && route && leaflet) chunkRef.current?.fitRoute(leaflet, route.route, activeLeg, map.current?.padding(40));
  }, [ready, route, activeLeg]);

  return (
    <div class={`mp-map${props.summary ? ' mp-map--sum' : ''}`} ref={host}>
      {error && <p class="mp-map-error">{error}</p>}
      {shown && floor !== undefined && (
        <div class="mp-floors" role="group" aria-label={`Podlaží budovy ${labelOf(shown.building)}`}>
          {/* Whose floors these are: the plan can come up by itself when zooming in. */}
          <span class="mp-floors-b" title={`Budova ${labelOf(shown.building)}`} aria-hidden="true">
            {labelOf(shown.building)}
          </span>
          <div class="mp-floors-list" ref={floorsRef} onScroll={markFloorsOverflow}>
            {[...shown.floors].reverse().map((f) => (
              <button
                key={f.id}
                class="mp-floor"
                aria-pressed={f.id === floor}
                aria-label={f.label}
                title={f.label}
                onClick={() => setFloorPick({ building: shown.building, floor: f.id })}
              >
                {f.short}
              </button>
            ))}
          </div>
        </div>
      )}
      {planError && !shown && <p class="mp-floors-error">{planError}</p>}
      {props.summary && props.stepper ? (
        <div class="mp-sum mp-sum--steps">
          <button class="mp-step-btn" onClick={() => step !== undefined && step > 0 && props.stepper!.go(props.stepper!.at - 1)}
            // aria-disabled, not disabled: disabling the focused arrow at the first step would drop focus to the page.
            aria-disabled={step === undefined || step === 0}
            aria-label="Předchozí krok"
          >
            ‹
          </button>
          <button class="mp-sum-text mp-sum-step" onClick={props.onSummary} title="Zobrazit všechny kroky" aria-live="polite">
            {props.summary}
          </button>
          <button
            class="mp-step-btn"
            onClick={() => (step === undefined ? props.stepper!.go(0) : props.stepper!.at < props.stepper!.count - 1 && props.stepper!.go(props.stepper!.at + 1))}
            aria-disabled={step !== undefined && props.stepper.at >= props.stepper.count - 1}
            aria-label="Další krok"
          >
            ›
          </button>
        </div>
      ) : (
        props.summary && (
          <button class="mp-sum" onClick={props.onSummary} title="Zobrazit podrobnosti">
            <span class="mp-sum-text">{props.summary}</span>
            <span class="mp-sum-more" aria-hidden="true">
              ↑
            </span>
          </button>
        )
      )}
    </div>
  );
}

/**
 * Fits the result list into the free space under the search input and ends it on a whole row, so the
 * "Zobrazeno 8 z N" line under it stays in view: down to the column's end on a desktop, above the tab
 * bar and the keyboard on a phone.
 */
function useFitList(list: { current: HTMLElement | null }) {
  const [, setResized] = useState(0);
  useEffect(() => {
    const on = () => setResized((n) => n + 1);
    addEventListener('resize', on);
    visualViewport?.addEventListener('resize', on);
    return () => {
      removeEventListener('resize', on);
      visualViewport?.removeEventListener('resize', on);
    };
  }, []);
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    el.style.maxHeight = '';
    let bottom: number;
    if (matchMedia('(max-width: 760px)').matches) {
      const tabBar = (el.getRootNode() as ParentNode).querySelector('.nav')?.getBoundingClientRect().top ?? Infinity;
      bottom = Math.min(tabBar, visualViewport ? visualViewport.offsetTop + visualViewport.height : innerHeight) - 8;
    } else {
      bottom = el.closest('.mp-over')!.getBoundingClientRect().bottom;
    }
    const top = el.getBoundingClientRect().top;
    const below = (el.nextElementSibling?.getBoundingClientRect().height ?? 0) + 1; // the cap line, the border
    const room = bottom - below - top;
    if (el.scrollHeight <= room) return;
    const pad = parseFloat(getComputedStyle(el).paddingBottom);
    const ends = [...el.querySelectorAll('li')].map((li) => li.getBoundingClientRect().bottom - top + el.scrollTop);
    el.style.maxHeight = `${(ends.filter((end) => end + pad <= room).pop() ?? ends[0]) + pad}px`;
  });
}

function Search(props: {
  query: string;
  onQuery: (q: string) => void;
  catalog: Catalog;
  buildings: CampusBuilding[] | undefined;
  campusName: string | undefined;
  onRoom: (r: CatalogRoom) => void;
  onBuilding: (code: string) => void;
}) {
  const { query, onQuery, catalog } = props;
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  useFitList(list);
  const allRooms = useMemo(() => (catalog.rooms ? searchRooms(catalog.rooms, query, Infinity, catalogText) : []), [catalog.rooms, query]);
  const roomHits = allRooms.slice(0, RESULTS);
  const more = allRooms.length - roomHits.length;
  // Only buildings of this campus: the captions cover IS codes the campus list may have dropped.
  const buildingHits = useMemo(
    () => searchBuildings(BUILDINGS, query).flatMap((m) => props.buildings?.filter((b) => b.code === m.code) ?? []),
    [props.buildings, query],
  );
  // No building chip when the query names the building all rooms are in ("Q01"); building rows above keep
  // the chips, so their column still lines up.
  const roomChips = buildingHits.length > 0 || !queryNamesBuilding(query, roomHits, labelOf);
  // Closes a phone's keyboard, so the map and the summary are in view; a desktop keeps the focus.
  const closeKeyboard = () => matchMedia('(pointer: coarse)').matches && input.current?.blur();
  const openRoom = (r: CatalogRoom) => {
    closeKeyboard();
    props.onRoom(r);
  };
  const openBuilding = (code: string) => {
    closeKeyboard();
    props.onBuilding(code);
  };
  return (
    <div class="mp-search">
      <div class="mp-field">
        <SearchIcon />
        <input
          ref={input}
          type="search"
          class="mp-input"
          placeholder="Najít místnost nebo budovu, např. Q02"
          aria-label="Najít místnost nebo budovu"
          value={query}
          onInput={(e) => onQuery(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              if (buildingHits[0]) openBuilding(buildingHits[0].code);
              else if (roomHits[0]) openRoom(roomHits[0]);
            }
            if (e.key === 'Escape') onQuery('');
          }}
        />
        {query && (
          <button
            class="mp-clear"
            aria-label="Vymazat hledání"
            onClick={() => {
              onQuery('');
              input.current?.focus();
            }}
          >
            ×
          </button>
        )}
      </div>
      {query.trim() && (
        <div class="mp-results">
          <div class="mp-results-list" ref={list}>
            {buildingHits.length > 0 && (
              <ul class="mp-list">
                {buildingHits.map((b) => (
                  <BuildingRow key={b.id} building={b} onPick={openBuilding} />
                ))}
              </ul>
            )}
            {!catalog.rooms ? (
              <p class="mp-muted">{catalog.error ? 'Seznam místností se nepodařilo načíst.' : 'Načítám seznam místností…'}</p>
            ) : roomHits.length ? (
              <ul class="mp-list">
                {roomHits.map((r) => {
                  // The catalogue names the building itself, so the chip needs no campus list from IS.
                  const code = r.building;
                  return (
                    <li key={r.id}>
                      <button class="mp-row" onClick={() => openRoom(r)}>
                        {/* The building in the slot where building rows have their chip, so all rows line up. */}
                        {!roomChips ? null : code ? (
                          <span class="mp-chip mp-chip-room" title={`Budova ${labelOf(code)}`}>
                            {labelOf(code)}
                          </span>
                        ) : (
                          <span class="mp-chip-slot" aria-hidden="true" />
                        )}
                        <span class="mp-row-text">
                          <span class="mp-row-name">{r.code}</span>
                          <span class="mp-row-meta">{[r.kind, r.floor, r.capacity !== undefined && seats(r.capacity)].filter(Boolean).join(' · ')}</span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              // Without the campus's buildings, a building could still match.
              !buildingHits.length &&
              props.buildings && (
                <p class="mp-muted">
                  „{query.trim()}“ není mezi budovami areálu{props.campusName ? ` ${props.campusName}` : ''} ani v seznamu místností z IS
                  {catalog.date ? ` ke dni ${czDate(catalog.date)}` : ''}. Místnost přidaná od té doby je v{' '}
                  <a href={CATALOG_HREF} target="_blank" rel="noopener">
                    katalogu místností v IS
                  </a>
                  .
                </p>
              )
            )}
          </div>
          {more > 0 && (
            <p class="mp-more">
              Zobrazeno {buildingHits.length + roomHits.length} z {buildingHits.length + allRooms.length} výsledků
            </p>
          )}
          {catalog.date && <p class="mp-more">Seznam místností z IS ke dni {czDate(catalog.date)}</p>}
        </div>
      )}
    </div>
  );
}

/** A building with what is in it and its room count; "poloha neznámá" for one nobody could place. */
function BuildingRow({ building: b, onPick }: { building: CampusBuilding; onPick: (code: string) => void }) {
  return (
    <li>
      <button class="mp-row" onClick={() => onPick(b.code)}>
        <span class="mp-chip">{labelOf(b.code)}</span>
        <span class="mp-row-text">
          <span class="mp-row-name">{metaOf(b.code)?.caption ?? `Budova ${labelOf(b.code)}`}</span>
          <span class="mp-row-meta">
            {b.roomCount !== undefined && roomsWord(b.roomCount)}
            {!footprintOf(b.code) && <span class="mp-unknown">{b.roomCount !== undefined && ' · '}poloha neznámá</span>}
          </span>
        </span>
      </button>
    </li>
  );
}

function BuildingCard(props: {
  building: CampusBuilding | undefined;
  code: string;
  campusLoaded: boolean;
  rooms: CatalogRoom[] | undefined;
  roomsDate: string | undefined;
  roomsError: Error | undefined;
  onRoom: (r: CatalogRoom) => void;
  onBack: () => void;
}) {
  const { building, code } = props;
  return (
    <div class="mp-card">
      <button class="mp-back" onClick={props.onBack}>
        ← Celá mapa
      </button>
      <h2 class="mp-title">{titleOf(code)}</h2>
      {props.campusLoaded && !building && <p class="mp-muted">V areálu není budova {code}.</p>}
      {building && !footprintOf(code) && <p class="mp-unknown">Poloha budovy na mapě neznámá.</p>}
      {building ? (
        <BuildingDetails
          building={building}
          // By building code, the same key the selection and the map use.
          rooms={props.rooms?.filter((r) => r.building === building.code)}
          roomsDate={props.roomsDate}
          roomsError={props.roomsError}
          onRoom={props.onRoom}
        />
      ) : (
        !props.campusLoaded && <Skeleton />
      )}
    </div>
  );
}

function BuildingDetails({
  building,
  rooms,
  roomsDate,
  roomsError,
  onRoom,
}: {
  building: CampusBuilding;
  rooms: CatalogRoom[] | undefined;
  roomsDate: string | undefined;
  roomsError: Error | undefined;
  onRoom: (r: CatalogRoom) => void;
}) {
  const info = useBuildingInfo(building.id);
  const floors = useMemo(() => {
    const groups = new Map<string, CatalogRoom[]>();
    for (const r of rooms ?? []) groups.set(r.floor ?? '', [...(groups.get(r.floor ?? '') ?? []), r]);
    return [...groups];
  }, [rooms]);
  const i = info.data;
  return (
    <>
      {i ? (
        <div class="mp-info">
          <dl class="mp-facts">
            {i.address && (
              <>
                <dt>Adresa</dt>
                <dd>{i.address}</dd>
              </>
            )}
            {i.description && (
              <>
                <dt>V budově</dt>
                <dd class="mp-prose">{i.description}</dd>
              </>
            )}
          </dl>
        </div>
      ) : info.error ? (
        <p class="mp-muted">Podrobnosti budovy se nepodařilo načíst.</p>
      ) : (
        <Skeleton />
      )}
      <h3 class="mp-h">Místnosti</h3>
      {!rooms ? (
        roomsError ? <p class="mp-muted">Seznam místností se nepodařilo načíst.</p> : <Skeleton />
      ) : (
        // Not compared with the campus list's room count: IS counts more rooms there than its own room lists show
        // (A 44 vs 43, B 41 vs 38, C 18 vs 17, Q 80 vs 79 on the day the catalogue was read), so they always differ.
        !rooms.length && <p class="mp-muted">Seznam místností z IS{roomsDate ? ` ke dni ${czDate(roomsDate)}` : ''} u budovy nemá žádné místnosti.</p>
      )}
      {floors.map(([floor, list]) => (
        <section key={floor} class="mp-floor">
          {floor && <h4>{floor}</h4>}
          <div class="mp-rooms">
            {list.map((r) => (
              <button key={r.id} class="mp-room" onClick={() => onRoom(r)} title={r.capacity !== undefined ? seats(r.capacity) : undefined}>
                {r.code}
              </button>
            ))}
          </div>
        </section>
      ))}
      <Links code={building.code} isHref={buildingHref(building.id)} isLabel="Budova v IS" />
    </>
  );
}

function RoomCard(props: {
  roomId: string;
  /** IS building id → code on the map's campus; undefined until the campus's buildings are known. */
  codeOf: ((buildingId: string | undefined) => string | undefined) | undefined;
  onLoaded: (room: RoomInfo) => void;
  onBack: () => void;
  backLabel: string;
  /** Opens the navigation to this room. */
  onNavigate: () => void;
}) {
  const { roomId } = props;
  const room = useRoomInfo(roomId);
  const r = room.data;
  useEffect(() => {
    if (r) props.onLoaded(r);
  }, [r]);
  // undefined for a building of another campus (and until the campus's buildings are known).
  const code = r && props.codeOf?.(r.building?.id);
  // A building of another campus, or one nobody could place, has no footprint.
  const unknown = r && props.codeOf && !footprintOf(code);
  const plan = usePlan(code);
  const floor = r && roomFloor(plan, r.code, r.floor);
  const equipment = r ? equipmentItems(r.equipment) : [];
  return (
    <div class="mp-card">
      <button class="mp-back" onClick={props.onBack}>
        ← {props.backLabel}
      </button>
      {r && <h2 class="mp-title mp-room-title">{r.code}</h2>}
      {!r && room.error ? (
        <p class="mp-muted">Podrobnosti místnosti se nepodařilo načíst.</p>
      ) : !r ? (
        <Skeleton />
      ) : (
        <>
          <dl class="mp-facts">
            <dt>Budova</dt>
            <dd>
              {code ? titleOf(code) : (r.building?.name ?? '—')}
              {r.campus && r.campus.id !== CAMPUS_ID && <span class="mp-note">{r.campus.name}</span>}
              {code && r.building && <Address buildingId={r.building.id} />}
            </dd>
            <dt>Podlaží</dt>
            <dd>
              {floor?.floor ?? <span class="mp-note">IS neuvádí</span>}
              {floor?.is && <span class="mp-note mp-note--below">IS uvádí: {floor.is}</span>}
            </dd>
            {r.kind && (
              <>
                <dt>Druh</dt>
                <dd>{r.kind}</dd>
              </>
            )}
            {r.capacity !== undefined && (
              <>
                <dt>Kapacita</dt>
                <dd>{seats(r.capacity)}</dd>
              </>
            )}
            {r.description && r.description !== r.code && (
              <>
                <dt>Popis</dt>
                <dd class="mp-prose">{r.description}</dd>
              </>
            )}
          </dl>
          {equipment.length > 0 && (
            <>
              <h3 class="mp-h">Vybavení</h3>
              <ul class="mp-equip">
                {equipment.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
            </>
          )}
          {unknown && <p class="mp-unknown">Poloha budovy na mapě neznámá.</p>}
          {code && !unknown && (
            <button class="btn btn-primary mp-nav" onClick={props.onNavigate}>
              <NavIcon /> Dovést sem
            </button>
          )}
        </>
      )}
      <Links code={code} isHref={roomHref(roomId)} isLabel="Místnost v IS" />
    </div>
  );
}

/** The indoor plan of a building that has one, once loaded (the map loads it too, once per page); else undefined. */
function usePlan(code: string | undefined): IndoorPlan | undefined {
  const [plan, setPlan] = useState<IndoorPlan>();
  useEffect(() => {
    if (!hasIndoor(code)) return;
    let alive = true;
    // Without the plan the card shows IS's floor; the map says the plan failed to load.
    loadPlan(code!).then(
      (p) => alive && setPlan(p),
      (e: unknown) => console.error(`IS+: patro místnosti z plánu budovy ${code} nelze určit`, e),
    );
    return () => {
      alive = false;
    };
  }, [code]);
  return plan?.building === code ? plan : undefined;
}

/** The building's address from its IS detail, under its name; nothing while it loads or if it fails. */
function Address({ buildingId }: { buildingId: string }) {
  const address = useBuildingInfo(buildingId).data?.address;
  return address ? <span class="mp-addr">{address}</span> : null;
}

function Links({ code, isHref, isLabel }: { code: string | undefined; isHref: string; isLabel: string }) {
  const directions = code && directionsHref(code);
  return (
    <p class="mp-links">
      {directions && (
        <a class="mp-is" href={directions} target="_blank" rel="noopener">
          Google Mapy ↗
        </a>
      )}
      <a class="mp-is" href={isHref} target="_blank" rel="noopener">
        {isLabel} ↗
      </a>
    </p>
  );
}

function Skeleton() {
  return (
    <div class="mp-skel" aria-busy="true">
      <div class="mp-sk" />
      <div class="mp-sk" />
      <div class="mp-sk" />
    </div>
  );
}
