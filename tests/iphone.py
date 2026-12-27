"""Check the iPhone instructions with the real bundled installer, without native UI."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

client = Path(__file__).resolve().parents[1]/'dist'/'plugin-pwa.js'
ua = ('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 '
      '(KHTML, like Gecko) Version/{}.0 Mobile/15E148 Safari/604.1')
html = """<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="manifest" href="/manifest">
<script>window.PluginPWAConfig = {name:'Field Notes',caching:false,splash:false,
    install:{prompt:location.search==='?auto'?'auto':'manual',delay:900,iphoneGuide:true}}</script>
<script defer src="/plugin-pwa.js"></script>
<button data-pwa-install>Install</button>"""

def serve(route):
    path = route.request.url
    if path.endswith('.js'):
        return route.fulfill(path=client, content_type='text/javascript')
    if path.endswith('/manifest'):
        return route.fulfill(json={'name':'Field Notes', 'display':'standalone', 'start_url':'/'})
    route.fulfill(content_type='text/html', body=html)

with sync_playwright() as p:
    for engine in os.environ.get('ENGINES','chromium').split(','):
        browser = getattr(p,engine).launch(executable_path=os.environ.get(engine.upper()))
        errors = []
        for version, menu in [(26,'more'), (27,'page'), (18,'bar')]:
            t = browser.new_page(viewport={'width':390,'height':650},has_touch=True,is_mobile=True,
                                 user_agent=ua.format(version),reduced_motion='reduce')
            t.add_init_script("Object.defineProperty(navigator,'maxTouchPoints',{configurable:true,value:5})")
            t.set_default_timeout(6500)
            t.on('pageerror',lambda err:errors.append(str(err)))
            t.route('**/*',serve)
            t.goto('http://localhost/' + ('?auto' if version == 26 else ''))
            t.evaluate('PluginPWA.ready')
            trigger = t.locator('[data-pwa-install]')
            if version == 26:
                t.locator('pwa-install button.install:visible').first.click()
            else:
                trigger.click()
            sheet = t.locator('dialog.iphone[open]')
            sheet.wait_for()
            assert t.locator('pwa-install').evaluate('e=>e.isDialogHidden')
            steps = sheet.locator('li')
            assert steps.count() == 4
            labels = ['Share', 'View More', 'Add to Home Screen', 'Add']
            for index, label in enumerate(labels):
                assert label in steps.nth(index).inner_text()
            assert sheet.locator('li button,li a').count() == 0
            icons = sheet.locator('li strong svg.safari-icon')
            assert icons.count() == 3
            assert icons.evaluate_all('''icons=>icons.every(icon=>
                icon.getAttribute('aria-hidden')==='true' && getComputedStyle(icon).pointerEvents==='none'
                && icon.getBoundingClientRect().width>=20)''')
            plain = sheet.get_by_role('radio',name='Text')
            pictures = sheet.get_by_role('radio',name='Pictures')
            samples = sheet.locator('.sample:visible')
            assert pictures.is_checked() and samples.count() == 4
            assert 'Add to Home Screen' in samples.nth(2).inner_text()
            accessible = sheet.locator('ol').aria_snapshot()
            assert all(label in accessible for label in [*labels, 'if shown.', 'in the top right.'])
            assert 'Copy' not in accessible
            def check_pictures():
                assert sheet.locator('.picture-key').is_visible()
                assert sheet.locator('.bar svg:visible').count() == 1
                assert sheet.locator('.target').evaluate_all('''targets=>{
                    const styles=targets.map(el=>getComputedStyle(el, '::after'));
                    return targets.length===4 && targets[2].classList.contains('sample')
                        && styles.every(s=>s.border===styles[0].border && s.borderWidth==='3px'
                            && s.borderColor==='rgb(255, 218, 0)' && s.borderStyle==='solid');
                }''')
                assert sheet.locator('.views').evaluate('''e=>{
                    const r=e.getBoundingClientRect();
                    return r.top>=e.closest('.phone').querySelector('ol').getBoundingClientRect().bottom-1
                        && r.width<=innerWidth/2 && r.right<=innerWidth && r.height>=44;
                }''')
                assert sheet.locator('li .instruction').evaluate_all('''items=>items.length===4 &&
                    items.every(e=>e.offsetWidth===1 && getComputedStyle(e).clipPath!=='none')''')
                assert samples.evaluate_all('''rows=>rows.every(row=>{
                    const item=row.parentElement, r=row.getBoundingClientRect(), b=item.getBoundingClientRect();
                    return r.left >= b.left+36 && Math.abs(r.top-b.top)<1 && Math.abs(r.height-b.height)<1;
                })''')
                actions = sheet.locator('.actions svg')
                assert actions.count() == 4
                assert actions.last.evaluate('''icon=>{
                    const r=icon.getBoundingClientRect(), text=document.createRange();
                    text.selectNodeContents(icon.nextSibling);
                    return r.width>=44 && Math.abs(r.width-r.height)<1 && getComputedStyle(icon).borderRadius==='50%'
                        && text.getBoundingClientRect().top>=r.bottom && icon.nextSibling.textContent==='View More';
                }''')
            check_pictures()
            assert samples.evaluate_all('''rows=>rows.every(e=>e.getAttribute('aria-hidden')==='true'
                && getComputedStyle(e).pointerEvents==='none')''')
            assert sheet.locator('.phone-scroll').evaluate('e=>e.scrollHeight<=e.clientHeight')
            assert 'Example' not in sheet.inner_text()
            plain.click()
            assert plain.is_checked() and samples.count() == 0
            assert sheet.locator('.picture-key').is_hidden()
            assert sheet.locator('.instruction').first.bounding_box()['width'] > 100
            assert steps.last.inner_text() == 'Tap Add in the top right.'
            assert 'Open as Web App' not in sheet.inner_text()
            assert 'See pictures' not in sheet.inner_text()
            assert sheet.locator('.pictures,.examples,figure').count() == 0
            cue = sheet.locator('.cue span')
            assert cue.inner_text() == 'Tap Share'
            arrow = sheet.locator('.cue svg')
            assert arrow.bounding_box()['height'] >= 52
            assert cue.evaluate("e=>e.offsetWidth===1 && getComputedStyle(e).clipPath!=='none'")
            assert sheet.locator('.cue').evaluate("e=>getComputedStyle(e).backgroundColor==='rgba(0, 0, 0, 0)'")
            def arrow_x():
                box = arrow.bounding_box()
                assert box['y']+box['height'] >= 630,box
                return round(box['x']+box['width']/2)
            assert abs(arrow_x()-195) < 2
            assert arrow.evaluate('e=>!e.getAnimations().length')
            if version == 26:
                t.emulate_media(reduced_motion='no-preference')
                t.wait_for_function("matchMedia('(prefers-reduced-motion: no-preference)').matches")
                assert arrow.evaluate('''e=>{
                    const [animation]=e.getAnimations();
                    if (!animation) return false;
                    animation.pause();
                    const {duration,iterations}=animation.effect.getTiming();
                    if (iterations!==Infinity || duration<2000) return false;
                    // Someone who reads the steps first should still see the arrow moving.
                    animation.currentTime=duration*10;
                    const start=e.getBoundingClientRect();
                    animation.currentTime+=duration/2;
                    const peak=e.getBoundingClientRect();
                    return Math.abs(start.left-peak.left)<1 && start.top-peak.top>2 && start.top-peak.top<=8;
                }''')
                t.emulate_media(reduced_motion='reduce')
                t.wait_for_function("matchMedia('(prefers-reduced-motion: reduce)').matches")
                assert arrow.evaluate('e=>!e.getAnimations().length')
            sheet.locator('.missing').click()
            assert sheet.locator('.phone').get_attribute('data-menu') == menu
            assert abs(arrow_x()-{'page':84,'more':350,'bar':195}[menu])<2
            pictures.click()
            assert pictures.is_checked() and samples.count() == 4
            assert sheet.locator('.compact').is_visible() == (menu != 'bar')
            assert sheet.locator('.strip').evaluate('''(strip, x)=>{
                const box=strip.getBoundingClientRect(), mark=strip.querySelector('.target').getBoundingClientRect();
                return Math.abs(mark.left+mark.width/2-(box.left+box.width*x/280))<1;
            }''', {'page':63, 'more':260, 'bar':140}[menu])
            assert steps.first.locator('svg.safari-icon').count() == 1
            assert cue.inner_text() == {'page':'Tap Page Menu', 'more':'Tap the three dots',
                                        'bar':'Tap the bottom edge'}[menu]
            sheet.locator('.missing').click()
            assert cue.inner_text() == 'Tap Share'
            assert abs(arrow_x()-195)<2
            sheet.locator('#close-sheet').click()
            sheet.wait_for(state='hidden')
            t.set_viewport_size({'width':320,'height':464})
            t.wait_for_function('visualViewport.width===320')
            trigger.click()
            sheet.wait_for()
            assert pictures.is_checked() and samples.count() == 4
            check_pictures()
            assert sheet.locator('.phone-scroll').evaluate('e=>e.scrollWidth<=e.clientWidth')
            assert sheet.locator('.phone-scroll').evaluate('e=>e.scrollHeight<=e.clientHeight')
            assert samples.last.bounding_box()['y'] + samples.last.bounding_box()['height'] <= sheet.locator('.missing').bounding_box()['y'] + 1
            plain.click()
            assert sheet.locator('.phone-scroll').evaluate('e=>e.scrollTop===0')
            t.set_viewport_size({'width':650,'height':320})
            sheet.locator('.rotate').wait_for()
            assert arrow.is_hidden()
            sheet.locator('#close-sheet').click()
            sheet.wait_for(state='hidden')
            assert trigger.evaluate('e=>document.activeElement===e')
            trigger.click()
            sheet.wait_for()
            assert plain.is_checked() and samples.count() == 0
            pictures.click()
            samples.last.scroll_into_view_if_needed()
            assert samples.last.bounding_box()['y'] + samples.last.bounding_box()['height'] <= sheet.locator('.missing').bounding_box()['y'] + 1
            t.evaluate("document.querySelector('pwa-install').dispatchEvent(new Event('pwa-install-available-event'))")
            t.wait_for_timeout(60)
            assert sheet.is_visible() and t.locator('pwa-install').evaluate('e=>e.isDialogHidden')
            t.evaluate("window.dispatchEvent(new Event('appinstalled'))")
            sheet.wait_for(state='hidden')
            assert trigger.is_hidden()
            t.close()
            print('PASS',engine,version,menu)
        browser.close()
        assert not errors,errors
