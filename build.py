"""Build the two deployable files locally. No downloads, transpiler or npm."""
from pathlib import Path
from json import dumps
from shutil import copyfile

root = Path(__file__).resolve().parent
out = root/'dist'
out.mkdir(exist_ok=True)
read = lambda name: (root/name).read_text(encoding='utf-8').strip()
vendor = read('vendor/pwa-install-0.7.0.js').split('//# sourceMappingURL=')[0]
src = read('src/plugin-pwa.js')
src = src.replace('/*::splash::*/', read('src/splash.js'))
src = src.replace('/*::cache::*/', read('src/cache.js'))
src = src.replace('/*::navigation::*/', read('src/navigation.js'))
src = src.replace('/*::storage::*/', read('src/storage.js'))
src = src.replace('/*::audit::*/', read('src/audit.js'))
src = src.replace('/*::installer::*/', vendor)
src = src.replace('/*::guide::*/', read('src/guide.js'))
src = src.replace('"" /*::css::*/', dumps(read('src/guide.css')))
assert '/*::' not in src
(out/'plugin-pwa.js').write_text(src + '\n/*!\n' + read('vendor/NOTICES.txt') + '\n*/\n', encoding='utf-8')
copyfile(root/'src/plugin-pwa-sw.js', out/'plugin-pwa-sw.js')
