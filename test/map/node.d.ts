// The project has no @types/node; indoor.test.ts needs these few calls (merges with the other node:fs declarations).
declare module 'node:fs' {
  export function readdirSync(path: URL): string[];
}
declare module 'node:zlib' {
  export function gzipSync(text: string): { toString(encoding: 'base64'): string };
}
declare module '*/scripts/indoor-geometry.mjs' {
  type Pt = number[];
  export function dp(pts: Pt[], tol: number): Pt[];
  export function simplifyRing(ring: Pt[], tol: number): Pt[];
}
declare module '*/scripts/indoor-stub.mjs' {
  export const indoorStub: import('esbuild').Plugin;
}
