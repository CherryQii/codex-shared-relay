# Verification and reproduction

Tested on 2026-12-27 with Ubuntu 24.04.4 x86-64, Python 3.12.3, Node 18.19.1 for tests, Codex CLI and daemon 0.180.0, and VS Code Server 1.151.1. The installed official extension was `openai.chatgpt` 26.51218.51550. Its bundled Codex reported 0.180.0-alpha.5.1.

## What the test actually exercises

The lab starts real Linux Codex processes using disposable HOME, CODEX_HOME, a private Unix socket and a scripted local Responses endpoint. It uses no existing model key or production conversation. The stdio client sends the extension's launch arguments and initialization shape. The terminal test drives a real interactive CLI through a PTY. A separate install test uses VS Code Server's extension installer with an isolated registry.

| Check | Observed |
| --- | --- |
| Owner remains subscribed after completion | A second private app-server using the extension's bundled binary returned `-32600 … already has an active writer`. Independent `codex exec resume` also failed |
| Native proxy control | `app-server proxy --sock` sent the JSONL bytes unchanged to the test socket. It did not initiate the required WebSocket handshake on this build |
| Shared connection | The relay resumed the original thread and cwd. A turn from the interactive CLI appeared on stdio, and a subsequent stdio turn appeared in the TUI with the prior input in context |
| Requests and notifications | Command and file-change requests were declined. The second client received resolution. Steering, unsubscribe and interrupt passed. Transport fixtures covered large messages, user input requests and numeric/string IDs |
| No connected clients | A deliberately paused turn stayed active through disconnect and resume. Another thread completed independently. A missing socket failed without fallback |
| Project view | New chats, renaming, moving an older chat to the top, directory grouping and reconnection worked. A controlled update was visible in about 0.23 seconds locally. This is a sample, not a latency guarantee |
| Reader | Turn paging, headings and fractions rendered. Reading an unloaded thread left it unloaded. Standalone browser checks exercised opposing VS Code and OS theme preferences |
| Install | The VSIX installed into an isolated VS Code Server registry. A restricted PATH, spaces, custom homes, a missing daemon, foreign filenames, rollback and disable were checked |

These results cover the protocol and installer. The 1.3.0 build has not been tested end-to-end on a physical phone, Mac or Windows Remote SSH desktop. The live host's status handshake reported Remote Control connected. Real pairing, approved command execution, billing, every model/extension feature, host restarts, long outages and future updates require separate validation. Python 3.10 and alternative CPU architectures were not exercised in this run.

## Reproduce

Run from a fresh extraction. The source scripts used directly by tests assume `/usr/bin/python3` is compatible and executable bits are intact. If your ZIP extractor strips modes, run `chmod u+x codex-shared codex-sidebar` on this extracted copy. The installer itself does not depend on their executable bits.

```bash
sha256sum -c SHA256SUMS
python3 tests/portable.py -v
python3 scripts/offline.py
node --test tests/*.test.js
```

The offline helper verifies the archives, compares the packaged extension with its source and places bundled dependencies in ignored directories for development. It refuses to overwrite mismatched files.

The following tests additionally require the actual Codex CLI, a compatible local Linux environment and, for the PTY, Python `pexpect`. Install `zstd` if the CLI compresses test requests. The extension's own binary is used in the negative control when present, otherwise the system CLI stands in. The install test takes an optional absolute path to VS Code Server's `bin/code-server`.

```bash
python3 tests/transport.py -v
python3 tests/conflict.py
python3 tests/clients.py
python3 tests/install.py
python3 tests/projects_live.py
python3 tests/reader_live.py
```

The test server exposes only its mock model endpoint on IPv4 loopback. Each lab prints its private temporary path and leaves synthetic sessions there for inspection. No test stops the user's daemon. Restart and interrupt tests target processes or turns created inside the lab.

## Rebuild the VSIX

For a source rebuild from npm, run the first command below in a fresh checkout with network access. For an offline rebuild use `python3 scripts/offline.py` before modifying sources. The packer uses fixed archive metadata and writes the updated VSIX and SHA256SUMS. Verify dependencies against the pins before distributing.

```bash
python3 projects/prepare_reader.py
python3 projects/pack.py
python3 scripts/offline.py
```

## Manual acceptance on a new host

1. Check the desktop setting's scope, then enable the shared Sidebar in a trusted, disposable workspace. Wait for existing tasks to finish before reloading.
2. Create a new test chat. Copy its thread ID in Project chats. Run `~/.local/bin/codex-shared resume THREAD_ID` and send a distinctive short follow-up. Confirm both clients see it in the original chat.
3. On an already paired phone, open that host and the same chat. Observe a test turn, add an instruction and check the reply on the computer. Do not include pairing codes or real conversations in reports.
4. For a disposable task, disconnect the test clients, reconnect and compare the ID, directory and status. Test upgrade recovery in an isolated instance first. A stopped service and a closed client have different effects.
