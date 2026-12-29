# TabFade Framework — Harness Contract

This document describes the stable contracts intended for a code-generation harness, integration harness, or future contributor.

## 1. Project boundaries

- Target runtime: Firefox WebExtension, Manifest V3.
- Background entry point: `background.js` through `background.scripts` (Firefox uses an event-page background context for this MV3 form; do not replace it with `service_worker` only).
- Content entry point: `shared.js`, then `content.js`, registered at `document_start` for HTTP and HTTPS top-level documents.
- User settings: `browser.storage.local`.
- No third-party runtime dependencies and no build step.
- UI: `options/options.html` plus `options/options.js`; small toolbar popup in `popup/`.

## 2. Configuration contract

`shared.js` exports `TabFadeShared.DEFAULTS`, `normalizeSettings()`, `normalizeDomainRules()`, `shouldRunForUrl()`, `parseEasing()`, and `cubicBezierAt()`.

| Key | Type | Default | Meaning |
|---|---|---:|---|
| `enabled` | boolean | `true` | Global enable switch |
| `mode` | `blacklist \| whitelist` | `blacklist` | Exactly one domain-filter strategy is active |
| `siteList` | string[] | `[]` | Normalized hostnames; a rule also matches its subdomains |
| `animation` | `blur \| wipe \| contract` | `blur` | Effect module identifier |
| `durationMs` | number | `350` | Duration, clamped to 80–1500 ms |
| `initialOpacity` | number | `0.85` | Wipe light-band strength, clamped to 0.4–1.0 (unused by the other effects) |
| `easing` | string | `cubic-bezier(0.22, 1, 0.36, 1)` | Preset or custom cubic-bezier |
| `blurPx` | number | `24` | Starting blur, clamped to 0–30 px |
| `wipeAngleDeg` | number | `35` | Wipe travel angle, clamped to 0–360 degrees |
| `useThemeColor` | boolean | `true` | Read matching `meta[name="theme-color"]` only |
| `skipRapidSwitch` | boolean | `true` | Skip short-interval tab changes |
| `rapidThresholdMs` | number | `160` | Rapid-switch threshold, clamped to 0–1000 ms |
| `normalSampleFps` | number | `0` | Animation state sampling cap; `0` follows the display refresh rate (120/144 Hz included), otherwise 1–240 fps |
| `performanceSampleFps` | number | `30` | Sampling cap while performance mode is on (`0` means follow the display) |
| `performanceBlurCapPx` | number | `6` | Blur radius cap while performance mode is on |
| `performanceMode` | boolean | `false` | Lower extension-animation layer cost while preserving motion |

### Domain-filter semantics

- `blacklist`: run on HTTP(S) pages except matching rules. An empty list means all HTTP(S) pages.
- `whitelist`: run only on matching rules. An empty list means no pages.
- `example.com` matches both `example.com` and any subdomain such as `docs.example.com`.
- `*.example.com` is normalized to `example.com`.
- A URL's scheme, path, query, and port are ignored when creating a domain rule.
- Malformed entries are ignored. Non-HTTP(S) URLs never run.

## 3. Animation module contract

The overlay is a single shell that lives for the whole page lifetime (`ensureShell()`): a shadow host holding a `.stage` and one permanent `backdrop-filter` layer. The shell is armed while the tab is hidden (`armPreset()`), because Firefox paints the tab's first frame before `visibilitychange` reaches the content script. The armed state may contain **only** `backdrop-filter` — painted content would leak into Firefox's tab-hover thumbnail.

Each effect module is currently a builder in `content.js` that returns a render callback:

```js
renderFrame(easedProgress); // easedProgress is normally 0..1
```

