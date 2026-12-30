'use strict';

const Shared = globalThis.TabFadeShared;
const t = (key, subs) => browser.i18n.getMessage(key, subs) || key;
const enabledButton = document.getElementById('enabled');
const scope = document.getElementById('scope');
let enabledState = true;

function localize() {
  document.documentElement.lang = browser.i18n.getUILanguage();
  document.title = t('extName');
  document.getElementById('brand').textContent = t('extName');
  for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
}

function renderEnabled() {
  enabledButton.setAttribute('aria-pressed', String(enabledState));
  enabledButton.textContent = enabledState ? t('enabledOn') : t('enabledOff');
}

async function refresh() {
  const settings = Shared.normalizeSettings(await browser.storage.local.get(Shared.DEFAULTS));
  enabledState = settings.enabled;
  renderEnabled();
  const modeText = settings.mode === 'whitelist' ? t('modeShortWhitelist') : t('modeShortBlacklist');
  scope.textContent = t('scopeSummary', [modeText, String(settings.siteList.length), settings.animation]);
}

enabledButton.addEventListener('click', async () => {
  const next = !enabledState;
  enabledState = next;
  renderEnabled();
  try {
    await browser.storage.local.set({ enabled: next });
  } catch (_) {
    // Keep the button honest if the write failed.
    enabledState = !next;
    renderEnabled();
  }
});

document.getElementById('settings').addEventListener('click', () => {
  browser.runtime.openOptionsPage();
  window.close();
});

document.getElementById('version').textContent = browser.runtime.getManifest().version;

localize();
refresh().catch(() => { scope.textContent = t('scopeUnavailable'); });
