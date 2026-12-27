"""Run the shared transition helper without registration or navigation."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import os

client=Path(__file__).resolve().parents[1]/'dist'/'plugin-pwa.js'
with sync_playwright() as p:
    for name in os.environ.get('ENGINES','chromium').split(','):
        engine=getattr(p,name)
        b=engine.launch(executable_path=os.environ.get(name.upper()))
        t=b.new_page()
        errors=[]
        t.on('pageerror',lambda err:errors.append(str(err)))
        def serve(route):
            if route.request.url.endswith('.js'):
                return route.fulfill(path=client,content_type='text/javascript')
            route.fulfill(content_type='text/html',body='''<!doctype html><link rel="manifest" href="/manifest">
                <script>window.PluginPWAConfig={install:false,caching:false,splash:false,
                    transition:location.search==='?off'?false:undefined}</script>
                <script defer src="/plugin-pwa.js"></script>
                <main tabindex="-1" style="opacity:.9; transform:scale(.95)">Demo</main>''')
        t.route('http://localhost/**',serve)
        t.goto('http://localhost/')
        t.evaluate("PluginPWA.ready")
        assert t.evaluate("""()=>{
            window.view=document.querySelector('main');
            view.focus();
            if(view.getAnimations().length || PluginPWA.transition(null))return false;
            const local=view.animate({color:['red','blue']},5000);
            const start=PluginPWA.transition(view);
            const first=view.getAnimations().find(a=>a!==local);
            if(!start || first.effect.getTiming().duration!==160)return false;
            PluginPWA.transition(view,{effect:'slide'});
            if(first.playState!=='idle' || local.playState==='idle')return false;
            local.cancel();
            document.documentElement.dir='rtl';
            PluginPWA.transition(view,{effect:'slide'});
            const slide=view.getAnimations()[0];
            if(parseFloat(slide.effect.getKeyframes()[0].translate)!==-36)return false;
            if(slide.effect.getTiming().duration!==300)return false;
            slide.pause();slide.currentTime=150;
            if(parseFloat(getComputedStyle(view).translate)>-5)return false;
            PluginPWA.transition(view,{effect:'slide',direction:'back',duration:330,distance:48});
            const custom=view.getAnimations()[0];
            if(custom.effect.getTiming().duration!==330)return false;
            if(parseFloat(custom.effect.getKeyframes()[0].translate)!==48)return false;
            if(PluginPWA.transition(view,{duration:0}) || custom.playState!=='idle')return false;
            PluginPWA.transition(view,{effect:'lift'});
            const a=view.getAnimations()[0];
            a.pause();a.currentTime=75;
            return slide.playState==='idle' && view.getAnimations().length===1 &&
                parseFloat(getComputedStyle(view).opacity)<.9 && document.activeElement===view;
        }""")
        t.emulate_media(reduced_motion="reduce")
        t.wait_for_function("!view.getAnimations().length",timeout=3000)
        assert t.evaluate('!PluginPWA.transition(view)')
        # WebKit updates existing MediaQueryList objects on the change event.
        t.evaluate("""window.preference=matchMedia('(prefers-reduced-motion: reduce)');
            preference.addEventListener('change',e=>window.restored=!e.matches)""")
        t.emulate_media(reduced_motion="no-preference")
        t.wait_for_function("window.restored",timeout=3000)
        assert t.evaluate("""async()=>{
            if(!PluginPWA.transition(view))return false;
            await view.getAnimations()[0].finished;
            if(getComputedStyle(view).opacity!=='0.9' || view.style.transform!=='scale(0.95)')return false;
            view.animate=()=>{throw Error('unsupported')};
            if(PluginPWA.transition(view))return false;
            view.animate=undefined;
            return !PluginPWA.transition(view);
        }""")
        t.goto('http://localhost/?off')
        assert t.evaluate("!PluginPWA.transition(document.querySelector('main'),{effect:'lift'})")
        assert not errors,errors
        print('PASS',name,'rapid swaps, RTL, live reduced motion, style cleanup and fallbacks')
        b.close()
