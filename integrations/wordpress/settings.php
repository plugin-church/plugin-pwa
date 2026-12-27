<?php
namespace PluginPWA\WordPress;

defined('ABSPATH') || exit;

function sanitize_settings($input) {
    $old = settings();
    if (!is_array($input)) return $old;
    $raw = trim((string) ($input['path'] ?? ''));
    $path = trim($raw, '/');
    if ($raw !== '/' && (!preg_match('~^[A-Za-z0-9_-]+(?:/[A-Za-z0-9_-]+)*$~D', $path) ||
        preg_match('~^(wp-admin|wp-includes|wp-content|wp-json)(/|$)~i', $path))) {
        add_settings_error(OPTION, 'scope', 'Enter an app folder such as app/ or use / for the entire site.');
        return $old;
    }
    $out = [
        'enabled' => !empty($input['enabled']),
        'public_start' => !empty($input['public_start']),
        'path' => $path === '' ? '' : $path . '/',
        'prompt' => in_array($input['prompt'] ?? '', ['manual','off','auto'], true) ? $input['prompt'] : 'auto',
        'splash' => ($input['splash'] ?? '') === 'icon' ? 'icon' : 'logo',
    ];
    foreach (['primary','accent'] as $key) {
        $out[$key] = color($input[$key] ?? '');
        if (!empty($input[$key]) && !$out[$key]) {
            add_settings_error(OPTION, $key, 'Enter hex colors like #164c43 or leave the fields empty.');
            return $old;
        }
    }
    return $out;
}

add_action('admin_init', function () {
    register_setting(OPTION, OPTION, ['type'=>'array','sanitize_callback'=>__NAMESPACE__ . '\\sanitize_settings']);
});
add_action('admin_menu', function () {
    add_options_page('Plugin PWA', 'Plugin PWA', 'manage_options', 'plugin-pwa', __NAMESPACE__ . '\\settings_page');
});

function settings_page() {
    if (!current_user_can('manage_options')) return;
    $value = settings();
    $brand = branding();
    ?>
    <div class="wrap">
        <h1>Plugin PWA</h1>
        <p>Use your site identity and global colors for the install prompt and mobile launch screen. Browser bars follow the page background.</p>
        <form action="options.php" method="post">
            <?php settings_fields(OPTION); ?>
            <h2>App location</h2>
            <table class="form-table" role="presentation">
                <tr><th>Enable</th><td><label>
                    <input type="checkbox" name="plugin_pwa_wordpress[enabled]" value="1" <?php checked($value['enabled']); ?>>
                    Load Plugin PWA in the selected folder
                </label></td></tr>
                <tr><th><label for="ppwa-path">App folder</label></th><td>
                    <code><?php echo esc_html(home_url('/')); ?></code>
                    <input id="ppwa-path" name="plugin_pwa_wordpress[path]" value="<?php echo esc_attr($value['path'] ?: '/'); ?>" required>
                    <p class="description">Use an existing public page. Enter / only if the app should cover the entire site. Check for an existing service worker first.</p>
                </td></tr>
                <tr><th>Offline access</th><td><label>
                    <input type="checkbox" name="plugin_pwa_wordpress[public_start]" value="1" <?php checked($value['public_start']); ?>>
                    Save the public start page for offline use
                </label>
                    <p class="description">Only enable this for a page that is identical for all visitors. Private and no-store responses remain excluded.</p>
                </td></tr>
                <tr><th><label for="ppwa-prompt">Installation</label></th><td>
                    <select id="ppwa-prompt" name="plugin_pwa_wordpress[prompt]">
                    <?php foreach (['auto'=>'Offer on mobile','manual'=>'Install button only','off'=>'Hide installation prompts'] as $id=>$label) : ?>
                        <option value="<?php echo esc_attr($id); ?>" <?php selected($value['prompt'], $id); ?>><?php echo esc_html($label); ?></option>
                    <?php endforeach; ?>
                    </select>
                </td></tr>
            </table>
            <h2>Branding</h2>
            <p><?php echo esc_html($brand['name']); ?> · Leave color fields empty to follow your Elementor or WordPress palette.</p>
            <table class="form-table" role="presentation">
                <tr><th>Site artwork</th><td>
                    <?php foreach (['icon'=>'App icon','logo'=>'Site logo'] as $key=>$label) : ?>
                        <div style="display:inline-grid;gap:8px;margin-right:24px">
                            <strong><?php echo esc_html($label); ?></strong>
                            <?php if ($brand[$key]) : ?>
                                <img src="<?php echo esc_url($brand[$key]); ?>" style="object-fit:contain;max-width:190px;height:64px;background:#eee;padding:8px" alt="">
                            <?php else : ?>No local image found<?php endif; ?>
                        </div>
                    <?php endforeach; ?>
                    <p class="description">Use a square site icon for installation. Existing linked manifests retain their own icons and colors.</p>
                </td></tr>
                <tr><th><label for="ppwa-art">Launch artwork</label></th><td>
                    <select id="ppwa-art" name="plugin_pwa_wordpress[splash]">
                        <option value="logo" <?php selected($value['splash'],'logo'); ?>>Site logo</option>
                        <option value="icon" <?php selected($value['splash'],'icon'); ?>>App icon</option>
                    </select>
                </td></tr>
                <?php foreach (['primary'=>'Launch background','accent'=>'Install controls'] as $key=>$label) : ?>
                    <tr><th><label for="ppwa-<?php echo esc_attr($key); ?>"><?php echo esc_html($label); ?></label></th><td>
                        <span aria-hidden="true" style="display:inline-block;vertical-align:middle;width:28px;height:28px;border:1px solid #ddd;border-radius:6px;background:<?php echo esc_attr($value[$key] ?: $brand[$key]); ?>"></span>
                        <input id="ppwa-<?php echo esc_attr($key); ?>" name="plugin_pwa_wordpress[<?php echo esc_attr($key); ?>]" value="<?php echo esc_attr($value[$key]); ?>" placeholder="<?php echo esc_attr($brand[$key]); ?>" maxlength="7" size="10">
                        Detected <code><?php echo esc_html($brand[$key]); ?></code>
                    </td></tr>
                <?php endforeach; ?>
            </table>
            <?php submit_button(); ?>
        </form>
    </div>
    <?php
}
