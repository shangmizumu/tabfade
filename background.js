'use strict';

// Firefox MV3 loads shared.js from the manifest (background.scripts); a Chrome MV3 service
// worker has no script list, so it has to import it here.
if (typeof importScripts === 'function' && typeof TabFadeShared === 'undefined') {
  importScripts('shared.js');
}

const lastActivationByWindow = new Map();
let settingsCache = TabFadeShared.normalizeSettings(TabFadeShared.DEFAULTS);

browser.storage.local.get(TabFadeShared.DEFAULTS).then((stored) => {
  settingsCache = TabFadeShared.normalizeSettings(stored);
}).catch(() => {});

browser.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'local') return;
  browser.storage.local.get(TabFadeShared.DEFAULTS).then((stored) => {
    settingsCache = TabFadeShared.normalizeSettings(stored);
  }).catch(() => {});
});

browser.tabs.onActivated.addListener(async ({ tabId, windowId }) => {
  const now = Date.now();
  const previous = lastActivationByWindow.get(windowId);
  const rapid = previous !== undefined && (now - previous) < settingsCache.rapidThresholdMs;
  lastActivationByWindow.set(windowId, now);

  try {
    await browser.tabs.sendMessage(tabId, {
      type: 'TABFADE_TAB_ACTIVATED',
      rapid,
      timestamp: now
    });
  } catch (_) {
    // The tab may be a protected page or its content script may not be ready.
    // The content script's visibilitychange listener is the fallback path.
  }
});
