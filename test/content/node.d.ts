// The project has no @types/node; home-reload.test.ts needs these few calls to build the extension into a
// temporary folder (merges with the node:fs declaration in test/restyle/raw.d.ts).
declare module 'node:fs' {
  export function mkdtempSync(prefix: string): string;
  export function rmSync(path: string, opts: { recursive: boolean; force: boolean }): void;
}
declare module 'node:os' {
  export function tmpdir(): string;
}
declare module 'node:path' {
  export function join(...parts: string[]): string;
}
declare module 'node:child_process' {
  export function execFileSync(file: string, args: string[], opts: { cwd: string; stdio: 'ignore' }): unknown;
}
