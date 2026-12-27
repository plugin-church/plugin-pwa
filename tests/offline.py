"""End-to-end loopback checks with real service workers, HTTP, disk storage and browser restarts."""
import json
import os
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
hits, errors = [], []
started, release_styles = threading.Event(), threading.Event()
state = {'version':1,'delay':0,'status':200,'note':1,'api':200,'revision':'A','limit':50}
public = 'public, max-age=600'
rules = [
    {'match':'./notes','maxAge':'0s','maxStale':'1h'},
    {'match':'./fast','strategy':'network-first','timeout':250},
    {'match':'./feed','strategy':'cache-first','maxAge':'1h'},
    {'match':'./expires','strategy':'cache-first','maxAge':100,'maxStale':100},
    {'match':'./draft'},{'match':'./me'},{'match':'./nocache'},
    {'match':'./vary'},{'match':'./removed'},{'match':'./bad'},
    {'kind':'page','match':'./guide','strategy':'stale-while-revalidate'},
]
def html():
    settings = {'caching':{'enabled':not state.get('disabled',False),'timeout':350,'version':state['revision'],'maxEntries':state['limit'],
        'rules':rules, 'precache':['./feed','./guide','./notes']}}
    return (f'<!doctype html><meta name="viewport" content="width=device-width">'
        f'<title>Library {state["version"]}</title><link rel="stylesheet" href="./style.css?v=5">'
        f'<script>window.PluginPWAConfig={json.dumps(settings)}</script>'
        '<script src="./plugin-pwa.js" data-prompt="off" defer></script>'
        '<p data-pwa-offline hidden>Offline</p><img src="./cover.svg">')

class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args):pass
    def reply(self,payload,ctype='text/html',status=200,cache=public,headers=None):
        if isinstance(payload,str):payload=payload.encode()
        self.send_response(status)
        self.send_header('Content-Type',ctype)
        self.send_header('Content-Length',str(len(payload)))
        if cache:self.send_header('Cache-Control',cache)
        for k,v in (headers or {}).items():self.send_header(k,v)
        self.end_headers()
        try:self.wfile.write(payload)
        except (BrokenPipeError,ConnectionResetError):pass
    # Block origin access as well as using Chromium offline emulation. A worker
    # can outlive an individual page's network settings.
    def handle_one_request(self):
        if state.get('offline'):
            self.close_connection=True
            return
        super().handle_one_request()
    def do_POST(self):
        hits.append(('POST',self.path,False))
        self.reply('submitted','text/plain')
    def do_GET(self):
        path=urlsplit(self.path).path
        signed=bool(self.headers.get('Cookie') or self.headers.get('Authorization'))
        hits.append(('GET',self.path,signed))
        if path in ['/plugin-pwa.js','/plugin-pwa-sw.js']:
            return self.reply((root/'dist'/path[1:]).read_bytes(),'application/javascript',cache=None)
        if path=='/':return self.reply(html(),cache='private' if signed else public)
        if path=='/style.css':return self.reply('body{color:rgb(1,2,3)}','text/css',cache=None)
        if path=='/cover.svg':return self.reply('<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"/>','image/svg+xml')
        if path=='/guide':return self.reply('<title>Guide</title>',cache=None)
        if path=='/page':
            time.sleep(state['delay'])
            return self.reply('<title>Page %s</title>' % state['version'],status=state['status'])
        if path=='/private':return self.reply('<title>Personal</title>',cache='private, no-store')
        if path=='/login' or path=='/wp-admin/':return self.reply('account')
        if path=='/fast':time.sleep(state['delay'])
        if path=='/removed' and state['api']!=200:return self.reply('missing',status=state['api'])
        if path=='/bad':return self.reply('{invalid','application/json')
        if path=='/oversize.svg':return self.reply('x'*(5*1024*1024+1),'image/svg+xml')
        if path=='/redirect':return self.reply('',status=302,headers={'Location':'/login'})
        if path.startswith('/slow-style-'):
            started.set()
            release_styles.wait(5)
        if path.endswith('.css'):return self.reply('a{color:blue}','text/css')
        data={'note':state['note'],'signed':signed}
        cc={'/draft':'no-store','/me':'private','/nocache':'no-cache'}.get(path,public)
        if path=='/feed' and state.get('privateFeed'):cc='private, no-store'
        return self.reply(json.dumps(data),'application/json',state['api'],cc,
            {'Vary':'Cookie'} if path=='/vary' else {})

def tab(context):
    page=context.new_page()
    page.set_default_timeout(7000)
    page.on('pageerror',lambda exc:errors.append(str(exc)))
    return page
def launch():
    c=p.chromium.launch_persistent_context(profile,executable_path=os.environ.get('CHROMIUM'),
        service_workers='allow',args=['--no-proxy-server'],viewport={'width':390,'height':844},has_touch=True)
    c.set_default_timeout(8000)
    return c
