import { useEffect, useState } from 'preact/hooks';
import { hasIndoor, loadPlan } from './indoor/plan';
import type { IndoorPlan } from './indoor/types';

/** The indoor plan of a building that has one, once loaded (the map loads it too, once per page); else undefined. */
export function usePlan(code: string | undefined): IndoorPlan | undefined {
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
