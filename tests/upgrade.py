"""Optional compatibility check. Pass the 0.2.0, 0.3.0, 0.4.0, 0.5.0, 0.6.0, 0.6.1, 0.6.2, 0.6.3, 0.7.0, 0.7.1, 0.7.2, 0.7.3, 0.7.4, 0.7.5, 0.7.6 or 0.7.7 dist directory as the first argument."""
import os
import re
import sys
import threading
from pathlib import Path
from playwright.sync_api import sync_playwright
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from preview import preview

old = Path(sys.argv[1])
old_client = (old/'plugin-pwa.js').read_text()
current = Path(__file__).resolve().parents[1]/'dist'
version = re.search(r'\d+\.\d+\.\d+', (current/'plugin-pwa.js').read_text().splitlines()[0])[0]
is_current = f'PluginPWA.version==="{version}"'
with preview() as (server,folder), sync_playwright() as pw:
    def deploy(source):
        for script in ['plugin-pwa.js','plugin-pwa-sw.js']:
            (folder/script).write_bytes((source/script).read_bytes())
            if source == old: os.utime(folder/script, (1000000000,1000000000))
    deploy(old)
    (folder/'index.html').write_text("""<!doctype html><title>Library</title>
        <link rel="stylesheet" href="./core.css">
        <script defer data-instant data-cache-version="before" data-pages="./" data-prompt="off" src="./plugin-pwa.js"></script>""")
    css = folder/'core.css'
    css.write_text('body{color:teal}')
    threading.Thread(target=server.serve_forever,daemon=True).start()
    base='http://127.0.0.1:'+str(server.server_port)+'/'
    browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM'))
    ctx=browser.new_context()
    ctx.set_default_timeout(9000)
    def visit():
        t=ctx.new_page()
        t.goto(base)
        t.evaluate('PluginPWA.cache.ready')
        return t
    try:
        t=visit()
        assert t.evaluate('PluginPWA.cache.enabled') and not t.evaluate(is_current)
        assert t.evaluate('PluginPWA.cache.info().then(i=>i.count)')==3
        deploy(current)
        index=folder/'index.html'
        index.write_text(index.read_text().replace('data-cache-version="before"', 'data-cache-version="after"'))
        t.evaluate("""async () => {
            const reg = await navigator.serviceWorker.ready;
            await reg.update();
        }""")
        t.wait_for_function('navigator.serviceWorker.ready.then(reg=>!!reg.waiting)')
        assert not t.evaluate(is_current)
        print('PASS worker update waits for the previous window to close')
        ctx.new_page()  # Keep the browser open without another controlled page.
        t.close()
        # The first navigation waits for the activating worker to claim the scope.
        css.unlink()
        t=visit()
        assert t.locator('script[data-cache-version]').get_attribute('data-cache-version')=='after'
        assert t.evaluate('PluginPWA.update.deferred')
        assert t.evaluate("PluginPWA.cache.info().then(i=>i.count)") == 3
        assert t.evaluate("caches.match('./plugin-pwa.js').then(r=>r.text())")==old_client
        print('PASS migration preserves the previous loader and cached page on failed dependency')
        ctx.set_offline(True)
        offline=visit()
        assert offline.title()=='Library' and not offline.evaluate(is_current)
        assert offline.evaluate('getComputedStyle(document.body).color')=='rgb(0, 128, 128)'
        offline.close()
        # Reconnecting can precede recovery of the actual origin.
        t.evaluate("""document.addEventListener('plugin-pwa:update:deferred',()=>{
            window.retryObserved=true;
        },{once:true})""")
        ctx.set_offline(False)
        t.wait_for_function('window.retryObserved')
        css.write_text('body{color:navy}')
        t.wait_for_function('!PluginPWA.update.deferred')
        ctx.set_offline(True)
        updated=visit()
        assert updated.evaluate(is_current) and updated.evaluate('PluginPWA.cache.enabled')
        assert updated.evaluate('PluginPWA.cache.info().then(i=>i.version)')=='after'
        assert updated.evaluate('getComputedStyle(document.body).color')=='rgb(0, 0, 128)'
        print('PASS automatic recovery and offline restart with the new version')
    finally:
        browser.close()
        server.shutdown()
