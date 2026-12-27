"""Two real origins, slow startup, failed upgrades, retries and disk persistence."""
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit
import json, os, threading, time

root=Path(__file__).resolve().parents[1]
font=Path(os.environ.get('TEST_FONT','/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'))
log=[]
errors=[]
state={'version':'A','fail':None,'delay':0,'offline':False,'feed':1}
class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args):pass
    def do_GET(self):
        path=urlsplit(self.path).path
        if state['offline']:
            self.close_connection=True
            return
        log.append((path,self.headers.get('Cookie'),self.headers.get('Origin')))
        def send(body,kind='text/html',status=200,cc='public, max-age=300',cors=True):
            if isinstance(body,str):body=body.encode()
            self.send_response(status)
            self.send_header('Content-Type',kind)
            self.send_header('Content-Length',str(len(body)))
            self.send_header('Cache-Control',cc)
            if cors:self.send_header('Access-Control-Allow-Origin','*')
            self.end_headers()
            try:self.wfile.write(body)
            except (BrokenPipeError,ConnectionResetError):pass
        if path==state['fail']:return send('outage',status=503)
        if path in ('/app/plugin-pwa.js','/app/plugin-pwa-sw.js'):
            return send((root/'dist'/path.split('/')[-1]).read_bytes(),'text/javascript')
        if path=='/app/data':
            return send(json.dumps({'feed':state['feed']}),'application/json')
        if path=='/app/core.css':return send('main{color:teal}','text/css')
        if path=='/app/wrong.js':return send('untrusted','application/javascript')
        if path.endswith('.svg'):
            return send('<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"/>','image/svg+xml',
                cc='private, no-store' if path=='/limited.svg' else 'public',cors=path!='/opaque.svg')
        if path.endswith('.ttf'):
            return send(font.read_bytes() if font.exists() else b'font-fixture','font/ttf')
        if path not in ['/app/','/app/other/']:return send('missing',status=404)
        if path=='/app/':time.sleep(state['delay'])
        config={'caching':{'rules':[{'match':'data','maxAge':'1h'}],
            'precache':['./','data',cdn+'/face.ttf',cdn+'/card.svg','/uploads/logo.svg']}}
        return send(f"""<!doctype html><title>Release {state['version']}</title>
        <link rel="stylesheet" href="/app/core.css">
        <script>window.PluginPWAConfig={json.dumps(config)};</script>
        <script defer src="/app/plugin-pwa.js" data-pages="./" data-prompt="off" data-instant
            data-cache-version="{state['version']}" data-asset-origins="{cdn}" data-asset-paths="/uploads/"></script>
        <main>Library</main>""")

def launch():
    c=p.chromium.launch_persistent_context(profile,executable_path=os.environ.get('CHROMIUM'),args=['--no-proxy-server'])
    c.set_default_timeout(6500)
    c.add_init_script("""window.events=[];for(const name of ['cache:refresh','cache:update','update:applied','update:deferred','update:available']){
        document.addEventListener('plugin-pwa:'+name,e=>events.push([name,e.detail]));
    }""")
    return c
def visit(ctx,path=''):
    t=ctx.new_page()
    t.on('pageerror',lambda e:errors.append(str(e)))
    t.goto(base+path)
    t.wait_for_function('!!window.PluginPWA')
    t.evaluate('PluginPWA.cache.ready')
    return t
def info(t):
    return t.evaluate('PluginPWA.cache.info()')
def checkImages(t):
    for path in [cdn+'/card.svg',origin+'/uploads/logo.svg']:
        assert t.evaluate("""async path=>{const img=new Image();img.src=path;await img.decode();return img.naturalWidth}""",path)==24
    if font.exists():
        assert t.evaluate("""async url=>{const f=new FontFace('PublicTest','url('+url+')');await f.load();return f.status}""",cdn+'/face.ttf')=='loaded'
def front(t):
    t.evaluate("""() => {for (const hidden of [true,false]){
        Object.defineProperty(document,'hidden',{value:hidden,configurable:true});
        document.dispatchEvent(new Event('visibilitychange'));
    } delete document.hidden;}""")

