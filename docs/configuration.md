# One configuration for an existing app

Define `window.PluginPWAConfig` before the deferred client loads. This example works with a site’s own HTML, scripts and tab router. The optional [WordPress adapter](../integrations/wordpress/README.md) supplies the same object from PHP.

```html
<script>
window.PluginPWAConfig = {
  scope: '/app/',
  worker: 'plugin-pwa-sw.js',
  name: 'Field Notes',
  shortName: 'Notes',
  description: 'A pocket guide to local trails.',
  background: '#164c43',
  icon: '/art/square.png',
  revision: '2',
  transition: 'slide',
  install: { prompt: 'auto', iphoneGuide: true, delay: 1600, color: '#24695c' },
  splash: { icon: '/art/logo.png', color: '#164c43', size: 144 },
  shell: { url: './', routes: ['home', 'trails', 'saved'] },
  caching: {
    version: '2',
    instant: true,
    pages: false,
    assetRoutes: { script: 'script', style: 'style' },
    precache: ['./notices'],
    rules: [
      { match: './notices', kind: 'json', strategy: 'network-first',
        maxAge: '2m', maxStale: '1d', timeout: '1200ms', freshness: true }
    ]
  }
};
</script>
<script defer src="/app/plugin-pwa.js"></script>
```

Here `background` sets the launch screen color. Omit `theme` to match the CSS page background or specify it to override the browser bar color.

Set `install.iphoneGuide` to `true` for the optional [English iPhone Safari guide](../README.md#iphone-safari-guide). This setting also works with manual installation. A script attribute of `data-iphone-guide="false"` restores the default instructions.

The optional `transition` setting selects a [page transition](navigation.md#page-transitions). With your own tab router, call `PluginPWA.transition(view)` after replacing the content. The helper runs independently of the cache. With built-in instant view swaps it runs automatically when configured.

Only configure features you use. `install: false` disables prompts. `splash: false` disables generated launch images. `caching: false` disables runtime caching. The configuration worker URL resolves from the app scope. Existing script attributes take precedence and retain their script-relative resolution for `data-worker` and `data-scope`. Existing linked manifests continue to define install metadata. For versioned HTML, use a matching `X-Plugin-PWA-Version` header or `data-cache-version` attribute so the worker can recognize releases before JavaScript runs.

## One public document for several tabs

Use `shell` only when the listed paths serve the same public HTML. The worker saves one copy at `shell.url` and serves it for exact navigation aliases with or without a trailing slash. The address bar retains the requested URL so the app can select its tab. Use root-relative or absolute asset links. Keep the app’s own tab handlers and omit the optional content-swap feature. Ordinary API calls, child paths and query strings do not use the alias mapping. Never map a form, account, checkout, redirect or personalized document.

The shell must be cacheable. `pages: false` keeps undeclared pages outside automatic page caching. Only the shell and explicitly declared pages participate. For sites with separate HTML documents, use [ordinary public page rules and navigation](navigation.md) instead.

## Extensionless assets

`assetRoutes` maps exact paths inside the app to a browser destination of `script` or `style`. For example, the above accepts `/app/script?v=42` and `/app/style?ver=1.3`. It verifies JavaScript or CSS response types and permits only version parameters `v`, `ver`, `version` and `hash`. It does not grant access to external scripts or turn arbitrary extensionless URLs into assets. For ordinary .js and .css paths, omit it.

## Current and saved data

Set `freshness: true` on an exact public JSON rule. A controlled request can then identify the source and age of the actual response, including a saved copy returned during an outage.

```js
const response = await fetch('/app/notices');
if (!response.ok) throw new Error('Could not load notices');
const data = await response.json();
function canShowCurrentStatus() {
  const info = PluginPWA.freshness(response);
  return navigator.onLine && info.source === 'network' && !info.stale;
}
```

Recheck when drawing a time-sensitive label and when returning to the app. Use the server’s own event status and expiration time as well. A recent network response alone cannot establish that a broadcast is live. Use a neutral link when uncertain. Playback still requires a connection.

The helper reads headers without consuming the body. It returns `source` (network, cache or unknown), `time` in epoch milliseconds, `age` in milliseconds and `stale`. The time accounts for the HTTP Age header. The shorter of rule freshness and server max-age wins. An unmarked response, including an uncontrolled first visit, reports unknown with null time and age and stale set to true. The JSON body stays unchanged. Opt-in annotation wraps the response, so keep the original request URL if needed.

Use normal GET requests. A fetch using `cache: 'no-store'` explicitly bypasses the worker. The library also respects private, no-cache, no-store and mandatory revalidation headers. Adjust headers only on verified anonymous public documents and assets. This library never changes WordPress content headers. See [offline configuration](offline.md) for policy limits, events and upgrade behavior.
