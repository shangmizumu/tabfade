'use strict';

const Shared = globalThis.TabFadeShared;
const byId = (id) => document.getElementById(id);
let enabledState = true;
const t = (key, subs) => browser.i18n.getMessage(key, subs) || key;

function localize() {
  document.documentElement.lang = browser.i18n.getUILanguage();
  document.title = t('optionsTitle');
  const brand = byId('brand');
  if (brand) brand.textContent = t('extName');
  for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  for (const el of document.querySelectorAll('[data-i18n-html]')) el.innerHTML = t(el.dataset.i18nHtml);
  for (const el of document.querySelectorAll('[data-i18n-placeholder]')) {
    el.placeholder = t(el.dataset.i18nPlaceholder);
  }
}

function setStatus(message, kind = 'normal') {
  const status = byId('status');
  status.textContent = message;
  status.style.color = kind === 'error' ? '#ffaaa5' : kind === 'success' ? '#a8e0bd' : '#9caabd';
}

function collectSettings() {
  const raw = {
    enabled: enabledState,
    mode: byId('mode').value,
    siteList: byId('siteList').value.split(/\r?\n/),
    animation: byId('animation').value,
    durationMs: Number(byId('durationMs').value),
    initialOpacity: Number(byId('initialOpacity').value) / 100,
    easing: byId('easing').value.trim(),
    blurPx: Number(byId('blurPx').value),
    wipeAngleDeg: Number(byId('wipeAngleDeg').value),
    useThemeColor: byId('useThemeColor').checked,
    skipRapidSwitch: byId('skipRapidSwitch').checked,
    rapidThresholdMs: Number(byId('rapidThresholdMs').value),
    normalSampleFps: Number(byId('normalSampleFps').value),
    performanceMode: byId('performanceMode').checked,
    performanceSampleFps: Number(byId('performanceSampleFps').value),
    performanceBlurCapPx: Number(byId('performanceBlurCapPx').value)
  };
  return Shared.normalizeSettings(raw);
}

function populate(settingsValue) {
  const settings = Shared.normalizeSettings(settingsValue);
  enabledState = settings.enabled;
  renderEnabled();
  byId('mode').value = settings.mode;
  byId('siteList').value = settings.siteList.join('\n');
  byId('animation').value = settings.animation;
  byId('durationMs').value = String(settings.durationMs);
  byId('initialOpacity').value = String(Math.round(settings.initialOpacity * 100));
  byId('easing').value = settings.easing;
  byId('blurPx').value = String(settings.blurPx);
  byId('wipeAngleDeg').value = String(settings.wipeAngleDeg);
  byId('useThemeColor').checked = settings.useThemeColor;
  byId('skipRapidSwitch').checked = settings.skipRapidSwitch;
  byId('rapidThresholdMs').value = String(settings.rapidThresholdMs);
  byId('normalSampleFps').value = String(settings.normalSampleFps);
  byId('performanceMode').checked = settings.performanceMode;
  byId('performanceSampleFps').value = String(settings.performanceSampleFps);
  byId('performanceBlurCapPx').value = String(settings.performanceBlurCapPx);
  updateOutputs();
  updateConditionalFields();
}

function updateOutputs() {
  byId('durationOut').textContent = `${byId('durationMs').value} ms`;
  byId('opacityOut').textContent = `${byId('initialOpacity').value}%`;
  byId('blurOut').textContent = `${byId('blurPx').value} px`;
  byId('angleOut').textContent = `${byId('wipeAngleDeg').value}°`;
  byId('thresholdOut').textContent = `${byId('rapidThresholdMs').value} ms`;
  const fps = Number(byId('normalSampleFps').value);
  byId('fpsOut').textContent = fps === 0 ? t('fpsFollowShort') : `${fps} fps`;
  byId('perfFpsOut').textContent = `${byId('performanceSampleFps').value} fps`;
  byId('perfBlurOut').textContent = `${byId('performanceBlurCapPx').value} px`;
}

function updateConditionalFields() {
  const animation = byId('animation').value;
  // The blur radius is the intro state for all three effects, so it is always available;
  // the strength control only matters for the wipe light band.
  byId('angleField').hidden = animation !== 'wipe';
  byId('opacityField').hidden = animation !== 'wipe';
  byId('perfFields').hidden = !byId('performanceMode').checked;
  byId('siteHint').textContent = byId('mode').value === 'whitelist'
    ? t('siteHintWhitelist')
    : t('siteHintBlacklist');
}

// The master switch applies immediately: it is the one setting that has to work without
// remembering to press save.
function renderEnabled() {
  const button = byId('enabled');
  button.setAttribute('aria-pressed', String(enabledState));
  button.textContent = enabledState ? t('enabledOn') : t('enabledOff');
}

async function toggleEnabled() {
  enabledState = !enabledState;
  renderEnabled();
  try {
    await browser.storage.local.set({ enabled: enabledState });
    setStatus(enabledState ? t('statusEnabled') : t('statusDisabled'), 'success');
  } catch (error) {
    setStatus(t('statusSaveFailed', [String(error.message || error)]), 'error');
  }
}

async function loadSettings() {
  const stored = await browser.storage.local.get(Shared.DEFAULTS);
  populate(stored);
}

async function saveSettings() {
  try {
    const settings = collectSettings();
    const easing = Shared.parseEasing(byId('easing').value);
    if (!easing) {
      setStatus(t('statusInvalidEasing'), 'error');
      byId('easing').focus();
      return;
    }
    await browser.storage.local.set(settings);
    populate(settings);
    setStatus(t('statusSaved'), 'success');
  } catch (error) {
    setStatus(t('statusSaveFailed', [String(error.message || error)]), 'error');
  }
}

async function resetSettings() {
  await browser.storage.local.set(Shared.DEFAULTS);
  populate(Shared.DEFAULTS);
  setStatus(t('statusReset'), 'success');
}

byId('save').addEventListener('click', saveSettings);
byId('reset').addEventListener('click', resetSettings);
byId('enabled').addEventListener('click', toggleEnabled);
byId('mode').addEventListener('change', updateConditionalFields);
byId('animation').addEventListener('change', updateConditionalFields);
byId('normalSampleFps').addEventListener('change', updateOutputs);
byId('performanceMode').addEventListener('change', () => {
  updateConditionalFields();
  updateOutputs();
});
byId('performanceSampleFps').addEventListener('change', updateOutputs);
for (const id of ['durationMs', 'initialOpacity', 'blurPx', 'wipeAngleDeg', 'rapidThresholdMs', 'performanceBlurCapPx']) {
  byId(id).addEventListener('input', updateOutputs);
}

localize();
loadSettings().catch((error) => setStatus(t('statusLoadFailed', [String(error.message || error)]), 'error'));
