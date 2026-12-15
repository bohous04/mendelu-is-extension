// Runtime part of the global IS restyle. The stylesheet itself is injected by the manifest so it
// applies before first paint; this script only covers what CSS cannot know from the page.
//
// On the bare IS home the IS+ dashboard (app.tsx) replaces the page and paints its own background
// before it mounts. Flag that case so restyle.css does not paint its page background underneath.
// Keep this in step with the takeover condition in app.tsx (classic-mode key and home paths).

const CLASSIC_KEY = 'isplus:classic';

export function dashboardTakesOver(pathname: string, search: string, classicStored: boolean): boolean {
  const params = new URLSearchParams(search);
  const isHome = pathname === '/auth/' || (pathname === '/auth/index.pl' && !search);
  // app.tsx runs after this script and updates the stored flag from these params itself.
  const classic = params.has('plus') ? false : params.has('klasicky') || classicStored;
  return isHome && !classic;
}

if (typeof location !== 'undefined' && dashboardTakesOver(location.pathname, location.search, sessionStorage.getItem(CLASSIC_KEY) === '1')) {
  document.documentElement.dataset.ispDashboard = '';
}
