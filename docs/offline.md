# Offline and caching guide

Use the same settings on every page in an app scope. The two files in `dist/` are everything a site needs. The worker handles eligible browser requests, including normal `fetch()` calls. The library leaves `window.fetch` untouched.

## Static site

For a public app that starts at `/app/`, put both scripts in that folder and include this in each page.

```html
<script defer src="/app/plugin-pwa.js"
        data-pages="./ ./about/"
        data-precache="./ ./about/"
        data-cache-version="1"></script>
<p data-pwa-offline hidden role="status">You’re offline. Showing saved content.</p>
```

- `data-pages` marks exact public HTML paths that may lack a `Cache-Control: public` response header. Use space-separated paths relative to the scope or root-relative paths inside it. Keep the trailing slash when the canonical URL has one.
- `data-precache` requests copies during startup. Include additional CSS, fonts, images and scripts for pages people should open before visiting them. The worker does not crawl links, parse dependencies from prefetched HTML or follow redirects.
- `data-cache-version` changes the offline content version. Changing policy or version clears the old runtime cache and starts warming the new one. Keep it stable between releases.
- `data-pwa-offline` is optional. The library toggles the element using the browser’s connectivity signal. A slow network or an individual HTTP failure can still use a fallback while that signal says online.

On a plain installation the worker saves eligible static assets, plus anonymous HTML that explicitly declares itself public. On the first visit the worker can only intercept requests after it gains control. The client asks it to warm the current page and up to 48 asset candidates from the initial markup, skipping lazy images. A same-origin static server without explicit public HTML headers needs the `data-pages` setting for offline page reloads.

Wait for `PluginPWA.cache.ready` after the deferred script loads, then inspect the cache before testing in airplane mode. A fresh device needs an online visit first. The browser can evict site storage.

## Public APIs and custom rules

Place configuration **before** the deferred script. This example serves a public page and a JSON endpoint under the same app directory. An exact rule opts the route into offline storage. A page in `data-pages` gets a network-first rule unless an explicit rule overrides it.

```html
<script>
window.PluginPWAConfig = {
  caching: {
    version: '2',
    timeout: '1500ms',
    maxEntries: 100,
    maxBytes: 26214400,
    precache: ['./', './library-data'],
    rules: [
      {match: './', kind: 'page', strategy: 'network-first'},
      {match: './library-data', kind: 'json',
       strategy: 'stale-while-revalidate', maxAge: '5m', maxStale: '24h'},
      {match: './cover.webp', kind: 'asset',
       strategy: 'cache-first', maxAge: '1d', maxStale: '7d'}
    ]
  }
};
</script>
<script defer src="/app/plugin-pwa.js"></script>
```

After the worker takes control, existing code can continue using `fetch('/app/library-data')`. Public JSON rules use anonymous network requests. Declare only endpoints that have the same public representation for everyone. A request that explicitly includes credentials, authorization, an X-prefixed header, range, or a no-store policy bypasses these rules. A site needing both private and public variants should use separate URLs.

A background refresh updates the stored copy. A page that has already rendered data can listen for `plugin-pwa:cache:update` and decide how to display changes. Avoid refetch loops, especially on network-first routes. For time-sensitive information such as a live broadcast, show a saved timestamp and verify current status before declaring it live.

### Policy reference

| Strategy | With a saved response | On a transient failure |
| --- | --- | --- |
| `cache-first` | Use a fresh copy, then try the network when it expires | Use the saved copy within the stale window |
| `network-first` | Try the network, then use a saved copy at the timeout while the network request finishes | Use the saved copy within the stale window |
| `stale-while-revalidate` | Use a fresh copy immediately. After freshness expires, return it and refresh in the background | Keep the previous copy within the stale window |

| Kind | Default strategy | Fresh duration | Extra stale window |
| --- | --- | --- | --- |
| HTML page | Network first | 5 minutes for warming | 1 day |
| Static asset | Cache first | 1 day | 30 days |
| Explicit JSON rule | Stale while revalidating | 5 minutes | 1 day |

