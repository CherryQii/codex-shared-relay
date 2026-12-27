# 给服务器上 AI 的提示词

把整个压缩包解压，在解压后的目录启动 Codex 或其他能用终端的 AI。复制下面这一段即可。

> 请在当前 Linux 用户下部署这个 Codex Shared Relay，让 VS Code Remote SSH、CLI 和已有的手机 Remote Control 使用同一个后台。先运行 `python3 install.py doctor --json` 和 `sha256sum -c SHA256SUMS`，按需只读 `docs/COMPATIBILITY.md` 对应项，别扫描对话、二进制依赖或整台机器。优先用安装参数适配路径和版本。条件满足时运行 `python3 install.py install --with-vscode` 和 `~/.local/bin/codex-shared status`。没有 VS Code Server 时仅装命令行入口，说明怎样补装插件。若必须改代码，先保留原版，只改最小范围，并在临时 HOME、CODEX_HOME 和模拟模型下回归。不要 sudo、重启或升级现有服务、改认证或审批、改官方插件、删锁、读写历史库或开放端口。缺少后台、涉及手机配对、覆盖已有安装或改电脑全局设置时先告诉我影响，等我选择。最后用中文给我实际结果、未验证项、电脑上要点哪里和回滚方法。不要输出密钥、配对码和对话内容。

## English

> Deploy this package for the current Linux user. Start with `python3 install.py doctor --json` and `sha256sum -c SHA256SUMS`. Read only relevant rows of `docs/COMPATIBILITY.md`. Prefer installer flags. If compatible, run `python3 install.py install --with-vscode`, then `~/.local/bin/codex-shared status`. If VS Code Server is missing, install only the launchers. Test necessary changes with an isolated HOME, CODEX_HOME and a mock model. Preserve existing files, locks, history, auth, approvals, sandbox and official extensions. No sudo, network listeners or service changes. Ask before pairing, starting a daemon, replacing an installation or changing application settings. Report results, limits, desktop steps and rollback. Keep secrets, pairing codes and chat content private.
