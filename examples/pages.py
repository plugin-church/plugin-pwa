"""Build a static, allowlisted Pages site. Preview under the repository path with --serve."""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from functools import partial
from pathlib import Path
import argparse
import shutil

root = Path(__file__).resolve().parents[1]
site = root/'build'/'pages'/'plugin-pwa'

def build(folder=site):
    folder.mkdir(exist_ok=True, parents=True)
    sources = [root/'examples'/'field-notes'/name for name in
               ('index.html','icon.svg','landscapes.js','app.css','app.js')]
    sources += [root/'dist'/name for name in ('plugin-pwa.js','plugin-pwa-sw.js')]
    extra = set(p.name for p in folder.iterdir()) - {f.name for f in sources} - {'.nojekyll'}
    if extra:
        raise ValueError(f'Unexpected files in build directory: {extra}')
    for file in sources:
        shutil.copyfile(file,folder/file.name)
    (folder/'.nojekyll').write_bytes(b'')

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--serve',action='store_true')
    args=parser.parse_args()
    build()
    print(site)
    if args.serve:
        handler=partial(SimpleHTTPRequestHandler,directory=site.parent)
        with ThreadingHTTPServer(('127.0.0.1',8080),handler) as server:
            print('Open http://127.0.0.1:8080/plugin-pwa/')
            server.serve_forever()
