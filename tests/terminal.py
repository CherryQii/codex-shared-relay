import re
import threading
import time
import pexpect
from lab import CODEX


class Terminal:
    """Run the real interactive TUI in a PTY and respond to terminal status probes."""
    def __init__(self, lab, *args, program=CODEX):
        self.child = pexpect.spawn(str(program), list(args), cwd=str(lab.work), env=lab.env,
                                   dimensions=(48, 160), timeout=15, encoding="utf-8",
                                   codec_errors="replace")
        self.text = ""
        self.thread = threading.Thread(target=self.drain, daemon=True)
        self.thread.start()

    def drain(self):
        while True:
            try:
                data = self.child.read_nonblocking(65536, timeout=.5)
                self.text += data
                if "\x1b[6n" in data:
                    self.child.send("\x1b[1;1R")
            except pexpect.TIMEOUT:
                pass
            except (pexpect.EOF, OSError, ValueError):
                return

    def plain(self):
        return re.sub(r'\x1b\[[0-9;:?>!]*[ -/]*[@-~]', '', self.text)

    def submit(self, text):
        self.child.send(text)
        time.sleep(.25)
        self.child.send("\r")

    def close(self):
        self.child.close(force=True)
        self.thread.join(2)