Use integer milliseconds or whole durations such as `500ms`, `30s`, `5m`, `2h` or `1d`. A shorter server max-age bounds freshness. A zero maxStale disables the extra stale window. A zero timeout disables the timed race. The default timeout is 1.8 seconds and applies when a saved response exists. Network errors and HTTP 408, 429 and 5xx preserve the last usable copy. An offline navigation without one gets a small retry screen. A JSON request without a usable response fails normally.

The runtime holds up to 100 entries and 25 MiB of decoded response bodies by default. Configure up to 500 entries and 100 MiB. Single items over 5 MiB are skipped. Oldest saved items are evicted first. These limits exclude the manifest, icons and storage overhead. Cache Storage holds responses. IndexedDB tracks rules, timestamps and byte counts per app scope. The worker uses anonymous background requests for page and asset copies. The first visit or a revalidation can therefore involve an extra GET. Only use safe, read-only routes.

### Exclusions

- Only same-origin GET requests inside the app directory are eligible. Scope the worker narrowly. The default asset list covers common script, CSS, image and font formats. Exact version query parameters named v, ver, version or hash are supported on assets.
- The worker skips common WordPress admin and login paths, account and checkout paths, sensitive query strings, range requests, cross-origin resources and submissions. A denylist cannot recognize every site's private routes. Mark private responses correctly and keep sensitive paths out of the rules.
- The worker rejects private, no-store, no-cache and mandatory revalidation responses, unsupported Vary headers, attachments, redirects, error responses, malformed JSON and mismatched content types. A failed refresh cannot guarantee immediate removal from devices that are offline. Use short expiry windows for content that can be withdrawn.
- Use `pages: false` or `assets: false` to disable the corresponding automatic classification. Explicit rules still apply. Use `data-cache="off"` to disable runtime caching while retaining the virtual manifest when needed.
- An existing manifest by itself keeps the install-only behavior. Add `data-cache="on"` or configure caching to enable the worker with an existing manifest. If a different worker already owns the scope, the library leaves it alone. Do not run competing workers in overlapping scopes.

## Client controls

Call after the deferred script loads. All cache operations are scoped to this app.

```js
const {saved, skipped} = await PluginPWA.cache.ready;
const {count, bytes, entries} = await PluginPWA.cache.info();
await PluginPWA.cache.precache(['./about/']);
await PluginPWA.cache.refresh('./library-data');
await PluginPWA.cache.clear();
```

- `PluginPWA.cache.enabled` reports whether the worker has accepted the policy. The ready result describes individual warm attempts. The info result lists retained entries after pruning.
- `refresh()` without arguments refreshes saved pages and JSON. This also runs on reconnect. `clear()` removes runtime content and its metadata. It preserves generated installation resources, preferences and other applications' storage.
- Listen on `document` for `plugin-pwa:cache:ready`, `plugin-pwa:cache:update`, `plugin-pwa:online`, `plugin-pwa:offline` and `plugin-pwa:warning`. Update details include `url`, `time` in epoch milliseconds, and `kind`. Updates signal a successful save, including a refresh that returned identical content.
- An updated service worker uses the standard browser lifecycle. Close old tabs and reopen to activate a waiting version. When upgrading from the install preview, the old worker cannot answer cache requests until the new version takes control.

## WordPress integration

Choose a narrow app path if the rest of the site uses a different worker. Serve these two scripts directly over HTTPS. Check existing PWA and optimization plugins for conflicts. WordPress often sends private or no-store headers on dynamic endpoints. An explicit cache rule still respects those headers. If the app needs an offline feed, supply a separate public projection that excludes cookies, nonces, private posts, form values and personalized markup. Keep private headers on protected routes. Use a normal GET for the public projection. Pages, third-party video playback and form submissions that require a live external service still need a connection.

## Acceptance test

1. Open the demo using `python3 preview.py`. Wait for **Available offline**.
2. Disconnect and reload. Confirm the settings and offline message still appear.
3. Reconnect. Inspect `PluginPWA.cache.info()` in the console, then visit an uncached page offline to check the retry screen.
4. Test real public endpoints and their headers before enabling them. Verify that signing out, switching users and removing public content never reveals a personalized response.
