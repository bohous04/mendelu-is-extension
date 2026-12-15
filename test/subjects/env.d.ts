// Fixtures are imported as text through Vite's ?raw query.
declare module '*.html?raw' {
  const html: string;
  export default html;
}
