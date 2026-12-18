// Where the apps' demo document lives (mobile/BRIDGE.md, "Demo mode"). Kept apart from session.ts so the entry can
// check an address without loading the demo.

/** The native side serves this address from memory while the demo runs and never asks IS for it. */
export const DEMO_URL = 'https://is.mendelu.cz/auth/?isplus-demo=1';

/** This page claims to be the demo document; only the native side's demo.active can confirm it. */
export const isDemoAddress = (loc: Pick<Location, 'href'>) => loc.href.split('#')[0] === DEMO_URL;
