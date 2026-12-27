# Codex Shared Relay

[中文安装说明](README.zh-CN.md) · [AI setup prompt](AI_PROMPT.md) · [Compatibility](docs/COMPATIBILITY.md) · [Test evidence](docs/TESTING.md)

Resume a terminal conversation in the official VS Code Sidebar with the same thread ID, history and working directory. This community tool connects the Sidebar and interactive CLI to **one existing Codex App Server** on a Linux SSH host. A phone already paired with that daemon continues to use native Remote Control.

Designed for **one person using one Linux account and one CODEX_HOME**. Each recipient installs their own copy. Never share a socket, account or conversation store.

```text
VS Code Sidebar ── stdio ── codex-sidebar ──┐
CLI tab ──────────────── codex-shared ──────┼── Unix WebSocket ── Codex daemon
Project picker and reader ──────────────────┘                       │
Phone ───────────── native Remote Control ──────────────────────────┘
```

Independent processes can report `thread-store conflict … already has an active writer` even after a turn ends. Here the daemon remains the single writer. Each Sidebar gets its own WebSocket. The adapter preserves the initialization handshake, request IDs, approvals, errors and notifications. It never takes over a lock, edits a database, binds a TCP listener or starts a fallback server.

## Install on the SSH host

Use Linux with Python 3.10+, an existing Codex CLI with `--remote unix://`, and a running daemon. For the optional VS Code integration, connect via Remote SSH once. Install the official Codex extension on the host if you want the Sidebar. The companion requires VS Code 1.96.2 or later. Check your official extension's own requirements.

Extract the ZIP and run these commands in the directory containing `install.py`. Review the package before running it. The bundled Python wheels and VSIX allow offline installation without sudo, pip, npm or a build.

```bash
sha256sum -c SHA256SUMS
python3 install.py doctor --json
```

Check for `dependency: "ok"`, `remote_unix: true`, `socket_ready: true`, `server_found: true` and an empty `launcher_conflicts` list. See [the field guide](docs/COMPATIBILITY.md) for missing prerequisites. Then run

```bash
python3 install.py install --with-vscode
~/.local/bin/codex-shared status
```

Expect `Shared daemon OK`. Omit `--with-vscode` for the two command-line launchers only. You can also install the bundled [VSIX](dist/codex-projects-1.3.0.vsix) separately in the remote extension host. No changes to desktop settings, daemon lifecycle, pairing or authentication are made by the installer.

**No daemon yet?** Check `codex app-server daemon version`, the intended Linux user and CODEX_HOME first. On the tested CLI, `codex app-server daemon start` starts a local daemon. If you deliberately want mobile access and have no daemon yet, review `codex remote-control --help`, then choose `codex remote-control start` and follow the official pairing flow. With an existing daemon, check `codex app-server daemon enable-remote-control --help` first. Keep any pairing codes private. Never restart a working daemon to clear a writer conflict.

## Use it

- **Click Shared Codex** in the remote window's status bar, or run **Codex: Shared Codex**. Search by title, project or path. The project tree in the Codex view adds a workspace filter and a recent list. Metadata updates on events with a 20-second refresh while visible. It loads up to 1,000 recent saved chats initially. The official extension's own history UI is unchanged.
- **Choose a destination** with the gear. Automatic uses a configured Sidebar when ready and the CLI otherwise. Choose Sidebar, CLI or Ask each time. Row icons override your choice once. The book opens a read-only Markdown and KaTeX reader with turn navigation and manual refresh.
- **Use the terminal** with `~/.local/bin/codex-shared new`, `~/.local/bin/codex-shared resume` or `~/.local/bin/codex-shared resume THREAD_ID`. Plain `codex exec resume` can still launch an independent writer.
- **Use one active turn at a time**. Observe or steer an existing turn using a native client. A running daemon can outlive disconnected clients. Service shutdown, host reboots, pending approvals and site-specific SSH session cleanup can still interrupt work.
- **Check mobile separately** with a disposable chat on the same paired host. A connected service status alone does not verify the phone UI.

### Before enabling the official Sidebar

This is an unofficial workaround for [openai/codex#66430](https://github.com/openai/codex/issues/66430). The [official setting](https://developers.openai.com/codex/ide/settings/) `chatgpt.cliExecutable` is a development override and can change across releases.

When `cli_override` is true, select **Official Sidebar** in the gear menu. Save your previous value. Review the absolute server path shown in the dialog. **Write User Settings** affects the desktop application, including other hosts and local windows in the same VS Code instance. For multiple hosts, consider a separate VS Code user data directory or use the CLI and reader without this setting. Check the setting once on each computer.

Reload only when existing work in the old window is safe to detach. Open the Sidebar, run `~/.local/bin/codex-shared status` and check the adapter count. Old private writers must finish and disconnect normally. Relay cannot move an in-flight turn between servers. The adapter fails visibly on unknown launch flags or missing sockets. Review the [troubleshooting guide](docs/COMPATIBILITY.md) after updates.

## Undo or update

1. On each desktop, restore the original `chatgpt.cliExecutable` value or remove that key if it was absent. Reload when safe.
2. Uninstall **Codex Shared Relay** in the SSH host's extension list or reinstall the previous VSIX. Upgrades across companion versions require an explicit `--replace-extension`.
3. From the extracted directory, run `python3 install.py disable` to unlink only this installer's launchers. To switch back one launcher release instead, use `python3 install.py rollback`. Installed releases remain under `~/.local/share/codex-shared-relay`. Neither command changes Codex services, credentials or sessions.

## Development

The [App Server protocol](https://developers.openai.com/codex/app-server/) and [CLI reference](https://developers.openai.com/codex/cli/reference/) are upstream interfaces. See [reproduction steps, limitations and packaging](docs/TESTING.md). To report a problem, share the redacted doctor output and minimal steps with a synthetic chat. Keep logs, private paths and authentication files out of public issues.

[MIT](LICENSE) for project code. [Third-party licenses](THIRD_PARTY.md) apply to bundled dependencies. This project is independent of OpenAI and Microsoft.
