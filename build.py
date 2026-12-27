"""Build locally with Python. Release minification uses a pinned local Terser."""
from pathlib import Path
from json import dumps
import argparse
import subprocess

root = Path(__file__).resolve().parent
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--minify',action='store_true',help='Build the release files after npm ci')
args = parser.parse_args()
out = root/'dist'
out.mkdir(exist_ok=True)
read = lambda name: (root/name).read_text(encoding='utf-8').strip()
vendor = read('vendor/pwa-install-0.7.0.js').split('//# sourceMappingURL=')[0]
# Remove the whitespace-only lines in the bundled HTML templates.
vendor = '\n'.join(line if line.strip() else '' for line in vendor.split('\n'))
src = read('src/plugin-pwa.js')
src = src.replace('/*::splash::*/', read('src/splash.js'))
src = src.replace('/*::cache::*/', read('src/cache.js'))
src = src.replace('/*::transitions::*/', read('src/transitions.js'))
src = src.replace('/*::navigation::*/', read('src/navigation.js'))
src = src.replace('/*::storage::*/', read('src/storage.js'))
src = src.replace('/*::audit::*/', read('src/audit.js'))
src = src.replace('/*::installer::*/', vendor)
src = src.replace('/*::guide::*/', read('src/guide.js'))
src = src.replace('/*::iphone::*/', read('src/iphone.js'))
src = src.replace('"" /*::iphone-css::*/', dumps(read('src/iphone.css')))
src = src.replace('"" /*::css::*/', dumps(read('src/guide.css')))
assert '/*::' not in src
worker = read('src/plugin-pwa-sw.js')
if args.minify:
    terser = root/'node_modules'/'terser'/'bin'/'terser'
    if not terser.is_file():
        parser.error('Run npm ci --ignore-scripts before building a release.')
    def compact(source):
        header, body = source.split('\n',1)
        result = subprocess.run(['node',str(terser),'--ecma','2020','--compress','passes=2','--mangle'],
                                input=body,encoding='utf-8',stdout=subprocess.PIPE,check=True)
        return header + '\n' + result.stdout.rstrip()
    src, worker = compact(src), compact(worker)
(out/'plugin-pwa.js').write_text(src + '\n/*!\n' + read('vendor/NOTICES.txt') + '\n*/\n', encoding='utf-8')
(out/'plugin-pwa-sw.js').write_text(worker+'\n', encoding='utf-8')
