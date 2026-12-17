// On a phone a wide IS table used to stretch the whole page card sideways, so the text around it
// scrolled with it. Each table wider than its container gets its own scrolling box instead.
//
// Left alone: tables inside a table already boxed (the outer one scrolls), and the tables restyle.css
// lays out through a child selector of their parent (a wrapper between them would undo that styling).
// IS's own univergo.css lays out the TODO timeline through .timeline-container > .task-list > form > table.
const PARENT_STYLED = '.portal_menu_wrapper, form[name="post_slozka"], .zasadka, .task-list > form';

/** Wraps every overflowing table in div.isp-scroll; returns how many it wrapped. Run once layout exists. */
export function wrapWideTables(doc: Document): number {
  let wrapped = 0;
  for (const table of doc.querySelectorAll<HTMLTableElement>('#stranka table')) {
    const parent = table.parentElement;
    if (!parent || parent.matches(PARENT_STYLED) || parent.closest('table, .isp-scroll')) continue;
    if (table.offsetWidth <= parent.clientWidth) continue;
    const box = doc.createElement('div');
    box.className = 'isp-scroll';
    parent.insertBefore(box, table);
    box.append(table);
    wrapped++;
  }
  return wrapped;
}
