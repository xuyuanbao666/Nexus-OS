<h1 align="center">Nexus OS</h1>

<p align="center">让助手先列出文件改动。核对要移动的笔记与新建的索引，再决定执行、取消或撤销。</p>

<p align="center">
  <a href="https://github.com/xuyuanbao666/Nexus-OS/releases/download/v0.1.0/Nexus-OS_0.1.0_win-x64_portable.zip">Windows x64 下载</a> &nbsp;·&nbsp; <a href="https://github.com/xuyuanbao666/Nexus-OS/releases/tag/v0.1.0">发布与校验</a> &nbsp;·&nbsp; <a href="docs/ARCHITECTURE.md">架构</a> &nbsp;·&nbsp; <a href="docs/ACCEPTANCE.md">验收记录</a> &nbsp;·&nbsp; <a href="README.en.md">English</a>
</p>

<p align="center">
  <a href="docs/screenshots/browser-preview.png"><img src="docs/screenshots/browser-desktop.png" width="100%" alt="Nexus OS 界面，左侧是工作区，右侧是助手。"></a>
</p>

## 先试一次可撤销的归档

**Windows 10 / 11 x64** 用户可下载 [v0.1.0 免安装包](https://github.com/xuyuanbao666/Nexus-OS/releases/download/v0.1.0/Nexus-OS_0.1.0_win-x64_portable.zip)，对照 [发布页](https://github.com/xuyuanbao666/Nexus-OS/releases/tag/v0.1.0) 的校验文件。请将 ZIP 解压到可写文件夹，再双击 `Nexus OS.exe`。需要 WebView2，程序未签名。首次体验建议使用自带示例，不必授权自己的资料目录。

| 目标 | 选择 | 能访问什么 |
| --- | --- | --- |
| 快速了解操作流程 | 浏览器示例 | 当前站点 IndexedDB 内的沙盒文件 |
| 整理本机目录 | Tauri 桌面版 | 示例工作区和经你授权的目录 |
| 使用模型辅助 | 桌面设置 | 离线规则、Ollama 或自行配置的兼容服务 |

[查看改动预览](docs/screenshots/browser-preview.png) · [查看索引](docs/screenshots/browser-index.png) · [查看撤销结果](docs/screenshots/browser-undone.png) · [亮色 1280 × 720](docs/screenshots/browser-light-1280.png) · [手机 390 × 844](docs/screenshots/browser-mobile.png) · [查看原生 Linux 窗口](docs/screenshots/native-linux-desktop.png)

## 一分钟体验 · 无需密钥

用 Node.js 24 和 pnpm 11，在仓库根目录运行以下命令。

```bash
pnpm install --frozen-lockfile
pnpm dev
```

打开 [http://127.0.0.1:5173](http://127.0.0.1:5173)。浏览器只操作当前站点 IndexedDB 内的**沙盒文件**。需要使用本机目录或连接模型时，先装好下文的桌面依赖，另开终端执行 `pnpm desktop:dev`。两端的示例、设置、任务相互独立。

1. 保持首次启动的「示例工作区」，在助手里点「归档网络笔记并生成索引」。也可以按 **Ctrl / Cmd + K** 输入下面的整句话，按回车填入助手，再点发送。

   > 把收件箱里的三份网络笔记移到「学习/计算机网络」，生成一份带原文链接的复习索引，先给我看改动。

2. 核对 **移动 3 份、新建 1 份、跳过 1 份**。取消勾选一篇，检查索引链接同步减少。点「取消」或关闭预览都不会改动工作区文件。
3. 再发一次，保留三篇并点「确认执行」。笔记会打开 `学习/计算机网络/复习索引.md`。点击三个标题可逐篇查看原文。
4. 刷新或重启，点「撤销本次归档」并确认。三份笔记回到收件箱，未修改的索引被移除，购物清单一直保留。试着先编辑并保存索引，再撤销，应用会列出冲突并保留文件。

### 复现并录制「撤销冲突」

![示例工作区中归档后修改索引，确认撤销时显示冲突并保留修改](docs/screenshots/archive-conflict.gif)

[本段录制与自动核对结果](https://github.com/xuyuanbao666/Nexus-OS/actions/runs/52450044854) · 在 [演示工作流](https://github.com/xuyuanbao666/Nexus-OS/actions/workflows/archive-demo.yml) 的成功运行里下载 `nexus-archive-conflict`，解压后播放 WebM。录像只使用浏览器的示例资料。它依次展示改动预览、生成索引、手动保存、再次确认撤销和冲突提示。测试逐项比较撤销前后的路径、修改时间和正文摘要，检查冲突发生时有没有误删文件。

本地重新录制可在安装依赖后运行以下命令。

```sh
pnpm exec playwright install chromium
NEXUS_DEMO=1 pnpm exec playwright test tests/e2e/archive.spec.ts --grep '修改索引后拒绝撤销' --workers=1
```

## 如何使用

| 入口 | 可做的事 |
| --- | --- |
| 文件 | 展开目录、搜索、排序、多选、新建、重命名、移动。点击文件名打开，勾选复选框可交给助手 |
| 笔记 | 编辑 UTF-8 文本、预览 Markdown、跳转相对链接。`Ctrl / Cmd + S` 写入文件，本地草稿单独保存 |
| 助手 | 切换会话、移除上下文标签、停止生成、核对预览。离线尝试「查找 DNS」「打开 TCP.md」「查看任务」「撤销上次归档」。若助手追问目录，可直接回复 `学习/计算机网络` 或 `「学习」` |
| 任务中心 | 展开操作记录查看来源、目标、开始与结束时间、错误，按状态筛选，处理撤销和待恢复任务 |
| 设置 | 切换主题、减少动效、设置区域格式和文本大小上限，管理授权、模型、隐私、偏好和示例 |
| 启动器 | 打开工作流、代码工作台和应用中心。已启用的插件也在这里打开 |

标题栏可以拖动、双击最大化、拖到左右边缘贴靠。底部 Dock 恢复窗口。命令面板支持方向键和回车，`Esc` 关闭浮层。`Ctrl / Cmd + S` 在笔记、工作流和代码工作台分别保存文档、保存流程和打开代码保存预览。窄屏下用 Dock 切换应用。

### 再试五个场景

- **记忆**　在助手输入「复习资料统一使用 Markdown，每条知识点附一道自测题」，点书签按钮保存。新建会话生成索引，可以选「本次忽略偏好」。设置中可编辑、禁用或删除。等「已删除工作区偏好」提示出现后再刷新，存储失败会保留原值。
- **协作**　勾选三篇笔记，发送「把这三份笔记整理成 5 道自测题，答案和来源单独保存」。四个离线规则角色负责规划、读取、编写和核对，确认前可检查两份草稿。
- **工作流**　选择 Markdown 笔记，打开「整理每周学习笔记」模板。调整参数并保存，先试运行，再执行并确认。支持拖入节点，用节点底部的输出连接到下一节点顶部。未保存的改动会作为草稿保留。每个流程最多 16 个节点，支持单链手动触发。
- **代码工作台**　勾选三份笔记，生成字数统计模板或让已配置模型生成程序，单独点击「复制所选 3 份」，核对输入再运行。代码在独立 Worker 内的 QuickJS WebAssembly 中执行。运行时间上限 1 秒，堆上限 16 MiB，标准输出与错误各限 16 Ki 字符。保存 `.js` 文件需确认。
- **应用中心**　检查权限后安装、启用「专注计时器」或「笔记字数统计」。禁用会同时关闭入口和工具调用。卸载保留工作区文档。

### 只移动文件或只生成索引

在示例工作区使用离线规则，分别发送下面的指令。每次查看预览后点「取消」，再试下一条。

- “把收件箱里的三份网络笔记移到「学习/计算机网络」，不要生成索引。”预览只列出三次移动和跳过的购物清单。
- “给收件箱里的三份网络笔记生成索引，不要移动文件。”预览只新建 `收件箱/复习索引.md`，原文留在收件箱。

目录名含有动作词时可使用中文引号，例如 `「学习/索引」`。同一个操作既被要求又被排除时，助手会请你重新说明，不会签发改动计划。

## 模型与隐私

初始模式为**离线规则**。它根据用户问题、选择、路径和实际正文解析任务，不要求网络。浏览器不提供密钥输入或宿主目录访问。桌面版在设置中选择一种提供方，先测试连接，选择或填写模型名，再应用为默认模型。参见[无密钥配置示例](docs/model-config.example.json)，这些字段通过设置界面填写。

| 提供方 | 连接与协议 |
| --- | --- |
| 本地 Ollama | 先自行启动并准备模型，填写如 `http://127.0.0.1:11434` 的回环地址。使用 `GET /api/tags` 和 `POST /api/chat`，按行读取 NDJSON |
| OpenAI 兼容服务 | 填写包含版本的 HTTPS 根地址，例如 `https://api.openai.com/v1`。使用 `GET /models`、`POST /chat/completions`，读取 SSE。结构化计划需要服务支持 JSON 对象输出 |

接口参考 [Ollama API](https://github.com/ollama/ollama/blob/main/docs/api.md)、[OpenAI 兼容聊天接口](https://github.com/openai/openai-python/blob/main/src/openai/resources/chat/completions/completions.py) 和 [模型列表](https://github.com/openai/openai-python/blob/main/src/openai/resources/models.py)。仓库用本地测试服务器验证协议。[真实模型联调记录](#本机模型联调) 使用运行器内的临时 Ollama 服务。在隔离演示环境中可运行 `python3 tests/fixtures/ollama.py`，把桌面端 Ollama 地址设为 `http://127.0.0.1:11435`，测试连接并应用 `nexus-protocol-fixture`。该服务只用于协议验证，可测试流式问答、用「」括起的归档路径及字数程序返回。

- 服务只在用户发起连接测试或请求时访问。顶栏显示该服务和模型在本次运行中的最近一次请求结果，不会在后台自动探测。选择文件后，每次均可选仅提问、提供名称与相对路径，或提供正文或选区。若使用模型规划移动，须允许提供所选路径。文件发送与写入分别确认。不会自动切换到云端。普通问答可手动选择「本次引用上轮问答」，仅限同一会话、服务和模型最近一轮不带附件的短问答，最多 8 KiB。发送前再次展示引用全文，「仅发送问题」同时排除上轮问答和所选文件。
- 密钥只在桌面设置的专用输入框填写。默认在当前进程内保留，可选系统凭据库，无法保存时回退到进程内存。不要把密钥放入地址、问题、配置或工作区。
- **验证凭据存储**　Linux 安装桌面开发依赖和 `dbus-run-session`、`gdbus`、`gnome-keyring-daemon` 后，可运行 `cargo test --manifest-path src-tauri/Cargo.toml --locked --test secret_service -- --ignored`。这项可选测试在临时 HOME 和独立 D-Bus 中创建测试凭据，验证端点与工作区隔离、重新读取、删除、仅进程存储和无服务时回退，不连接模型。
- 桌面示例位于应用数据目录 `studio.nexus.desktop` 内。外部工作区须在设置中显式授权，撤回授权会清除该工作区的本地记录并保留原目录。先保存或放弃当前工作区的未保存文档，再撤回。浏览器数据按站点隔离，清理站点存储会删除沙盒。桌面和浏览器只在首次初始化时写入样例。
- 会话、草稿和操作记录在本地持久化，可能包含你输入或生成的内容。请仅授权可信且必要的工作目录，重要文件另做备份。

## 安装与构建

- 前端开发使用 Node.js `24.22.3`、pnpm `11.25.0`。缺少 pnpm 可执行 `npm install -g pnpm@11.25.0`。仓库固定了 `pnpm-lock.yaml` 和 `src-tauri/Cargo.lock`。
- 桌面开发使用 Rust `1.92.0` 或更新的兼容稳定版、Tauri 2 和平台 WebView。通过 rustup 安装 Rust，执行 `rustup toolchain install 1.92.0`，按需用 `rustup override set 1.92.0` 为当前目录选择工具链。
- **Windows** 安装 Visual Studio 2022 Build Tools，选「使用 C++ 的桌面开发」和 Windows SDK，确保已安装 WebView2 Evergreen Runtime。推荐 `x86_64-pc-windows-msvc` 工具链，打包目标 NSIS，默认按当前用户安装，提供简体中文和英文。
- **macOS** 安装 Xcode 命令行工具（`xcode-select --install`），打包目标为应用和 DMG。签名与公证需自己的开发者身份。
- **Debian / Ubuntu** 需要图形会话、GTK 3、WebKitGTK 4.1、D-Bus 开发库。Linux 测试使用 Debian 13、GTK 3.24、WebKitGTK 2.52。常用依赖可按下面安装，其他平台参考 [Tauri 环境准备](https://v2.tauri.app/start/prerequisites/)。

```bash
sudo apt update
sudo apt install build-essential curl pkg-config file libssl-dev libdbus-1-dev \
  libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev
```

| 从根目录执行 | 用途 |
| --- | --- |
| `pnpm install` | 安装依赖，复现锁定版本可加 `--frozen-lockfile` |
| `pnpm dev` | 启动浏览器预览，默认监听本机 5173 |
| `pnpm desktop:dev` | 启动原生应用，自动在 1420 启动独立 Vite 服务 |
| `pnpm lint`、`pnpm typecheck` | ESLint、TypeScript 严格检查 |
| `pnpm test` | Vitest 领域与浏览器适配器测试 |
| `pnpm test:e2e` | Playwright 驱动 Chromium，使用独立的 5174 端口 |
| `pnpm test:contract` | 一次运行浏览器和原生归档测试，自动对齐四个阶段的目录树与 SHA-256 摘要 |
| `pnpm test:native` | Rust 协议与真实临时目录测试，不需要桌面图形服务 |
| `pnpm build` | 类型检查并生成 `dist/`，可用 `pnpm exec vite preview` 本地查看 |
| `pnpm desktop:build` | 为当前系统编译和打包，产物位于 `src-tauri/target/release/bundle/` |
| `pnpm desktop:portable` | 在 Windows 上构建免安装版。将 `src-tauri/target/release/nexus-os.exe` 单独复制到可写目录运行，需 WebView2。如设置了 `CARGO_TARGET_DIR`，可在该目录下的 `release` 中找到程序 |

免安装版把示例、任务数据库、设置和 WebView2 数据放在程序旁的 `data/` 中。更新前退出程序，替换可执行文件即可保留原有数据。分享时只复制程序，不要打包个人数据。系统凭据库仍由操作系统管理。常规安装版和开发版沿用原有数据目录。

运行端到端测试前执行 `pnpm exec playwright install chromium`，也可用 `CHROMIUM_PATH` 指定可执行文件。Linux 会优先使用已有的 `/usr/bin/chromium`。本项目测试使用 Chromium 156。先运行 `pnpm build`，再在 Bash 中执行 `E2E_BUILD=1 pnpm test:e2e` 可改用本机 5175 端口验证构建产物及预览服务器的内容安全策略。桌面与浏览器开发服务器应在两个终端启动。

### Windows x64 免安装版验证

修复中文指令解析后，38 项前端单元测试和 19 项 Windows 原生逻辑测试通过。25 项浏览器端到端测试在开发版和生产预览各通过一遍。Windows 原生窗口实测了只移动、只生成索引、取消、退出重启、打开三条原文链接和撤销。浏览器与原生文件引擎在归档前、取消后、执行后、撤销后的目录和文件内容一致。

<details>
<summary>早期 0.1.0 构建、历史校验文件和交叉构建命令</summary>

早期构建验证了 **33 项前端单元测试、20 项 Rust 测试、1 项独立 Linux 凭据测试**。相同的 **23 项浏览器端到端测试**在开发版、生产预览各通过一遍。Linux 包内的原生窗口也完成了取消、确认、打开三条链接、退出重启和撤销。[逐项验收 T01–T12](docs/ACCEPTANCE.md) · [命令输出](docs/evidence/checks.txt) · [包的 SHA-256](docs/evidence/SHA256SUMS)

以下三个包来自早期构建，原校验表只适用于表中列出的文件。Windows 免安装 ZIP 的校验值请查看上方发布说明。

| 文件 | 运行方式与验证范围 |
| --- | --- |
| `Nexus-OS_0.1.0_x64-setup.exe` | Windows 10/11 x64 测试机上运行安装向导，当前用户安装，需 WebView2。此包从 Linux 交叉构建，已做完整性、架构和依赖检查，尚未在 Windows 安装或签名 |
| `Nexus-OS_0.1.0_amd64.deb` | Debian 系桌面可在包所在目录运行 `sudo apt install ./Nexus-OS_0.1.0_amd64.deb` 后从应用菜单启动。本轮用 `dpkg-deb -x` 解包，在独立图形会话中实际运行了程序 |
| `Nexus-OS_0.1.0_web.zip` | 解压到空目录，在含 `index.html` 的目录执行 `python3 -m http.server 5180 --bind 127.0.0.1`，浏览器打开 `http://127.0.0.1:5180`。不要直接双击 HTML。已在独立目录实测 |

在包所在目录运行 `sha256sum -c SHA256SUMS`。在 Windows PowerShell 中可用 `Get-FileHash .\Nexus-OS_0.1.0_x64-setup.exe -Algorithm SHA256` 与以上校验表比对。

自行构建时，`pnpm desktop:build` 默认在对应平台的 `src-tauri/target/release/bundle/` 生成 Windows 的 `nsis/`、Linux 的 `deb/` 或 macOS 的 `macos/` 与 `dmg/`。macOS 本轮尚未构建。已有 MinGW-w64、NSIS、Tauri NSIS 插件和 Rust Windows GNU 目标时，本轮在 Linux 执行的交叉构建命令如下。

```bash
pnpm desktop:build --target x86_64-pc-windows-gnu --bundles nsis
```

产物在 `src-tauri/target/x86_64-pc-windows-gnu/release/bundle/nsis/`。正式发布优先在 Windows 使用 MSVC 和自己的签名证书。仓库不包含证书、模型密钥或云端部署。

</details>

## 常见问题

- **看不到原来的示例**　请检查当前工作区和浏览器地址。需要从头演示时，在示例工作区的设置中点「重建示例工作区」并确认。此操作会重置示例对应的记录。桌面端会新建一份独立的示例目录，保留原示例目录中的文件。浏览器端会清空并重建当前站点的沙盒，其他已打开的标签页须刷新。
- **预览已失效或文件同名**　检查提示的路径，重新生成预览或更改名称。保存冲突可以另存为。撤销遇到用户修改、源位置占用或目标移走会保留现有文件。
- **模型连接失败**　检查服务根地址、模型名称、凭据、限流和超时。本机连接只用回环地址，云端须 HTTPS。可主动切回离线规则。
- **环境缺少 GTK 或显示服务**　仍可运行浏览器预览和 `pnpm test:native`。原生开发需要图形会话与完整 WebKitGTK 运行库。
- **文件未显示或读入失败**　拒绝越界路径、软链接、目录联接和特殊文件。原生端也会拒绝读写具有多个硬链接的文件。文本默认上限 512 KiB，可在设置中调至 2 MiB。单个目录最多列出 2,000 项，单次计划最多 50 项变更。桌面移动单个文件上限 16 MiB，移动目录会核对所有下级条目，限 2,000 项和合计 32 MiB。

[验收记录](docs/ACCEPTANCE.md) · [架构与扩展](docs/ARCHITECTURE.md) · [开发与验证进度](docs/PROGRESS.md) · [运行截图](docs/screenshots)

## 本机模型联调

[2026-12-29 真实模型运行记录](https://github.com/xuyuanbao666/Nexus-OS/actions/runs/52450933705/job/162256590304)

| 环境 | 模型与接入方式 | 结果 |
| --- | --- | --- |
| Ubuntu 24.04 · 临时容器 Ollama 0.6.8 | `qwen2.5:0.5b`，本机回环接口 | 发现指定模型，接收 2 个片段、共 2 个字符，Rust 测试通过 |

本次用项目的 Rust 客户端访问真实推理服务，问题为固定短句。没有将示例文件或用户资料发给模型。验证范围为模型发现与流式响应，未评价回答质量或文件操作能力。

默认测试使用协议样本。安装并运行 Ollama 后，从 `ollama list` 选一个已有模型的完整名称（含标签），在本机显式指定它。下面的测试连接回环地址，核对模型列表并接收一段真实流式响应。仅发送固定短问题，无文件、无历史消息。测试仅验证连通性和非空输出。

```sh
NEXUS_OLLAMA_MODEL='替换为已安装的名称和标签' cargo test --manifest-path src-tauri/Cargo.toml --no-default-features --locked live_ollama_stream -- --ignored --nocapture
```

记录时请注明操作系统、Ollama 版本、模型名称、分片数和是否通过。普通 CI 会跳过此项，协议测试的结果不能作为真实模型的联调记录。

## 项目资料

[架构说明](docs/ARCHITECTURE.md) · [验收清单](docs/ACCEPTANCE.md) · [开发记录](docs/PROGRESS.md) · [演示截图](docs/screenshots/)
