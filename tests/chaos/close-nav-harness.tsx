// Closing a #hledat search or a #profil panel twice before the history has moved (a double tap on a busy page).
import { render } from 'preact';
import { closeSearch, SEARCH_HASH, watchSearch } from '../../src/app/search-nav';
import { usePanelHash } from '../../src/app/Panel';

const tick = (ms = 150) => new Promise((r) => setTimeout(r, ms));
const click = (hash: string) => {
  const a = document.createElement('a');
  a.href = hash;
  document.body.append(a);
  a.click();
  a.remove();
};

/** Two entries under the one a link to `hash` pushes: where does closing it twice, in the same task, land? */
async function landing(hash: string, close: () => void) {
  history.replaceState(null, '', location.pathname + location.search + '#first');
  history.pushState(null, '', '#base');
  click(hash);
  await tick();
  const opened = location.hash;
  close();
  close();
  await tick(300);
  return { opened, closed: location.hash };
}

export async function searchTwice() {
  const stop = watchSearch(() => {});
  try {
    return await landing(SEARCH_HASH, closeSearch);
  } finally {
    stop();
  }
}

export async function panelTwice() {
  let close = () => {};
  function Probe() {
    close = usePanelHash('#profil')[1];
    return null;
  }
  const host = document.createElement('div');
  document.body.append(host);
  render(<Probe />, host);
  await tick();
  try {
    return await landing('#profil', () => close());
  } finally {
    render(null, host);
  }
}
