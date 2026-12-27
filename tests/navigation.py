"""Real navigations, offline screens and safe, bounded speculation on loopback."""
import os, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

root=Path(__file__).resolve().parents[1]
paths=['./','guide/','other/','slow/','personalized/','unsafe/','unrelated/','blocked/','csp/','signup/']
events=[]
state={'down':False,'delay':0,'mode':'intent','custom':False}
def html(path):
    mode=state['mode']
    title=path.split('/')[-2].capitalize() if path!='/app/' else 'Home'
    custom='data-offline-page="lost.html"' if state['custom'] else ''
    extra='<script>window.full=true</script>' if title=='Unsafe' else '<form></form>' if title=='Signup' else ''
    layout='different' if title=='Other' else 'guide'
    return f"""<!doctype html><html lang="en"><head><meta charset="utf-8"><title>{title}</title>
    <script defer src="/app/plugin-pwa.js" data-pages="{' '.join(paths)}" data-prompt="off" data-prefetch="{mode}"
      data-navigation="instant" data-transition="slide" data-offline-title="Trail &amp; map" data-offline-message="&lt;strong&gt;Try later&lt;/strong&gt;"
      data-offline-color="#f7c645" data-offline-retry="Reload" {custom}></script></head>
    <body><header>Field Notes</header><main data-pwa-view="{layout}"><h1>{title}</h1>{extra}
    <a href="/app/guide/" id="guide">Guide</a><a href="/app/slow/" id="slow">Slow</a>
    <a href="/app/other/" id="other">Other</a><a href="/app/unsafe/" id="unsafe">Unsafe</a>
    <a href="/app/account/" id="account">Account</a><a href="/app/blocked/" id="blocked" data-pwa-prefetch="off">Blocked</a>
    <a href="/app/unrelated/" id="ignored" data-pwa-ignore>Full</a><a href="/app/signup/" id="signup">Form</a>
    <a href="/app/csp/" id="csp">CSP</a><a href="#local" id="local">Local</a>
    <a href="/app/personalized/" target="_blank" id="target">Other tab</a>
    <a href="/app/unlisted/" id="unlisted">Public but undeclared</a>
    <a href="/app/" id="home">Home</a></main></body></html>"""

class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args): pass
    def do_GET(self):
        if state['down']:
            self.close_connection=True
            return
        path=urlsplit(self.path).path
        events.append((path,self.headers.get('Cookie')))
        cc='public, max-age=900'
        kind='text/html; charset=utf-8'
        if path in ('/app/plugin-pwa-sw.js','/app/plugin-pwa.js'):
            kind='text/javascript'
            body=(root/'dist'/path.split('/')[-1]).read_bytes()
        elif path=='/app/lost.html':body=b'<!doctype html><title>Lost</title><h1>Trail not saved</h1>'
        else:
            if path=='/app/guide/':time.sleep(state['delay'])
            if path=='/app/personalized/':cc='private, no-store'
            body=html(path).encode()
        self.send_response(200)
        self.send_header('Content-Type',kind)
        self.send_header('Content-Length',str(len(body)))
        self.send_header('Cache-Control',cc)
        if path=='/app/csp/': self.send_header('Content-Security-Policy',"object-src 'none'")
        self.end_headers()
        try:self.wfile.write(body)
        except (BrokenPipeError,ConnectionResetError):pass

