// Campus map (#mapa, #mapa:<roomId>, #mapa:b-<building code>, #mapa:trasa-… for the navigation, see nav/param.ts): OSM map with the Černá Pole buildings, a room search over the IS
// room catalogue (bundled, see catalog.ts) and cards for a building and a room. IS has no room positions inside a
// building; for the buildings My MENDELU maps (indoor/), the map draws the room's floor and highlights the room.
import { useEffect, useRef, useState } from 'preact/hooks';
import type { ViewProps } from '../registry';
import { SourcesFreshness } from '../../app/Freshness';
import { PageHeader } from '../../app/PageHeader';
import { SHEET_MEDIA } from '../../app/sheet-drag';
import { FOOTPRINTS, labelOf, titleOf } from './buildings';
import { BuildingCard } from './BuildingCard';
import { useCampus } from './data';
import type { CatalogRoom } from './catalog';
import { loadChunk, useCatalog } from './map-chunk';
import { MapBox } from './MapBox';
import type { RoomInfo } from './parse';
import { nextClass, previousClass } from './nextClass';
import { NextClassLink, useTodayEvents } from './NextClassLink';
import { NavPanel } from './nav/NavPanel';
import { navParam, parseNavParam, type NavStart } from './nav/param';
import { useRoute } from './nav/useRoute';
import navCss from './nav/nav.css';
import { RoomCard } from './RoomCard';
import { Search } from './Search';
import { Sheet, useFitToWindow, useSearchEdge } from './Sheet';
import { navSummary, summaryOf } from './summary';
import { roomsWord } from './text';
import { usePlan } from './usePlan';
import { useWallClock } from '../../lib/time';
import css from './map.css';

export { NextClassLink };

const BUILDING = 'b-';

/** The hash param: "431" is a room, "b-Q" a building (by its IS code). */
function parseParam(param: string | undefined): { roomId?: string; building?: string } {
  if (param && /^\d+$/.test(param)) return { roomId: param };
  if (param?.startsWith(BUILDING) && param.length > BUILDING.length) return { building: param.slice(BUILDING.length) };
  return {};
}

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
