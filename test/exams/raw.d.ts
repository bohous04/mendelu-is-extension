// Vite's ?raw imports give the file content as a string (used for the HTML fixtures).
declare module '*?raw' {
  const text: string;
  export default text;
}
