import { render } from 'preact';
import { usePhone } from '../../src/lib/phone-schedule';

function Shown() {
  return <p>{usePhone() ? 'phone' : 'computer'}</p>;
}

/** The page's width becomes a phone's between the first render and the effects, before anyone listens for a change. */
export async function widthKnownLate() {
  let phone = false;
  window.matchMedia = () => ({ get matches() { return phone; }, addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList;
  const host = document.createElement('div');
  render(<Shown />, host);
  const first = host.textContent;
  phone = true;
  await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 50)));
  return { first, then: host.textContent };
}