- `buildBlurReveal(item, blur)` — only the blur radius animates, in coarse steps, down to `none`. No veil layer: anything painted here would show up in the tab thumbnail.
- `buildWipe(item, themeColor, config)` — the blur is erased by a soft-edged `mask-image` on the blur layer whose stops advance along the configured angle, so the page is fully sharp behind the erase front. A painted `.band` element (theme-tinted light streak) rides the front; it is created at activation, never in the armed state.
- `buildBlurContract(item, blur)` — a radial mask shrinks the blur core past the corners so the page surfaces from the border inward, while the blur radius fades out with the shrunken core.

The overlay host hides itself with `data-tabfade-show` toggled on the host, not with an inline style: `:host { all: initial !important }` outranks a normal inline declaration, and a host that never hides looks exactly like "the blur came back after the wipe".


Overlay ancestors must not use `isolation`, `contain`, or `opacity`: those create a backdrop root in Firefox and break `backdrop-filter` (visible as flicker).

To add an effect, add a stable animation identifier to `normalizeSettings()` and the options selector, then add a builder in `content.js`. The builder must return a deterministic progress renderer and must not create timers of its own.

## 4. Runtime message contract

Background-to-content message:

```js
{
  type: 'TABFADE_TAB_ACTIVATED',
  rapid: Boolean,
  timestamp: Number
}
```

The content script also listens for `visibilitychange` as a fallback when the background message arrives too early or the target page cannot receive a message yet.

## 5. Performance-mode behavior

When `performanceMode` is enabled:

- the blur layer must be created with a mask whenever the armed animation needs one (`prepareBlurLayer`), because Firefox only tracks mask updates on layers that had a mask at creation;
- animation state updates are sampled at `performanceSampleFps` instead of following the display refresh rate;
- blur is capped at `performanceBlurCapPx`.

Normal mode samples on every animation frame (60/90/120/144 Hz depending on the display) unless `normalSampleFps` is set to a non-zero cap.

Do not describe this mode as lowering the webpage's own resolution. The extension cannot set a page-wide raster resolution through ordinary WebExtension APIs.

## 6. Harness acceptance checklist

1. `npm test` passes all domain-filter, easing, and configuration tests.
2. Loading `manifest.json` as a temporary Firefox add-on produces no manifest errors.
3. In blacklist mode with `example.com`, a non-listed HTTPS page animates and `example.com` does not.
4. In whitelist mode with `example.com`, only that host and its subdomains animate; an empty list disables all sites.
5. Each of the three animation IDs can be selected and is removed after the configured duration.
6. A custom valid `cubic-bezier()` curve changes the progress interpolation; invalid curves are rejected by the settings page.
7. Theme color is read only from a matching `meta[name="theme-color"]`; pages without it use neutral fallbacks.
8. Rapid switching skips an animation when enabled and below the threshold.
9. Performance mode keeps the animation visible while using 30 fps state sampling.
10. Protected browser pages, extension pages, and non-HTTP(S) documents fail closed without throwing into the page.
11. Switching to a tab shows the blur on the very first painted frame (no sharp page frame before it). The armed/hidden state contains only `backdrop-filter`; hovering a tab shows a clear thumbnail, not a blurred, tinted, or white one.
12. No overlay ancestor sets `isolation`, `contain`, or `opacity`. The wipe reveals sharp page content behind its erase front and holds the display refresh rate; the contract effect shrinks the blur core from the border inward.
13. Skipping an animation (rapid switch, disabled setting, filtered site) leaves the page unblurred: the armed preset must be disarmed on every early return.

## 7. Known platform boundaries

- Firefox switches the active document before an extension can reliably coordinate a true outgoing-tab/incoming-tab cross-fade. This framework animates the newly visible page; it does not promise a live cross-fade between two document surfaces.
- Content scripts cannot run on Firefox-protected browser pages and some special documents.
- Websites can draw above ordinary document layers using browser top-layer features; the overlay is not guaranteed to cover every top-layer UI element.
- The `meta theme-color` element may be added or changed after `document_start`. The current implementation reads it when the animation begins; add a bounded retry only if a target-site test demonstrates that it is necessary.
