"""Real terminal, approvals, reconnection, multiple running threads. No API key."""
import subprocess
import sys
from pathlib import Path
import threading
import time
from lab import CODEX, ROOT, Client, Lab
from terminal import Terminal

BIN = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else ROOT
CLI = BIN / "codex-shared"
BRIDGE = BIN / "codex-sidebar"


def until(test, seconds=8):
    end = time.monotonic() + seconds
    while not test():
        if time.monotonic() > end:
            raise AssertionError("timeout waiting for terminal")
        time.sleep(.06)


def verify(lab):
    launch = lab.home / ".local/bin"
    launch.mkdir(parents=True)
    (launch / "codex").symlink_to(CODEX)
    status = subprocess.run([CLI, "status"], capture_output=True, env=lab.env, timeout=7)
    assert status.returncode == 0, status.stderr
    assert str(lab.daemon.pid) in status.stdout.decode()
    a = Client(lab, BRIDGE)
    check = subprocess.check_output([CLI, "status"], env=lab.env, timeout=7).decode()
    assert "adapters=1" in check and "private=0" in check, check
    tid = a.start(lab)
    lab.reply("FIRST-REPLY")
    a.turn(tid, "sidebar-1")
    a.completed(tid)
    lab.reply("TUI-REPLY")
    tui = Terminal(lab, "resume", tid, "from-terminal", program=CLI)
    try:
        a.completed(tid)
        until(lambda: "TUI-REPLY" in tui.plain())
        lab.reply("SIDEBAR-REPLY")
        a.turn(tid, "sidebar-2")
        a.completed(tid)
        until(lambda: "SIDEBAR-REPLY" in tui.plain())
        assert "from-terminal" in str(lab.http.received[-1]["input"])
        print("PASS Sidebar -> TUI -> Sidebar, same history and streaming")
    finally:
        tui.close()
    b = Client(lab)
    resumed = b.rpc("thread/resume", threadId=tid)
    assert resumed["thread"]["id"] == tid and resumed["cwd"] == str(lab.work)
    assert resumed["approvalPolicy"] == "on-request" and resumed["sandbox"]["type"] == "readOnly"
    for kind in ["commandExecution", "fileChange"]:
        path = lab.root / "declined.txt"
        if kind == "fileChange":
            args = dict(cmd=f"apply_patch <<'PATCH'\n*** Begin Patch\n*** Add File: {path}\n+test\n*** End Patch\nPATCH")
        else:
            args = dict(cmd="printf test", sandbox_permissions="require_escalated",
                        justification="Synthetic approval. Decline.")
        lab.reply("", call=("exec_command", args))
        lab.reply("DECLINED")
        b.turn(tid, "approval test " + kind)
        m = a.event(f"item/{kind}/requestApproval", tid)
        a.send({"id": m["id"], "result": {"decision": "decline"}})
        b.event("serverRequest/resolved", tid)
        b.completed(tid)
        a.completed(tid)
        assert not path.exists()
        print("PASS declined via stdio", kind)
    gate = threading.Event()
    lab.reply("LIVE", gate)
    turn = a.turn(tid, "slow")
    while b.event("item/agentMessage/delta", tid)["params"]["delta"] != "LIVE":
        pass
    b.rpc("turn/steer", threadId=tid, expectedTurnId=turn, input=[dict(type="text", text="extra")])
    gate.set()
    a.completed(tid)
    b.completed(tid)
    assert "extra" in str(lab.http.received[-1]["input"])
    b.rpc("thread/unsubscribe", threadId=tid)
    b.close()
    print("PASS live streaming, steer and unsubscribe")
    gate = threading.Event()
    lab.reply("DETACH", gate)
    a.turn(tid, "disconnect mid-turn")
    while a.event("item/agentMessage/delta", tid)["params"]["delta"] != "DETACH":
        pass
    a.close()
    assert lab.daemon.poll() is None
    a = Client(lab, BRIDGE)
    thread = a.rpc("thread/resume", threadId=tid)["thread"]
    assert thread["id"] == tid and thread["status"]["type"] == "active"
    other = Client(lab, BRIDGE)
    tid2 = other.start(lab)
    assert tid2 != tid
    lab.reply("INDEPENDENT")
    other.turn(tid2, "other")
    other.completed(tid2)
    assert a.rpc("thread/read", threadId=tid)["thread"]["status"]["type"] == "active"
    gate.set()
    a.completed(tid)
    print("PASS zero clients, reconnect mid-turn, two independent threads")
    gate = threading.Event()
    lab.reply("INTERRUPT", gate)
    turn = other.turn(tid2, "stop test")
    while other.event("item/agentMessage/delta", tid2)["params"]["delta"] != "INTERRUPT":
        pass
    other.rpc("turn/interrupt", threadId=tid2, turnId=turn)
    assert other.event("turn/completed", tid2)["params"]["turn"]["status"] == "interrupted"
    gate.set()
    a.close()
    other.close()
    print("PASS controlled interrupt")


if __name__ == "__main__":
    with Lab(managed_mode=True) as test:
        verify(test)
    result = subprocess.run([CLI, "resume"], env=test.env, capture_output=True, timeout=6)
    assert result.returncode and b"socket" in result.stderr
    print("PASS missing daemon, no automatic fallback")
