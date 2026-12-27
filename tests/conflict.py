"""Negative control and regression case. Keep every run under a private /tmp root."""
import json
import socket
import subprocess
import sys
from lab import BUNDLED, CODEX, INIT, ROOT, Client, Lab

with Lab() as lab:
    owner = Client(lab)
    tid = owner.start(lab)
    lab.reply("first response")
    owner.turn(tid, "first prompt")
    owner.completed(tid)
    print("owner", tid, "turn complete, connected")
    independent = Client(lab, BUNDLED)
    try:
        independent.rpc("thread/resume", threadId=tid)
        raise AssertionError("expected independent writer conflict")
    except ValueError as e:
        print("private Sidebar", e)
        assert e.args[0]["code"] == -32600 and "active writer" in str(e)
    independent.close()
    other = subprocess.run([CODEX, "exec", "resume", "--skip-git-repo-check", tid, "negative"],
                           capture_output=True, text=True, env=lab.env, cwd=lab.work, timeout=18)
    print("exec exit", other.returncode, "writer conflict", "active writer" in other.stderr)
    assert other.returncode != 0 and "active writer" in other.stderr, other.stderr[-350:]
    # A real byte capture avoids interpreting a failed handshake as a conversion test.
    wire = (json.dumps(INIT) + "\n").encode()
    with socket.socket(socket.AF_UNIX) as listener:
        capture = str(lab.root / "capture.sock")
        listener.bind(capture)
        listener.listen(1)
        listener.settimeout(5)
        proxy = lab.spawn("proxy", [CODEX, "app-server", "proxy", "--sock", capture])
        proxy.stdin.write(wire)
        proxy.stdin.flush()
        peer, _ = listener.accept()
        with peer:
            peer.settimeout(4)
            assert peer.recv(len(wire), socket.MSG_WAITALL) == wire
        proxy.communicate(timeout=4)
    print("proxy forwards unmodified JSONL bytes without a WebSocket handshake")
    client = Client(lab, sys.argv[1] if len(sys.argv) > 1 else ROOT / "codex-sidebar")
    thread = client.rpc("thread/resume", threadId=tid)["thread"]
    assert thread["id"] == tid and thread["cwd"] == str(lab.work)
    lab.reply("relay response")
    client.turn(tid, "second prompt")
    assert owner.event("item/agentMessage/delta", tid)["params"]["delta"] == "first response"
    assert owner.event("item/agentMessage/delta", tid)["params"]["delta"] == "relay response"
    owner.completed(tid)
    client.completed(tid)
    print("same thread, cwd, response broadcast OK")
    client.close()
    owner.close()
