# Plugin PWA · Install preview 0.1.0

Add an install prompt to an existing website using a classic browser script. This preview handles the install experience, app metadata and icons. You can keep your existing navigation, HTML and server. No WordPress plugin, npm installation, build process or hosted service is required to use it.

## Try the demo

From the extracted project folder, run `python3 preview.py` and open [the local demo](http://127.0.0.1:8080/). The preview server exposes only the demo and the two built scripts. Desktop visitors can use **Install Field Notes**. On mobile the prompt is automatic by default. Browser emulation can preview the interface. Use a real device and HTTPS for final installation checks.

## Add it to a site

Copy both files from `dist/` into the public directory you want to install. Serve them as JavaScript over HTTPS. Pick a directory that already has a working landing page. Add this tag to the shared page head. Use a classic script with `defer`.

```html
<script defer src="/plugin-pwa.js"></script>
```

For an app at `/app/`, put both files in that directory and use `src="/app/plugin-pwa.js"`. The app starts there and uses that URL for its stable ID and scope. The script stays inactive outside its scope and inside embedded frames. A normal static file host works.

**Already have a linked manifest?** Keep it. The install UI can run with just the client script in that case. Plugin PWA leaves the linked manifest and existing service worker in place. Remove any duplicate install prompt before enabling automatic prompts.

**Already have a service worker without a manifest?** The library skips registration if another worker has an overlapping scope. Provide an ordinary manifest link to use the install UI without changing your worker. Inspect the browser console for setup warnings.

## Customize the experience

```html
<script defer src="/app/plugin-pwa.js"
        data-name="Field Notes"
        data-icon="/images/field-notes.png"
        data-theme="#164c43"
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
| `data-theme` | Six-digit hex theme color. Defaults to the theme-color meta tag or a built-in dark teal. |
| `data-icon` | Same-origin image, preferably square and at least 512 px. Relative paths resolve from the app scope. Falls back to a linked site icon or an initial. |
| `data-revision` | Change this when replacing the icon at the same URL to regenerate the cached PNGs. |
| `data-description` | Short public description for the generated manifest and install dialog. |
| `data-install-description` | Optional invitation text on dialog layouts that show it. |
| `data-scope`, `data-worker` | Override the default script directory and adjacent worker URL. Both resolve relative to the script. The worker must be in the scope directory or an ancestor on the same origin. |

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

### Optional JavaScript

Run after the deferred script has initialized. The return value from `show()` indicates that an offer was opened. It does not confirm installation.

```js
const {manifestURL} = await PluginPWA.ready;
await PluginPWA.install.show();
PluginPWA.install.setReminders(false);
PluginPWA.install.refresh(); // Synchronize controls inserted by a page builder.
```

Listen on `document` for `plugin-pwa:prompt` (detail.type is `component` or `guide`), `plugin-pwa:installed` and `plugin-pwa:warning`. Installation detection depends on browser signals. A user who installed from a different browser or opens a regular tab may still see the prompt. Session dismissal and reminder preferences rely on available browser storage.

## How the standalone manifest works

The page saves a generated manifest and two PNG icons in a scope-specific Cache Storage entry. The worker claims the page. The script waits until the correct worker controls the document before adding a manifest link. Requests from that page for the following exact GET paths are handled by the worker, relative to the app scope.

- `manifest.webmanifest`
- `plugin-pwa-192.png`
- `plugin-pwa-512.png`

Reserve these paths for the library. All other requests pass through. The preview caches only those three generated resources. Offline pages, feeds, private data, form handling and push notifications are outside this release. Keep the same public settings on every page in the scope.

If another browser process, crawler or device requests a generated URL directly, it may receive a 404. For a public URL that works outside the controlling worker, link a physical or server-generated manifest with publicly hosted icons from the start. Existing linked manifests remain authoritative. Browser storage can be cleared or evicted.

## Verification and maintenance

The package includes the built scripts, editable source, a loopback demo and tests. The bundled [pwa-install component](https://github.com/khmyznikov/pwa-install) is pinned at 0.7.0. Its browser bundle and notices are included locally. No runtime CDN request is needed. Third-party notices are in `vendor/NOTICES.txt` and the built client script. Keep those notices with any redistribution.

- Rebuild the two scripts after editing `src/` with `python3 build.py`. The build inlines the guide styles and the local vendor bundle.
- The optional tests require Python Playwright and Chromium. Run `python3 tests/install.py`. To choose a local browser binary, set `CHROMIUM` to its absolute path.
- Before a rollout, check a fresh iPhone Safari tab and Android Chrome tab over HTTPS. Confirm the icon, name and launch URL after adding the app. Then dismiss the guide, disable reminders and reopen it from the manual button. Verify installed mode hides both controls. Check for conflicts with theme code and any existing installer.
- For removal, take the script out of the site. Unregister only its own worker for that scope and remove its own cache if retiring the generated resources. Keep unrelated registrations and site data intact.

This is an installation preview. Automated tests exercise Chromium with simulated mobile environments. They do not confirm native mobile installation or subsequent operating-system updates.
