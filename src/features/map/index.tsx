// Campus map (#mapa, #mapa:<roomId>): OSM map with the Černá Pole buildings, a room search over the IS
// room catalogue and cards for a building and a room. IS has no room positions inside a building, so a
// room is shown by highlighting its building.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { ViewProps } from '../registry';
import { SourcesFreshness } from '../../app/Freshness';
import { PageHeader } from '../../app/PageHeader';
import { FOOTPRINTS, footprintOf } from './buildings';
import type { Cached } from '../../lib/cache';
import { CAMPUS_ID, buildingHref, roomHref, useBuildingInfo, useCampus, useRoomIndex, useRoomInfo, type IndexedRoom } from './data';
import type { CampusMap } from './leaflet-map';
import type { CampusBuilding } from './parse';
import { equipmentItems, searchRooms } from './rooms';
import css from './map.css';

type Chunk = typeof import('./leaflet-map');
let chunk: Promise<Chunk> | undefined;
// map.js is a web-accessible file of the extension (see build.mjs and manifest.json).
const loadChunk = () => (chunk ??= import(chrome.runtime.getURL('map.js')) as Promise<Chunk>);

const RESULTS = 8;

/** "1 místo", "3 místa", "170 míst" */
const seats = (n: number) => `${n} ${n === 1 ? 'místo' : n >= 2 && n <= 4 ? 'místa' : 'míst'}`;
const roomsWord = (n: number) => `${n} ${n === 1 ? 'místnost' : n >= 2 && n <= 4 ? 'místnosti' : 'místností'}`;

export function MapView({ param, navigate }: ViewProps) {
  const campus = useCampus();
  const index = useRoomIndex();
  const buildings = campus.data?.buildings;
  const roomId = param && /^\d+$/.test(param) ? param : undefined;
  // A building picked on the map or in the list; a room in the hash wins over it.
  const [picked, setPicked] = useState<string>();
  // The building of the room in the hash, from its IS detail (also for rooms the index does not have yet).
  const [roomBuilding, setRoomBuilding] = useState<{ roomId: string; buildingId: string | undefined }>();
  const [query, setQuery] = useState('');
  const fromMap = useRef(false);
  const body = useFitToWindow();

  const codeOf = (id: string | undefined) => buildings?.find((b) => b.id === id)?.code;
  const selectedCode = roomId ? (roomBuilding?.roomId === roomId ? codeOf(roomBuilding.buildingId) : undefined) : picked;

  const openRoom = (r: IndexedRoom) => {
    // The index already knows the building, so the map need not wait for the room's detail page.
    setRoomBuilding({ roomId: r.id, buildingId: r.buildingId });
    setQuery('');
    navigate('mapa', r.id);
  };
  const openBuilding = (code: string) => {
    setPicked(code);
    navigate('mapa');
  };

  return (
    <section class="mp">
      <style>{css}</style>
      <PageHeader
        title="Mapa"
        sub={
          campus.data
            ? `${campus.data.name} · ${buildings!.length} budov${index.data ? ` · ${roomsWord(index.data.length)}` : ''}`
            : 'Areál Brno - Černá Pole'
        }
        freshness={<SourcesFreshness sources={[campus, index]} />}
      />
      <div class="mp-body" ref={body}>
        <aside class="mp-panel">
          <Search query={query} onQuery={setQuery} rooms={index} codeOf={codeOf} campusName={campus.data?.name} onOpen={openRoom} />
          {query.trim() ? null : roomId ? (
            <RoomCard
              key={roomId}
              roomId={roomId}
              codeOf={buildings && codeOf}
              onBuilding={(buildingId) => setRoomBuilding({ roomId, buildingId })}
              onBack={() => {
                setPicked(selectedCode);
                navigate('mapa');
              }}
              backLabel={selectedCode ? `Budova ${selectedCode}` : 'Všechny budovy'}
            />
          ) : picked ? (
            <BuildingCard
              key={picked}
              building={buildings?.find((b) => b.code === picked)}
              code={picked}
              rooms={index.data}
              roomsError={index.error}
              onRoom={openRoom}
              onBack={() => setPicked(undefined)}
            />
          ) : (
            <BuildingList buildings={buildings} error={campus.error} onPick={openBuilding} />
          )}
        </aside>
        <MapBox
          selected={selectedCode}
          fromMap={fromMap}
          onPick={(code) => {
            fromMap.current = code !== selectedCode;
            openBuilding(code);
          }}
        />
      </div>
    </section>
  );
}

