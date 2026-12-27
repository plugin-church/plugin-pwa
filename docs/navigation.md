# Faster links and offline screens

Use both files from `dist/` and the same configuration across the app. These features are optional. Ordinary links keep working without JavaScript. No router or build step is required.

## Public links

For an app served at `/app/`, declare only pages that show the same public content to everyone. Use exact, canonical paths including trailing slashes.

```html
<script defer src="/app/plugin-pwa.js"
        data-pages="./ ./guide/ ./about/"
        data-prefetch="intent"
        data-navigation="instant"></script>
```

- `data-prefetch="intent"` warms a page on keyboard focus, primary pointer press or a hover lasting at least 90 ms. `viewport` also schedules visible links when idle. Omit this option to disable automatic prefetching.
- Only `data-pages` and exact `kind: "page"` rules qualify. The worker applies the [cache policy](offline.md) to anonymous requests. Credentials, unsafe paths, query strings, fragments, cross-site links, downloads, alternate windows and unlisted pages stay out of speculation. Never list links that change server state.
- Automatic prefetching attempts up to six different destinations per view and runs at most two jobs at once. Viewport work gets half the budget. The client skips speculation while hidden, offline or on a reported 3G or slower connection or Data Saver. A browser without connection information still uses the budget.
- Place `data-pwa-prefetch="off"` on a link or container to skip speculation. Use `data-pwa-ignore` to keep normal browser navigation as well. For an explicit request, `await PluginPWA.prefetch('./guide/')` returns a boolean. This call respects page rules, connectivity and concurrency limits. It does not count toward automatic attempts.
- Listen for `plugin-pwa:prefetch` on `document` and inspect `event.detail.url` and `event.detail.saved`. Use `data-precache` for required offline pages. Speculation is best effort.

## Instant navigation

With `data-navigation="instant"`, an approved saved page opens immediately while the worker refreshes its copy. This works with full browser navigations, including sites without shared layouts. The broader `data-instant` setting also covers other eligible cached pages.

For an instant content swap, add one matching `main` element per compatible page. Keep everything outside it shared and use root-relative links in shared navigation.

```html
<nav><a href="/app/">Home</a> <a href="/app/guide/">Guide</a></nav>
<main data-pwa-view="public">
  <h1>Field guide</h1>
  <p>Explore the local trails.</p>
</main>
```

The client updates the title, URL, history and focus, then dispatches `plugin-pwa:navigate` with `detail.url` and `detail.back` (true for history traversal). Use delegated event handlers or this event to initialize new content. The shared layout remains mounted. Back and Forward can restore a saved view.

Only use this for trusted, static, UTF-8 content. The app must own its history. Matching pages need the same view name, language, head apart from title, body attributes and shared scripts and styles. Pages with forms, inline handlers, custom elements, embedded content or scripts in the view take the ordinary navigation path. So do missing copies, responses over 1 MiB, pages with a Content Security Policy response header and destinations whose saved HTML takes over 220 ms to read. Leave page builders and scripts that need a fresh document on full-page navigation.

## Offline screen

When a public navigation fails without a saved copy, the worker serves a retry screen at the original URL with HTTP status 503. Customize it with plain text and a six-digit button color.

```html
<script defer src="/app/plugin-pwa.js"
        data-pages="./"
        data-offline-title="You’re off the trail"
        data-offline-message="This guide hasn’t been saved on this device."
        data-offline-retry="Try again"
        data-offline-color="#164c43"></script>
```

For a complete design, use `data-offline-page="./offline.html"`. This declares a public page inside the app, adds it to the precache list and makes it required in future upgrades. Serve it as a cacheable, self-contained HTML file. It appears under the failed URL, so use root-relative assets and an empty link target (`href=""`) to retry. Avoid the app loader and server-dependent scripts on this page. If the file is absent or expired, the text screen remains available.

## JavaScript settings

Define these before loading the client. Script attributes override the corresponding values.

```js
window.PluginPWAConfig = {
  caching: {
    rules: ['./', './guide/', './about/'].map(match => ({match, kind: 'page'})),
    prefetch: 'intent',
    prefetchLimit: 6, // 0–20
    navigation: 'instant',
    offline: {
      title: 'You’re offline',
      message: 'Check your connection to open this page.',
      retry: 'Reconnect',
      color: '#164c43',
      page: './offline.html' // Optional public fallback file
    }
  }
};
```
