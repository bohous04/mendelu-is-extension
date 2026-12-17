// Vite's import.meta.glob, as the tests use it (the project does not load vite/client types).
interface ImportMeta {
  glob(pattern: string, options: { query: '?raw'; import: 'default'; eager: true }): Record<string, string>;
}
