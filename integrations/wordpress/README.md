# Plugin PWA for WordPress

[Download the installable ZIP](plugin-pwa-wordpress.zip?raw=true) · [Standalone client configuration](../../docs/configuration.md)

This optional plugin reads branding on the server and supplies a normal `window.PluginPWAConfig` object. It includes the two unchanged browser scripts. The core library has no PHP or Elementor dependency. Use the core by itself on other sites.

## Installation

1. Upload the ZIP under **Plugins → Add Plugin → Upload Plugin** and activate it. Frontend loading stays off until you enable it.
2. Open **Settings → Plugin PWA**. Enter an existing public folder such as `app/` relative to the WordPress home URL. Choose `/` only when the whole site should be in scope. Paths must reach WordPress, including requests for the two JavaScript endpoints.
3. Check the detected icon, logo and colors. Choose the splash artwork and install prompt behavior. Blank hex fields keep following site settings.
4. Enable offline startup only for a public start page that is the same for all visitors. The plugin honors server cache restrictions. Check for another service worker, install prompt or splash generator in the folder before enabling the adapter.
5. Enable the plugin for that folder and save. Load the page over HTTPS and run `await PluginPWA.audit()` in the browser console. Test a reload offline and a fresh Home Screen install on iOS and Android.

The plugin serves `plugin-pwa.js` and `plugin-pwa-sw.js` under that folder, so reserve those names. If the host handles .js URLs directly and returns a 404, copy the two files from the ZIP’s assets directory into the public app folder or route those two requests to WordPress. The site must already provide its own landing page. When WordPress serves the scripts, each response includes an ETag. A browser rechecking an unchanged script can receive a 304 response without downloading it again.

For [Plugin Study embeds](../../docs/offline.md#plugin-study-embeds), update the ZIP and keep the existing external Study tag. If Study is on the public start page, enable offline startup there. The church does not need to upload Study scripts to WordPress.

## How branding is selected

| Setting | Automatic source |
| --- | --- |
| App name | WordPress site title |
| Install icon | WordPress site icon, then Elementor site favicon, then the client's normal site icon or initial |
| Launch artwork | Elementor site logo, then WordPress custom logo, then the app icon. The settings page can prefer the app icon instead. |
| Browser bars | Page background from CSS, or a custom `theme` override |
| Launch background | Elementor primary, then the WordPress theme or custom palette, then dark teal |
| Install controls | Elementor accent or secondary, then the WordPress palette or theme color |

Use same-origin artwork. For best results use a 512 px square site icon and a logo with sufficient contrast against the splash background. Only the selected public fields are emitted. Raw kit settings remain on the server. The adapter looks for named palette entries, such as primary, brand, accent and secondary. A linked manifest or existing startup image keeps precedence over generated resources.

The settings page overrides detected colors. The `plugin_pwa_config` filter can adjust the full configuration. Per-template options take precedence over the filter. Named options merge individually. Lists like `rules` and `precache` replace their entire defaults, and `[]` clears a list. Include the public start rule in a custom list if you still need it and have no public shell. If a logo changes at the same URL, set a new `revision` to regenerate saved artwork. Clear page caches after changing the site identity.

## Custom app templates

Most themes call `wp_head()` and require no template changes. For a standalone WordPress template that writes its own head, call the helper there once after enabling the correct folder. Existing public templates can keep their router. Example for an app with extensionless assets and a single public JSON feed:

```php
<?php
if (function_exists('PluginPWA\\WordPress\\render')) {
    \PluginPWA\WordPress\render([
        'shell' => ['url' => './', 'routes' => ['home', 'media', 'updates', 'more']],
        'caching' => [
            'instant' => true,
            'pages' => false,
            'assetRoutes' => ['script' => 'script', 'style' => 'style'],
            'precache' => ['./library-data'],
            'rules' => [[
                'match' => './library-data', 'kind' => 'json',
                'strategy' => 'network-first', 'timeout' => '1200ms',
                'maxAge' => '2m', 'maxStale' => '7d', 'freshness' => true,
            ]],
        ],
    ]);
}
?>
```

Use only endpoints that actually exist and contain public content. Include a JSON endpoint in the precache list only when it should be required for a content upgrade. To supply the same options in a regular theme, use `add_filter('plugin_pwa_config', function ($config) { /* modify $config */ return $config; });`. The helper emits the client once per request. A custom template can also call `\PluginPWA\WordPress\config()` to get the array without printing anything.

For existing apps, keep one worker registration per scope, one install UI and one splash generator. The adapter never unregisters a worker or migrates visitor data. Disabling output does not remove an already registered worker from a device.

## Maintenance

For a release, run `npm ci --ignore-scripts` and then `npm run build` from the repository root. To package the PHP adapter with the current files in `dist/` alone, run `python3 integrations/wordpress/package.py`. To run the optional PHP checks, activate this ZIP in an isolated WordPress test site without Elementor and run `php tests/wordpress.php /path/to/wp-load.php`. The test uses WordPress APIs and a simulated Elementor kit.
