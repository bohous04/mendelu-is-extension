// The route for the navigation in the hash: the endpoints from the room catalogue, the plans of their buildings,
// then the router in the map chunk. Recomputed when the endpoints or "bez schodů" change.
import { useEffect, useState } from 'preact/hooks';
import type { CatalogRoom } from '../catalog';
import { footprintOf, labelOf } from '../buildings';
import { hasIndoor, loadPlan } from '../indoor/plan';
import type { Endpoint, Named } from './chunk';
import type { NavParam } from './param';
import type { PlanState } from './NavPanel';

type Chunk = Pick<typeof import('./chunk'), 'planRoute' | 'RouteError'>;

export function useRoute(nav: NavParam | undefined, rooms: CatalogRoom[] | undefined, noStairs: boolean, chunk: () => Promise<Chunk>): PlanState {
  const [state, setState] = useState<PlanState>();
  const target = nav && rooms?.find((r) => r.id === nav.to);
  const start = nav?.from && 'room' in nav.from ? rooms?.find((r) => r.id === (nav.from as { room: string }).room) : undefined;
  const fromKey = nav?.from ? ('room' in nav.from ? `r${nav.from.room}` : `b${nav.from.building}`) : '';
  useEffect(() => {
    if (!nav?.from || !target) {
      setState(undefined);
      return;
    }
    let from: Endpoint;
    let fromName: Named;
    if ('room' in nav.from) {
      if (!start) {
        setState({ error: 'Výchozí místnost seznam místností nezná.' });
        return;
      }
      from = { kind: 'room', building: start.building, code: start.code };
      fromName = { building: start.building, code: start.code, floor: start.floor };
    } else {
      from = { kind: 'entrance', building: nav.from.building };
      fromName = { building: nav.from.building };
    }
    const to: Endpoint = { kind: 'room', building: target.building, code: target.code };
    const toName: Named = { building: target.building, code: target.code, floor: target.floor };
    let alive = true;
    setState({ loading: true });
    const codes = [...new Set([from.building, to.building])].filter(hasIndoor);
    Promise.all([chunk(), ...codes.map(loadPlan)])
      .then(([m, ...plans]) => {
        if (!alive) return;
        try {
          const planned = m.planRoute(from, to, { plans, footprint: (c) => footprintOf(c)?.ring, names: [fromName, toName], labelOf, noStairs });
          setState({ planned });
        } catch (e) {
          if (e instanceof m.RouteError) setState({ error: e.message });
          else throw e;
        }
      })
      .catch((e: unknown) => {
        console.error('IS Mendelu+: cestu se nepodařilo spočítat', e);
        if (alive) setState({ error: 'Cestu se nepodařilo spočítat.' });
      });
    return () => {
      alive = false;
    };
  }, [target?.id, fromKey, start?.id, noStairs]);
  return state;
}
