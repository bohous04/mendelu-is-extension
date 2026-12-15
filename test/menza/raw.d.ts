// Vite/vitest import suffix that loads a fixture file as a string.
declare module '*?raw' {
  const text: string;
  export default text;
}
