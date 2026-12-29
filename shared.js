// Chrome exposes `chrome` only; the rest of the extension is written against the
// promise-based `browser` namespace, which Chrome's MV3 APIs also support.
if (typeof globalThis.browser === 'undefined' && typeof chrome !== 'undefined') {
  globalThis.browser = chrome;
}

(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.TabFadeShared = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const DEFAULTS = Object.freeze({
    enabled: true,
    mode: 'blacklist',
    siteList: [],
    animation: 'blur',
    durationMs: 350,
    initialOpacity: 0.85,
    easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
    blurPx: 24,
    wipeAngleDeg: 35,
    useThemeColor: true,
    skipRapidSwitch: true,
    rapidThresholdMs: 160,
    performanceMode: false,
    normalSampleFps: 0,
    performanceSampleFps: 30,
    performanceBlurCapPx: 6
  });

  const EASING_PRESETS = Object.freeze({
    linear: [0, 0, 1, 1],
    ease: [0.25, 0.1, 0.25, 1],
    'ease-in': [0.42, 0, 1, 1],
    'ease-out': [0, 0, 0.58, 1],
    'ease-in-out': [0.42, 0, 0.58, 1]
  });

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, Number(value)));
  }

  function normalizeDomainRules(input) {
    const source = Array.isArray(input) ? input : String(input || '').split(/\r?\n/);
    const normalized = [];
    for (const rawValue of source) {
      let value = String(rawValue || '').trim().toLowerCase();
      if (!value || value.startsWith('#')) continue;
      value = value.replace(/^\*\./, '').replace(/^[a-z][a-z0-9+.-]*:\/\//i, '');
      value = value.split(/[/?#]/, 1)[0].replace(/:\d+$/, '').replace(/\.$/, '');
      if (!value) continue;
      try {
        const hostname = new URL(`https://${value}`).hostname.toLowerCase().replace(/\.$/, '');
        if (hostname && !normalized.includes(hostname)) normalized.push(hostname);
      } catch (_) {
        // Ignore malformed entries instead of making the filter fail open.
      }
    }
    return normalized;
  }

  function hostMatchesRule(hostname, rule) {
    const host = String(hostname || '').toLowerCase().replace(/\.$/, '');
    const domain = String(rule || '').toLowerCase().replace(/^\*\./, '').replace(/\.$/, '');
    return host === domain || host.endsWith(`.${domain}`);
  }

  function shouldRunForUrl(urlValue, settingsValue) {
    const settings = normalizeSettings(settingsValue || DEFAULTS);
    if (!settings.enabled) return false;
    let url;
    try {
      url = new URL(urlValue);
    } catch (_) {
      return false;
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
    const host = url.hostname.toLowerCase();
    const rules = normalizeDomainRules(settings.siteList);
    const matched = rules.some((rule) => hostMatchesRule(host, rule));
    if (settings.mode === 'whitelist') return rules.length > 0 && matched;
    return !matched;
  }

  function parseEasing(value) {
    const easing = String(value || '').trim().toLowerCase();
    if (Object.prototype.hasOwnProperty.call(EASING_PRESETS, easing)) {
      return EASING_PRESETS[easing].slice();
    }
    const match = easing.match(/^cubic-bezier\(\s*(-?(?:\d+\.?\d*|\.\d+))\s*,\s*(-?(?:\d+\.?\d*|\.\d+))\s*,\s*(-?(?:\d+\.?\d*|\.\d+))\s*,\s*(-?(?:\d+\.?\d*|\.\d+))\s*\)$/);
    if (!match) return null;
    const points = match.slice(1).map(Number);
    const [x1, y1, x2, y2] = points;
    if (![x1, y1, x2, y2].every(Number.isFinite)) return null;
    if (x1 < 0 || x1 > 1 || x2 < 0 || x2 > 1 || y1 < -2 || y1 > 2 || y2 < -2 || y2 > 2) return null;
    return points;
  }

  function normalizeSettings(rawValue) {
    const raw = rawValue && typeof rawValue === 'object' ? rawValue : {};
    const settings = { ...DEFAULTS, ...raw };
    settings.enabled = Boolean(settings.enabled);
    settings.mode = settings.mode === 'whitelist' ? 'whitelist' : 'blacklist';
    settings.siteList = normalizeDomainRules(settings.siteList);
    settings.animation = ['blur', 'wipe', 'contract'].includes(settings.animation) ? settings.animation : DEFAULTS.animation;
    settings.durationMs = Math.round(clamp(settings.durationMs, 80, 1500));
    settings.initialOpacity = clamp(settings.initialOpacity, 0.4, 1);
    settings.blurPx = clamp(settings.blurPx, 0, 30);
    settings.wipeAngleDeg = clamp(settings.wipeAngleDeg, 0, 360);
    settings.rapidThresholdMs = Math.round(clamp(settings.rapidThresholdMs, 0, 1000));
    settings.normalSampleFps = Math.round(clamp(settings.normalSampleFps, 0, 240));
    settings.performanceSampleFps = Math.round(clamp(settings.performanceSampleFps, 0, 240));
    settings.performanceBlurCapPx = clamp(settings.performanceBlurCapPx, 0, 30);
    settings.skipRapidSwitch = Boolean(settings.skipRapidSwitch);
    settings.useThemeColor = Boolean(settings.useThemeColor);
    settings.performanceMode = Boolean(settings.performanceMode);
    settings.easing = parseEasing(settings.easing) ? String(settings.easing).trim() : DEFAULTS.easing;
    return settings;
  }

  function cubicBezierAt(progress, points) {
    const [x1, y1, x2, y2] = points || EASING_PRESETS.ease;
    const tTarget = clamp(progress, 0, 1);
    const coordinate = (t, a, b) => 3 * (1 - t) * (1 - t) * t * a + 3 * (1 - t) * t * t * b + t * t * t;
    let low = 0;
    let high = 1;
    let t = tTarget;
    for (let i = 0; i < 18; i += 1) {
      t = (low + high) / 2;
      const x = coordinate(t, x1, x2);
      if (x < tTarget) low = t;
      else high = t;
    }
    return coordinate(t, y1, y2);
  }

  return Object.freeze({
    DEFAULTS,
    EASING_PRESETS,
    clamp,
    normalizeDomainRules,
    hostMatchesRule,
    shouldRunForUrl,
    parseEasing,
    normalizeSettings,
    cubicBezierAt
  });
});
