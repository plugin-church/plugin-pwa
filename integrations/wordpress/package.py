"""Create an installable adapter from the adjacent PHP files and the built JS."""
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
from re import search

here = Path(__file__).resolve().parent
dist = here.parents[1]/'dist'
name = 'plugin-pwa-wordpress'
version = search(r'Version: ([\d.]+)', (here/(name+'.php')).read_text())[1]
files = [(here/(name+'.php'),name+'.php'),(here/'settings.php','settings.php')]
for path in (dist/'plugin-pwa.js',dist/'plugin-pwa-sw.js'):
    if version not in path.read_text().splitlines()[0]:
        raise SystemExit('Build the matching client and worker first.')
    files.append((path,'assets/'+path.name))
output = here/(name+'.zip')
with ZipFile(output,'w') as archive:
    for source,destination in files:
        item=ZipInfo(name+'/'+destination, (2026,1,1,0,0,0))
        item.external_attr=0o100644 << 16
        archive.writestr(item,source.read_bytes(),compress_type=ZIP_DEFLATED,compresslevel=9)
print(output)
