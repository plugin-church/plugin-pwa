"""Exercise the exact static build under a GitHub Pages project path."""
import os
import sys
import tempfile
import threading
from pathlib import Path
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from functools import partial
from playwright.sync_api import sync_playwright

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'examples'))
from pages import build

class Pages(SimpleHTTPRequestHandler):
    disconnected=False
    def log_message(self,*args):
        pass
    def end_headers(self):
        self.send_header('Cache-Control','max-age=600')
        self.send_header('Vary','Accept-Encoding')
        super().end_headers()
    def handle_one_request(self):
        if self.disconnected:
            self.close_connection=True
            return
        super().handle_one_request()

def snapshot(label):
    if os.environ.get('SCREENSHOTS'):
        page.screenshot(path=str(Path(os.environ['SCREENSHOTS'])/(label+'.png')))

with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
    site=Path(tmp)/'plugin-pwa'
    build(site)
    server=ThreadingHTTPServer(('127.0.0.1',0),partial(Pages,directory=tmp))
    threading.Thread(target=server.serve_forever,daemon=True).start()
    base=f'http://127.0.0.1:{server.server_port}/plugin-pwa/'
    browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM'))
    ctx=browser.new_context(viewport={'width':390,'height':844},has_touch=True)
    errors=[]
    requests=[]
    ctx.on('request',lambda r:requests.append(r.url))
    ctx.on('weberror',lambda e:errors.append(str(e.error)))
    ctx.set_default_timeout(10000)
    def open_app(path=''):
        page=ctx.new_page()
        page.goto(base+path)
        page.wait_for_selector('#status[data-state=ready], #status[data-state=offline]')
        return page
    try:
        page=open_app()
        assert page.evaluate('navigator.serviceWorker.ready.then(r=>r.scope)')==base
        manifest=page.evaluate("fetch('./manifest.webmanifest').then(r=>r.json())")
        assert manifest['start_url']==base and manifest['scope']==base,manifest
        assert manifest['background_color']=='#17463b' and manifest['theme_color']=='#faf9f4',manifest
        assert page.locator('meta[name="theme-color"]').get_attribute('content')==manifest['theme_color']
        assert page.evaluate('getComputedStyle(document.documentElement).backgroundColor')=='rgb(250, 249, 244)'
        print('PASS browser bars match the page and launch screen uses the green brand color')
        assert page.evaluate("PluginPWA.audit().then(r=>r.status)")=='pass'
        print('PASS scoped worker, generated manifest, launch URL and offline audit on nested static host')
        for name,w,h in [('narrow',320,568),('desktop',1280,800),('mobile',390,844)]:
            page.set_viewport_size({'width':w,'height':h})
            page.wait_for_timeout(320)
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
            snapshot(name)
        page.evaluate("document.addEventListener('plugin-pwa:prompt',e=>window.offer=e.detail.type)")
        assert not page.locator('pwa-install').count()
        page.locator('header [data-pwa-install]').click()
        page.wait_for_function('!!window.offer')
        if page.evaluate('window.offer')=='guide':
            page.locator('#close-sheet').click()
        else:
            page.locator('pwa-install').evaluate('el=>el.hideDialog()')
        print('PASS manual installation prompt from the demo header')
        page.locator('[data-open=lake]').click()
        page.wait_for_selector('dialog[open]')
        page.locator('dialog [data-save]').click()
        page.wait_for_selector('dialog [aria-pressed=true]')
        page.keyboard.press('Escape')
        page.locator('nav a[href="#saved"]').click()
        page.wait_for_selector('#collection [data-open=lake]')
        print('PASS responsive layouts, trail details and saving a bookmark')
        page.close()
        Pages.disconnected=True
        ctx.set_offline(True)
        page=open_app('#saved')
        assert page.locator('#status').inner_text()=='Offline'
        page.locator('#collection [data-open=lake]').click()
        assert page.locator('dialog h2').inner_text()=='Mirror Lake'
        page.locator('dialog .close').click()
        page.locator('#collection [data-save=lake]').click()
        page.wait_for_selector('#empty')
        assert page.reload().from_service_worker
        assert page.url==base+'#saved'
        page.wait_for_selector('#empty')
        assert page.locator('#collection button').count()==0
        page.locator('nav a[href="#check"]').click()
        page.locator('#audit').click()
        page.wait_for_selector('#checks .pass')
        assert page.locator('#checks li:not(.pass)').count()==0
        snapshot('checks')
        print('PASS disconnected reopen, browser reload, persisted edits, navigation and offline checks')
        Pages.disconnected=False
        ctx.set_offline(False)
        page.wait_for_selector('#status[data-state=ready]')
        assert not errors,errors
        external=[r for r in requests if r.startswith('http') and not r.startswith(base)]
        assert not external,external
        print('PASS reconnect and no out-of-scope HTTP requests')
    finally:
        browser.close()
        server.shutdown()
