(() => {
  'use strict';

  if (window.top !== window || !/^https?:$/.test(location.protocol)) return;
  if (!globalThis.TabFadeShared) return;

  const Shared = globalThis.TabFadeShared;
  let settings = Shared.normalizeSettings(Shared.DEFAULTS);
  let settingsReady = false;
  let pendingActivation = null;
  let hiddenAt = null;
  let lastRunAt = -Infinity;
  let activeAnimation = null;
  let activationInFlight = false;
  // One persistent overlay for the whole page lifetime. Firefox paints a tab's first frame
  // before `visibilitychange` reaches the content script, so a layer created at activation time
  // is always one frame late and the raw page flashes through. The layer is therefore armed
  // while the tab is still hidden, and only pure `backdrop-filter` lives in it: painted content
  // (veils, bands, glass) would leak into Firefox's tab thumbnail.
  let shell = null;

  const settingsReadyPromise = browser.storage.local.get(Shared.DEFAULTS).then((stored) => {
    settings = Shared.normalizeSettings(stored);
    settingsReady = true;
    return settings;
  }).catch(() => {
    settingsReady = true;
    return settings;
  });

  settingsReadyPromise.then(() => {
    if (document.visibilityState === 'hidden') armPreset();
  });

  browser.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local') return;
    browser.storage.local.get(Shared.DEFAULTS).then((stored) => {
      settings = Shared.normalizeSettings(stored);
      if (document.visibilityState === 'hidden') {
        armPreset();
      } else if (!Shared.shouldRunForUrl(location.href, settings)) {
        disarmPreset();
      }
    }).catch(() => {});
  });

  browser.runtime.onMessage.addListener((message) => {
    if (!message || message.type !== 'TABFADE_TAB_ACTIVATED') return;
    pendingActivation = {
      rapid: Boolean(message.rapid),
      receivedAt: performance.now()
    };
    if (document.visibilityState === 'visible') {
      void attemptActivation(Boolean(message.rapid));
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      hiddenAt = performance.now();
      cancelActiveAnimation();
      armPreset();
      return;
    }
    if (document.visibilityState !== 'visible') return;

    const messageIsFresh = pendingActivation && (performance.now() - pendingActivation.receivedAt) < 1200;
    const rapidFromMessage = messageIsFresh ? pendingActivation.rapid : false;
    void attemptActivation(rapidFromMessage);
  }, { passive: true });

  window.addEventListener('pagehide', () => {
    cancelActiveAnimation();
    disarmPreset();
  }, { passive: true });

  async function attemptActivation(rapidFromMessage) {
    // One tab switch can be observed twice (background message + visibilitychange).
    // Starting a second overlay would rebuild the animation mid-flight and read as flicker,
    // so a running animation always wins.
    if (activationInFlight || activeAnimation) return;
    activationInFlight = true;
    try {
      if (!settingsReady) await settingsReadyPromise;
      const now = performance.now();
      const fromHiddenDuration = hiddenAt === null ? Infinity : now - hiddenAt;
      const isRapid = Boolean(rapidFromMessage) || fromHiddenDuration < settings.rapidThresholdMs;
      pendingActivation = null;

      if (document.visibilityState !== 'visible') return;
      if (!Shared.shouldRunForUrl(location.href, settings)) {
        disarmPreset();
        return;
      }
      if (settings.skipRapidSwitch && isRapid) {
        // The blur was already armed while hidden; without this the tab would stay blurred.
        disarmPreset();
        return;
      }
      if (now - lastRunAt < 60) return;
      lastRunAt = now;
      hiddenAt = null;
      startAnimation(settings);
    } finally {
      activationInFlight = false;
    }
  }

  function cancelActiveAnimation() {
    if (activeAnimation) {
      cancelAnimationFrame(activeAnimation.frameId);
      activeAnimation = null;
    }
    if (shell) resetStage(shell);
  }

  function ensureShell() {
    if (shell) return shell;
    const root = document.documentElement;
    if (!root) return null;

    const { host, stage } = createShell();

    const blurLayer = document.createElement('div');
    blurLayer.className = 'layer';
    stage.appendChild(blurLayer);

    root.appendChild(host);
    shell = { host, stage, blurLayer, masked: false };
    return shell;
  }

  const OPAQUE_MASK = 'linear-gradient(#000, #000)';

  function setMask(layer, value) {
    layer.style.maskImage = value;
    layer.style.webkitMaskImage = value;
  }

  // Back to "intro state": nothing but the blur layer, positioned as the first animation frame.
  // A masked layer has to keep a mask: Firefox only tracks mask updates on layers that were
  // created with one, so dropping it here would silently disable the next wipe.
  function resetStage(item) {
    for (const node of Array.from(item.stage.children)) {
      if (node !== item.blurLayer) node.remove();
    }
    setMask(item.blurLayer, item.masked ? OPAQUE_MASK : '');
  }

  // Rebuild the layer when the mask requirement changes. Only call this while the tab is
  // hidden (arming) or synchronously at activation, where both layers look identical.
  function prepareBlurLayer(item, withMask) {
    if (item.masked === withMask) return item.blurLayer;
    const fresh = document.createElement('div');
    fresh.className = 'layer';
    if (withMask) setMask(fresh, OPAQUE_MASK);
    item.stage.insertBefore(fresh, item.blurLayer);
    item.blurLayer.remove();
    item.blurLayer = fresh;
    item.masked = withMask;
    return fresh;
  }

  function showShell(item) {
    item.host.setAttribute('data-tabfade-show', '');
  }

  function hideShell(item) {
    item.host.removeAttribute('data-tabfade-show');
  }

  function disarmPreset() {
    if (!shell) return;
    resetStage(shell);
    hideShell(shell);
  }

  function armPreset() {
    if (!settingsReady) {
      settingsReadyPromise.then(() => {
        if (document.visibilityState === 'hidden') armPreset();
      });
      return;
    }
    if (document.visibilityState !== 'hidden') return;
    if (!Shared.shouldRunForUrl(location.href, settings)) {
      disarmPreset();
      return;
    }
    const item = ensureShell();
    if (!item) return;
    prepareBlurLayer(item, settings.animation !== 'blur');
    resetStage(item);
    applyBlur(item.blurLayer, blurFor(settings));
    showShell(item);
  }

  function blurFor(config) {
    const cap = config.performanceMode ? config.performanceBlurCapPx : 30;
    return Math.min(config.blurPx, cap);
  }

  function applyBlur(layer, px) {
    const value = px > 0.05 ? `blur(${px.toFixed(2)}px)` : 'none';
    layer.style.backdropFilter = value;
    layer.style.webkitBackdropFilter = value;
  }

  function readThemeColor() {
    if (!settings.useThemeColor) return null;
    const metas = Array.from(document.querySelectorAll('meta[name="theme-color" i]'));
    if (!metas.length) return null;

    let candidate = null;
    for (const meta of metas) {
      const media = meta.getAttribute('media');
      if (!media || safeMediaMatch(media)) {
        candidate = meta.getAttribute('content');
        if (candidate) break;
      }
    }
    if (!candidate || !CSS.supports('color', candidate)) return null;
    return candidate.trim();
  }

  function safeMediaMatch(query) {
    try { return window.matchMedia(query).matches; }
    catch (_) { return false; }
  }

  // `color-mix()` keeps the site theme color readable on dark as well as light pages.
  function themeTint(themeColor, strength) {
    if (!themeColor) return null;
    const value = `color-mix(in srgb, ${themeColor} ${strength}%, transparent)`;
    return CSS.supports('color', value) ? value : null;
  }

  function createShell() {
    const host = document.createElement('div');
    host.setAttribute('aria-hidden', 'true');
    host.dataset.tabfade = 'true';

    const shadow = host.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    // No `isolation`, `contain` or `opacity` on any ancestor of the animated layers:
    // each of those creates a backdrop root in Firefox and would cut `backdrop-filter`
    // off from the page behind the overlay (which shows up as flicker instead of blur).
    style.textContent = `
      :host {
        all: initial !important;
        position: fixed !important;
        inset: 0 !important;
        display: block !important;
        width: 100vw !important;
        height: 100vh !important;
        margin: 0 !important;
        padding: 0 !important;
        border: 0 !important;
        z-index: 2147483647 !important;
        pointer-events: none !important;
        /* Must come after the reset above, otherwise it outranks this rule and the overlay can
           never be hidden — which shows up as the blur reappearing after a wipe. */
        visibility: hidden !important;
      }
      :host([data-tabfade-show]) {
        visibility: visible !important;
      }
      .stage {
        position: fixed;
        inset: 0;
        overflow: hidden;
        pointer-events: none;
        margin: 0;
        padding: 0;
        border: 0;
      }
      .layer {
        position: absolute;
        inset: 0;
        pointer-events: none;
      }
      .band {
        position: absolute;
        pointer-events: none;
        transform-origin: center center;
        will-change: transform, opacity;
        -webkit-mask-image: linear-gradient(to bottom, rgba(0,0,0,0) 0%, #000 42%, #000 58%, rgba(0,0,0,0) 100%);
        mask-image: linear-gradient(to bottom, rgba(0,0,0,0) 0%, #000 42%, #000 58%, rgba(0,0,0,0) 100%);
      }
    `;
    const stage = document.createElement('div');
    stage.className = 'stage';
    shadow.append(style, stage);
    return { host, stage };
  }

  function startAnimation(config) {
    const item = ensureShell();
    if (activeAnimation) {
      cancelAnimationFrame(activeAnimation.frameId);
      activeAnimation = null;
    }
    if (!item) return;

    prepareBlurLayer(item, config.animation !== 'blur');
    resetStage(item);
    const blur = blurFor(config);
    applyBlur(item.blurLayer, blur);
    showShell(item);

    const themeColor = readThemeColor();
    let renderFrame;
    if (config.animation === 'wipe') {
      renderFrame = buildWipe(item, themeColor, config);
    } else if (config.animation === 'contract') {
      renderFrame = buildBlurContract(item, blur);
    } else {
      renderFrame = buildBlurReveal(item, blur);
    }

    renderFrame(0);

    const duration = config.durationMs;
    const targetFps = config.performanceMode ? config.performanceSampleFps : config.normalSampleFps;
    // 0 means "every animation frame", i.e. follow the display refresh rate (120/144 Hz included).
    const minFrameInterval = targetFps > 0 ? 1000 / targetFps : 0;
    const easingPoints = Shared.parseEasing(config.easing) || Shared.EASING_PRESETS.ease;
    let startTime = null;
    let lastSampleTime = -Infinity;

    const animationState = { frameId: 0 };
    activeAnimation = animationState;

    const finish = () => {
      if (activeAnimation !== animationState) return;
      activeAnimation = null;
      renderFrame(1);
      // Hide before clearing the stage so no frame can paint the un-masked blur again.
      hideShell(item);
      resetStage(item);
    };

    const tick = (timestamp) => {
      if (activeAnimation !== animationState) return;
      if (startTime === null) startTime = timestamp;
      const elapsed = timestamp - startTime;
      const progress = Shared.clamp(elapsed / duration, 0, 1);

      if (minFrameInterval === 0 || progress >= 1 || (timestamp - lastSampleTime) >= minFrameInterval) {
        lastSampleTime = timestamp;
        renderFrame(progress >= 1 ? 1 : Shared.cubicBezierAt(progress, easingPoints));
      }

      if (progress < 1) {
        animationState.frameId = requestAnimationFrame(tick);
      } else {
        finish();
      }
    };

    animationState.frameId = requestAnimationFrame(tick);
  }

  // Blur only: the page starts blurred and comes into focus. No veil, no wash — anything painted
  // here would show up in the tab thumbnail, which is captured without filters.
  function buildBlurReveal(item, blur) {
    let lastRemaining = -1;
    return (eased) => {
      const remaining = 1 - eased;
      if (remaining <= 0.001) {
        if (lastRemaining !== 0) {
          lastRemaining = 0;
          applyBlur(item.blurLayer, 0);
        }
        return;
      }
      // Repainting the filter is the expensive part, so the radius moves in coarse steps.
      if (lastRemaining < 0 || lastRemaining - remaining >= 0.03) {
        lastRemaining = remaining;
        applyBlur(item.blurLayer, blur * remaining);
      }
    };
  }

  // Wipe: the blur itself is erased by a soft-edged mask sweeping across the viewport, with a
  // faint theme-coloured light band riding the erase front. A mask was chosen over a painted
  // curtain because the blur layer has to disappear where the page becomes readable again.
  function buildWipe(item, themeColor, config) {
    const width = Math.max(1, window.innerWidth);
    const height = Math.max(1, window.innerHeight);
    const deg = config.wipeAngleDeg;
    const rad = (deg * Math.PI) / 180;
    // CSS gradient axis for `linear-gradient(<deg>)` in screen coordinates.
    const dx = Math.sin(rad);
    const dy = -Math.cos(rad);
    const span = Math.abs(width * dx) + Math.abs(height * dy);
    const feather = 16; // soft edge width, in % of the gradient line
    // Start one feather before the viewport and end exactly at 100%, so the erase is fully
    // opaque at progress 0 and fully transparent at progress 1. Sizing the travel to the full
    // duration is what keeps this animation the same length as the blur reveal.
    const startFront = -feather;
    const travel = 100 + feather;
    const gradientStart = (dx < 0 ? width * dx : 0) + (dy < 0 ? height * dy : 0);
    const centerProjection = (width / 2) * dx + (height / 2) * dy;

    const strength = config.initialOpacity;
    const tint = themeTint(themeColor, Math.round(78 * strength));
    const band = document.createElement('div');
    band.className = 'band';
    band.style.left = '50%';
    band.style.top = '50%';
    band.style.width = `${Math.ceil(Math.hypot(width, height) * 2)}px`;
    band.style.height = `${Math.max(96, Math.round(span * 0.09))}px`;
    band.style.background = tint
      ? `linear-gradient(90deg, rgba(255,255,255,0) 0%, ${tint} 32%, rgba(255,255,255,0.58) 50%, ${tint} 68%, rgba(255,255,255,0) 100%)`
      : `linear-gradient(90deg, rgba(255,255,255,0) 0%, rgba(255,255,255,0.24) 32%, rgba(255,255,255,0.56) 50%, rgba(255,255,255,0.24) 68%, rgba(255,255,255,0) 100%)`;
    band.style.opacity = '0';
    item.stage.appendChild(band);

    let lastEdge = null;
    return (eased) => {
      const edge = Math.round((startFront + travel * eased) * 5) / 5;
      if (edge !== lastEdge) {
        lastEdge = edge;
        const opaqueFrom = (edge + feather).toFixed(2);
        const mask = `linear-gradient(${deg.toFixed(1)}deg, rgba(0,0,0,0) 0%, rgba(0,0,0,0) ${edge.toFixed(2)}%, #000 ${opaqueFrom}%, #000 100%)`;
        item.blurLayer.style.maskImage = mask;
        item.blurLayer.style.webkitMaskImage = mask;
      }

      const front = gradientStart + ((edge + feather / 2) / 100) * span;
      const offset = front - centerProjection;
      band.style.transform = `translate(-50%, -50%) rotate(${deg.toFixed(2)}deg) translateY(${(-offset).toFixed(1)}px)`;
      // The band peaks mid-erase and is gone at both ends, so it never outlives the blur.
      band.style.opacity = (0.72 * Math.sin(Math.PI * eased)).toFixed(3);
    };
  }


  // Blur contract: the blur is masked into a shrinking core, so the page comes into focus from
  // the border inward while what is left of the blur fades out with it.
  function buildBlurContract(item, blur) {
    let lastCore = null;
    return (eased) => {
      // Map the inner ease-in-out across the whole run: the core reaches its minimum exactly
      // when the animation ends, so the contraction takes the same time as the blur reveal.
      const retract = Shared.cubicBezierAt(Shared.clamp(eased, 0, 1), Shared.EASING_PRESETS['ease-in-out']);
      const core = Math.round((116 - 148 * retract) * 2) / 2;
      if (core === lastCore) return;
      lastCore = core;
      setMask(
        item.blurLayer,
        `radial-gradient(circle at 50% 50%, #000 0%, #000 ${core.toFixed(2)}%, rgba(0,0,0,0) ${(core + 22).toFixed(2)}%)`
      );
      applyBlur(item.blurLayer, blur * Shared.clamp((core + 22) / 100, 0, 1));
    };
  }
})();
