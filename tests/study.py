"""Two origins, real service worker, public executable allowlist and offline launch."""
import os
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright

dist = Path(__file__).resolve().parents[1] / 'dist'
state = {'approved': True, 'offline': False, 'disabled': False, 'cache': 'public, max-age=300'}
requests = []


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        if state['offline']:
            self.close_connection = True
            return

        def send(body, content='text/javascript', cache='public, max-age=300', status=200, host=None):
            if isinstance(body, str):
                body = body.encode()
            self.send_response(status)
            self.send_header('Content-Type', content)
            self.send_header('Content-Length', str(len(body)))
            self.send_header('Cache-Control', cache)
            self.send_header('Access-Control-Allow-Origin', '*')
            if host:
                self.send_header('Access-Control-Expose-Headers', 'X-Plugin-Study-Host')
                self.send_header('X-Plugin-Study-Host', host)
            self.end_headers()
            self.wfile.write(body)

        if self.server is site:
            if self.path in ['/plugin-pwa.js', '/plugin-pwa-sw.js']:
                return send((dist / self.path[1:]).read_bytes())
            setting = 'false' if state['disabled'] else repr(service)
            return send(f"""<!doctype html><title>Church</title>
                <script>window.PluginPWAConfig={{caching:{{studyOrigin:{setting}}}}}</script>
                <script defer data-pages="./" data-prompt="off" src="/plugin-pwa.js"></script>
                <script defer crossorigin="anonymous" data-church="test" src="{service}/embed/install.js"></script>""", 'text/html')
        requests.append((self.path, self.headers.get('Cookie'), self.headers.get('Authorization')))
        if self.path == '/embed/install.js':
            return send("window.mode='live'", cache='no-store', host=origin if state['approved'] else 'iframe')
        if self.path == '/embed/offline.js':
            if not state['approved']:
                return send('', status=403, cache='no-store')
            return send(f"import('{service}/embed/plugin-study.js').then(m=>window.mode=m.mode)",
                        host=state.get('host', origin), cache=state['cache'])
        if self.path == '/embed/plugin-study.js':
            return send("export const mode='saved'")
        return send("window.unrelated=true")


def server():
    result = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
    threading.Thread(target=result.serve_forever, daemon=True).start()
    return result, 'http://127.0.0.1:' + str(result.server_port)


site, origin = server()
remote, service = server()
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ.get('CHROMIUM'))
    try:
        def visit(ctx):
            tab = ctx.new_page()
            tab.goto(origin)
            tab.evaluate('PluginPWA.cache.ready')
            return tab

        def external(tab):
            urls = tab.evaluate('PluginPWA.cache.info().then(info=>info.entries.map(e=>e.url))')
            return sorted(url for url in urls if url.startswith(service))

        ctx = browser.new_context()
        ctx.add_cookies([{'url': service, 'name': 'login', 'value': 'private'}])
        page = visit(ctx)
        assert page.evaluate('window.mode') == 'live'
        assert external(page) == [service+'/embed/offline.js', service+'/embed/plugin-study.js']
        assert not any(cookie or auth for _, cookie, auth in requests)
        excluded = [service+path for path in ['/embed/install.js', '/embed/token', '/other.js',
                                               '/embed/plugin-study.js?v=1', '/embed/renew']]
        assert page.evaluate('paths=>PluginPWA.cache.precache(paths)', excluded)['saved'] == []
        page.close()
        state['offline'] = True
        page = visit(ctx)
        page.wait_for_function("window.mode==='saved'", timeout=4000)
        print('PASS remote Study starts offline with only the approved public scripts cached')
        state.update(offline=False, approved=False)
        page.reload()
        page.wait_for_function("window.mode==='live'", timeout=4000)
        page.wait_for_function("""() => PluginPWA.cache.info().then(info=>
            !info.entries.some(e=>e.url.endsWith('/embed/offline.js')))""", timeout=4000)
        ctx.close()
        print('PASS live installer wins and revocation removes offline startup')
        for options in [dict(approved=False), dict(approved=True, host='https://wrong.example'),
                        dict(host=origin, cache='private, no-store'), dict(cache='public', disabled=True)]:
            state.update(options)
            requests.clear()
            ctx = browser.new_context()
            page = visit(ctx)
            assert not external(page), options
            assert not any(path=='/embed/plugin-study.js' for path, _, _ in requests), options
            ctx.close()
        print('PASS unapproved, mismatched, private and opted-out configurations stay online only')
    finally:
        browser.close()
        site.shutdown()
        remote.shutdown()
