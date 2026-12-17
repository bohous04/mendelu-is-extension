declare module '*.css' { const text: string; export default text; }
/** Set by scripts/build.mjs: true in the mobile app's isplus.js, false in the extension. */
declare const ISPLUS_MOBILE: boolean | undefined;
