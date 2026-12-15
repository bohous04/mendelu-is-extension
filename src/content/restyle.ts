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

// IS bug on the timetable view (katalog/rozvrhy_view.pl): its inline schovat_data(0) looks up
// getElementById('rezervace'), but the hidden input only carries name="rezervace", so the page throws
// "Cannot read properties of null (reading 'style')" on every load, with or without this extension.
// Giving that input the id the script expects lets it finish; the form still submits by name.
export const TIMETABLE_PATH = '/auth/katalog/rozvrhy_view.pl';

type Lookup = {
  getElementById(id: string): unknown;
  querySelector(selector: string): { id: string } | null;
};

export function giveRezervaceInputItsId(doc: Lookup): boolean {
  if (doc.getElementById('rezervace')) return true;
  const input = doc.querySelector('input[type="hidden"][name="rezervace"]:not([id])');
  if (!input) return false;
  input.id = 'rezervace';
  return true;
}

// Subject codes such as EBC-ALG or EXC-KUIS sit in plain table cells that IS lets wrap, so a narrow
// column breaks them at the hyphen ("EBC-" / "ALG"). CSS cannot select by text, so mark those cells.
const SUBJECT_CODE = /^[A-Z][A-Z0-9]{0,7}(-[A-Z0-9]{1,8}){1,3}$/;

export function isSubjectCode(text: string): boolean {
  return SUBJECT_CODE.test(text.trim());
}

type Cell = { childElementCount: number; textContent: string | null; classList: { add(name: string): void } };

export function markSubjectCodeCells(cells: Iterable<Cell>): number {
  let marked = 0;
  for (const cell of cells) {
    if (cell.childElementCount === 0 && isSubjectCode(cell.textContent ?? '')) {
      cell.classList.add('isp-code');
      marked++;
    }
  }
  return marked;
}

if (typeof location !== 'undefined') {
  if (dashboardTakesOver(location.pathname, location.search, sessionStorage.getItem(CLASSIC_KEY) === '1')) {
    document.documentElement.dataset.ispDashboard = '';
  }
  if (location.pathname === TIMETABLE_PATH) {
    // The parser runs a microtask checkpoint before each inline script, so the observer fixes the
    // input after it is parsed and before the script that reads it runs.
    const observer = new MutationObserver(() => {
      if (giveRezervaceInputItsId(document)) observer.disconnect();
    });
    observer.observe(document, { childList: true, subtree: true });
    document.addEventListener('DOMContentLoaded', () => observer.disconnect(), { once: true });
  }
  document.addEventListener(
    'DOMContentLoaded',
    () => markSubjectCodeCells(document.querySelectorAll<HTMLTableCellElement>('td.odsazena:not([nowrap])')),
    { once: true },
  );
}
