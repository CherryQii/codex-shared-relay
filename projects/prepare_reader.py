"""Reproduce the offline reading assets from pinned, integrity-checked npm archives."""
import base64
import hashlib
import io
from pathlib import Path
import re
import tarfile
from urllib.request import urlopen

out = Path(__file__).resolve().parent / 'vendor'
out.mkdir(exist_ok=True)
def archive(name, version, digest):
    base = name.split('/')[-1]
    with urlopen(f'https://registry.npmjs.org/{name}/-/{base}-{version}.tgz', timeout=45) as response:
        data = response.read(20 << 20)
    if hashlib.sha512(data).digest() != base64.b64decode(digest):
        raise ValueError('Unexpected package contents: '+name)
    tgz = tarfile.open(fileobj=io.BytesIO(data), mode='r:gz')
    def read(path):
        return tgz.extractfile('package/'+path).read()
    (out/(base+'-LICENSE.txt')).write_bytes(read('LICENSE'))
    return read

md = archive('markdown-it','15.2.2','pGN/uzpFJntXypDJ9SCeQaeDqppePXLyoXEjLWG1d0M5HEkMWCXyAG41SDoWZN80alIzb7HnbURo4ixRWiV32A==')
tex = archive('katex','0.16.47','Eeo8Ys1doU1z+x8AZsPpQu+p/QcZBI5PeOo7QGQdy2x2m0MU/hYagBbGOmXwr5KVbEfVuWv9LpnQWeehogurjg==')
plugin = archive('@vscode/markdown-it-katex','1.1.2','+4IIv5PgrmhKvW/3LpkpkGg257OViEhXkOOgCyj5KMsjsOfnRXkni8XAuuF9Ui5p3B8WnUovlDXAQNb8RJ/RaQ==')
(out/'markdown.js').write_bytes(md('dist/browser/markdown-it.umd.min.js'))
(out/'math.js').write_bytes(plugin('dist/index.js'))
(out/'node_modules/katex').mkdir(parents=True,exist_ok=True)
(out/'node_modules/katex/index.js').write_bytes(tex('dist/katex.min.js'))
def embed(m):
    font = tex('dist/'+m.group(1))
    return 'src:url(data:font/woff2;base64,'+base64.b64encode(font).decode()+') format("woff2")'
css=re.sub(r'src:url\((fonts/KaTeX_[A-Za-z0-9_-]+\.woff2)\)[^};]*',embed,tex('dist/katex.min.css').decode())
if 'url(fonts/' in css or 'data:font/woff2' not in css:
    raise ValueError('Unexpected KaTeX font layout')
(out/'katex.css').write_text(css)

ws = archive('ws','8.23.1','1rzWDSN0NOi3tpwgHsQExjWRoKUGtjCkJ2gZRaaRtzhYLboMytOI9pj9PU7yCgY37auqdd4OyLofZDbkeuZmPA==')
dest = out.parent/'node_modules/ws'
(dest/'lib').mkdir(parents=True,exist_ok=True)
modules = ('buffer-util constants event-target extension limiter permessage-deflate receiver '
           'sender stream subprotocol validation websocket-server websocket').split()
for filename in ['LICENSE','index.js','package.json', *['lib/'+name+'.js' for name in modules]]:
    (dest/filename).write_bytes(ws(filename))
