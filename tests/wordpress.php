<?php
/**
 * Run with a disposable WordPress installation and the packaged adapter active.
 * Pass its absolute wp-load.php as the only argument. No Elementor plugin needed.
 */
namespace {
    if (PHP_SAPI !== 'cli' || empty($argv[1])) exit(1);
    $_SERVER['HTTP_HOST'] = 'localhost';
    $_SERVER['SERVER_PROTOCOL'] = 'HTTP/1.1';
    $_SERVER['REQUEST_URI'] = '/';
    require $argv[1];
    require_once ABSPATH . 'wp-admin/includes/template.php';
    require_once dirname(__DIR__) . '/integrations/wordpress/settings.php';
    function verify($ok, $message) { if (!$ok) throw new Exception($message); }
    verify(function_exists('PluginPWA\\WordPress\\config'), 'Activate the adapter in the test site first.');
    verify(!class_exists('Elementor\\Plugin'), 'Run without Elementor. The test injects its kit fixture.');
}
namespace PluginPWA\WordPress {
    $opts = ['enabled'=>true,'path'=>'reader/','prompt'=>'manual'];
    add_filter('pre_option_plugin_pwa_wordpress', function () use (&$opts) {return $opts;});
    add_filter('theme_mod_custom_logo', function () {return 84;});
    add_filter('image_downsize', function ($old, $id) {
        return $id===84 ? [home_url('/logo.png'),800,200,false] : $old;
    }, 10, 2);
    add_filter('get_site_icon_url', function () {return home_url('/square.png');});
    $options = config();
    verify($options['icon'] === home_url('/square.png') && $options['splash']['icon'] === home_url('/logo.png'), 'Fallback artwork');
    verify($options['install']['prompt']==='manual' && !isset($options['caching']), 'Default caching');
    verify(!local_image('https://cdn.example.org/logo.png') && !color('url(image.png)'), 'Untrusted branding');
    echo "PASS WordPress site icon and custom logo without Elementor\n";
}
namespace Elementor {
    if (!class_exists(__NAMESPACE__ . '\\Plugin')) {
        class Plugin {public static $instance;}
    }
    Plugin::$instance = (object) ['kits_manager'=>new class {
        public function get_current_settings() {
            return [
                'site_logo'=>['url'=>home_url('/horizontal.png')],
                'site_favicon'=>['url'=>home_url('/favicon.png')],
                'system_colors'=>[
                    ['_id'=>'primary','color'=>'#114A51'],
                    ['_id'=>'accent','color'=>'#287C8A'],
                ],
                'unrelated_setting'=>'never expose',
            ];
        }
    }];
    do_action('elementor/loaded');
}
namespace PluginPWA\WordPress {
    $options=config();
    verify(!isset($options['theme']) && $options['background']==='#114a51' && $options['install']['color']==='#287c8a', 'Kit colors');
    verify($options['splash']['icon']===home_url('/horizontal.png') && $options['icon']===home_url('/square.png'), 'Separate logo and icon');
    verify(strpos(wp_json_encode($options),'never expose')===false, 'Kit data leak');
    echo "PASS Elementor kit fixture, logo, primary, accent and explicit field selection\n";
    $opts=sanitize_settings(['enabled'=>true,'path'=>'/test/app/','primary'=>'#abc','splash'=>'icon','public_start'=>true]);
    $options=config(['install'=>['color'=>'#090909']]);
    verify($options['background']==='#aabbcc' && $options['install']['color']==='#090909' && $options['splash']['icon']===$options['icon'], 'Overrides');
    verify($options['caching']['precache']===['./'], 'Public start');
    $rules = [['match'=>'./library-data']];
    $custom = config(['caching'=>['rules'=>$rules, 'precache'=>[]], 'install'=>['prompt'=>'off']]);
    verify($custom['caching']===['rules'=>$rules, 'precache'=>[]], 'Lists must replace defaults');
    verify($custom['install']['color']==='#287c8a' && $custom['install']['prompt']==='off', 'Preserve adjacent settings');
    echo "PASS replace cache lists without inheriting unrelated page rules or losing branding\n";
    verify(sanitize_settings(['path'=>'../unsafe'])===settings(), 'Invalid folder');
    verify(sanitize_settings(['path'=>'wp-admin/'])===settings(), 'Admin folder');
    echo "PASS color, app icon and start page overrides and folder validation\n";
    ob_start(); render(); verify(ob_get_clean()==='', 'Outside scope');
    $_SERVER['REQUEST_URI'] = scope_path().'library/';
    ob_start(); render(['name'=>'</script><script>alert(1)</script>']); render(); $output=ob_get_clean();
    verify(substr_count($output,'plugin-pwa-client')===1 && strpos($output,'</script><script>alert')===false,'Escaping or duplicate client');
    echo "PASS scoped standalone template output, JSON escaping and duplicate prevention\n";
}
