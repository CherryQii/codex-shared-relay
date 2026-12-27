import json
import os
import subprocess
import threading
import unittest

from lab import CODEX, FLAGS, INIT, Lab, ROOT
from websockets.sync.server import unix_serve

BRIDGE = ROOT / "codex-sidebar"


class Transport(unittest.TestCase):
    def setUp(self):
        self.lab = Lab()
        self.addCleanup(self.lab.__exit__)
        self.lab.sock.parent.mkdir(mode=0o700)
        (self.lab.home / ".local/bin").mkdir(parents=True)
        (self.lab.home / ".local/bin/codex").symlink_to(CODEX)

    def run_cli(self, *args):
        return subprocess.run([BRIDGE, *args], input=b"", capture_output=True, timeout=5,
                              env=self.lab.env, cwd=self.lab.work)

    def test_fail_closed(self):
        r = self.run_cli(*FLAGS)
        self.assertNotEqual(r.returncode, 0)
        self.assertIn(b"socket", r.stderr)
        self.assertEqual(r.stdout, b"")
        self.assertFalse(self.lab.sock.exists())

    def test_reject_unexpected_server_flags(self):
        for args in [("--listen", "ws://127.0.0.1:0"), ("--no-daemon",),
                     ("-c", "approval_policy=never"), ("--enable", "unknown")]:
            r = self.run_cli(*FLAGS, *args)
            self.assertNotEqual(r.returncode, 0)
            self.assertIn(b"unsupported", r.stderr)
            self.assertNotIn(b"approval_policy", r.stderr)

    def test_passthrough(self):
        v = subprocess.check_output([CODEX, "--version"], env=self.lab.env, stderr=subprocess.PIPE)
        self.assertEqual(self.run_cli("--version").stdout, v)
        self.assertEqual(self.run_cli("resume", "--help").returncode, 0)

    def test_recursion(self):
        fake = self.lab.home / ".local/bin/codex"
        alternate = fake.with_name("relay")
        alternate.symlink_to(BRIDGE)
        os.replace(alternate, fake)
        self.assertIn(b"recursion", self.run_cli("--version").stderr)

    def test_bidirectional(self):
        messages = [
            {"method": "item/fileChange/requestApproval", "id": "007", "params": {"text": "中文\n🧪"}},
            {"method": "item/commandExecution/requestApproval", "id": 9007199254740993, "params": {}},
            {"method": "item/tool/requestUserInput", "id": 9, "params": {}},
            {"method": "item/agentMessage/delta", "params": {"delta": "a" * 1500000}},
            {"method": "serverRequest/resolved", "params": {"requestId": "007"}},
            {"id": 42, "error": {"code": -32600, "message": "failure"}},
        ]
        got = []
        def server(ws):
            got.append(json.loads(ws.recv(timeout=5)))
            ws.send(json.dumps(dict(id="1", result={})))
            got.append(json.loads(ws.recv(timeout=5)))
            for m in messages:
                ws.send(json.dumps(m, ensure_ascii=False, indent=1))
                if "method" in m and "id" in m:
                    got.append(json.loads(ws.recv(timeout=5)))
            got.append(json.loads(ws.recv(timeout=5)))
            ws.close()
        with unix_serve(server, str(self.lab.sock), max_size=4 << 20) as srv:
            threading.Thread(target=srv.serve_forever, daemon=True).start()
            p = self.lab.spawn("bridge", [BRIDGE, *FLAGS])
            def send(m):
                p.stdin.write(json.dumps(m).encode() + b"\r\n")
                p.stdin.flush()
            send(INIT)
            self.assertEqual(json.loads(p.stdout.readline()), {"id": "1", "result": {}})
            expected = [INIT, {"method": "initialized"}]
            send(expected[-1])
            for m in messages:
                self.assertEqual(json.loads(p.stdout.readline()), m)
                if "method" in m and "id" in m:
                    expected.append({"id": m["id"], "result": {"decision": "decline"}})
                    send(expected[-1])
            expected.append({"method": "end", "params": {"text": "b" * 1500000}})
            send(expected[-1])
            self.assertNotEqual(p.wait(timeout=5), 0)
            self.assertEqual(got, expected)
            srv.shutdown()


if __name__ == "__main__":
    unittest.main()
