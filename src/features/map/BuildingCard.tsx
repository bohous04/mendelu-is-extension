// The card of a building: its IS detail and its rooms by floor.
import { useMemo } from 'preact/hooks';
import { footprintOf, titleOf } from './buildings';
import { Links, Skeleton } from './card-parts';
import { buildingHref, useBuildingInfo } from './data';
import type { CatalogRoom } from './catalog';
import type { CampusBuilding } from './parse';
import { czDate, seats } from './text';

export function BuildingCard(props: {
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
