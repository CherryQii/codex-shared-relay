# Codex Shared Relay

[English](README.md) · [给 AI 的短提示词](AI_PROMPT.md) · [兼容性与排错](docs/COMPATIBILITY.md) · [测试记录](docs/TESTING.md)

**在 VS Code 点开一个项目，接着终端里刚聊过的那条对话继续。** 两边都连到服务器上同一个 Codex 后台，保留原对话 ID、上下文和工作目录。已经配对到该后台的手机仍走官方 Remote Control。

这是独立社区工具，适合**同一个人、同一个 Linux 用户、同一份 CODEX_HOME**。给朋友发的是程序，每个人在自己的服务器上使用自己的 Codex。压缩包不含任何人的账号、对话、官方 Codex 程序或官方插件。

## 朋友如何安装

需要 Linux、Python 3.10 或以上、支持 `--remote unix://` 的 Codex CLI，以及已运行的 Codex 后台。要用侧栏，请先用 VS Code Remote SSH 连一次服务器，在 SSH 主机上安装官方 Codex 扩展。扩展要求 VS Code 1.96.2 或以上，官方插件可能另有要求。

1. 把收到的完整 ZIP 上传到自己的 Linux 服务器并解压。**在远程服务器的终端进入有 `install.py` 的那一层**。如果希望交给 AI，直接把 [AI_PROMPT.md](AI_PROMPT.md) 中的中文段落发给它。
2. 先检查安装包和环境。

```bash
sha256sum -c SHA256SUMS
python3 install.py doctor --json
```

3. 校验全为 OK，`dependency` 为 `ok`，`remote_unix`、`socket_ready` 和 `server_found` 为 `true`，且 `launcher_conflicts` 为空时，执行下面两行。

```bash
python3 install.py install --with-vscode
~/.local/bin/codex-shared status
```

看到 `Shared daemon OK` 就说明连到了共享后台。安装过程不需要 sudo、pip、npm 或重新编译，不会自动重载 VS Code。只需要终端时，去掉 `--with-vscode`。若服务器版本不同，先看[自检结果对照表](docs/COMPATIBILITY.md)。

**还没有后台？** 先运行 `codex app-server daemon version`，确认登录用户和 CODEX_HOME。确认没有其他后台且打算启用时，当前测试版本可用 `codex app-server daemon start` 启动本地后台。需要手机时，先了解 `codex remote-control --help`。选择向自己的账号开放远程控制后，可在尚未启动后台时使用 `codex remote-control start`，再按官方流程配对。已有后台时先看 `codex app-server daemon enable-remote-control --help`。切勿把配对码给别人。连接失败时不要靠停止或重启生产后台抢占对话。

## 平时只需点「共享 Codex」

在远程窗口左下角点 **共享 Codex**。如果刚装好还没显示，确认工作区可信、插件装在远程主机上，等依赖当前窗口的任务完成后再重载。也可以在命令面板搜索「共享 Codex」。

| 想做什么 | 点哪里 |
| --- | --- |
| 找到手机或 CLI 刚更新的对话 | 查看「最近更新」或搜索标题、项目、目录。官方 Codex 区域的「项目对话」还可筛选当前工作区 |
| 主要用官方界面 | 点齿轮，选「官方侧栏 Sidebar」。首次会提示配置，见下方 |
| 这一次换用 CLI 或侧栏 | 点每条对话右边的终端或侧栏图标。默认方式不变 |
| 阅读标题、代码和 LaTeX 公式 | 点书本。可翻到上一轮、下一轮，或刷新到最新。阅读页只读，实时执行请看侧栏或 CLI |
| 每次自己选 | 点齿轮选「每次询问」 |
| 让一个大目录下的子文件夹归成同一个项目 | 在远程设置的 `codexProjects.roots` 填服务器上的绝对路径数组 |

项目列表优先使用原生项目，其次是指定目录、工作区、Git 根目录或工作目录。可见时监听变化，每 20 秒再核对一次。默认先取 1000 个未归档的主对话，可加载更早记录。这是新增的列表，官方内置历史页仍按官方逻辑刷新。

### 官方侧栏只在首次配置时需要注意

`cli_override` 为 `true` 时才建议尝试。官方将 [chatgpt.cliExecutable](https://developers.openai.com/codex/ide/settings/) 标为开发用途。弹窗会给出这台服务器上 `~/.local/bin/codex-sidebar` 的**绝对路径**，同时列出旧值供记录。选择「写入用户设置」，等原窗口的任务安全结束，再选择重载。然后运行 `~/.local/bin/codex-shared status`，打开侧栏后应有 `adapters`，同一环境下的 `private` 应为 0。进程统计仅作参考。

这是电脑上的**应用级设置**，同一 VS Code 实例的本地窗口和其他主机也可能使用这个路径。经常切换服务器时，建议用独立的 VS Code 用户数据目录，或者保留 CLI 和阅读模式。Mac 和 Windows 各自检查一次设置，路径指向同一个 Linux 用户即可。换电脑不用在服务器重复安装。若官方插件升级后参数不兼容，适配器会报错，请先用共享 CLI。

### 终端和手机

- 新建对话用 `~/.local/bin/codex-shared new`，继续用 `~/.local/bin/codex-shared resume`，或者在后面加原对话 ID。普通 `codex resume` 或 `codex exec resume` 可能另起独立进程。
- 手机选择已配对的同一台主机，用一条新的测试对话核对双方能否看到新消息。状态为 `connected` 只说明后台连上远程服务，真机能否接续还需实际验证。
- 一条对话一次只发起一轮。执行中可观察或用原生功能补充指令。不会把旧独立进程中正在执行的任务迁移过来。后台存活时客户端可以断线，等待审批、后台退出或服务器重启仍可能影响任务。

## 回滚

1. 在启用过侧栏的各台电脑恢复 `chatgpt.cliExecutable` 原值，原来没有该项就删除这一项。等依赖窗口的任务完成再重载。
2. 需要移除项目列表时，在 SSH 主机的扩展页卸载 **Codex Shared Relay**。如需回退插件，用上一版 ZIP 里的 VSIX 重新安装。
3. 在解压目录执行 `python3 install.py disable`，仅移除本工具管理的两个启动链接。若只是退回上一版入口，可改用 `python3 install.py rollback`。已安装版本保留在 `~/.local/share/codex-shared-relay`。这些命令不动 Codex、认证、服务和历史记录。

采用 [MIT 许可](LICENSE)。捆绑依赖保留各自的[许可证](THIRD_PARTY.md)。
