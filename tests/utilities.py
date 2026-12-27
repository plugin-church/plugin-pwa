"""Local diagnostics, deliberate eviction, scoped IndexedDB and the interactive demo."""
import json, os, sys, threading
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from preview import preview

with preview() as (server,folder), TemporaryDirectory() as profile, sync_playwright() as pw:
    threading.Thread(target=server.serve_forever,daemon=True).start()
    base='http://127.0.0.1:'+str(server.server_port)+'/'
    errors=[]
    def context():
        c=pw.chromium.launch_persistent_context(profile,executable_path=os.environ.get('CHROMIUM'))
        c.set_default_timeout(6500)
        return c
    def page(path='',blocked=False):
        t=ctx.new_page()
        t.on('pageerror',lambda error:errors.append(str(error)))
        if blocked:
            t.add_init_script("""Object.defineProperty(window,'indexedDB',{get(){throw Error('storage disabled')}})""")
        t.goto(base+path)
        t.evaluate('PluginPWA.cache.ready')
        return t
    def audit(t):
        return t.evaluate('PluginPWA.audit()')
    def failures(t):
        return {x['id'] for x in audit(t)['checks'] if x['status']=='fail'}
    ctx=context()
    try:
        t=page()
        report=audit(t)
        assert report['status']=='pass',report
        summary=report['diagnostics']
        assert summary['cache']['required']>=4 and summary['cache']['missing']==0 and summary['features']['navigation']
        t.locator('#check').click()
        t.get_by_text('All checks passed').wait_for()
        print('PASS readiness report and interactive demo check the generated manifest, icons, worker and saved files')
        good=t.evaluate("""async()=>{
            const s=PluginPWA.storage;
            const test={title:'private-example-value',progress:new Map([['A',13]]),date:new Date(11000)};
            const pending=s.set('book',test);test.progress.clear();await pending;
            const copy=await s.get('book');
            if(copy.progress.get('A')!==13 || copy.date.getTime()!==11000)return false;
            await s.set('temp',5,{ttl:60});
            await s.set('false',false);
            await s.set('null',null);
            await new Promise(r=>setTimeout(r,100));
            if(await s.has('temp') || await s.get('temp','missing')!=='missing')return false;
            if(await s.get('false',true)!==false || await s.get('null',2)!==null)return false;
            const rejected=await Promise.allSettled([s.set('',2),s.set('bad',1,{ttl:-1}),s.set('invalid',()=>{})]);
            if(!rejected.every(r=>r.status==='rejected'))return false;
            await s.delete('false');await s.delete('null');
            return (await s.keys()).join()==='book';
        }""")
        assert good
        assert 'private-example-value' not in json.dumps(audit(t))
        print('PASS structured data, write-time snapshot, TTL, deletion, validation and privacy of stored values')
        assert t.evaluate("PluginPWA.prefetch('guide.html')")
        t.locator('a.row').click()
        t.locator('#read').check()
        t.wait_for_function("PluginPWA.storage.has('guide-read')")
        ctx.close()
        ctx=context()
        ctx.set_offline(True)
        t=page('guide.html')
        t.wait_for_function("document.getElementById('read').checked")
        assert t.evaluate("PluginPWA.storage.get('book').then(b=>b.progress.get('A'))")==13
        assert audit(t)['status']=='pass'
        print('PASS offline browser restart preserves reading progress and structured values')
        assert t.evaluate("""async()=>{
            const name=(await caches.keys()).find(k=>k.includes(':offline:'));
            return (await caches.open(name)).delete('/demo.js');
        }""")
        assert 'resources' in failures(t) and 'start' not in failures(t)
        assert t.evaluate('PluginPWA.diagnostics().then(r=>r.cache.missingPaths)')==['/demo.js']
        assert t.evaluate("""async()=>{
            const name=(await caches.keys()).find(k=>k.includes(':install:'));
            return (await caches.open(name)).delete('/plugin-pwa-512.png');
        }""")
        assert 'icons' in failures(t)
        print('PASS actual missing cached script and missing PNG detected despite intact metadata')
        t.evaluate('PluginPWA.cache.clear()')
        assert t.evaluate("PluginPWA.storage.get('guide-read')") and 'start' in failures(t)
        t.evaluate("PluginPWA.storage.clear()")
        assert t.evaluate('PluginPWA.storage.keys()')==[]
        print('PASS clearing offline pages does not delete application storage')
        ctx.close()
        # Two apps using linked manifests without any runtime worker.
        ctx=pw.chromium.launch_persistent_context(str(Path(profile)/'scopes'),executable_path=os.environ.get('CHROMIUM'))
        for name in ['one','two']:
            f=folder/name
            f.mkdir()
            (f/'index.html').write_text("""<!doctype html><title>Example</title>
              <link rel="manifest" href="./site.webmanifest">
              <script defer data-scope="./"""+name+"""/" data-prompt="off" src="/plugin-pwa.js"></script>""")
            (f/'site.webmanifest').write_text('{"name":"Linked","start_url":"./","display":"standalone"}')
        a=page('one/')
        b=page('two/')
        a.evaluate("PluginPWA.storage.set('favorite','north')")
        assert not b.evaluate("PluginPWA.storage.has('favorite')")
        b.evaluate("PluginPWA.storage.set('favorite','south')")
        b.evaluate('PluginPWA.storage.clear()')
        assert a.evaluate("PluginPWA.storage.get('favorite')")=='north'
        assert {'icons','worker','cache'}<=failures(a) and 'manifest' not in failures(a)
        assert not a.evaluate('navigator.serviceWorker.controller')
        print('PASS scoped data on two install-only apps and useful warnings for incomplete configuration')
        blocked=page('two/',True)
        assert 'storage' in failures(blocked)
        assert blocked.evaluate("PluginPWA.storage.set('x',1).then(()=>false,()=>true)")
        assert blocked.title()=='Example' and not errors,errors
        print('PASS storage denial is reported and the page remains usable')
    finally:
        ctx.close()
        server.shutdown()
