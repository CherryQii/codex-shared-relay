"""Client-side discovery for a user-owned, already running Linux daemon."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import socket
import stat
import struct
import sys
import time

ROOT = Path(__file__).resolve().parent
WHEELS = {
    "16.0": "1637db62fad1dc833276dded54215f2c7fa46912301a24bd94d45d46a011ceec",
    "17.2": "6aa59f0ef92e796b2db6f5f26550c4713c0e4036899fadf02f55e2ed4db0b7ae",
}


def wheel():
    if sys.version_info < (3, 10) or not sys.platform.startswith("linux"):
        raise ValueError("Linux with Python >= 3.10 is required.")
    version = "17.2" if sys.version_info >= (3, 11) else "16.0"
    path = ROOT / "vendor" / f"websockets-{version}-py3-none-any.whl"
    if not path.is_file() or hashlib.sha256(path.read_bytes()).hexdigest() != WHEELS[version]:
        raise ValueError("Missing or damaged offline dependency. Extract the complete ZIP.")
    return path


def use_vendor():
    sys.path.insert(0, str(wheel()))


def runtime():
    p = ROOT / "runtime.json"
    return json.loads(p.read_text()) if p.is_file() else {}


def codex_home():
    home = Path(os.environ.get("CODEX_HOME") or runtime().get('home') or Path.home()/'.codex')
    if not home.is_absolute():
        raise ValueError("CODEX_HOME must be absolute.")
    return home


def real_cli(explicit=None):
    candidate = explicit or runtime().get("cli") or shutil.which("codex") or Path.home()/".local/bin/codex"
    cli = Path(candidate).expanduser()
    if not cli.is_absolute() or not cli.is_file() or not os.access(cli, os.X_OK):
        raise ValueError("Cannot find Codex. Install it or supply --codex /absolute/path/to/codex.")
    for executable in ("codex-sidebar", "codex-shared"):
        for base in (ROOT, Path.home()/".local/bin"):
            other = base/executable
            if other.exists() and cli.samefile(other):
                raise ValueError("Refusing recursion through a relay executable.")
    # Retain a legitimate symlink such as a package manager's stable launcher.
    return str(cli)


def launch(args):
    cli = real_cli()
    os.environ["CODEX_HOME"] = str(codex_home())
    # npm installs often need the node executable beside the selected launcher.
    os.environ["PATH"] = os.path.dirname(cli) + os.pathsep + os.environ.get("PATH", os.defpath)
    os.execv(cli, [cli, *args])


def peer_pid(peer):
    cred = peer.getsockopt(socket.SOL_SOCKET, socket.SO_PEERCRED, struct.calcsize("3i"))
    pid, uid, _ = struct.unpack("3i", cred)
    if uid != os.getuid():
        raise ValueError("Unexpected Unix socket peer.")
    return pid


def socket_path():
    sock = (codex_home()/"app-server-control/app-server-control.sock").resolve(strict=True)
    info, directory = sock.stat(), sock.parent.stat()
    if not stat.S_ISSOCK(info.st_mode) or info.st_uid != os.getuid():
        raise ValueError("Expected the current user's Unix socket.")
    if directory.st_uid != os.getuid() or directory.st_mode & 0o077:
        raise ValueError("Expected a private socket directory owned by the current user.")
    return sock


def probe():
    """Only initialize and read service status. Never resume threads or request messages."""
    use_vendor()
    from websockets.sync.client import unix_connect
    with unix_connect(str(socket_path()), proxy=None, compression=None,
                      open_timeout=4, close_timeout=1) as ws:
        pid = peer_pid(ws.socket)
        def request(i, method, params=None):
            msg = dict(id=i, method=method)
            if params is not None:
                msg['params'] = params
            ws.send(json.dumps(msg))
            end = time.monotonic()+5
            while time.monotonic() < end:
                response = json.loads(ws.recv(timeout=max(0, end-time.monotonic())))
                if response.get("id") == i and "method" not in response:
                    return response.get("result")
            raise TimeoutError("No matching response")
        info = request(1, 'initialize', {
            'clientInfo': {'name': 'codex_relay_status', 'version': '1.3.0'},
            'capabilities': {'experimentalApi': True}})
        if not isinstance(info, dict):
            raise ValueError('Daemon initialization failed.')
        if info.get('codexHome') and Path(info['codexHome']).resolve() != codex_home().resolve():
            raise ValueError('The daemon belongs to another CODEX_HOME.')
        ws.send(json.dumps({'method':'initialized'}))
        status = (request(2, 'remoteControl/status/read') or {}).get('status')
        return pid, status if status in ('connected','connecting','disabled','disconnected','error') else 'unknown'
