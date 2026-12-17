// parseHubLinks with a fixed hub, so the test can call it like any single-argument page parser.
import { parseHubLinks } from '../../src/lib/ispages';

export { parseHomeMenu } from '../../src/lib/ispages';

export const portalLinks = (doc: Document) =>
  parseHubLinks(doc, { title: 'Portál studenta', path: ['Moje studium'], url: 'https://is.mendelu.cz/auth/student/moje_studium.pl' });
