# Readiness checks and local app data

These APIs are part of the normal client script. Use them after the deferred script loads. Both work with a linked manifest, including sites where another worker handles caching.

## Check readiness

Run this from the page or browser console. The demo also has a **Run readiness check** button.

```js
const {status, checks, diagnostics} = await PluginPWA.audit();
console.table(checks);
if (status !== 'pass') {
  console.log(diagnostics.cache?.missingPaths, diagnostics.warnings);
}
```

The status is the worst result across the checks. Each check has an `id`, `status` (`pass`, `warn` or `fail`) and plain-text `message`. Use the ID in code. Render messages as text. A failure describes the current browser and the app’s offline setup. An install-only site will report missing offline support by design.

| Check | What to review |
| --- | --- |
| `secure`, `viewport` | Use a secure context and device-width viewport. |
| `manifest`, `launch`, `display` | Check the name, start URL, app and manifest scopes and display mode. |
| `icons`, `splash` | Check both saved PNGs for a generated manifest, or the declared sizes in a linked manifest. On Apple mobile devices, check startup image links when enabled. |
| `worker`, `storage` | Verify worker control and a real IndexedDB transaction. |
| `cache`, `start`, `resources` | Verify the active policy, unexpired launch page, explicit precache list, loader and detected in-scope scripts and styles against the saved responses. |
| `updates` | Check for a waiting worker or deferred content upgrade. |

The audit reads a generated manifest locally. For a linked manifest it makes a same-origin GET without credentials or redirects. An external or unreachable manifest cannot be verified. It does not download linked icons or follow links in saved HTML. Include dependencies needed for other pages in the precache list. The app itself can still depend on live services.

A pass describes the files available at that moment. Test a cold start in airplane mode and install from real devices before rollout. The check cannot predict storage eviction or guarantee a native install prompt. On a slow first visit, wait for `PluginPWA.cache.ready` before checking again.

## Inspect the current session

```js
const report = await PluginPWA.diagnostics();
console.log(report.version, report.worker, report.cache);
```

This lighter check uses the app scope as its launch URL. It does not fetch a manifest or start an update. It reports connectivity, installed mode, worker control, pending updates, feature settings, browser storage estimates when available and up to five recent library warnings. Storage estimates cover the whole origin. Runtime cache bytes cover only indexed, unexpired responses in this app. The cache summary can be null when unavailable. It includes up to ten missing paths with query strings removed.

Both calls run on demand and return results to the caller. They send no telemetry. They never include values from the developer storage API. Review paths and warnings before sharing a report.

## Store preferences and progress

`PluginPWA.storage` is a promise-based IndexedDB key-value store. Each app scope has its own database. Access is lazy and independent of service worker control. Examples include a favorite series, guide completion or a recent selection.

```js
const store = PluginPWA.storage;
await store.set('reading', {chapter: 4, page: 12});
const progress = await store.get('reading', {chapter: 1, page: 1});
await store.set('last-search', 'trails', {ttl: 15 * 60 * 1000});

const saved = await store.has('reading');
const keys = await store.keys();
await store.delete('last-search');
```

Keys are non-empty strings of at most 512 characters. Values can be structured-cloneable objects, dates, maps, blobs or primitives. `get` returns its optional fallback for a missing or expired key. An existing `false`, `0` or `null` remains unchanged. TTL is a positive integer in milliseconds. Expired records are removed when accessed or listed.

A write finishes when its IndexedDB transaction commits. Catch errors when storage is blocked or full, or when a value cannot be cloned. Leave the rest of the page usable and communicate when a change was not saved.

- `PluginPWA.cache.clear()` removes saved HTTP responses and keeps app values.
- `PluginPWA.storage.clear()` deletes all developer keys in this scope and keeps saved pages and installation resources.
- A release change preserves app values. Clearing browser data or device eviction can remove them. Keep important records elsewhere.
- Scopes separate keys for convenience. Scripts on the same origin can access browser storage. Avoid secrets and sensitive form data. On shared devices, remove account-specific progress on sign-out or use anonymous settings only.
