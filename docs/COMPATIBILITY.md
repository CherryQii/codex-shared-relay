# Compatibility field guide · 自检对照表

Start in the unpacked directory with `python3 install.py doctor --json`. It calls CLI version/help, reads extension metadata and performs a status handshake. It never lists, reads or resumes conversations. A successful exit means the report was printed. Inspect the fields to decide what is ready.

| Field / symptom | What to check · 建议 |
| --- | --- |
| `system`, `arch`, `python`, `dependency` | Linux, Python 3.10+ and both original wheels. Python 3.10 uses websockets 16.0, 3.11+ uses 17.2. Use an existing compatible Python. 不要修改系统 Python |
| `cli: missing`, `remote_unix: false` | Compare `codex --version` and `codex resume --help`. Pass `--codex /absolute/path/to/codex` to both doctor and install. Use a stable real launcher. 不要指向中继自身或自动升级 |
| `socket_ready: false` | Check `codex app-server daemon version` privately. Match user, daemon version and absolute CODEX_HOME. The socket is `$CODEX_HOME/app-server-control/app-server-control.sock`, following symlinks. The resolved parent must belong to the user and block group and other access. Never relax permissions. 不要重启、删锁或启动备用进程 |
| `custom_home: true` | Run setup under the same absolute CODEX_HOME as the daemon. Explicit environment takes priority, followed by installed runtime settings, then `~/.codex`. Reinstall if the recorded CLI or home moves. 确保远程扩展宿主环境与终端一致 |
| `server_found: false` | Connect once via Remote SSH, or pass `--server-root /absolute/data/root --code-server /absolute/path/to/bin/code-server`. Use Microsoft VS Code Server. The automatic search uses VSCODE_AGENT_FOLDER or `~/.vscode-server`. Multiple versions are ranked by file modification time. 也可以先只装命令行，再在 SSH 主机安装 dist 下的 VSIX |
| `sidebar: null` or `cli_override` missing/false | The official remote extension or its setting could not be verified. Use the status bar and CLI first. Check the enabled remote extension's manifest. 先不写电脑用户设置 |
| `companion` | Version of the community extension in the selected server registry. Named profiles may have separate extension enablement. For a different version, save its VSIX first, then explicitly choose `--replace-extension`. |
| `launcher_conflicts` has entries | An existing `~/.local/bin/codex-shared` or `codex-sidebar` belongs to another install. Inspect its origin and backup plan. 安装器会拒绝覆盖，旧版本仍可继续用 |
| `remote_control` | `connected` indicates the service connection only. A missing status method is reported as `unknown`. Sidebar and CLI can work without mobile. 手机须另行配对和真机验证 |
| `private > 0` or `active writer` | Check other windows, plain CLI sessions and any independent owner. Let current tasks finish. Reload the affected window when safe, verify the adapter count and resume the original ID. 不要停止后台，也不要操作锁文件 |
| Missing project metadata | `project/list` returning method-not-found falls back to grouping by explicit roots, workspace, Git root or cwd. Configure `codexProjects.roots` with absolute server paths. The reader separately needs `thread/turns/list`. |
| Unsupported launch flags | Check the installed official extension's actual arguments and `codex app-server --help`. The Linux adapter recognizes only the tested stdio launch defaults. Do not ignore new flags affecting auth, sandbox or approvals. Use shared CLI while investigating. |

### One-command variations

```bash
python3 install.py doctor --json --codex "$HOME/.local/bin/codex"
python3 install.py install --with-vscode --server-root "$HOME/.vscode-server"
~/.local/bin/codex-shared status
```

Use only options that match the target host. The CLI and installer never need an access token as an argument. Installation captures the chosen Python executable and Codex launcher. The extension is a remote workspace extension, disabled in untrusted workspaces.

### Minimal code changes

- CLI discovery, private socket validation or status handshake live in `relay_common.py`. Version checks and installation live in `install.py`.
- Sidebar startup arguments and independent JSONL/WebSocket streams live in `codex-sidebar`. The CLI always passes `--remote` to the local Unix path. On disconnect, retry manually after verifying the service. No automatic message replay.
- Project queries and refresh live in `projects/catalog.js` and `projects/feed.js`. Opening the Sidebar uses the official extension's `/local/THREAD_ID` route. UI commands can change across builds.
- After an extension change, rebuild the VSIX and check it in a disposable home using [the test instructions](TESTING.md). Do not edit the installed official extension or the user's session storage.
