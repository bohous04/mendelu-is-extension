// Same-origin fetch of IS pages from the content script: the browser sends the IS session
// cookie itself, so no credentials ever pass through the extension.

export class SessionExpiredError extends Error {
  constructor() {
    super('IS session expired');
  }
}

export async function fetchIsDocument(pathAndQuery: string, signal?: AbortSignal): Promise<Document> {
  const res = await fetch(new URL(pathAndQuery, 'https://is.mendelu.cz/').href, { credentials: 'include', signal });
  if (!res.ok) throw new Error(`IS ${pathAndQuery}: HTTP ${res.status}`);
  const html = await res.text();
  const doc = new DOMParser().parseFromString(html, 'text/html');
  // An expired session lands on the login form instead of the requested page.
  if (doc.querySelector('form input[type=password]')) throw new SessionExpiredError();
  return doc;
}
