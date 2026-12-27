"""Validate a real offline extension install. Both HOME and VS Code data are isolated."""
import json
import os
from pathlib import Path
import subprocess
import sys
from lab import CODEX, Client, Lab, ROOT

server_root = Path(os.environ.get('VSCODE_AGENT_FOLDER') or Path.home()/'.vscode-server')
servers=[p for pat in ['cli/servers/Stable-*/server/bin/code-server','bin/*/bin/code-server']
         for p in server_root.glob(pat)]
if not servers and not sys.argv[1:]:
    sys.exit('This integration test requires a VS Code Server bin/code-server path.')
server = Path(sys.argv[1]) if sys.argv[1:] else max(servers,key=lambda p:p.stat().st_mtime)
meta = json.loads((ROOT/'projects/package.json').read_text())
with Lab(managed_mode=True) as lab:
    bindir = lab.home/'.local/bin'
    dest=lab.home/'.vscode-server'
    dest.mkdir()
    config = [sys.executable, ROOT/'install.py']
    opts = ['--code-server',server,'--codex',CODEX,'--server-root',dest]
    def run(cmd,env=lab.env):
        return subprocess.run(cmd,cwd=lab.work,env=env,capture_output=True,text=True,check=True,timeout=110).stdout
    print(run([*config,'install','--with-vscode',*opts]))
    report=json.loads(run([*config,'doctor','--json',*opts]))
    assert report['companion']==meta['version'] and report['socket_ready'],report
    clean=dict(lab.env)
    del clean['CODEX_HOME']
    assert str(lab.daemon.pid) in run([bindir/'codex-shared','status'],env=clean)
    client=Client(lab,bindir/'codex-sidebar')
    assert 'adapters=1' in run([bindir/'codex-shared','status'])
    client.close()
    assert run([bindir/'codex-sidebar','--version'],env=clean)==run([CODEX,'--version'])
    run([*config,'disable'])
    assert not os.path.lexists(bindir/'codex-sidebar') and lab.daemon.poll() is None
    print('PASS real code-server, private VSIX registry, pinned CLI and home, stdio handshake, safe disable')
