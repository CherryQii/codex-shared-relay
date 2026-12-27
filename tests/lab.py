"""Real Codex processes, no inherited credentials, local scripted Responses endpoint."""
import json
import os
import queue
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from relay_common import use_vendor, real_cli
use_vendor()
from websockets.sync.client import unix_connect

CODEX = Path(real_cli()).resolve()
extensions = Path(os.environ.get("VSCODE_AGENT_FOLDER") or Path.home()/".vscode-server")/"extensions"
EXT = max((p for p in extensions.glob("openai.chatgpt-*-linux-*") if (p/"package.json").is_file()),
          key=lambda p: p.stat().st_mtime, default=None)
BUNDLED = next(EXT.glob("bin/linux-*/codex"), CODEX) if EXT else CODEX
FLAGS = ["-c", "features.code_mode_host=true", "-c", "features.windows_sandbox_service=true",
         "app-server", "--analytics-default-enabled"]
VERSION = json.loads((EXT / "package.json").read_text())["version"] if EXT else "1.3.0"
INIT = {"id": "1", "method": "initialize", "params": {
    "clientInfo": {"name": "VS Code", "title": "Codex Extension", "version": VERSION},
    "capabilities": {"experimentalApi": True, "extensions": {"openai/elicitation": {"form": {}}},
                     "mcpServerOpenaiFormElicitation": True, "requestAttestation": False}}}


