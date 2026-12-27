"""Verify packaged files and prepare local extension dependencies for tests."""
import hashlib
import json
from pathlib import Path
from zipfile import ZipFile

root=Path(__file__).resolve().parents[1]
projects=root/'projects'
version=json.loads((projects/'package.json').read_text())['version']
checks={line[66:]:line[:64] for line in (root/'SHA256SUMS').read_text().splitlines()}
vsix=root/'dist'/f'codex-projects-{version}.vsix'
files=[vsix,*(root/'vendor').glob('*.whl')]
if len(files)!=3 or len(checks)!=3:
    raise SystemExit('Expected one VSIX and two Python wheels.')
for f in files:
    if hashlib.sha256(f.read_bytes()).hexdigest()!=checks[f.relative_to(root).as_posix()]:
        raise SystemExit('Checksum mismatch for '+f.name)

with ZipFile(vsix) as z:
    for item in z.namelist():
        if not item.startswith('extension/'):
            continue
        name=item[len('extension/'):]
        if not name or name.startswith('/') or '..' in name.split('/'):
            raise SystemExit('Invalid path in VSIX')
        data=z.read(item)
        dest=projects/name
        if name=='LICENSE.txt':
            dest=root/'LICENSE'
        elif not dest.resolve().is_relative_to(projects.resolve()) or dest.is_symlink():
            raise SystemExit('Unexpected path for '+name)
        elif name.startswith(('vendor/','node_modules/ws/')) and not dest.exists():
            dest.parent.mkdir(parents=True,exist_ok=True)
            with dest.open('xb') as fp:
                fp.write(data)
        if dest.read_bytes()!=data:
            raise SystemExit('VSIX and local files differ at '+name)
print('Verified checksums and VSIX source. Local test dependencies are ready.')
