// The untouched IS home: /auth/ with a `klasicky` parameter is left to IS by the dashboard (content/app.tsx)
// and by the restyle's takeover check (content/restyle.ts).
export const CLASSIC_HOME_URL = '/auth/?klasicky=1';

/** Whether a home URL's query asks for the classic IS home. */
export const isClassicHome = (search: string) => new URLSearchParams(search).has('klasicky');
