# TabFade (扉的页)

[中文](./README.zh-CN.md) / [English](./README.md)

Every time you switch tabs, the newly shown page plays an entrance animation, so the switch is no longer a hard, instant cut.

Blur, wipe and contract all operate only on the extension's own overlay; the page itself is never modified.

## Download Links


![Comparison of blur, wipe and clear states](store/01-blur-progression.png)

## Three animations

| Effect | Behaviour |
| --- | --- |
| **Blur Reveal** | The new page comes into focus from a blur, with no white veil or other cover — only the blur radius falling to 0. |
| **Angular Wipe** | A soft-edged mask wipes the blur away at a configured angle; the wiped area becomes readable immediately, and a faint light band follows the wipe front. |
| **Blur Contract** | The blur is clipped into a circular core that contracts from all sides toward the centre; the page clears from the edges inward while the residual blur fades out. |

All three share the same duration and easing curve, so switches never feel uneven.

## Compatibility

- Firefox 109 and later
- Chromium 102+ browsers (Microsoft Edge, Google Chrome)

## Installation

### Firefox

Signed version:

Local trial:

1. Open `about:debugging#/runtime/this-firefox`
2. Click "Load Temporary Add-on"
3. Select `manifest.json` in the extracted directory


### Edge / Chrome

Store version: <pending>

Local trial: download the zip from Releases and extract it, open `edge://extensions` (or `chrome://extensions`), turn on "Developer mode", click "Load unpacked", and select the extracted directory.

## Usage

Click the TabFade icon in the toolbar to open the popup and make sure the switch reads "Animations on". No page refresh is needed.

Click "Open detailed settings" to adjust:

| Setting | Default | Description |
| --- | --- | --- |
| Animation type | Blur | Blur / Wipe / Contract |
| Animation duration | 350 ms | 80–1500 ms |
| Initial blur radius | 24 px | 0–30 px |
| Wipe angle | 35° | Wipe effect only |
| Wipe light-band intensity | 85% | Wipe effect only |
| Animation curve | `cubic-bezier(0.22, 1, 0.36, 1)` | Presets or custom cubic-bezier |
| Site filter | Blocklist, empty list | Blocklist = don't animate on these sites; allowlist = animate only on listed sites |
| Skip on rapid switching | On, 160 ms | Rapid repeated switches do not stack animations |
| Animation refresh-rate cap | Follow display | Cap to 60 / 90 / 120 / 144 fps |
| Performance-first mode | Off | Custom sample rate and blur-radius cap |

## Permissions and privacy

The extension requests two kinds of permissions, both used only for the animation itself:

- `storage`: saves the settings above locally.
- Access to all HTTP / HTTPS websites: injects the animation layer into pages and reads the page's `meta[name="theme-color"]` as the light-band colour.

**No data is collected or uploaded**, and there are no network requests. See [PRIVACY.md](./PRIVACY.md) for details.

## Known limitations

- This is an **entrance animation** for the new page, not a true cross-fade between two pages. The browser's native tab-switch timing cannot be fully controlled by an extension, so the old page is not seen fading out.
- Firefox internal pages, add-on store pages and other protected pages do not allow content scripts, so tab switches there have no animation.
- If a site's theme colour is inserted dynamically after page load, that switch falls back to a neutral colour.
- Performance-first mode reduces the overhead of the extension's animation layer; it does not affect the page's own rendering resolution or refresh rate.

## Development

```text
.
├── manifest.json
├── shared.js            settings schema, domain matching, easing curves
├── background.js        tab activation messages and rapid-switch detection
├── content.js           overlay and the three animations
├── options/             detailed settings page
├── popup/               toolbar popup
├── icons/               icons (including SVG sources)
├── _locales/            English and Chinese messages
├── scripts/             packaging scripts
├── store/               store screenshots
└── tests/               unit tests
```

## License

[MIT](./LICENSE)
