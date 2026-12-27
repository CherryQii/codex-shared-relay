#!/usr/bin/env python3
"""Offline installer and limited, shareable diagnostics for Codex Shared Relay."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import shlex
import shutil
import subprocess
import sys
import tempfile
import uuid
from zipfile import BadZipFile, ZipFile

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))
from relay_common import codex_home, probe, real_cli, wheel

META = json.loads((ROOT/'projects/package.json').read_text())
VERSION = META['version']
ID = META['publisher'] + '.' + META['name']
VSIX = ROOT/'dist'/f'codex-projects-{VERSION}.vsix'
BASE = Path.home()/'.local/share/codex-shared-relay'
BIN = Path.home()/'.local/bin'
NAMES = ('codex-shared','codex-sidebar')


def require(ok, msg):
    if not ok:
        raise ValueError(msg)


def cli_info(cli):
    def ask(args):
        r = subprocess.run([cli, *args], capture_output=True, text=True, errors='replace',
                           timeout=12, stdin=subprocess.DEVNULL)
        return r.stdout if not r.returncode else ''
    v = re.search(r'\b\d+\.\d+\.\d+[\w.+-]*', ask(['--version']))
    help_text = ask(['resume','--help'])
    return v.group(0) if v else 'unknown', '--remote ' in help_text and 'unix://' in help_text


def server(root, override):
    if override:
        p = Path(override).expanduser()
        return p if p.is_absolute() and p.name=='code-server' and p.is_file() and os.access(p,os.X_OK) else None
    choices = [p for pattern in ('cli/servers/Stable-*/server/bin/code-server','bin/*/bin/code-server')
               for p in root.glob(pattern) if p.is_file() and os.access(p,os.X_OK)]
    return max(choices,key=lambda p:p.stat().st_mtime,default=None)


def extensions(root):
    registry = root/'extensions/extensions.json'
    if not registry.is_file():
        return {}
    return {x['identifier']['id']:x for x in json.loads(registry.read_text())}


def diagnose(args):
    out = dict(relay=VERSION, system=platform.system(), arch=platform.machine(),
               python=platform.python_version(), custom_home=bool(os.environ.get('CODEX_HOME')),
               cli='missing', remote_unix=False, socket_ready=False, remote_control='unknown',
               server_found=bool(server(args.server_root,args.code_server)), sidebar=None,
               cli_override=None, companion=None)
    try:
        wheel()
        out['dependency']='ok'
    except ValueError:
        out['dependency']='unsupported-or-missing'
    try:
        out['cli'],out['remote_unix']=cli_info(real_cli(args.codex))
    except (ValueError,OSError,subprocess.TimeoutExpired):
        pass
    try:
        reg=extensions(args.server_root)
        out['companion']=reg.get(ID,{}).get('version')
        ext=reg.get('openai.chatgpt')
        if ext:
            out['sidebar']=ext.get('version')
            path=args.server_root/'extensions'/ext['relativeLocation']/'package.json'
            config=json.loads(path.read_text())['contributes']['configuration']
            out['cli_override']=any('chatgpt.cliExecutable' in c.get('properties',{})
                for c in (config if isinstance(config,list) else [config]))
    except (KeyError,OSError,ValueError,TypeError):
        pass
    try:
        _,out['remote_control']=probe()
        out['socket_ready']=True
    except Exception as exc:
        out['socket_error']=type(exc).__name__
    out['launcher_conflicts']=[n for n in NAMES if os.path.lexists(BIN/n) and not owned(n)]
    if args.json:
        print(json.dumps(out,sort_keys=True))
    else:
        for k,v in out.items():
            print(f'{k:20} {v}')
        if not out['socket_ready']:
            print('No verified connection. Check the existing daemon and CODEX_HOME. Nothing was started.')
        if out['cli_override'] is False:
            print('Skip Sidebar configuration on this build. CLI remains a separate option.')
        if out['launcher_conflicts']:
            print('There are existing launcher names. Installation will leave them alone.')
    return out


def owned(name):
    p=BIN/name
    return p.is_symlink() and p.readlink()==BASE/'current'/name


def validate_dir():
    if os.path.lexists(BASE):
        require(BASE.is_dir() and not BASE.is_symlink() and BASE.stat().st_uid==os.getuid()
                and not BASE.stat().st_mode & 0o077,'Expected a private, user-owned relay directory.')
    for name in NAMES:
        if os.path.lexists(BIN/name):
            require(owned(name),f'Refusing to replace or remove unrelated {BIN/name}.')
    for slot in ('current','previous'):
        p=BASE/slot
        if os.path.lexists(p):
            require(p.is_symlink() and p.readlink().parent==BASE and p.readlink().name.startswith('release-')
                    and p.resolve().parent==BASE.resolve() and (p/'runtime.json').is_file(),
                    'Unexpected relay link. No changes made.')


def switch(slot,release):
    staged=BASE/('.next-'+uuid.uuid4().hex)
    staged.symlink_to(release)
    staged.replace(BASE/slot)


def install(args):
    dependency=wheel()
    cli=real_cli(args.codex)
    home=codex_home()
    # Preflight before creating a release or asking VS Code to install anything.
    validate_dir()
    version,compatible=cli_info(cli)
    require(compatible,'codex resume --help must support --remote unix://. Run doctor and check the CLI version.')
    if args.with_vscode:
        exe=server(args.server_root,args.code_server)
        require(exe,'Cannot locate VS Code Server. Connect via SSH once or pass --code-server and --server-root.')
        reg=extensions(args.server_root)
        require(not any(k.endswith('.codex-projects') and k!=ID for k in reg),
                'Another Codex Projects extension is installed. Remove the duplicate extension in VS Code before migrating.')
        sums=(ROOT/'SHA256SUMS').read_text().splitlines()
        expected=hashlib.sha256(VSIX.read_bytes()).hexdigest()+'  dist/'+VSIX.name
        require(expected in sums,'VSIX checksum mismatch. Verify the package before installing.')
        with ZipFile(VSIX) as archive:
            require(not archive.testzip() and json.loads(archive.read('extension/package.json'))==META,
                    'Invalid or mismatched VSIX. Rebuild the package.')
        existing=reg.get(ID,{}).get('version')
        if existing and existing!=VERSION:
            require(args.replace_extension,'Another relay VSIX version is installed. Use --replace-extension to change it.')
    require('\n' not in sys.executable and Path(sys.executable).is_absolute(),'Expected an absolute Python path.')
    BIN.mkdir(parents=True,exist_ok=True)
    BASE.mkdir(parents=True,exist_ok=True,mode=0o700)
    validate_dir()
    release=Path(tempfile.mkdtemp(prefix='release-',dir=BASE))
    (release/'vendor').mkdir()
    shutil.copyfile(dependency,release/'vendor'/dependency.name)
    shutil.copyfile(ROOT/'relay_common.py',release/'relay_common.py')
    (release/'runtime.json').write_text(json.dumps(dict(cli=cli,home=str(home),version=VERSION)))
    for name in NAMES:
        target=release/name
        # A shell trampoline supports virtualenvs and paths containing spaces. Never interpolate arguments.
        source=(ROOT/name).read_text()
        launcher='#!/bin/sh\nexec '+shlex.quote(sys.executable)+' -I '+shlex.quote(str(release/(name+'.py')))+' "$@"\n'
        (release/(name+'.py')).write_text(source)
        target.write_text(launcher)
        target.chmod(0o700)
    subprocess.run([sys.executable,'-I','-c',
                    'import sys;sys.path.insert(0,sys.argv[1]);from relay_common import use_vendor;'
                    'use_vendor();from websockets.asyncio.client import unix_connect;'
                    'from websockets.sync.client import unix_connect',str(release)],check=True)
    if args.with_vscode:
        if existing!=VERSION or args.replace_extension:
            cmd=[exe,'--server-data-dir',args.server_root,'--extensions-dir',args.server_root/'extensions',
                 '--install-extension',VSIX,'--telemetry-level','off']
            if args.replace_extension:
                cmd.append('--force')
            subprocess.run(cmd,check=True,timeout=90)
        require(extensions(args.server_root).get(ID,{}).get('version')==VERSION,
                'Could not confirm the remote VSIX install. Relay launchers not changed.')
    # Only links owned by this installer are switched. Retain both releases.
    if (BASE/'current').exists():
        switch('previous',(BASE/'current').readlink())
    for name in NAMES:
        if not owned(name):
            (BIN/name).symlink_to(BASE/'current'/name)
    switch('current',release)
    print(f'Relay {VERSION} ready for Codex {version}. Desktop settings unchanged.')
    print('Check:',shlex.quote(str(BIN/'codex-shared')),'status')
    if args.with_vscode:
        print('Open Shared Codex in the VS Code status bar. Reload an old window only after its tasks finish.')
    else:
        print('Optional VS Code extension:',VSIX)


def main():
    os.umask(0o077)
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('action',nargs='?',default='doctor',choices=['doctor','install','rollback','disable'])
    p.add_argument('--json',action='store_true',help='compact diagnostic report')
    p.add_argument('--codex',help='absolute path to the real Codex executable')
    p.add_argument('--with-vscode',action='store_true',help='install the bundled VSIX into VS Code Server')
    p.add_argument('--replace-extension',action='store_true',help='explicitly replace another version of this VSIX')
    p.add_argument('--server-root',type=Path,default=Path(os.environ.get('VSCODE_AGENT_FOLDER') or
                   Path.home()/'.vscode-server'),help='VS Code Server data root')
    p.add_argument('--code-server',help='absolute path to bin/code-server of Microsoft VS Code Server')
    args=p.parse_args()
    require(args.server_root.is_absolute(),'--server-root must be absolute')
    if args.action=='doctor':
        diagnose(args)
    elif args.action=='install':
        install(args)
    else:
        validate_dir()
        if args.action=='rollback':
            require((BASE/'previous').exists() and (BASE/'current').exists() and all(map(owned,NAMES)),
                    'No active installation with a previous version.')
            old=(BASE/'current').readlink()
            switch('current',(BASE/'previous').readlink())
            switch('previous',old)
            print('Reverted launchers. VS Code extension and settings unchanged.')
        else:
            for name in NAMES:
                if owned(name):
                    (BIN/name).unlink()
            print('Disabled launcher links. Releases, VS Code, Codex and all history unchanged.')


if __name__=='__main__':
    try:
        main()
    except (ValueError,OSError,subprocess.SubprocessError,KeyError,BadZipFile) as e:
        sys.exit('Relay: '+str(e))
