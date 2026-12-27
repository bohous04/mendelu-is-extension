// The card of a room: its IS detail, its floor from the indoor plan and the way to the navigation.
import { useEffect } from 'preact/hooks';
import { NavIcon } from '../../app/icons';
import { footprintOf, titleOf } from './buildings';
import { Links, Skeleton } from './card-parts';
import { CAMPUS_ID, roomHref, useBuildingInfo, useRoomInfo } from './data';
import { roomFloor } from './indoor/plan';
import type { RoomInfo } from './parse';
import { equipmentItems } from './rooms';
import { seats } from './text';
import { usePlan } from './usePlan';

export function RoomCard(props: {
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

/** The building's address from its IS detail, under its name; nothing while it loads or if it fails. */
function Address({ buildingId }: { buildingId: string }) {
  const address = useBuildingInfo(buildingId).data?.address;
  return address ? <span class="mp-addr">{address}</span> : null;
}