/**
 * Sets --mp-top on the map area to its distance from the page top, so the map ends at the window's
 * bottom (scrolling the page over a map would zoom the map instead). Notices above the view can
 * appear after the first render, which changes the main column's size.
 */
function useFitToWindow() {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => el.style.setProperty('--mp-top', `${Math.round(el.getBoundingClientRect().top + scrollY)}px`);
    fit();
    const ro = new ResizeObserver(fit);
    if (el.closest('main')) ro.observe(el.closest('main')!);
    addEventListener('resize', fit);
    return () => {
      ro.disconnect();
      removeEventListener('resize', fit);
    };
  }, []);
  return ref;
}

function MapBox({ selected, fromMap, onPick }: { selected: string | undefined; fromMap: { current: boolean }; onPick: (code: string) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<CampusMap | undefined>(undefined);
  const [error, setError] = useState<string>();
  const pick = useRef(onPick);
  pick.current = onPick;
  const current = useRef(selected);
  current.current = selected;

  useEffect(() => {
    let alive = true;
    loadChunk().then(
      (m) => {
        if (!alive || !host.current) return;
        // Leaflet owns everything inside the host; Preact renders no children there.
        const style = document.createElement('style');
        style.textContent = m.leafletCss;
        const el = document.createElement('div');
        el.className = 'mp-leaflet';
        host.current.append(style, el);
        map.current = m.createCampusMap(el, FOOTPRINTS, (code) => pick.current(code));
        map.current.select(current.current, true);
      },
      (e: unknown) => {
        console.error('IS Mendelu+: mapu se nepodařilo načíst', e);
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
    // A building clicked on the map is already in view; anything picked in the panel is flown to.
    map.current?.select(selected, !fromMap.current);
    fromMap.current = false;
  }, [selected]);

  return (
    <div class="mp-map" ref={host}>
      {error && <p class="mp-map-error">{error}</p>}
    </div>
  );
}

function Search(props: {
  query: string;
  onQuery: (q: string) => void;
  rooms: Cached<IndexedRoom[]>;
  codeOf: (buildingId: string) => string | undefined;
  campusName: string | undefined;
  onOpen: (r: IndexedRoom) => void;
}) {
  const { query, onQuery, rooms, codeOf, onOpen } = props;
  const results = useMemo(() => (rooms.data ? searchRooms(rooms.data, query, RESULTS) : []), [rooms.data, query]);
  return (
    <div class="mp-search">
      <input
        type="search"
        class="mp-input"
        placeholder="Najít místnost, např. Q02"
        aria-label="Najít místnost"
        value={query}
        onInput={(e) => onQuery(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && results[0]) onOpen(results[0]);
          if (e.key === 'Escape') onQuery('');
        }}
      />
      {query.trim() && (
        <div class="mp-results">
          {!rooms.data ? (
            <p class="mp-muted">{rooms.error ? 'Seznam místností se nepodařilo načíst.' : 'Načítám seznam místností z IS…'}</p>
          ) : results.length ? (
            <ul class="mp-list">
              {results.map((r) => (
                <li key={r.id}>
                  <button class="mp-row" onClick={() => onOpen(r)}>
                    <span class="mp-row-code">{r.code}</span>
                    <span class="mp-row-meta">
                      {[codeOf(r.buildingId) && `Budova ${codeOf(r.buildingId)}`, r.floor, r.capacity !== undefined && seats(r.capacity)].filter(Boolean).join(' · ')}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p class="mp-muted">
              {props.campusName ? `V areálu ${props.campusName}` : 'V areálu'} není místnost „{query.trim()}“.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function BuildingList({ buildings, error, onPick }: { buildings: CampusBuilding[] | undefined; error: Error | undefined; onPick: (code: string) => void }) {
  if (!buildings) return error ? <p class="mp-muted">Seznam budov se nepodařilo načíst.</p> : <Skeleton />;
  return (
    <div class="mp-card">
      <h2 class="mp-h">Budovy</h2>
      <ul class="mp-list">
        {buildings.map((b) => (
          <li key={b.id}>
            <button class="mp-row" onClick={() => onPick(b.code)}>
              <span class="mp-chip">{b.code}</span>
              <span class="mp-row-meta">
                {b.roomCount !== undefined && roomsWord(b.roomCount)}
                {!footprintOf(b.code) && <span class="mp-unknown"> · poloha neznámá</span>}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function BuildingCard(props: {
  building: CampusBuilding | undefined;
  code: string;
  rooms: IndexedRoom[] | undefined;
  roomsError: Error | undefined;
  onRoom: (r: IndexedRoom) => void;
  onBack: () => void;
}) {
  const { building, code } = props;
  return (
    <div class="mp-card">
      <button class="mp-back" onClick={props.onBack}>
        ← Všechny budovy
      </button>
      <h2 class="mp-title">
        <span class="mp-chip mp-chip-lg">{code}</span> {building ? building.name : null}
      </h2>
      {!footprintOf(code) && <p class="mp-unknown">Poloha budovy na mapě neznámá.</p>}
      {building ? (
        <BuildingDetails
          building={building}
          rooms={props.rooms?.filter((r) => r.buildingId === building.id)}
          roomsError={props.roomsError}
          onRoom={props.onRoom}
        />
      ) : (
        <Skeleton />
      )}
    </div>
  );
}

function BuildingDetails({ building, rooms, roomsError, onRoom }: { building: CampusBuilding; rooms: IndexedRoom[] | undefined; roomsError: Error | undefined; onRoom: (r: IndexedRoom) => void }) {
  const info = useBuildingInfo(building.id);
  const floors = useMemo(() => {
    const groups = new Map<string, IndexedRoom[]>();
    for (const r of rooms ?? []) groups.set(r.floor ?? '', [...(groups.get(r.floor ?? '') ?? []), r]);
    return [...groups];
  }, [rooms]);
  const i = info.data;
  return (
    <>
      {i ? (
        <div class="mp-info">
          {i.photo && <img class="mp-photo" src={`https://is.mendelu.cz${i.photo}`} alt={`Budova ${i.code}`} loading="lazy" />}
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
                <dd>{i.description}</dd>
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
        !rooms.length && <p class="mp-muted">IS u budovy neuvádí žádné místnosti.</p>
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
      <a class="mp-is" href={buildingHref(building.id)} target="_blank" rel="noopener">
        Budova v IS ↗
      </a>
    </>
  );
}

function RoomCard(props: {
  roomId: string;
  /** IS building id → code on the map's campus; undefined until the campus's buildings are known. */
  codeOf: ((buildingId: string | undefined) => string | undefined) | undefined;
  onBuilding: (buildingId: string | undefined) => void;
  onBack: () => void;
  backLabel: string;
}) {
  const { roomId } = props;
  const room = useRoomInfo(roomId);
  const r = room.data;
  useEffect(() => {
    if (r) props.onBuilding(r.building?.id);
  }, [r]);
  // A building of another campus, or one nobody could place, has no footprint.
  const unknown = r && props.codeOf && !footprintOf(props.codeOf(r.building?.id));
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
              {r.building?.name ?? '—'}
              {r.campus && r.campus.id !== CAMPUS_ID && <span class="mp-note">{r.campus.name}</span>}
            </dd>
            <dt>Podlaží</dt>
            <dd>{r.floor ?? <span class="mp-note">IS neuvádí</span>}</dd>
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
                <dd>{r.description}</dd>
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
        </>
      )}
      <a class="mp-is" href={roomHref(roomId)} target="_blank" rel="noopener">
        Místnost v IS ↗
      </a>
    </div>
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
