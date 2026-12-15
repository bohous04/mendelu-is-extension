// Home page parsing and the root error boundary, run in Chromium (see shell.test.ts).
import { render } from 'preact';
import { Boundary } from '../../src/app/Boundary';
import { isNormalHome, parseHomeNotices } from '../../src/app/home';

export { isNormalHome };
export const notices = (doc: Document) => parseHomeNotices(doc, 'https://is.mendelu.cz/auth/');

function Broken(): null {
  throw new URIError('URI malformed');
}

/** A child that throws on its first render: the boundary reports it and renders nothing. */
export async function boundaryCatches() {
  const root = document.createElement('div');
  const errors: string[] = [];
  render(
    <Boundary onError={(e) => errors.push(String(e))}>
      <p>před</p>
      <Broken />
    </Boundary>,
    root,
  );
  await new Promise((r) => setTimeout(r, 20));
  return { errors, html: root.innerHTML };
}