class Responses(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        self.send_error(404)

    def do_POST(self):
        if not self.path.endswith("/responses"):
            return self.send_error(404)
        payload = self.rfile.read(int(self.headers["Content-Length"]))
        if self.headers.get("Content-Encoding") == "zstd":
            payload = subprocess.check_output(["zstd", "-d", "-q", "-c"], input=payload)
        request = json.loads(payload)
        # The real TUI can issue an async title request between user turns.
        # Give it a separate response so it cannot consume a scripted approval.
        if "Do not answer the request." in str(request.get("input", [])[-1:]):
            return self.respond("Lab title", None, None)
        self.server.received.append(request)
        try:
            text, gate, call = self.server.script.get_nowait()
        except queue.Empty:
            text, gate, call = "LOCAL-OK", None, None
        self.respond(text, gate, call)

    def respond(self, text, gate, call):
        tag = uuid.uuid4().hex
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.end_headers()

        def event(kind, **data):
            line = json.dumps({"type": "response." + kind, **data})
            self.wfile.write(f"data: {line}\n\n".encode())
            self.wfile.flush()

        try:
            event("created", response={"id": "resp_" + tag})
            if call is None:
                item = dict(type="message", id="msg_" + tag, role="assistant", content=[])
                event("output_item.added", output_index=0, item=item)
                event("output_text.delta", output_index=0, content_index=0, delta=text)
                if gate:
                    gate.wait(150)
                item["content"] = [dict(type="output_text", text=text)]
            else:
                item = dict(type="function_call", id="fc_" + tag, call_id="call_" + tag,
                            name=call[0], arguments=json.dumps(call[1]))
                event("output_item.added", output_index=0, item=item)
            event("output_item.done", output_index=0, item=item)
            event("completed", response={"id": "resp_" + tag, "status": "completed",
                                         "output": [item]})
        except (ConnectionResetError, BrokenPipeError):
            pass


class Lab:
    def __init__(self, *, managed_mode=False):
        self.managed_mode = managed_mode
        self.root = Path(tempfile.mkdtemp(prefix="relay-lab-", dir="/tmp"))
        self.home, self.work, self.ch = (self.root / name for name in ("home", "work", "codex"))
        for p in (self.home, self.work, self.ch):
            p.mkdir(mode=0o700, exist_ok=True)
        self.env = dict(HOME=str(self.home), CODEX_HOME=str(self.ch), TERM="xterm-256color",
                        PATH="/usr/bin:/bin", LANG="C.UTF-8", SHELL="/bin/bash", USER=os.environ.get("USER","test"),
                        GIT_ALLOW_PROTOCOL="file", NO_PROXY="127.0.0.1,localhost",
                        HTTP_PROXY="http://127.0.0.1:1", HTTPS_PROXY="http://127.0.0.1:1")
        self.sock = self.ch / "app-server-control/app-server-control.sock"
        self.http = ThreadingHTTPServer(("127.0.0.1", 0), Responses)
        self.http.script = queue.Queue()
        self.http.received = []
        threading.Thread(target=self.http.serve_forever, daemon=True).start()
        (self.ch / "config.toml").write_text(f'''
model = "gpt-5.4"
model_provider = "lab"
sandbox_mode = "read-only"
approval_policy = "on-request"
check_for_update_on_startup = false
cli_auth_credentials_store = "file"
[analytics]
enabled = false
[feedback]
enabled = false
[model_providers.lab]
name = "Loopback test"
base_url = "http://127.0.0.1:{self.http.server_port}/v1"
wire_api = "responses"
supports_websockets = false
request_max_retries = 0
stream_max_retries = 0
[projects."{self.work}"]
trust_level = "trusted"
''')
        self.procs = []

    def reply(self, text, gate=None, call=None):
        self.http.script.put((text, gate, call))

    def spawn(self, name, cmd, **kwargs):
        with (self.root / (name + ".log")).open("ab") as log:
            p = subprocess.Popen(cmd, cwd=self.work, env=self.env, stdin=subprocess.PIPE,
                                 stdout=subprocess.PIPE, stderr=log, start_new_session=True, **kwargs)
        self.procs.append(p)
        return p

    def __enter__(self):
        print("isolated", self.root, flush=True)
        cmd = [CODEX, "app-server", "--listen", "unix://"]
        if self.managed_mode:
            cmd.extend(["--analytics-default-enabled", "--managed-daemon"])
        self.daemon = self.spawn("daemon", cmd)
        end = time.monotonic() + 8
        while not self.sock.is_socket():
            if self.daemon.poll() is not None or time.monotonic() > end:
                raise RuntimeError((self.root / "daemon.log").read_text()[-1000:])
            time.sleep(.04)
        return self

    def __exit__(self, *_):
        for p in reversed(self.procs):
            if p.poll() is None:
                p.terminate()
                try:
                    p.wait(timeout=4)
                except subprocess.TimeoutExpired:
                    p.kill()
                    p.wait()
            p.stdin.close()
            p.stdout.close()
        self.http.shutdown()
        self.http.server_close()


class Client:
    def __init__(self, lab, binary=None):
        self.q = queue.Queue()
        self.saved = []
        self.seq = 10
        if binary is None:
            self.proc = None
            self.ws = unix_connect(str(lab.sock), proxy=None, compression=None, max_size=64 << 20)
        else:
            self.proc = lab.spawn("sidebar", [binary, *FLAGS])
            threading.Thread(target=self.reader, daemon=True).start()
        self.send(INIT)
        resp = self.wait(lambda m: m.get("id") == "1")
        assert resp.get("result", {}).get("codexHome") == str(lab.ch), resp
        self.send({"method": "initialized"})

    def reader(self):
        for line in self.proc.stdout:
            self.q.put(line)
        self.q.put(None)

    def send(self, message):
        data = json.dumps(message, ensure_ascii=False)
        if self.proc:
            self.proc.stdin.write(data.encode() + b"\n")
            self.proc.stdin.flush()
        else:
            self.ws.send(data)

    def wait(self, cond, timeout=12):
        deadline = time.monotonic() + timeout
        while True:
            for i, m in enumerate(self.saved):
                if cond(m):
                    return self.saved.pop(i)
            try:
                wait = max(0, deadline - time.monotonic())
                raw = self.q.get(timeout=wait) if self.proc else self.ws.recv(timeout=wait)
            except (queue.Empty, TimeoutError):
                raise TimeoutError([m.get("method", m.get("id")) for m in self.saved][-16:]) from None
            if not raw:
                raise EOFError("app-server stdio closed")
            self.saved.append(json.loads(raw))

    def rpc(self, method, **params):
        self.seq += 1
        self.send(dict(method=method, id=self.seq, params=params))
        r = self.wait(lambda m: m.get("id") == self.seq and "method" not in m)
        if "error" in r:
            raise ValueError(r["error"])
        return r["result"]

    def event(self, method, tid, timeout=12):
        return self.wait(lambda m: m.get("method") == method and
                         m["params"].get("threadId") == tid, timeout)

    def start(self, lab):
        t = self.rpc("thread/start", cwd=str(lab.work))["thread"]
        assert t["cwd"] == str(lab.work)
        return t["id"]

    def turn(self, tid, text):
        return self.rpc("turn/start", threadId=tid, input=[dict(type="text", text=text)])["turn"]["id"]

    def completed(self, tid, timeout=12):
        turn = self.event("turn/completed", tid, timeout)["params"]["turn"]
        assert turn["status"] == "completed", turn

    def close(self):
        if self.proc:
            self.proc.stdin.close()
            self.proc.wait(timeout=4)
        else:
            self.ws.close()
