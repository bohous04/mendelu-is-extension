// The navigation's panel on the map (#mapa:trasa-…): "Kde jsi?" until a start is picked, then the route's length,
// time and steps. Tapping a step shows its floor on the map.
import { useEffect, useRef, useState } from 'preact/hooks';
import type { CatalogRoom } from '../catalog';
import { labelOf } from '../buildings';
import { searchRooms } from '../rooms';
import type { NavStart } from './param';
import type { Planned } from './chunk';
import { metresText, minutesText } from './steps';
import type { StepIcon } from './steps';

const RECENT_KEY = 'isplus:nav-recent';
const RECENT_MAX = 5;

/** Starts picked in this tab's session, newest first (per-session convenience, see AGENTS.md). */
function readRecent(): string[] {
  try {
    const v = JSON.parse(sessionStorage.getItem(RECENT_KEY) ?? '[]') as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}
export function rememberStart(roomId: string) {
  try {
    sessionStorage.setItem(RECENT_KEY, JSON.stringify([roomId, ...readRecent().filter((r) => r !== roomId)].slice(0, RECENT_MAX)));
  } catch {
    // Storage blocked: the list of recent starts is a convenience only.
  }
}

export type PlanState = { loading: true } | { planned: Planned } | { error: string } | undefined;

const ICON: Record<StepIcon, string> = { start: '●', walk: '↑', left: '↰', right: '↱', up: '⇡', down: '⇣', elevator: '⇅', out: '⇱', in: '⇲', arrive: '◎' };

export function NavPanel(props: {
  target: CatalogRoom | undefined;
  targetLoading: boolean;
  from: NavStart | undefined;
  rooms: CatalogRoom[] | undefined;
  /** Buildings a start can be the entrance of: IS code. */
  buildings: string[];
  suggestion: CatalogRoom | undefined;
  plan: PlanState;
  noStairs: boolean;
  onNoStairs: (v: boolean) => void;
  active: number | undefined;
  onStep: (i: number) => void;
  onFrom: (from: NavStart | undefined) => void;
  onClose: () => void;
}) {
  const { target, from, rooms } = props;
  const startName = (s: NavStart) => ('room' in s ? (rooms?.find((r) => r.id === s.room)?.code ?? 'místnost') : `vchod budovy ${labelOf(s.building)}`);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), [target?.id, !!from]);

  return (
    <div class="nv">
      <div class="nv-head">
        <h2 class="nv-title" tabIndex={-1} ref={heading}>
          {target ? `Cesta do ${target.code}` : props.targetLoading ? 'Cesta…' : 'Cesta'}
        </h2>
        <button class="btn btn-icon btn-ghost nv-close" onClick={props.onClose} aria-label="Zavřít navigaci" title="Zavřít navigaci">
          ×
        </button>
      </div>
      {!target && !props.targetLoading && <p class="nv-muted">Tuhle místnost seznam místností nezná.</p>}
      {target && !from && <StartPicker {...props} />}
      {target && from && (
        <>
          <p class="nv-from">
            Z <b>{startName(from)}</b>{' '}
            <button class="nv-link" onClick={() => props.onFrom(undefined)}>
              změnit
            </button>
          </p>
          <label class="nv-check">
            <input type="checkbox" checked={props.noStairs} onChange={(e) => props.onNoStairs((e.target as HTMLInputElement).checked)} /> Bez schodů
          </label>
          <Steps {...props} />
        </>
      )}
    </div>
  );
}

function Steps(props: { plan: PlanState; active: number | undefined; onStep: (i: number) => void }) {
  const { plan } = props;
  if (!plan || 'loading' in plan) return <p class="nv-muted" aria-busy="true">Hledám cestu…</p>;
  if ('error' in plan) return <p class="nv-error">{plan.error}</p>;
  const { route, steps } = plan.planned;
  return (
    <>
      <p class="nv-sum">
        <b>{metresText(route.metres)}</b> · {minutesText(route.seconds)} chůze
      </p>
      <ol class="nv-steps">
        {steps.map((s, i) => (
          <li key={i}>
            <button class={`nv-step${props.active === i ? ' nv-step--on' : ''}`} aria-current={props.active === i ? 'step' : undefined} onClick={() => props.onStep(i)}>
              <span class={`nv-ic nv-ic--${s.icon}`} aria-hidden="true">
                {ICON[s.icon]}
              </span>
              <span>{s.text}</span>
            </button>
          </li>
        ))}
      </ol>
      {route.guessedDoor && <p class="nv-note">Plán téhle budovy nemá dveře do místností; kudy se do místnosti vchází, mapa odhaduje.</p>}
    </>
  );
}

function StartPicker(props: { rooms: CatalogRoom[] | undefined; buildings: string[]; suggestion: CatalogRoom | undefined; target: CatalogRoom | undefined; onFrom: (from: NavStart) => void }) {
  const [query, setQuery] = useState('');
  const { rooms, target } = props;
  const pick = (r: CatalogRoom) => {
    rememberStart(r.id);
    props.onFrom({ room: r.id });
  };
  const recent = readRecent()
    .map((id) => rooms?.find((r) => r.id === id))
    .filter((r): r is CatalogRoom => !!r && r.id !== target?.id && r.id !== props.suggestion?.id);
  const results = rooms && query.trim() ? searchRooms(rooms, query, 6).filter((r) => r.id !== target?.id) : [];
  return (
    <div class="nv-pick">
      <label class="nv-label" for="nv-q">
        Kde jsi?
      </label>
      <input id="nv-q" class="nv-input" type="search" placeholder="Místnost, např. Q13" autoComplete="off" value={query} onInput={(e) => setQuery((e.target as HTMLInputElement).value)} />
      <ul class="nv-options">
        {query.trim()
          ? results.map((r) => <Option key={r.id} room={r} onPick={pick} />)
          : [
              props.suggestion && props.suggestion.id !== target?.id && <Option key="s" room={props.suggestion} note="tvoje poslední hodina" onPick={pick} />,
              ...recent.map((r) => <Option key={r.id} room={r} note="nedávno" onPick={pick} />),
            ]}
        {query.trim() && rooms && !results.length && <li class="nv-muted">Nic takového seznam místností nezná.</li>}
      </ul>
      <p class="nv-label">Nebo jsi u vchodu budovy</p>
      <div class="nv-buildings">
        {props.buildings.map((b) => (
          <button key={b} class="nv-chip" onClick={() => props.onFrom({ building: b })}>
            {labelOf(b)}
          </button>
        ))}
      </div>
    </div>
  );
}

function Option({ room, note, onPick }: { room: CatalogRoom; note?: string; onPick: (r: CatalogRoom) => void }) {
  return (
    <li>
      <button class="nv-option" onClick={() => onPick(room)}>
        <b>{room.code}</b>
        <span class="nv-muted">
          {labelOf(room.building)}
          {room.floor && room.floor !== 'neurčené podlaží' ? ` · ${room.floor}` : ''}
          {note ? ` · ${note}` : ''}
        </span>
      </button>
    </li>
  );
}
