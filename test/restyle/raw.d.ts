// Vite's ?raw imports: the file content as a string.
declare module '*?raw' {
  const text: string;
  export default text;
}

// The project has no @types/node; tests only need this one call.
declare module 'node:fs' {
  export function readFileSync(path: URL, encoding: 'utf8'): string;
}