with ThreadingHTTPServer(('127.0.0.1',0),Handler) as server,sync_playwright() as pw:
    threading.Thread(target=server.serve_forever,daemon=True).start()
    base='http://127.0.0.1:'+str(server.server_port)+'/app/'
    browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM'))
    errors=[]
    def launch(mode='intent',custom=False,save=False):
        state.update(mode=mode,custom=custom,down=False,delay=0)
        t=browser.new_page(viewport=dict(width=390,height=844))
        t.set_default_timeout(5500)
        t.on('pageerror',lambda error:errors.append(str(error)))
        t.add_init_script("""window.swaps=[];window.prefetched=[];window.slides=[];
          document.addEventListener('plugin-pwa:navigate',e=>{
              swaps.push(e.detail);
              const frame=document.querySelector('main').getAnimations()[0]?.effect.getKeyframes()[0];
              slides.push(parseFloat(frame?.translate)||0);
          });
          document.addEventListener('plugin-pwa:prefetch',e=>prefetched.push(e.detail));""")
        if save:t.add_init_script("Object.defineProperty(navigator,'connection',{value:{saveData:true}})")
        t.context.add_cookies([dict(url=base,name='auth',value='not-public')])
        t.goto(base)
        t.evaluate('PluginPWA.cache.ready')
        return t
    def focus(t,name):
        t.locator('#'+name).focus()
    def on_disk(t):
        return t.evaluate('PluginPWA.cache.info().then(i=>i.entries.map(e=>e.url))')
    def offline(t):
        state['down']=True
        t.context.set_offline(True)
    try:
        t=launch()
        for name in ['target','ignored','unlisted','account','blocked','local']:focus(t,name)
        t.wait_for_timeout(200)
        assert not {path for path,_ in events if path.endswith('/') and path!='/app/'},events
        assert not t.evaluate("PluginPWA.prefetch('https://example.org/guide/')")
        assert not t.evaluate("PluginPWA.prefetch('guide/?key=foo')")
        assert not t.evaluate("PluginPWA.prefetch('personalized/')")
        assert base+'personalized/' not in on_disk(t)
        print('PASS prefetch skips undeclared routes, excluded links, sensitive URLs and private responses')
        t.locator('#guide').hover()
        t.wait_for_function("prefetched.some(x=>x.saved&&x.url.endsWith('/guide/'))")
        focus(t,'guide')
        assert [cookie for path,cookie in events if path=='/app/guide/']==[None]
        focus(t,'slow')
        t.wait_for_function("prefetched.some(x=>x.saved&&x.url.endsWith('/slow/'))")
        t.evaluate("window.marker=17")
        state['delay']=1.8
        elapsed=t.evaluate("""async()=>{const start=performance.now();
            return new Promise(resolve=>{
                document.addEventListener('plugin-pwa:navigate',()=>resolve(performance.now()-start),{once:true});
                setTimeout(()=>resolve(9999),950);document.querySelector('#guide').click()
            })}""")
        assert elapsed<950 and t.title()=='Guide' and t.url==base+'guide/' and t.evaluate('window.marker')==17,elapsed
        assert t.evaluate("document.activeElement.matches('main') && swaps.length===1")
        print('PASS anonymous intent prefetch, deduplication and instant view in %.1f ms with 1800 ms server delay'%elapsed)
        t.evaluate("history.back()")
        t.wait_for_function("document.title==='Home'&&swaps.length===2")
        t.evaluate("history.forward()")
        t.wait_for_function("document.title==='Guide'&&swaps.length===3")
        assert t.evaluate("slides")==[36,-36,36]
        t.emulate_media(reduced_motion='reduce')
        offline(t)
        t.locator('#slow').click()
        t.wait_for_function("document.title==='Slow'&&swaps.length===4")
        assert t.evaluate('marker===17 && slides[3]===0')
        print('PASS Back, Forward and offline view swaps retain shell, URL, title and focus')
        r=t.goto(base+'missing/')
        assert r.status==503 and t.locator('h1').inner_text()=='Trail & map'
        assert t.locator('p').inner_text()=='<strong>Try later</strong>' and t.locator('strong').count()==0
        assert t.locator('a').inner_text()=='Reload' and t.locator('a').evaluate('a=>getComputedStyle(a).backgroundColor')=='rgb(247, 198, 69)'
        t.close()
        print('PASS customizable text-only retry screen, color and HTML escaping')
        t=launch(custom=True)
        assert base+'lost.html' in on_disk(t)
        offline(t)
        r=t.goto(base+'deep/link/')
        assert r.status==503 and t.title()=='Lost' and 'no-store' in r.headers['cache-control']
        assert t.url==base+'deep/link/'
        t.close()
        print('PASS separately cached site fallback opens on an unsaved nested route')
        t=launch('viewport',save=True)
        focus(t,'guide')
        t.wait_for_timeout(450)
        assert not t.evaluate("PluginPWA.prefetch('guide/')") and base+'guide/' not in on_disk(t)
        t.close()
        t=launch('viewport')
        t.wait_for_function("prefetched.some(x=>x.saved)")
        assert len(t.evaluate('prefetched'))<=3
        t.close()
        print('PASS viewport speculation budget and data saver opt-out')
        t=launch('off')
        for name in ['other','unsafe','signup','csp','ignored']:
            target='unrelated' if name=='ignored' else name
            assert t.evaluate('path=>PluginPWA.prefetch(path)',target+'/')
            t.evaluate('window.marker=17')
            t.locator('#'+name).click()
            t.wait_for_function("window.marker===undefined")
            assert t.url==base+target+'/'
            if name=='unsafe':assert t.evaluate('window.full')
            t.evaluate('PluginPWA.cache.ready')
        assert not errors,errors
        print('PASS normal browser loading for alternate layouts, scripts, forms, CSP and opted-out links')
    finally:
        browser.close()
        server.shutdown()
