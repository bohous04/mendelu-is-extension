// The Leaflet map itself with what sits on it: the indoor plan and its floor switcher, the route, the summary line.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { SHEET_MEDIA } from '../../app/sheet-drag';
import { FOOTPRINTS, labelOf } from './buildings';
import { buildingInView, groundFloor, indoorChoice, type BuildingFloor } from './auto-floor';
import { hasIndoor, loadPlan } from './indoor/plan';
import type { IndoorFeature, IndoorPlan } from './indoor/types';
import type { CatalogRoom } from './catalog';
import type { CampusMap, Obscured } from './leaflet-map';
import { loadChunk, type Chunk } from './map-chunk';
import type { Planned } from './nav/chunk';

/** The indoor leg at `from`, else the next one after it, else the last one before it. */
function indoorLegFrom(route: Planned, from: number) {
  const legs = route.route.legs;
  return legs.slice(from).find((l) => l.kind === 'indoor') ?? legs.slice(0, from).reverse().find((l) => l.kind === 'indoor');
}

/** The buildings whose floor the map can draw. */
const INDOOR_FOOTPRINTS = FOOTPRINTS.filter((f) => hasIndoor(f.code));

export function MapBox(props: {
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
