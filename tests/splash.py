"""Canvas and startup markup checks. Emulation cannot test the OS launch animation."""
import os
import threading
from playwright.sync_api import sync_playwright
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from preview import preview

ios='Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
ipad='Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15'
selector='link[rel="apple-touch-startup-image"]'
pixels="""async tags => Promise.all(tags.map(async link=>{
    const im=new Image();im.src=link.href;await im.decode();
    const c=document.createElement('canvas'); c.width=im.width; c.height=im.height;
    const g=c.getContext('2d');g.drawImage(im,0,0);
    const pixel=(x,y)=>Array.from(g.getImageData(x,y,1,1).data).slice(0,3);
    return [link.media,im.width,im.height,pixel(1,1),pixel(im.width/2,im.height/2),pixel(im.width/2,im.height/2+55*devicePixelRatio)];
}))"""

def page(ua=ios,width=390,height=844,ratio=3,pre=''):
    t=browser.new_page(user_agent=ua,viewport=dict(width=width,height=height),
        screen=dict(width=width,height=height),device_scale_factor=ratio,has_touch=True,is_mobile=True)
    t.set_default_timeout(5500)
    t.on('pageerror',lambda error:errors.append(str(error)))
    t.add_init_script("""Object.defineProperty(navigator,'maxTouchPoints',{value:5});
        if(navigator.userAgent.includes('Macintosh'))Object.defineProperty(navigator,'platform',{value:'MacIntel'});"""+pre)
    return t
with preview() as (server,folder),sync_playwright() as pw:
    threading.Thread(target=server.serve_forever,daemon=True).start()
    base='http://127.0.0.1:'+str(server.server_port)+'/'
    (folder/'mark.svg').write_text('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="60"><rect width="120" height="60" fill="#f34c12"/></svg>')
    (folder/'custom.webmanifest').write_text('{"name":"Test","start_url":"/","icons":[{"src":"mark.svg","sizes":"120x60"}]}')
    (folder/'auto.html').write_text("""<!doctype html><meta name="theme-color" content="#164c43">
        <link rel="apple-touch-icon" href="/mark.svg">
        <script defer src="/plugin-pwa.js" data-prompt="off"></script>""")
    def doc(extra='',tags=''):
        return f"""<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">
        <link rel="manifest" href="/custom.webmanifest">{tags}
        <script defer src="/plugin-pwa.js" data-prompt="off" data-splash-color="#123456" {extra}></script>"""
    for filename,extra,tags in [('index','data-splash-icon="/mark.svg"',''),('v2','data-splash-icon="/mark.svg" data-revision="2"',''),
        ('linked','',''),('off','data-splash="off"',''),
        ('existing','','<link rel="apple-touch-startup-image" href="/existing.png">')]:
        (folder/(filename+'.html')).write_text(doc(extra,tags))
    def check(t,path=''):
        t.goto(base+path)
        return t.evaluate('PluginPWA.splash.ready')
    try:
        for engine in os.environ.get('ENGINES','chromium').split(','):
            errors=[]
            browser=pw[engine].launch(executable_path=os.environ.get('CHROMIUM') if engine=='chromium' else pw[engine].executable_path)
            t=page()
            assert check(t)
            result=t.locator(selector).evaluate_all(pixels)
            assert len(result)==2 and 'portrait' in result[0][0] and 'landscape' in result[1][0]
            assert result[0][1:3]==[1170,2532] and result[1][1:3]==[2532,1170],result
            assert all(row[3:]==[[18,52,86],[243,76,18],[18,52,86]] for row in result),result
            print('PASS',engine,'portrait and landscape PNG pixels, color, centered undistorted artwork')
            t.add_init_script("window.draws=0;const orig=HTMLCanvasElement.prototype.toDataURL;HTMLCanvasElement.prototype.toDataURL=function(...args){window.draws++;return orig.apply(this,args)}")
            assert check(t) and t.evaluate('draws')==0
            assert check(t,'v2.html') and t.evaluate('draws')==2
            assert not check(t,'existing.html') and t.locator(selector).count()==1
            assert t.locator(selector).get_attribute('href')=='/existing.png'
            assert not check(t,'off.html') and t.locator(selector).count()==0
            t.close()
            print('PASS',engine,'cache reuse, revision change, opt-out and existing links')
            t=page()
            assert check(t,'auto.html')
            t.evaluate('PluginPWA.cache.ready')
            result=t.locator(selector).evaluate_all(pixels)
            assert len(result)==2 and all(row[3:5]==[[22,76,67],[243,76,18]] for row in result)
            t.route('**/mark.svg',lambda route:route.abort())
            assert check(t,'auto.html') and t.locator(selector).evaluate_all(pixels)==result
            t.evaluate('PluginPWA.cache.ready')
            t.close()
            print('PASS',engine,'automatic launch artwork from the site icon and theme with no splash settings')
            t=page(ipad,1024,768,2,"Storage.prototype.setItem=()=>{throw Error('denied')}")
            assert check(t,'linked.html')
            result=t.locator(selector).evaluate_all(pixels)
            assert result[0][1:3]==[1536,2048] and result[1][1:3]==[2048,1536] and result[0][4]==[243,76,18]
            t.close()
            t=page('Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36')
            assert not check(t) and t.locator(selector).count()==0
            assert not errors,errors
            print('PASS',engine,'iPad landscape, linked manifest icon, blocked storage and no Android output')
            browser.close()
    finally:server.shutdown()
