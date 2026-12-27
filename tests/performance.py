"""Count storage calls in an isolated demo worker. No timing thresholds or production probes."""
import gzip
import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import sys
import tempfile
import threading
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'examples'))
from pages import build

# This prefix only touches the temporary worker. Scope the IDB counters to
# the entries store, excluding configuration reads and app data.
probe = """
'use strict';
let counts = {};
function countCalls(proto, name, store) {
    const original = proto[name];
    proto[name] = function(...args) {
        if (!store || this.name === store) counts[name] = (counts[name] || 0) + 1;
        return original.apply(this, args);
    };
}
for (const name of ['get','getAll','put']) countCalls(IDBObjectStore.prototype, name, 'entries');
countCalls(CacheStorage.prototype, 'open');
self.addEventListener('message', event => {
    if (event.data !== 'test:counts') return;
    event.ports[0].postMessage(counts);
    counts = {};
});
"""
def counts(page):
    return page.evaluate("""() => new Promise((resolve,reject) => {
        const {port1,port2} = new MessageChannel();
        const timer = setTimeout(()=>reject(Error('No worker response')),5000);
        port1.onmessage = e => { clearTimeout(timer); port1.close(); resolve(e.data); };
        navigator.serviceWorker.controller.postMessage('test:counts',[port2]);
    })""")

class Handler(SimpleHTTPRequestHandler):
    def log_message(self,*args):
        pass

with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
    site = Path(tmp)/'plugin-pwa'
    build(site)
    scripts = [path.read_bytes() for path in site.glob('plugin-pwa*.js')]
    print('Combined script bytes',sum(map(len,scripts)),
          'gzip',sum(len(gzip.compress(data,compresslevel=9,mtime=0)) for data in scripts))
    worker = site/'plugin-pwa-sw.js'
    worker.write_text(probe + worker.read_text())
    for i in range(80):
        (site/f'{i}.css').write_text('body{color:green}')
    server = ThreadingHTTPServer(('127.0.0.1',0),partial(Handler,directory=tmp))
    threading.Thread(target=server.serve_forever,daemon=True).start()
    browser = pw.chromium.launch(executable_path=os.environ.get('CHROMIUM'))
    try:
        page = browser.new_page()
        page.goto(f'http://127.0.0.1:{server.server_port}/plugin-pwa/')
        page.wait_for_selector('#status[data-state=ready]',timeout=10000)
        counts(page)
        result = page.evaluate("""PluginPWA.cache.precache(Array.from({length:80},(_,i)=>i+'.css'))""")
        batch = counts(page)
        assert len(result['saved']) == 80 and not result['skipped'], result
        assert batch.get('getAll',0) <= 1 and batch.get('get',0) == 0, batch
        assert batch.get('open',0) <= 1, batch
        print('PASS no per-file metadata reads or cache opens during bulk save',batch)

        session = page.context.new_cdp_session(page)
        session.send('ServiceWorker.enable')
        session.send('ServiceWorker.stopAllWorkers')
        page.context.set_offline(True)
        assert page.evaluate("""async () => {
            for (const file of ['0.css','79.css','0.css']) {
                if (await (await fetch(file)).text() !== 'body{color:green}') return false;
            }
            return true;
        }""")
        restarted = counts(page)
        assert restarted.get('getAll') == 1 and not restarted.get('get'), restarted
        print('PASS one metadata read after worker restart, repeated offline hits',restarted)
    finally:
        browser.close()
        server.shutdown()
        server.server_close()
