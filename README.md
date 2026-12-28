# Plugin PWA · 0.8.0

Add installation, caching and offline access to an existing website with two self-hosted scripts. You can keep your existing navigation, HTML and server. No WordPress plugin, npm installation, build process or hosted service is required to use it.

[Offline guide and configuration](docs/offline.md) · [Client script](dist/plugin-pwa.js) · [Service worker](dist/plugin-pwa-sw.js)

- [Configure shared app pages, extensionless assets and JSON freshness](docs/configuration.md)
- [Install the optional WordPress adapter](integrations/wordpress/README.md) or [download the plugin ZIP](integrations/wordpress/plugin-pwa-wordpress.zip?raw=true)
- [Run a readiness check, inspect offline files and store preferences](docs/utilities.md)
- [Prefetch public links, enable instant navigation and customize the offline screen](docs/navigation.md)
- [Animate a page change or an existing tab router](docs/navigation.md#page-transitions)
- [Generate iOS launch images](#ios-launch-images), [protect offline copies during updates](docs/offline.md#updates) and [cache external images and fonts](docs/offline.md#images-and-fonts-outside-the-app)

## Quick start

Copy the two files from `dist/` into the site's public root over HTTPS. On a public static homepage use the following markup.

```html
<script defer src="/plugin-pwa.js" data-pages="./" data-instant></script>
<p hidden data-pwa-offline role="status">You’re offline.</p>
```

Leave out `data-pages` if the server already marks public HTML with `Cache-Control: public`. Only opt in pages that are safe for everyone. Public assets are cached automatically. Existing `fetch()` calls can use [exact public JSON rules](docs/offline.md#public-apis-and-custom-rules). Private and no-store responses remain excluded. There is no offline form submission or media downloading.

The example uses `data-instant` to open previously saved public pages immediately and refresh them in the background. Omit it if navigation should check the server first. Pages and public data refresh when visitors return to the app. The library leaves the visible page in place.

Approved churches can [reopen Plugin Study offline](docs/offline.md#plugin-study-embeds) with the standard remote embed tag.

## Try the demo

[Field Notes](examples/README.md) is a standalone trail guide with four illustrated trails, local bookmarks, an install button and an offline test. Run `python3 examples/pages.py --serve` and open [the project preview](http://127.0.0.1:8080/plugin-pwa/). The static site for GitHub Pages lives on [the gh-pages branch](https://github.com/plugin-church/plugin-pwa/tree/gh-pages).

## Test the multi-page settings example

From the extracted project folder, run `python3 preview.py` and open [the local demo](http://127.0.0.1:8080/). Choose **Run readiness check** to inspect the saved files. Open the offline guide, mark it as read and disconnect. Follow its link back to settings and reopen the guide offline to see that the preference persisted. The preview server exposes only the demo and the two built scripts. Desktop visitors can use **Install Field Notes**. On mobile the prompt is automatic by default. Browser emulation can preview the interface. Use a real device and HTTPS for final installation checks.

## Add it to a site

Copy both files from `dist/` into the public directory you want to install. Serve them as JavaScript over HTTPS. Pick a directory that already has a working landing page. Add this tag to the shared page head. Use a classic script with `defer`.

```html
<script defer src="/plugin-pwa.js"></script>
```

For an app at `/app/`, put both files in that directory and use `src="/app/plugin-pwa.js"`. The app starts there and uses that URL for its stable ID and scope. The script stays inactive outside its scope and inside embedded frames. A normal static file host works.

**Already have a linked manifest?** Keep it. The install UI can run with just the client script in that case. Add `data-cache="on"` for runtime caching if no other worker owns the scope. Plugin PWA keeps your manifest and leaves unrelated workers in place. Remove any duplicate install prompt before enabling automatic prompts.

**Already have a service worker without a manifest?** The library skips registration if another worker has an overlapping scope. Provide an ordinary manifest link to use the install UI without changing your worker. Inspect the browser console for setup warnings.

## Customize the experience

```html
<script defer src="/app/plugin-pwa.js"
        data-name="Field Notes"
        data-icon="/images/field-notes.png"
        data-background="#164c43"
        data-description="A pocket guide to the outdoors."
        data-install-description="Add Field Notes to your home screen to open it in one tap."
        data-prompt="auto"
        data-delay="1600"></script>
```

| Attribute | Behavior |
| --- | --- |
| `data-prompt` | `auto` offers the prompt on mobile at most once per tab session. `manual` waits for an explicit action. `off` disables the UI and keeps manifest setup. |
| `data-delay` | Milliseconds after setup before the automatic offer, default 1600. The offer waits for a visible document and skips active dialogs and text entry. |
| `data-name`, `data-short-name` | Override the generated app label. Defaults to application-name, og:site_name or hostname so navigating to an article will not rename the app. |
| `data-theme` | Optional six-digit hex override for the browser bars. By default the client reads the CSS background of the body over the root element at startup, with white as the fallback. |
| `data-background` | Six-digit hex launch background for the manifest and default icon and iOS artwork. Defaults to an explicit theme option, then the original theme-color meta tag, then dark teal. |
| `data-accent` | Six-digit hex color for install controls. Defaults to an explicit theme option or the launch color. |
| `data-icon` | Same-origin image, preferably square and at least 512 px. Relative paths resolve from the app scope. Falls back to a linked site icon or an initial. |
| `data-revision` | Change this when replacing the icon at the same URL to regenerate the cached PNGs. |
| `data-description` | Short public description for the generated manifest and install dialog. |
| `data-transition` | Optional [page transition](docs/navigation.md#page-transitions) for instant view swaps. Choose `fade`, `lift`, `slide` or `off`. Existing routers can call `PluginPWA.transition(view)` directly. |
| `data-iphone-guide` | Opt in to four steps with inline icons and a toolbar arrow on iPhone Safari. Set to `false` to disable. |
| `data-install-description` | Optional invitation text on dialog layouts that show it. |
| `data-scope`, `data-worker` | Override the default script directory and adjacent worker URL. Both resolve relative to the script. The worker must be in the scope directory or an ancestor on the same origin. |

The generated manifest uses `theme_color` for the browser bars and `background_color` for the launch screen. Plugin PWA sets a single unqualified `theme-color` meta tag to match the bars. Sites with an existing manifest or media-specific theme tags keep control of their own tags. For an app painted on a wrapper, gradient or image, set `data-theme` to the solid color at the screen edges.

### iOS launch images

On iPhone and iPad the client generates portrait and landscape PNGs at the screen’s pixel dimensions. It adds two `apple-touch-startup-image` links with orientation media queries. This works independently of the install dialog and runtime cache. Existing launch images take precedence. No extra script, image pack or server endpoint is required.

By default the artwork comes from the same-origin app icon or a linked site icon, centered on the launch background. Without a site icon, the client can read an icon and background color from a same-origin linked manifest. If no image loads, it draws the site’s initial. To use different launch artwork, add these optional settings to the same script tag.

```html
<script defer src="/app/plugin-pwa.js"
        data-splash-icon="/images/launch-mark.png"
        data-splash-color="#164c43"
        data-splash-size="144"></script>
```

- Use a same-origin image and a six-digit hex color. The artwork fits inside a square whose side defaults to 144 CSS pixels, adjustable from 32 to 320. The original proportions are preserved.
- The client reuses saved PNGs from local storage when available. Changes in screen size, pixel density, name, icon URL or theme trigger regeneration. Change `data-revision` when replacing artwork or manifest settings at the same URL. Generation still works if storage is blocked.
- Use `data-splash="off"` to disable generation. `await PluginPWA.splash.ready` returns true if the client supplied launch links. A strict content security policy must allow the image sources and PNG data URLs. This result cannot confirm which image the OS displays.
- For a site with an existing generator, run only one. Verify both orientations with a new Home Screen installation on real hardware before rollout.

### Optional controls

Include these wherever your site normally shows app settings. The library binds the controls automatically and hides them when installation is detected. Use a regular button so visitors can reopen the guide after dismissal. The reminder checkbox is independent of the manual button.

```html
<button type="button" data-pwa-install aria-haspopup="dialog">Install</button>
<label data-pwa-reminder-row>
  <input type="checkbox" data-pwa-reminders>
  Show install reminders
</label>
```

The browser's install confirmation requires a user action. If a native installation flow is unavailable, visitors can use platform-specific instructions. The fallback guide supports dragging down, closing with Escape, reduced motion and returning focus to the button. The default dialog includes localized instructions. The fallback guide text is English.

### iPhone Safari guide

Add `data-iphone-guide` to the client script or set `install.iphoneGuide: true` in the [configuration](docs/configuration.md). A manual Install button opens the guide directly. An automatic invitation still uses the bundled installer and opens the guide when the visitor chooses **Add to Home Screen**. This optional guide is in English. Leave the option off to keep the original localized instructions.

The four steps sit at the top so visitors can read ahead. Inline icons identify Share, View More and Add to Home Screen. Readers can skip View More if the actions are already visible. The final step points to **Add** in the top right. **I don’t see Share** changes the directions for a hidden toolbar or compact menu. Safari controls the real toolbar and Share sheet. The arrow is an approximate hint in portrait and the native menu may cover the entire page. The small **Text** and **Pictures** switch at the bottom lets testers compare both layouts. Each yellow box marks a control to tap in Safari. The arrow uses the install accent and bounces gently while the guide is visible. It stays still when reduced motion is enabled. The guide starts with pictures when all four steps fit. In picture view each number sits beside a Safari illustration. Look for the circular down arrow above **View More**. The illustrations work offline. Screen readers get the full instructions in either view. Switching views stays local and does not submit feedback.

### Optional JavaScript

Run after the deferred script has initialized. The return value from `show()` indicates that an offer was opened. It does not confirm installation.

```js
const {manifestURL} = await PluginPWA.ready;
await PluginPWA.install.show();
PluginPWA.install.setReminders(false);
PluginPWA.install.refresh(); // Synchronize controls inserted by a page builder.
```

Listen on `document` for `plugin-pwa:prompt` (detail.type is `component`, `guide` or `iphone`), `plugin-pwa:installed` and `plugin-pwa:warning`. Installation detection depends on browser signals. A user who installed from a different browser or opens a regular tab may still see the prompt. Session dismissal and reminder preferences rely on available browser storage.

### Readiness and local data

```js
const report = await PluginPWA.audit();
console.table(report.checks);
const saved = await PluginPWA.storage.get('guide-read', false);
await PluginPWA.storage.set('guide-read', true);
```

Use `PluginPWA.diagnostics()` for a local session summary. Preferences and progress live in a separate, scope-specific IndexedDB database. They survive HTTP cache updates and clearing. See the [API guide](docs/utilities.md) for optional expiration, error handling and the limits of a readiness check.

## How the standalone manifest works

The page saves a generated manifest and two PNG icons in a scope-specific Cache Storage entry. The worker claims the page. The script waits until the correct worker controls the document before adding a manifest link. Requests from that page for the following exact GET paths are handled by the worker, relative to the app scope.

- `manifest.webmanifest`
- `plugin-pwa-192.png`
- `plugin-pwa-512.png`

Reserve these paths for the library. Runtime caching is separate from these three installation resources. The [offline guide](docs/offline.md) covers caching strategies, expiration, refresh, events and safety limits. Keep the same public settings on every page in the scope.

If another browser process, crawler or device requests a generated URL directly, it may receive a 404. For a public URL that works outside the controlling worker, link a physical or server-generated manifest with publicly hosted icons from the start. Existing linked manifests remain authoritative. Browser storage can be cleared or evicted.

## Verification and maintenance

The package includes the built scripts, editable source, a loopback demo and tests. The bundled [pwa-install component](https://github.com/khmyznikov/pwa-install) is pinned at 0.7.0. Its browser bundle and notices are included locally. No runtime CDN request is needed. Third-party notices are in `vendor/NOTICES.txt` and the built client script. Keep those notices with any redistribution.

- For local development, `python3 build.py` produces readable scripts in `dist/` using only Python. The build inlines the guide styles and the local vendor bundle.
- For a release, run `npm ci --ignore-scripts` and then `npm run build` from the repository root. This minifies the two scripts with the pinned Terser version, retains third-party notices, and builds the matching WordPress ZIP and Pages demo. Node and Terser are build tools only.
- Run `python3 tests/performance.py` with Python Playwright and Chromium to report raw and gzipped script sizes and check storage operations. It measures an 80-file batch and an offline worker restart using an instrumented temporary copy of the demo.
- The optional tests require Python Playwright and Chromium. Run `python3 tests/pages.py`, `python3 tests/install.py`, `python3 tests/iphone.py`, `python3 tests/offline.py`, `python3 tests/release.py`, `python3 tests/navigation.py`, `python3 tests/utilities.py`, `python3 tests/compatibility.py`, `python3 tests/transitions.py` and `python3 tests/splash.py`. Set `CHROMIUM` to use a local browser binary. Set `ENGINES=chromium,webkit` with both engines installed to run the iPhone guide, transition and splash tests in both. Set `TEST_FONT` to a local TTF file to test font decoding if DejaVu Sans is unavailable.
- To test an upgrade from 0.2.0, 0.3.0, 0.4.0, 0.5.0, 0.6.0, 0.6.1, 0.6.2, 0.6.3, 0.7.0, 0.7.1, 0.7.2, 0.7.3, 0.7.4, 0.7.5 or 0.7.6, run `python3 tests/upgrade.py /path/to/previous/dist` with the previous release’s two files.
- Before a rollout, check a fresh iPhone Safari tab and Android Chrome tab over HTTPS. Confirm the icon, name and launch URL after adding the app. Then dismiss the guide, disable reminders and reopen it from the manual button. Verify installed mode hides both controls. Check for conflicts with theme code and any existing installer.
- For removal, clear runtime data with `PluginPWA.cache.clear()` before removing the loader. Unregister only its worker for that scope and remove its scoped caches and IndexedDB if retiring the application. Keep unrelated registrations and site data intact.

Automated tests simulate mobile screens and inspect decoded PNGs, browser storage and real service workers. Native installation and startup still need a device check.
