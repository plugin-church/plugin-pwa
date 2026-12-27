<?php
/**
 * Plugin Name: Plugin PWA for WordPress
 * Description: Loads Plugin PWA in a chosen site folder using WordPress and optional Elementor branding.
 * Version: 0.7.3
 * Requires at least: 6.0
 * Requires PHP: 7.4
 * Author: Plugin Church
 * Text Domain: plugin-pwa-wordpress
 */
namespace PluginPWA\WordPress;

defined('ABSPATH') || exit;

const OPTION = 'plugin_pwa_wordpress';
const VERSION = '0.7.3';

function settings() {
    return array_merge([
        'enabled' => false, 'path' => 'app/', 'prompt' => 'auto', 'public_start' => false,
        'primary' => '', 'accent' => '', 'splash' => 'logo',
    ], (array) get_option(OPTION, []));
}

function scope_path() {
    return wp_parse_url(home_url('/' . settings()['path']), PHP_URL_PATH);
}

function request_path() {
    return wp_parse_url(wp_unslash($_SERVER['REQUEST_URI'] ?? ''), PHP_URL_PATH);
}

// Serve the unmodified, local JS files at the app scope. No root worker,
// rewrite flush, generated PHP inside JS, or changes to content cache headers.
function serve_assets() {
    $path = request_path();
    $name = basename((string) $path);
    if (!in_array($name, ['plugin-pwa.js','plugin-pwa-sw.js'], true) ||
        !settings()['enabled'] || $path !== scope_path() . $name) return;
    $file = __DIR__ . '/assets/' . $name;
    if (!is_readable($file)) { status_header(404); exit; }
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    if (!in_array($method, ['GET','HEAD'], true)) {
        status_header(405);
        header('Allow: GET, HEAD');
        exit;
    }
    status_header(200);
    header('Content-Type: application/javascript; charset=UTF-8');
    header('X-Content-Type-Options: nosniff');
    header('Cache-Control: ' . ($name === 'plugin-pwa-sw.js' ? 'no-cache' : 'public, max-age=3600'));
    // A browser checking for worker updates can reuse the exact same bytes.
    $tag = '"' . hash_file('sha256', $file) . '"';
    header('ETag: W/' . $tag);
    $validators = explode(',', wp_unslash($_SERVER['HTTP_IF_NONE_MATCH'] ?? ''));
    foreach ($validators as $candidate) {
        if (in_array(trim($candidate), ['*', $tag, 'W/' . $tag], true)) {
            status_header(304);
            exit;
        }
    }
    if ($method === 'GET') readfile($file);
    exit;
}
add_action('init', __NAMESPACE__ . '\\serve_assets', 1);

function color($value) {
    if (!is_string($value)) return '';
    $hex = sanitize_hex_color(trim($value));
    if (!$hex) return '';
    if (strlen($hex) === 4) $hex = '#' . $hex[1].$hex[1].$hex[2].$hex[2].$hex[3].$hex[3];
    return strtolower($hex);
}

function kit_settings() {
    if (!did_action('elementor/loaded') || !class_exists('\\Elementor\\Plugin')) return [];
    try {
        $manager = \Elementor\Plugin::$instance->kits_manager ?? null;
        if ($manager && is_callable([$manager,'get_current_settings'])) {
            return (array) $manager->get_current_settings();
        }
    } catch (\Throwable $e) {
        // WordPress identity remains available while a kit is being rebuilt.
    }
    return [];
}

function local_image($url) {
    if (!is_string($url) || !$url) return '';
    $url = esc_url_raw($url, ['https','http']);
    $site = wp_parse_url(home_url('/'));
    $image = wp_parse_url($url);
    if (!$image || isset($image['user']) || isset($image['pass'])) return '';
    foreach (['scheme','host','port'] as $part) {
        if (($image[$part] ?? '') !== ($site[$part] ?? '')) return '';
    }
    return $url;
}

function image_setting($setting) {
    if (!is_array($setting)) return '';
    $id = absint($setting['id'] ?? 0);
    return ($id ? local_image(wp_get_attachment_image_url($id, 'full')) : '') ?: local_image($setting['url'] ?? '');
}

