// The navigation's place in the map's hash: #mapa:trasa-<target room id>, then "-<start>" once a start is picked;
// the start is a room id, or "v" and an IS building code for that building's entrance ("v" + "Q").

export type NavStart = { room: string } | { building: string };
export type NavParam = { to: string; from?: NavStart };

const PREFIX = 'trasa-';

export const isNavParam = (param: string | undefined) => !!param?.startsWith(PREFIX);

export function navParam(to: string, from?: NavStart): string {
  const start = !from ? '' : 'room' in from ? `-${from.room}` : `-v${from.building}`;
  return `${PREFIX}${to}${start}`;
}

export function parseNavParam(param: string | undefined): NavParam | undefined {
  const m = param && /^trasa-(\d+)(?:-(?:(\d+)|v([A-Za-z0-9_]+)))?$/.exec(param);
  if (!m) return undefined;
  const from: NavStart | undefined = m[2] ? { room: m[2] } : m[3] ? { building: m[3] } : undefined;
  return from ? { to: m[1], from } : { to: m[1] };
}
