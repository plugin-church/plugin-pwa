"""Serve the demo and the two deployable assets on loopback only."""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from functools import partial
from tempfile import TemporaryDirectory
from shutil import copyfile
from contextlib import contextmanager

root = Path(__file__).resolve().parent

@contextmanager
def preview(port=0):
    with TemporaryDirectory() as temp:
        folder = Path(temp)
        for f in (root/'dist').glob('*.js'):
            copyfile(f, folder/f.name)
        for name in ['index.html','guide.html','demo.css','demo.js']:
            copyfile(root/'demo'/name,folder/name)
        handler = partial(SimpleHTTPRequestHandler, directory=temp)
        with ThreadingHTTPServer(('127.0.0.1',port),handler) as server:
            yield server,folder

if __name__=='__main__':
    with preview(8080) as (httpd, folder):
        print('Open http://127.0.0.1:8080/ to try the install prompt.')
        httpd.serve_forever()