with ThreadingHTTPServer(('127.0.0.1',0),Handler) as app, ThreadingHTTPServer(('127.0.0.1',0),Handler) as media, TemporaryDirectory() as profile, sync_playwright() as p:
    for server in [app,media]:threading.Thread(target=server.serve_forever,daemon=True).start()
    origin='http://127.0.0.1:'+str(app.server_port)
    base=origin+'/app/'
    cdn='http://127.0.0.1:'+str(media.server_port)
    ctx=launch()
    try:
        t=visit(ctx)
        saved={e['url'] for e in info(t)['entries']}
        assert {cdn+'/face.ttf',cdn+'/card.svg',origin+'/uploads/logo.svg',base,base+'plugin-pwa.js',base+'core.css',base+'data'} <= saved,saved
        skipped=[cdn+'/limited.svg',cdn+'/opaque.svg',cdn+'/file.js',cdn+'/me.svg?token=mine',
            origin+'/private/face.ttf','https://not-allowed.invalid/card.svg',cdn+'/api']
        assert not t.evaluate("x=>PluginPWA.cache.precache(x)",skipped)['saved']
        assert not any(item[0] in ['/file.js','/me.svg','/api','/private/face.ttf'] for item in log)
        print('PASS approved CORS assets and separate upload folder, rejected private/opaque/unapproved origin/script/API')
        state['offline']=True
        ctx.set_offline(True)
        checkImages(t)
        print('PASS actual image decode and font loading offline' if font.exists() else 'PASS offline image decode and font response storage')
        state['offline']=False
        ctx.set_offline(False)
        t.wait_for_function("events.some(([n,d])=>n==='cache:refresh'&&d.reason==='online')")
        t.close()
        state['delay']=2.4
        fast=ctx.new_page()
        start=time.monotonic()
        fast.goto(base,wait_until='domcontentloaded')
        elapsed=time.monotonic()-start
        assert elapsed<1.1 and fast.title()=='Release A',(elapsed,fast.title())
        fast.wait_for_function("events.some(([n,d])=>n==='cache:update'&&d.url===location.href)")
        state['delay']=0
        print('PASS instant startup in %.0f ms despite 2400 ms origin delay and background refresh' % (elapsed*1000))
        state['feed']=2
        front(fast)
        fast.wait_for_function("events.some(([n,d])=>n==='cache:refresh'&&d.reason==='foreground')")
        assert fast.evaluate("fetch('data').then(r=>r.json()).then(d=>d.feed)")==2
        count=log.count(('/app/data',None,None))
        front(fast)
        fast.wait_for_timeout(300)
        assert count==log.count(('/app/data',None,None))
        print('PASS foreground refresh, rate limiting and no forced navigation')
        state.update(version='B',fail='/app/')
        t=visit(ctx,'other/')
        assert t.evaluate("PluginPWA.update.deferred") and info(t)['version']=='A'
        assert t.evaluate("events.some(([n])=>n==='update:deferred')")
        assert len(t.evaluate("caches.keys().then(keys=>keys.filter(k=>k.includes(':offline:')))"))==1
        print('PASS failed homepage update leaves the previous slot intact')
        ctx.close()
        state.update(offline=True,version='A')
        ctx=launch()
        ctx.set_offline(True)
        old=visit(ctx)
        assert old.title()=='Release A' and info(old)['version']=='A'
        checkImages(old)
        print('PASS previous version reopens offline after browser restart')
        state.update(offline=False,version='B',fail='/app/core.css')
        ctx.set_offline(False)
        old.wait_for_function("events.some(([n,d])=>n==='cache:refresh')")
        t=visit(ctx,'other/')
        assert t.evaluate('PluginPWA.update.deferred') and info(t)['version']=='A'
        assert 'Release A' in t.evaluate("caches.match('/app/').then(r=>r.text())")
        old.close()
        print('PASS CSS outage and newer markup do not replace the working shell')
        state['fail']=None
        front(t)
        t.wait_for_function("events.some(([n])=>n==='update:applied')")
        assert info(t)['version']=='B' and not t.evaluate("PluginPWA.update.deferred")
        state['offline']=True
        ctx.set_offline(True)
        new=visit(ctx)
        assert new.title()=='Release B',new.title()
        assert new.evaluate('getComputedStyle(document.querySelector("main")).color')=='rgb(0, 128, 128)'
        checkImages(new)
        assert not errors,errors
        print('PASS deferred upgrade retries automatically, commits, retires old cache and launches offline')
    finally:
        ctx.close()
        for server in [app,media]:server.shutdown()
