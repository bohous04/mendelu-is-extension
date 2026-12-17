// Decoding and loading of the indoor plans (format in types.ts).
import type { IndoorFeature, IndoorFloor, IndoorPlan, LonLat, RawPlan } from './types';
import index from './data/index.json';

/** IS building codes that have an indoor plan. */
export const INDOOR_BUILDINGS: readonly string[] = index.buildings;
export const hasIndoor = (code: string | undefined) => !!code && INDOOR_BUILDINGS.includes(code);

/**
 * IS's floor names counted from the building's ground level: "přízemí" at the ground, then "2. podlaží",
 * "3. podlaží" up, and "1. suterén", "2. suterén" down. Counted over the levels the building has: B and E have no
 * level 0, so their level -1 is the first basement. test/map/indoor.test.ts checks this against the rooms IS and
 * My MENDELU both know.
 */
export function floorLabel(level: number, ground: number, levels: readonly number[]): Pick<IndoorFloor, 'label' | 'short'> {
  if (level === ground) return { label: 'přízemí', short: 'P' };
  const n = levels.filter((l) => (level > ground ? l > ground && l <= level : l < ground && l >= level)).length;
  if (level > ground) return { label: `${n + 1}. podlaží`, short: String(n + 1) };
  return { label: `${n}. suterén`, short: `S${n}` };
}

export function decodePlan(raw: RawPlan): IndoorPlan {
  if (raw.v !== 1) throw new Error(`neznámá verze plánu budovy ${raw.b}: ${String(raw.v)}`);
  const [ox, oy] = raw.origin.map((d) => Math.round(d * 1e6));
  const features = raw.features.map((f): IndoorFeature => {
    const ring: LonLat[] = [];
    let x = ox;
    let y = oy;
    for (let i = 0; i + 1 < f.g.length; i += 2) {
      x += f.g[i];
      y += f.g[i + 1];
      ring.push([x / 1e6, y / 1e6]);
    }
    const out: IndoorFeature = { id: f.id, floor: f.f, kind: f.k, ring };
    if (f.c) out.category = f.c;
    if (f.code) out.code = f.code;
    if (f.n) out.name = f.n;
    if (f.s !== undefined) out.seats = f.s;
    if (f.e) out.emergency = true;
    return out;
  });
  return {
    building: raw.b,
    generated: raw.generated,
    ground: raw.ground,
    floors: raw.floors.map(([id, level]) => ({ id, level, ...floorLabel(level, raw.ground, raw.floors.map(([, l]) => l)) })),
    features,
  };
}

/**
 * The floor a room card shows: the plan's, where the plan has the room, and IS's floor name as `is` when that names
 * another floor. A few rooms have the wrong floor in IS (A35 is "5. podlaží" there, but its passport number N4104
 * and the plan put it on the 4th with A31 and A33); the navigation's steps use the plan's floors.
 */
export function roomFloor(plan: IndoorPlan | undefined, code: string, isFloor: string | undefined): { floor: string | undefined; is?: string } {
  const room = plan?.features.find((f) => f.kind === 'room' && f.code === code);
  const floor = room && plan!.floors.find((f) => f.id === room.floor)?.label;
  if (!floor) return { floor: isFloor };
  return isFloor && isFloor !== floor && isFloor !== 'neurčené podlaží' ? { floor, is: isFloor } : { floor };
}

/** The text build.mjs packed as gzipped base64 for the app. */
export async function gunzipBase64(b64: string): Promise<string> {
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
}

async function readRaw(code: string): Promise<RawPlan> {
  // The app's single isplus.js has no files beside it: build.mjs puts each plan inside it as gzipped base64
  // text, unpacked only here, when the building's plan is first shown. The extension fetches its own file
  // (web-accessible, see build.mjs and manifest.json).
  if (typeof ISPLUS_MOBILE !== 'undefined' && ISPLUS_MOBILE) {
    const { default: b64 } = (await import(`./data/${code}.json`)) as unknown as { default: string };
    return JSON.parse(await gunzipBase64(b64)) as RawPlan;
  }
  const res = await fetch(chrome.runtime.getURL(`indoor/${code}.json`));
  if (!res.ok) throw new Error(`plán budovy ${code}: HTTP ${res.status}`);
  return (await res.json()) as RawPlan;
}

const plans = new Map<string, Promise<IndoorPlan>>();

/** The indoor plan of an IS building code from INDOOR_BUILDINGS; loaded once per page. */
export function loadPlan(code: string): Promise<IndoorPlan> {
  if (!hasIndoor(code)) return Promise.reject(new Error(`budova ${code} nemá plán`));
  let p = plans.get(code);
  if (!p) {
    p = readRaw(code).then(decodePlan);
    // A failed load may succeed on the next try (the extension was reloaded meanwhile, say).
    p.catch(() => plans.delete(code));
    plans.set(code, p);
  }
  return p;
}