def ready(page):
    page.wait_for_function('!!window.PluginPWA')
    return page.evaluate('PluginPWA.cache.ready')
def info(page):
    return page.evaluate('PluginPWA.cache.info()')
def urls(page):
    return {r['url'][len(base):] for r in info(page)['entries']}
def request(page,path,options=None):
    return page.evaluate("""async ([path,options])=>{
      try { const r=await fetch(path,options||{}); return [r.status,await r.text()]; }
      catch { return [0,'']; }
    }""",[path,options])
def number(page,path):
    status,body=request(page,path)
    assert status==200,(path,status,body)
    return json.loads(body)['note']
def saved(page,path):
    page.wait_for_function("async url=>(await PluginPWA.cache.info()).entries.some(x=>x.url===url)",arg=base+path)
def navigate(page,path=''):
    return page.goto(base+path,wait_until='load',timeout=8500)

with ThreadingHTTPServer(('127.0.0.1',0),Handler) as httpd, tempfile.TemporaryDirectory() as profile, sync_playwright() as p:
    threading.Thread(target=httpd.serve_forever,daemon=True).start()
    base='http://127.0.0.1:'+str(httpd.server_port)+'/'
    ctx=launch()
    try:
        page=tab(ctx)
        navigate(page)
        ready(page)
        expected={'','guide','notes','feed','plugin-pwa.js','style.css?v=5','cover.svg'}
        assert expected <= urls(page),urls(page)
        print('PASS first visit warms the public start page, styles, image, script, JSON and extra page')
        other=tab(ctx)
        navigate(other,'page')
        saved(page,'page')
        ctx.close()
        ctx=launch()
        state['offline']=True
        ctx.set_offline(True)
        page=tab(ctx)
        assert navigate(page).from_service_worker
        ready(page)
        assert page.title()=='Library 1'
        assert page.locator('[data-pwa-offline]').is_visible()
        assert page.evaluate('getComputedStyle(document.body).color')=='rgb(1, 2, 3)'
        assert page.locator('img').evaluate('i=>i.naturalWidth')==20
        assert number(page,'feed')==1
        assert page.evaluate("fetch('manifest.webmanifest').then(r=>r.ok)")
        print('PASS full browser restart offline with saved HTML, CSS, JS, image, manifest and unmodified fetch')
        other=tab(ctx)
        navigate(other,'guide')
        assert other.title()=='Guide'
        result=navigate(other,'missing')
        assert result.status==503 and 'No saved copy' in other.locator('body').inner_text(),(result.status,other.locator('body').inner_text()[:280],other.url)
        assert request(page,'unlisted')[0]==0
        assert request(page,'feed',{'method':'POST'})[0]==0
        assert request(page,'feed',{'cache':'no-store'})[0]==0
        assert request(page,'feed',{'headers':{'Authorization':'Bearer example'}})[0]==0
        assert request(page,'feed',{'headers':{'X-WP-Nonce':'example'}})[0]==0
        assert request(page,'feed',{'credentials':'include'})[0]==0
        assert request(page,'feed?token=abc')[0]==0
        print('PASS offline landing page and bypass for unknown APIs, writes, secrets and no-store requests')
        page.evaluate("""() => {window.updated=[];
            document.addEventListener('plugin-pwa:cache:update',e=>updated.push(e.detail.url));
            document.addEventListener('plugin-pwa:cache:refresh',()=>window.refreshed=true,{once:true});}""")
        state['note']=2
        # Connectivity can be reported before the origin is reachable.
        ctx.set_offline(False)
        page.wait_for_function('navigator.onLine')
        page.wait_for_timeout(300)
        state['offline']=False
        # Wait for the entire reconnect batch before testing a separate revalidation.
        page.wait_for_function("window.refreshed && updated.includes(location.origin+'/feed')")
        assert number(page,'feed')==2
        assert not page.locator('[data-pwa-offline]').is_visible()
        print('PASS reconnect handles a temporarily unreachable origin and emits update events')
        page.evaluate("updated.length=0")
        state['note']=3
        assert number(page,'notes')==2
        page.wait_for_function("updated.includes(location.origin+'/notes')")
        assert number(page,'notes')==3
        assert number(page,'feed')==2
        print('PASS stale-while-revalidate and cache-first')
        state['status']=503
        assert navigate(other,'page').status==200 and other.title()=='Page 1'
        state.update(status=200,version=2,delay=1.8)
        page.evaluate('updated.length=0')
        now=time.monotonic()
        navigate(other,'page')
        elapsed=time.monotonic()-now
        assert other.title()=='Page 1' and elapsed<1.35,(other.title(),elapsed)
        page.wait_for_function("updated.includes(location.origin+'/page')")
        state['delay']=0
        state['offline']=True
        ctx.set_offline(True)
        navigate(other,'page')
        assert other.title()=='Page 2',other.title()
        state['offline']=False
        ctx.set_offline(False)
        page.wait_for_timeout(400)
        print('PASS HTTP 503 and %.0fms slow-server fallback with late refresh' % (elapsed*1000))
        assert request(page,'feed',{'method':'POST'})==[200,'submitted']
        assert request(page,'feed',{'headers':{'Authorization':'test'}})[1].find('true')>=0
        private=['./draft','./me','./nocache','./vary','./bad','./private','./login','./wp-admin/',
                 './oversize.svg','./redirect','./x.css?token=secret','https://example.invalid/a.css','./unlisted']
        report=page.evaluate("paths=>PluginPWA.cache.precache(paths)",private)
        assert not report['saved'],report
        assert not any(h[1].startswith(('/login','/wp-admin/','/x.css')) for h in hits)
        print('PASS no private, redirected, malformed, oversized, off-site, account or token entries')
        assert number(page,'fast')==3
        saved(page,'fast')
        state['api']=503
        assert number(page,'fast')==3
        state['api']=200
        page.evaluate("PluginPWA.cache.precache(['removed','expires'])")
        state['api']=404
        page.evaluate("PluginPWA.cache.refresh('removed')")
        state['api']=200
        page.wait_for_timeout(300)
        assert not {'removed','expires'} & urls(page)
        print('PASS fresh JSON survives 503, expired and removed entries are evicted')
        ctx.add_cookies([{'name':'loggedin','value':'test','url':base}])
        page.evaluate("PluginPWA.cache.refresh('feed')")
        assert not json.loads(request(page,'feed')[1])['signed']
        assert json.loads(request(page,'feed',{'credentials':'include'})[1])['signed']
        ctx.clear_cookies()
        print('PASS background copy uses anonymous credentials')
        state.update(revision='B',limit=6)
        page.reload()
        ready(page)
        assert 'page' not in urls(page)
        page.evaluate("PluginPWA.cache.precache(Array.from({length:12},(_,n)=>'/style'+n+'.css'))")
        assert info(page)['count']==6
        page.evaluate("caches.open('another-app').then(c=>c.put('/other',new Response('safe')))")
        page.evaluate("PluginPWA.cache.clear()")
        assert not urls(page)
        assert page.evaluate("caches.has('another-app')")
        assert page.evaluate("fetch('/manifest.webmanifest').then(r=>r.ok)")
        assert not errors,errors
        print('PASS cache version invalidation, entry limit and scoped clearing that preserves installation')
        state.update(revision='C',limit=50)
        page.reload()
        ready(page)
        assert 'feed' in urls(page)
        state['privateFeed']=True
        page.evaluate("PluginPWA.cache.refresh('feed')")
        assert 'feed' not in urls(page)
        state['privateFeed']=False

        report=page.evaluate("""PluginPWA.cache.refresh(['./alias.css',location.origin+'/alias.css'])""")
        assert len(report['saved'])==1 and sum(h[1]=='/alias.css' for h in hits)==1,report
        print('PASS duplicate absolute and relative URLs use a single fetch and write')
        page.evaluate("""() => {
            window.inFlight=PluginPWA.cache.precache(Array.from({length:12},(_,i)=>'./slow-style-'+i+'.css'))
        }""")
        assert started.wait(4)
        page.evaluate("PluginPWA.cache.clear()")
        release_styles.set()
        result=page.evaluate("inFlight")
        assert not result['saved'] and len(result['skipped'])==12 and not urls(page),result
        print('PASS clearing the cache cancels the rest of an in-flight batch')
        # A new batch may repopulate storage. Opting out must still remove it.
        page.evaluate("PluginPWA.cache.precache('./style.css?v=5')")
        assert 'style.css?v=5' in urls(page)
        state['disabled']=True
        page.reload()
        ready(page)
        assert not info(page)['enabled'] and not urls(page)
        print('PASS privacy changes evict a saved copy and opt-out disables runtime caching')
        # Start with empty storage and room for only the six launch files.
        state.update(disabled=False,revision='D',limit=6)
        page.reload()
        ready(page)
        report=page.evaluate("PluginPWA.cache.precache('./later.css')")
        assert expected - {'cover.svg'} == urls(page),urls(page)
        assert not report['saved'] and report['skipped']==['./later.css'],report
        ctx.set_offline(True)
        state['offline']=True
        page.reload()
        ready(page)
        assert page.evaluate('getComputedStyle(document.body).color')=='rgb(1, 2, 3)'
        print('PASS first visit protects the launch stylesheet under cache pressure and reports dropped writes')
    finally:
        ctx.close()
        httpd.shutdown()
