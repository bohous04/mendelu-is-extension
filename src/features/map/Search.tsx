// The search over the map: buildings of the campus and rooms of the catalogue.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { SearchIcon } from '../../app/Search';
import { BUILDINGS, footprintOf, labelOf, metaOf } from './buildings';
import { CATALOG_HREF } from './data';
import type { CatalogRoom } from './catalog';
import type { Catalog } from './map-chunk';
import type { CampusBuilding } from './parse';
import { catalogText, queryNamesBuilding, searchBuildings, searchRooms } from './rooms';
import { czDate, roomsWord, seats } from './text';

const RESULTS = 8;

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

export function Search(props: {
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