function branding() {
    $kit = kit_settings();
    $logo = image_setting($kit['site_logo'] ?? []) ?: image_setting(['id'=>get_theme_mod('custom_logo')]);
    $icon = local_image(get_site_icon_url(512)) ?: image_setting($kit['site_favicon'] ?? []);
    $palette = [];
    if (function_exists('wp_get_global_settings')) {
        $groups = (array) wp_get_global_settings(['color','palette']);
        foreach (['theme','custom'] as $group) {
            foreach ((array) ($groups[$group] ?? []) as $item) {
                $value = color($item['color'] ?? '');
                if ($value && !empty($item['slug'])) $palette[$item['slug']] = $value;
            }
        }
    }
    $colors = [];
    foreach ((array) ($kit['system_colors'] ?? []) as $item) {
        $value = color($item['color'] ?? '');
        if ($value && !empty($item['_id'])) $colors[$item['_id']] = $value;
    }
    $primary = $colors['primary'] ?? $palette['primary'] ?? $palette['brand'] ?? $palette['accent'] ?? $palette['accent-1'] ?? '#20645f';
    $accent = $colors['accent'] ?? $colors['secondary'] ?? $palette['accent'] ?? $palette['secondary'] ?? $palette['accent-2'] ?? $primary;
    return [
        'name' => wp_specialchars_decode(get_bloginfo('name'), ENT_QUOTES),
        'icon' => $icon, 'logo' => $logo, 'primary' => $primary, 'accent' => $accent,
    ];
}

/** Merge named options, but replace ordered lists (including an explicit empty list). */
function merge_config(array $base, array $overrides) {
    foreach ($overrides as $key => $value) {
        $map = is_array($value) && $value && array_keys($value) !== range(0, count($value) - 1);
        $base[$key] = $map && isset($base[$key]) && is_array($base[$key])
            ? merge_config($base[$key], $value) : $value;
    }
    return $base;
}

/** Build neutral browser options. Never expose raw kit data or WP options. */
function config(array $overrides = []) {
    $options = settings();
    $brand = branding();
    $primary = $options['primary'] ?: $brand['primary'];
    $accent = $options['accent'] ?: $brand['accent'];
    $art = $options['splash'] === 'icon' ? $brand['icon'] : $brand['logo'];
    $defaults = [
        'scope' => scope_path(), 'worker' => 'plugin-pwa-sw.js',
        'name' => $brand['name'], 'background' => $primary,
        'install' => ['prompt'=>$options['prompt'], 'color'=>$accent],
        'splash' => ['color'=>$primary, 'icon'=>$art ?: $brand['icon'] ?: $brand['logo']],
    ];
    if ($brand['icon']) $defaults['icon'] = $brand['icon'];
    if ($options['public_start']) {
        $defaults['caching'] = [
            'rules' => [['match'=>'./', 'kind'=>'page']],
            'precache' => ['./'],
        ];
    }
    return merge_config((array) apply_filters('plugin_pwa_config', $defaults), $overrides);
}

/** Also callable from a standalone template that never runs wp_head(). */
function render(array $overrides = []) {
    static $printed = false;
    if ($printed || !settings()['enabled'] || is_admin() || wp_doing_ajax() ||
        (defined('REST_REQUEST') && REST_REQUEST) || isset($_GET['elementor-preview']) ||
        strpos((string) request_path(), scope_path()) !== 0) return;
    $json = wp_json_encode(config($overrides), JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT);
    if (!$json) return;
    $printed = true;
    $src = scope_path() . 'plugin-pwa.js?ver=' . VERSION;
    wp_print_inline_script_tag('window.PluginPWAConfig = ' . $json . ';', ['id'=>'plugin-pwa-config']);
    wp_print_script_tag(['src'=>$src, 'defer'=>true, 'id'=>'plugin-pwa-client']);
}
add_action('wp_head', __NAMESPACE__ . '\\render', 99, 0);

if (is_admin()) require_once __DIR__ . '/settings.php';
