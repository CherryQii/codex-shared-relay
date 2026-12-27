#!/usr/bin/python3 -I
"""Build a self-contained VSIX with only the needed JS and the ws license."""
import json
import hashlib
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED, ZipInfo
base = Path(__file__).resolve().parent
meta = json.loads((base / 'package.json').read_text())
version = meta['version']
ws = base / 'node_modules/ws'
assert json.loads((ws/'package.json').read_text())['version'] == meta['dependencies']['ws']
target=base.parent/'dist'/f'codex-projects-{version}.vsix'
target.parent.mkdir(exist_ok=True)
manifest=f'''<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011" xmlns:d="http://schemas.microsoft.com/developer/vsx-schema-design/2011">
<Metadata>
<Identity Language="en-US" Id="{meta['name']}" Version="{version}" Publisher="{meta['publisher']}"/>
<DisplayName>{meta['displayName']}</DisplayName>
<Description xml:space="preserve">{meta['description']}</Description>
<Properties>
<Property Id="Microsoft.VisualStudio.Code.Engine" Value="{meta['engines']['vscode']}"/>
<Property Id="Microsoft.VisualStudio.Code.ExtensionKind" Value="workspace"/>
<Property Id="Microsoft.VisualStudio.Code.ExecutesCode" Value="true"/>
</Properties>
</Metadata>
<Installation><InstallationTarget Id="Microsoft.VisualStudio.Code"/></Installation>
<Dependencies/>
<Assets><Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true"/></Assets>
</PackageManifest>'''
types='''<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="json" ContentType="application/json"/>
<Default Extension="css" ContentType="text/css"/>
<Default Extension="txt" ContentType="text/plain"/>
<Default Extension="js" ContentType="application/javascript"/>
<Default Extension="vsixmanifest" ContentType="text/xml"/>
<Override PartName="/extension/node_modules/ws/LICENSE" ContentType="text/plain"/>
</Types>'''
files=[base/f for f in ['package.json','package.nls.json','package.nls.zh-cn.json','language.js','extension.js','catalog.js','feed.js','tabs.js','destinations.js','reader.js','reader.css']]
files += [base/'vendor'/f for f in ['markdown.js','math.js','node_modules/katex/index.js','katex.css',
          'markdown-it-LICENSE.txt','katex-LICENSE.txt','markdown-it-katex-LICENSE.txt']]
modules = ('buffer-util constants event-target extension limiter permessage-deflate receiver '
           'sender stream subprotocol validation websocket-server websocket').split()
files += [ws/'index.js',ws/'package.json',ws/'LICENSE', *[ws/'lib'/f'{name}.js' for name in modules]]
with ZipFile(target,'w',compression=ZIP_DEFLATED) as z:
    def write(name,data):
        info=ZipInfo(name,(2026,1,1,0,0,0))
        info.external_attr=0o100644<<16
        z.writestr(info,data,compress_type=ZIP_DEFLATED,compresslevel=9)
    write('extension.vsixmanifest',manifest)
    write('[Content_Types].xml',types)
    write('extension/LICENSE.txt',(base.parent/'LICENSE').read_bytes())
    for f in files:
        write('extension/'+f.relative_to(base).as_posix(),f.read_bytes())
pins=[target, *[base.parent/'vendor'/f'websockets-{v}-py3-none-any.whl' for v in ['16.0','17.2']]]
(base.parent/'SHA256SUMS').write_text(''.join(
    hashlib.sha256(f.read_bytes()).hexdigest()+'  '+f.relative_to(base.parent).as_posix()+'\n' for f in pins))
print(target)
