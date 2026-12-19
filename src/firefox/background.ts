// The Firefox build's background script: the shared one, plus a check of the host permissions.
import '../background';

// Firefox lets the user withhold host permissions (about:addons), and those an update adds are not asked for at all.
// Without is.mendelu.cz no content script runs and nothing says why, so after an install or update a page asks.
chrome.runtime.onInstalled.addListener(async () => {
  const origins = chrome.runtime.getManifest().host_permissions ?? [];
  if (!(await chrome.permissions.contains({ origins }))) await chrome.tabs.create({ url: chrome.runtime.getURL('grant.html') });
});
