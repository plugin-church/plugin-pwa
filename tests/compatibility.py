"""Scoped app shell, versioned asset routes and time-sensitive JSON on loopback."""
import os, threading, json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, Error

dist=Path(__file__).resolve().parents[1]/'dist'
config={
    'scope':'/sample/', 'worker':'worker','name':'Field Notes','theme':'#114a51',
    'background':'#516274','install':{'prompt':'off','color':'#287c8a'},
    'splash':{'color':'#334455','size':120},
    'shell':{'url':'./','routes':['home','library','feed/','books']},
    'caching':{'pages':False,'instant':True,
        'assetRoutes':{'script':'script','style':'style','wrong':'style'},
        'rules':[{'match':'data','kind':'json','strategy':'network-first',
                  'freshness':True,'maxAge':'5s','maxStale':'2h'}]}}
state={'down':False,'status':200,'age':0}
requests=[]
class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args):pass
    def do_GET(self):
        if state['down']:
            self.close_connection=True
            return
        path=urlsplit(self.path).path
        requests.append(path)
        def send(body,kind='text/html',status=200):
            if isinstance(body,str):body=body.encode()
            self.send_response(status)
            self.send_header('Content-Type',kind)
            self.send_header('Content-Length',str(len(body)))
            self.send_header('Cache-Control','public, max-age=600')
            if path.endswith('/data'):self.send_header('Age',str(state['age']))
            self.end_headers()
            self.wfile.write(body)
        if path=='/sample/worker':return send((dist/'plugin-pwa-sw.js').read_bytes(),'text/javascript')
        if path=='/sample/client.js':return send((dist/'plugin-pwa.js').read_bytes(),'text/javascript')
        if path in ['/sample/script','/sample/wrong']:return send('window.booted=true','application/javascript')
        if path=='/sample/style':return send('main{color:navy}','text/css')
        if path=='/sample/data':return send('{"value":7}','application/json',state['status'])
        if path=='/sample/feed/' and self.headers.get('Sec-Fetch-Dest')=='empty':
            return send('separate endpoint','text/plain')
        return send(f"""<!doctype html><meta name="viewport" content="width=device-width">
        <title>Guide</title><script>window.PluginPWAConfig={json.dumps(config)}</script>
        <link rel="stylesheet" href="/sample/style?v=2">
        <script defer src="/sample/client.js" data-short-name="Demo"></script>
        <script defer src="/sample/script?ver=abc-1"></script><main>Guide</main>""")

with ThreadingHTTPServer(('127.0.0.1',0),Handler) as server,sync_playwright() as pw:
    threading.Thread(target=server.serve_forever,daemon=True).start()
    base='http://127.0.0.1:'+str(server.server_port)+'/sample/'
    b=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM'))
    def open_app():
        t=b.new_context().new_page()
        t.set_default_timeout(6500)
        t.goto(base+'library/')
        t.evaluate('PluginPWA.cache.ready')
        return t
    def read(t):
        return t.evaluate("""async()=>{const r=await fetch('/sample/data');
            return [PluginPWA.freshness(r),await r.json()]}""")
    try:
        t=open_app()
        m=t.evaluate("fetch('/sample/manifest.webmanifest').then(r=>r.json())")
        assert [m['name'],m['short_name'],m['theme_color'],m['background_color']]==['Field Notes','Demo','#114a51','#516274']
        assert t.evaluate('navigator.serviceWorker.controller.scriptURL')==base+'worker'
        assert not t.evaluate('PluginPWA.install.show()')
        assert t.evaluate('PluginPWA.audit().then(r=>r.status)')=='pass'
        print('PASS centralized options, custom worker, generated colors and script overrides')
        urls=t.evaluate('PluginPWA.cache.info().then(r=>r.entries.map(e=>e.url))')
        assert set(urls)=={base,base+'script?ver=abc-1',base+'style?v=2',base+'client.js'},urls
        assert not t.evaluate("PluginPWA.cache.precache(['wrong?v=test','script?token=hidden','other?ver=abc']).then(r=>r.saved.length)")
        assert requests.count('/sample/script')==2 and '/sample/other' not in requests
        assert t.evaluate("fetch('/sample/feed/').then(r=>r.text())")=='separate endpoint'
        print('PASS exact script and style paths, version keys, MIME checks and navigation-only aliases')
        fresh,payload=read(t)
        assert payload['value']==7 and fresh['source']=='network' and not fresh['stale']
        t.wait_for_function("PluginPWA.cache.info().then(r=>r.entries.some(e=>e.kind==='json'))")
        state['age']=8
        fresh,payload=read(t)
        assert fresh['source']=='network' and fresh['stale'] and fresh['age']>=8000
        t.wait_for_function("PluginPWA.cache.info().then(r=>r.entries.some(e=>e.kind==='json' && e.freshUntil<Date.now()))")
        state['status']=503
        stored,payload=read(t)
        assert stored['source']=='cache' and stored['stale'] and payload['value']==7
        assert t.evaluate("PluginPWA.freshness(new Response('{}')).source")== 'unknown'
        print('PASS HTTP Age, network and saved provenance, unavailable server and unmarked responses')
        state['down']=True
        t.context.set_offline(True)
        for path in ['feed/','books','home/','library#saved']:
            r=t.goto(base+path)
            assert r.status==200 and t.url==base+path and t.evaluate('window.booted')
            assert t.locator('main').evaluate("m=>getComputedStyle(m).color")=='rgb(0, 0, 128)'
        assert read(t)[0]['source']=='cache'
        for path in ['feed/?preview=1','feed/?preview=1#saved','feed/extra/','login/','other/']:
            assert not t.evaluate("u=>fetch(u).then(()=>true,()=>false)",base+path)
            other=t.context.new_page()
            try:
                result=other.goto(base+path)
            except Error as err:
                assert 'net::ERR_' in str(err)
            else:
                assert result.status!=200
            finally:
                other.close()
        assert all('/feed/' not in u and '/library/' not in u for u in urls)
        print('PASS cold deep links share one saved document and keep the requested URL offline')
        t.close()
        state['down']=False
        config['shell']['routes']=['../private']
        t=open_app()
        assert not t.evaluate('PluginPWA.cache.enabled')
        assert t.evaluate('PluginPWA.diagnostics().then(d=>d.warnings.length>0)')
        print('PASS invalid shell configuration rejected')
    finally:
        b.close()
        server.shutdown()
