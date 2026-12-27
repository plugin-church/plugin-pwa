"""Offline loopback tests for the built files. Emulation checks UI only."""
import json
import shutil
import os
from pathlib import Path
import sys
import threading
from playwright.sync_api import sync_playwright

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from preview import preview

ios = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
android = 'Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Mobile Safari/537.36'
errors = []
with preview() as (server, folder), sync_playwright() as p:
    base = 'http://127.0.0.1:' + str(server.server_port) + '/'
    threading.Thread(target=server.serve_forever,daemon=True).start()
    browser = p.chromium.launch(executable_path=os.environ.get('CHROMIUM'),args=['--no-proxy-server'])
    demo = (folder/'index.html').read_text().replace('data-delay="1600"','data-delay="760"')
    (folder/'index.html').write_text(demo)
    guide=folder/'guide.html'
    guide.write_text(guide.read_text().replace('data-delay="1600"', 'data-delay="760"'))
    def start(agent=ios,init='',path='',width=390):
        tab = browser.new_page(viewport={'width':width,'height':844},has_touch=True,is_mobile=bool(agent),user_agent=agent)
        tab.set_default_timeout(5200)
        tab.on('pageerror',lambda error:errors.append(str(error)))
        tab.add_init_script("""window.offers = [];
          document.addEventListener('plugin-pwa:prompt', e => window.offers.push(e.detail.type));
          Object.defineProperty(navigator,'maxTouchPoints',{configurable:true,value:5});""" + init)
        tab.goto(base+path)
        tab.evaluate("PluginPWA.ready")
        return tab
    def no_offer(tab):
        tab.wait_for_timeout(1050)
        assert tab.evaluate("offers.length===0 && !document.querySelector('dialog[open]')"),tab.evaluate('offers')
    try:
        page = start()
        api = page.context.new_cdp_session(page)
        api.send('Page.enable')
        manifest = api.send('Page.getAppManifest')
        assert manifest['manifest']['name']=='Field Notes' and not manifest['errors'],manifest
        assert manifest['url']==base+'manifest.webmanifest'
        page.wait_for_function("offers[0]==='component'")
        assert page.locator('pwa-install').evaluate("e=>!e.isDialogHidden && e.isAppleMobilePlatform")
        assert page.get_by_text('Add to Home Screen',exact=True).first.is_visible()
        print('PASS first-visit manifest and automatic Apple guide')
        page.context.set_offline(True)
        assert page.evaluate("""async () => {
          const m = await (await fetch('/manifest.webmanifest')).json();
          for (const icon of m.icons) {
            const data=await (await fetch(icon.src)).blob();
            if((await createImageBitmap(data)).width !== parseInt(icon.sizes))return false;
          }
          return m.icons.length === 2 && m.id === location.origin+'/';
        }""")
        page.context.set_offline(False)
        print('PASS service worker returns the generated manifest and both PNG icons without a network')
        page.evaluate("document.querySelector('pwa-install').hideDialog()")
        page.reload()
        page.evaluate("PluginPWA.ready")
        no_offer(page)
        page.locator('[data-pwa-install]').click()
        assert page.evaluate("offers.join()==='component'")
        page.evaluate("window.dispatchEvent(new Event('appinstalled'))")
        assert page.locator('[data-pwa-install]').is_hidden()
        assert page.locator('[data-pwa-reminder-row]').is_hidden()
        assert not page.evaluate("PluginPWA.install.show()")
        page.close()
        print('PASS dismissal, manual reopening, installation and hidden controls')
        page = start(android, "Object.defineProperty(navigator,'install',{value:undefined});")
        page.evaluate("""() => {
            const e = new Event('beforeinstallprompt', {cancelable:true});
            e.platforms=['web'];e.prompt=()=>{window.called=true;};
            e.userChoice=Promise.resolve({outcome:'accepted', platform:'web'});
            window.dispatchEvent(e);
        }""")
        page.wait_for_function("offers[0]==='component'")
        assert not page.evaluate('!!window.called')
        page.locator('pwa-install button.install:visible').first.click()
        page.wait_for_function('!!window.called')
        page.close()
        print('PASS Android simulated native prompt requires an explicit tap')
        page = start(ios, "Object.defineProperty(navigator,'maxTouchPoints',{value:1});Object.defineProperty(navigator,'install',{value:undefined});",width=320)
        page.locator('input[data-pwa-reminders]').uncheck()
        no_offer(page)
        page.reload()
        page.evaluate("PluginPWA.ready")
        no_offer(page)
        assert not page.locator('input[data-pwa-reminders]').is_checked()
        page.locator('[data-pwa-install]').click()
        assert page.locator('dialog[open]').is_visible()
        assert 'In Safari' in page.locator('#sheet-body').inner_text()
        assert page.locator('dialog').evaluate("d=>d.scrollWidth===d.clientWidth")
        page.get_by_role('button',name='Maybe later').click()
        page.locator('dialog').wait_for(state='hidden')
        assert page.evaluate("document.activeElement.matches('[data-pwa-install]')")
        page.locator('[data-pwa-install]').click()
        page.wait_for_timeout(420)
        head=page.locator('.sheet-head').bounding_box()
        x,y = head['x']+30,head['y']+18
        page.mouse.move(x,y); page.mouse.down(); page.mouse.move(x,y+156,steps=8); page.mouse.up()
        page.locator('dialog').wait_for(state='hidden')
        page.close()
        print('PASS mobile guide at 320px, dismissal, focus restoration, drag, persistent opt-out')
        for init in ["Object.defineProperty(navigator,'standalone',{value:true});",
                     "navigator.getInstalledRelatedApps=async()=>[{platform:'webapp',url:location.origin+'/manifest.webmanifest'}];"]:
            page=start(ios,init)
            no_offer(page)
            assert page.locator('[data-pwa-install]').is_hidden()
            page.close()
        print('PASS installed display and matching related app suppress prompts')
        page = start(None)
        no_offer(page)
        page.get_by_text('Available offline').wait_for()
        page.evaluate('window.retained=true')
        assert page.evaluate("PluginPWA.prefetch('guide.html')")
        page.locator('a.row').click()
        page.wait_for_function("document.title.endsWith('Offline guide')")
        assert page.evaluate('window.retained')
        page.context.set_offline(True)
        page.locator('a.row').click()
        page.wait_for_function("document.title.endsWith('App settings')")
        assert page.evaluate('window.retained')
        page.reload()
        page.get_by_text('You’re offline').wait_for()
        page.get_by_text('Available offline').wait_for()
        page.close()
        print('PASS desktop stays quiet and demo reloads offline')
        (folder/'manual.html').write_text(demo.replace('data-delay="760"', 'data-prompt="manual"'))
        page=start(path='manual.html')
        no_offer(page)
        assert page.evaluate("PluginPWA.install.show()")
        page.close()
        (folder/'off.html').write_text(demo.replace('data-delay="760"', 'data-prompt="off"'))
        page=start(path='off.html')
        assert not page.evaluate("PluginPWA.install.show()")
        assert page.locator('pwa-install').count()==0
        page.close()
        print('PASS manual and disabled modes')
        page=start(android, "Object.defineProperty(navigator,'install',{value:undefined});",path='manual.html')
        assert not page.locator('pwa-install').count()
        page.evaluate("""() => {
            const e=new Event('beforeinstallprompt',{cancelable:true});
            e.platforms=['web']; e.prompt=()=>{window.calls=(window.calls||0)+1};
            e.userChoice=Promise.resolve({outcome:'accepted',platform:'web'});
            window.dispatchEvent(e);
            if (!e.defaultPrevented) throw Error('lost prompt');
        }""")
        assert not page.locator('pwa-install').count()
        page.locator('[data-pwa-install]').click()
        page.wait_for_function("offers.includes('component')")
        assert not page.evaluate('!!window.calls')
        page.locator('pwa-install button.install:visible').first.click()
        page.wait_for_function('window.calls===1')
        page.close()
        print('PASS deferred Android installer retains the native prompt until an explicit install tap')
        sub = folder/'reader'
        sub.mkdir()
        for part in ['plugin-pwa.js','plugin-pwa-sw.js','demo.css','demo.js']:
            shutil.copyfile(folder/part,sub/part)
        (sub/'index.html').write_text(demo.replace('Field Notes','Town Library'))
        page=start(ios,path='reader/')
        assert page.evaluate("PluginPWA.ready")['manifestURL']==base+'reader/manifest.webmanifest'
        m=page.evaluate("fetch('/reader/manifest.webmanifest').then(r=>r.json())")
        assert m['name']=='Town Library' and m['scope']==base+'reader/' and m['start_url']==m['id']==m['scope']
        assert page.evaluate("navigator.serviceWorker.getRegistration('/').then(r=>!r)")
        page.close()
        print('PASS subdirectory install, scope, app name, launch URL and stable ID')
        page=start(ios, "Object.defineProperty(navigator,'maxTouchPoints',{value:1});Object.defineProperty(navigator,'install',{value:undefined});")
        page.wait_for_function("offers[0]==='guide'")
        page.evaluate("""() => {
            const e=new Event('beforeinstallprompt',{cancelable:true});
            e.platforms=['web'];window.dispatchEvent(e);
        }""")
        page.wait_for_function("offers[1]==='component'")
        assert page.locator('dialog[open]').count()==0
        page.close()
        print('PASS delayed native availability replaces an open guide')
        # An existing brand meta tag supplies the launch color. The page surface
        # can change between visits without changing the app identity or icon.
        def colors(tab):
            return tab.evaluate("""fetch('/manifest.webmanifest').then(r=>r.json()).then(m=>
                [m.theme_color,m.background_color,document.querySelector('meta[name=theme-color]').content])""")
        template = """<!doctype html><meta name="theme-color" content="#265356">
            <style>html{background:#eeeeee} body{background:var(--surface)}</style>
            <script defer src="/plugin-pwa.js" data-prompt="off"></script><body></body>"""
        (folder/'colors.html').write_text(template)
        (folder/'dark.html').write_text(template.replace('html{','html{--surface:#24252a;'))
        page=start(android,path='colors.html')
        assert colors(page)==['#eeeeee','#265356','#eeeeee']
        page.goto(base+'dark.html')
        page.evaluate('PluginPWA.ready')
        assert colors(page)==['#24252a','#265356','#24252a']
        page.close()
        print('PASS Android browser color follows root and body CSS across visits, keeping launch branding')
        (folder/'custom.webmanifest').write_text(json.dumps({'name':'Existing site','short_name':'Existing','id':'/','start_url':'/'}))
        (folder/'existing.html').write_text(demo.replace(demo[demo.index('data-pages='):demo.index('src="./plugin-pwa.js"')],'').replace('<head>', '<head><link rel="manifest" href="/custom.webmanifest">'))
        page=start(path='existing.html')
        assert page.locator('link[rel=manifest]').count()==1
        assert page.locator('meta[name=theme-color]').get_attribute('content')=='#f6f7f2'
        assert page.evaluate('PluginPWA.ready')['manifestURL']==base+'custom.webmanifest'
        assert page.evaluate("navigator.serviceWorker.getRegistrations().then(x=>x.length)") == 0
        page.close()
        (folder/'adopt.html').write_text(demo.replace('<head>', '<head><link rel="manifest" href="/custom.webmanifest">'))
        page=start(path='adopt.html')
        assert page.evaluate("PluginPWA.ready")['manifestURL']==base+'custom.webmanifest'
        page.evaluate("PluginPWA.cache.ready")
        assert page.evaluate("PluginPWA.cache.enabled")
        assert page.locator('link[rel=manifest]').count()==1
        page.close()
        print('PASS explicit caching with existing manifest')
        (folder/'foreign.js').write_text("self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));")
        (folder/'other.html').write_text('<!doctype html><title>Existing worker</title>')
        page=browser.new_page()
        page.goto(base+'other.html')
        page.evaluate("navigator.serviceWorker.register('/foreign.js').then(()=>navigator.serviceWorker.ready)")
        page.goto(base)
        assert page.evaluate("PluginPWA.ready")['manifestURL'] is None
        assert page.evaluate("navigator.serviceWorker.controller.scriptURL.endsWith('/foreign.js')")
        assert page.locator('link[rel=manifest]').count()==0
        page.close()
        print('PASS existing manifest respected and unrelated worker left in place')
        assert not errors, errors
    finally:
        browser.close()
        server.shutdown()
