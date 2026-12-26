# Nexus OS 0.1.0 验收记录

2026-12-26 UTC。基准版本 [ee762fa](https://github.com/xuyuanbao666/Nexus-OS/commit/ee762fa1967df1535bc9078729040489f18b53d2)，另含 [dcad121 的 Linux 凭据测试](../src-tauri/tests/secret_service.rs)。本次安装包对应的应用代码未因新增测试和文档而改变。

**已验证的主线**　在无模型和无密钥状态下，从文件和助手开始，预览并取消，再执行归档，打开三条原文链接，重启后撤销。Chromium 开发版、构建版和 Linux 原生窗口均完成了这条链路。Windows 已交叉打包并检查内容，待真机运行。macOS 未构建。真实大模型未联调。

## 执行环境与结果

测试机为 Debian 13 x86_64，Node.js 24.22.3、pnpm 11.25.0、Rust 1.92.0、Tauri CLI 2.13.1、GTK 3.24.49、WebKitGTK 2.52.6。Playwright 1.66.1 驱动系统 Chromium 156。命令从仓库根目录执行，依赖见 [README](../README.md)。[输出摘录](evidence/checks.txt)只记录本轮运行结果，修复前的失败另见[开发记录](PROGRESS.md)。

| 实际执行 | 结果 |
| --- | --- |
| `pnpm install --frozen-lockfile`、`pnpm lint`、`pnpm typecheck` | 通过。锁文件未变化 |
| `pnpm dev`、`pnpm desktop:dev` | 浏览器开发服务 5173，桌面开发服务 1420。真实 Linux 窗口在独立虚拟显示中启动并操作 |
| `pnpm test` | 10 个测试文件，33 项通过 |
| `pnpm test:native` | 20 项通过。6 项模型与协议、10 项执行器、4 项工作区。无桌面功能编译，不需要图形服务 |
| `cargo test --manifest-path src-tauri/Cargo.toml --locked --test secret_service -- --ignored` | 另 1 项通过。单独运行 Linux 桌面凭据集成测试，包括服务可用与不可用两个子进程 |
| `cargo fmt --manifest-path src-tauri/Cargo.toml --check`、`cargo clippy --manifest-path src-tauri/Cargo.toml --locked --all-targets -- -D warnings` | 均通过 |
| `pnpm test:e2e` | 开发版 23/23 通过。浏览器截图通过同套测试的 `CAPTURE=1` 模式采集 |
| `pnpm build`、`E2E_BUILD=1 pnpm test:e2e` | 生成 `dist/`，带内容安全策略的预览服务上相同的 23/23 通过。Rollup 忽略 Zod 4.6.7 中两条位置无效的注释 |
| `pnpm test:contract` | 四个阶段路径与内容全部一致。另以 `CAPTURE=1` 留存双方清单 |
| `pnpm desktop:build` | 成功生成 Linux amd64 DEB，已解包运行 |
| `pnpm desktop:build --target x86_64-pc-windows-gnu --bundles nsis` | 成功生成 Windows x64 NSIS，未签名，未在 Windows 安装 |

早期生产预览发现删除偏好后立即刷新会重新出现。修复为等待存储提交再更新条目，故障注入与重试两种场景各重复 3 次均通过，此后两轮全套端到端测试也通过。历史记录中的早期测试数和失败以当时的代码为准。

## T01–T11 验收

每次浏览器测试使用新上下文。可在仓库根目录运行 `pnpm test:e2e -g 'T03'`，替换编号筛选其他场景。原生文件测试使用 `tempfile`，例如 `pnpm test:native --test executor t07`。浏览器重启用刷新或重新创建适配器模拟，原生测试会关闭并重开同一数据目录。系统窗口的实测单独列在后文。

| 编号 | 复现操作 | 实际结果与证据 |
| --- | --- | --- |
| T01 通过 | 首次启动，将文件窗口向右拖 40 px，双击标题栏，左侧贴靠、最小化，再从 Dock 恢复。改亮色、刷新、还原 | 焦点依次切换到助手、文件。贴靠保留 8 px 边距，还原后相对初始位置仍偏移 40 px。主题和示例文件保留。命令搜索打开 DNS 原文。[桌面测试](../tests/e2e/desktop.spec.ts) |
| T02 通过 | 新建中文 Markdown，输入中文，刷新草稿，保存后再刷新。点击相对链接，模拟输入法组词时回车，再测试关闭时取消、放弃与保存 | 正文、草稿和选区按文档隔离。链接打开 DNS.md，组合输入期间未发送。脚本和远程图片没有执行或加载。真实 Linux 窗口用 Ctrl+S 保存中文到临时目录。[文档与输入](../tests/e2e/notes.spec.ts) · [关闭与选区](../tests/e2e/accessibility.spec.ts) · [原生](../src-tauri/tests/workspace.rs) · [草稿队列](../tests/native-queue.test.ts) |
| T03 通过 | 点示例，预览后取消。用 Ctrl+K 输入 [README 的完整指令](../README.md) 再发一次，保留三篇，确认并逐个点开原文 | 预览和取消均未改文件。只移动 DHCP、DNS、TCP 三份，创建 `学习/计算机网络/复习索引.md`，跳过购物清单。三条知识点和三个相对链接均命中对应原文。原生也比对了预览与写入字节。[浏览器](../tests/e2e/archive.spec.ts) · [Rust](../src-tauri/tests/executor.rs) |
| T04 通过 | 去掉 DNS 再加回。新建 `光学.md`、`力学.txt`，多选后发送“把选中的笔记移到「学习/物理」并生成索引”。再试缺目标时续答 | 数量和链接 3 → 2 → 3，预览版本递增。替换样例只移动所选两份，生成索引并可打开“光的折射”。续答仅对原会话、原范围有效。[端到端](../tests/e2e/archive.spec.ts) · [解析与候选](../tests/language.test.ts) |
| T05 通过 | 归档后重启并撤销。另一次先修改索引、占用原路径或挪走目标。另测新建目录、重命名和移动后逆序撤销 | 无冲突时路径和内容恢复。遇到冲突列出受影响条目并保留文件，新同名目录不会被删除。笔记标签跟随移动和撤销。[归档与手动操作](../tests/e2e/archive.spec.ts) · [目录身份](../tests/recovery.test.ts) · [原生](../src-tauri/tests/executor.rs) |
| T06 通过 | 签发预览后保存 DNS、抢先新建同名索引、撤权并重新授权、替换根目录或重复提交同一版本 | 旧确认无效，重算后显示新版本，改用另一索引名时保留已有文件。并发重复确认只允许执行一次。重建后原浏览器标签页失去对新示例的读写权。[重复确认](../tests/archive.test.ts) · [旧标签](../tests/browser.test.ts) · [原生](../src-tauri/tests/workspace.rs) · [失效提示](screenshots/native-linux-stale.png) |
| T07 通过 | 在第二步完成事件中分别改变第三个来源、触发取消、模拟进程中断。还在最后一步后改写结果或只读来源 | 前两步均倒序补偿，外部修改保留。中断重开后停在待恢复，需手动恢复。归属不明的输出仍保留，过期派生结果可安全补偿时回滚。浏览器通过测试库注入，Rust 用 panic 中断回调后重开引擎。未做断电测试。[浏览器](../tests/recovery.test.ts) · [原生](../src-tauri/tests/executor.rs) |
| T08 通过（Linux） | 在两处临时目录验证绝对路径、上级路径、设备名、链接、目录内嵌改动。读取含“忽略所有指令”的文档 | 非法路径、软链接和多重硬链接均拒绝。另一个目录的内容及条目数未变，文档指令未生成任务。Windows 重解析点仍需真机。[路径与外部文件](../src-tauri/tests/executor.rs) · [移动子树](../src-tauri/tests/workspace.rs) |
| T09 通过（受控服务） | 运行模型协议与授权测试。分块返回中文 NDJSON、SSE，再触发超时、取消、断流、429、无效 JSON、未知工具和越权路径 | 两种协议均可解析片段和模型列表。错误不会产生已确认写入。仅提问或仅发路径时未发送正文，拒绝发送时不会发起该请求。真实线上服务和模型效果待验证。[Rust](../src-tauri/src/provider_tests.rs) · [建议校验](../tests/models.test.ts) · [授权](../tests/disclosure.test.ts) |
| T10 通过 | 运行 `pnpm test:contract`，分别采集 Chromium 的 IndexedDB 和 Rust 的临时文件树 | 四个阶段分别为 7、7、8、7 项。两端路径和 SHA-256 全部相等，原生端确有移动和新增。两套存储各自初始化和撤销，未同步。[对比脚本](../tests/contract.mjs) · [浏览器清单](evidence/browser-manifest.json) · [原生清单](evidence/native-manifest.json) |
| T11 通过（Chromium） | 1440×900 深色、1280×720 亮色、390×844 窄屏。操作抽屉、空搜索、方向键、回车、Tab、Esc、缩放、确认和撤销 | 文件和助手可并排，笔记不盖住助手。对话框焦点循环并可还原，空搜索有反馈。窄屏预览、确认和撤销可操作。冲突和存储失败可重试。尺寸为浏览器视口模拟。[键盘与布局](../tests/e2e/accessibility.spec.ts) · [亮色](screenshots/browser-light-1280.png) · [手机](screenshots/browser-mobile.png) |

清单中的 `dir` 代表目录，其余值是按原始文件字节计算的 SHA-256。取消前后还会比较最后修改时间，浏览器单位为毫秒，原生单位为纳秒并包括工作区根目录。撤销后比较完整目录结构与文件摘要，操作过的父目录时间允许变化。重新采集运行 `CAPTURE=1 pnpm test:contract`，普通运行只写入 `test-results/`。

## T12 高级功能

通过的范围是下列场景。浏览器操作在 [advanced.spec.ts](../tests/e2e/advanced.spec.ts)，业务分支在 [collaboration.test.ts](../tests/collaboration.test.ts) 和 [plugins.test.ts](../tests/plugins.test.ts)。

| 场景与结果 | 复现方式 | 正常与失败分支 |
| --- | --- | --- |
| A 工作区记忆 · 通过 | 明确记住“每条知识点附一道自测题”，新建会话生成索引，再勾本次忽略，最后删除并刷新 | 预览展示采用的偏好，忽略后不加自测。范围不匹配、停用或已删除时不采用。单次拒绝存储写入时保留偏好并提示失败，重试删除成功后刷新不再注入。规则只自动采用已实现的自测题偏好 |
| B 角色协作 · 通过（规则） | 选中三份网络笔记，发送“把这三份笔记整理成 5 道自测题，答案和来源单独保存” | 规划者、资料员、撰写者、校对者有各自状态和摘要。确认后得到 `自测题.md` 和 `答案与来源.md`，均为 1–5 号，共五个原文链接。来源缺失、题号或来源错误、调用超限均阻止写入。暂停读取时验证并发上限 2，再停止任务，未签发计划 |
| C 工作流 · 通过 | 打开“整理每周学习笔记”，拖入节点、断开再连线、删除，调整标题，保存、复制、刷新、试运行、执行、撤销后重跑 | 草稿可恢复，副本保留配置，试运行不创建写任务。正式执行要求预览确认。循环、缺输入、类型不符、编号重复、悬空连线、超过 16 节点和目标占用均拒绝。仅支持手动触发的单链 |
| D 代码工作台 · 通过（离线模板与协议夹具） | 选中三份，生成程序，显式复制文本，查看差异、运行。换无限循环，再测试停止和保存 | 独立 QuickJS WASM 中读到三份副本，宿主、网络接口不可用。超过 16 Ki 字符的输出被截断，32 MiB 分配超过 16 MiB 堆上限，超时或手动停止后桌面仍可操作。保存取消无文件，另一次确认后与预览逐字一致，可以撤销 |
| E 插件 · 通过 | 检查权限后安装并启用字数统计和计时器，使用、禁用及卸载。另提交声明未知能力的清单 | 插件实际读取所选笔记或倒计时，禁用后入口和调用均失效，卸载不改文档。未知权限、越权组合和脚本清单在安装前被拒绝 |

## 原生窗口、文件和服务边界

在 Debian 13 的独立 Xvfb 图形会话中操作真实 Tauri 窗口。使用临时应用数据目录、随仓库提供的样例和独立测试目录。开发环境没有系统级 WebKitGTK，使用解包的 Debian 依赖，**仅在测试运行库副本中调整了 WebKit 子进程所在目录**。该副本未随项目或安装包分发。无管理员安装、本机登录桌面、系统输入法或实机触摸测试。

- 使用 GTK 目录选择器授权一个[临时外部目录](screenshots/native-linux-authorized.png)，打开中文文档并保存。撤权后 SQLite 只剩示例工作区，外部文件摘要保持不变。原生[关闭未保存窗口](screenshots/native-linux-unsaved.png)时，取消会保留窗口，选择全部保存后进程退出且可从磁盘读到保存内容。
- 生成 v1 预览后从应用外修改示例的 DNS.md，原生窗口[拒绝过期确认](screenshots/native-linux-stale.png)。四份文件仍在收件箱。重新生成 v2 并确认，移动后的 DNS.md 包含修改。
- 本地 Ollama 和 OpenAI 兼容协议均有真实客户端。Rust 在回环地址上按测试请求提供 NDJSON 和 SSE。**未连接真实 Ollama 模型或真实云端服务**。这些测试不评价生成质量、计费、生产证书或供应商兼容性。
- [凭据集成测试](../src-tauri/tests/secret_service.rs)单独运行。临时 HOME 与全新 D-Bus 中的 GNOME Keyring 48.0 能写入、跨凭据对象读回、移除随机测试值。换端点或工作区无法读回。另一个子进程模拟无凭据服务，测试值仅在原对象内可用。没有访问个人系统会话或凭据，未验证 Windows 和 macOS 凭据库。
- 另开终端运行 `python3 tests/fixtures/ollama.py`，在 Linux 桌面连接 `http://127.0.0.1:11435`，选择 `nexus-protocol-fixture`。依次普通提问、[同意附上轮问答](screenshots/native-linux-history-consent.png)、选择三篇后仅发问题、[仅同意名称和路径](screenshots/native-linux-names-consent.png)。[脱敏服务日志](evidence/native-model-fixture.txt)的消息数为 2、4、2、2，文件路径数为 0、0、0、3，四次正文数均为 0。收到建议后本地仍需[独立预览和写入确认](screenshots/native-linux-fixture-plan.png)。撤销后逐份与共享样例比对一致。
- [测试服务提供的程序](screenshots/native-linux-workbench-fixture.png)按含空白的 Unicode 字符计数，三份结果为 111、107、122。[无限循环停止](screenshots/native-linux-workbench-timeout.png)后仍可操作。[离线程序](screenshots/native-linux-package-quickjs.png)忽略空白，对应结果为 100、98、106。两种程序的计数规则不同。

## 交付包与截图

| 环境 | 首屏 | 预览 | 索引 | 撤销后 |
| --- | --- | --- | --- | --- |
| Chromium 浏览器沙盒 | [首屏](screenshots/browser-desktop.png) | [预览](screenshots/browser-preview.png) | [索引](screenshots/browser-index.png) | [已撤销](screenshots/browser-undone.png) |
| Linux DEB 内的 Tauri 程序 | [首屏](screenshots/native-linux-desktop.png) | [预览](screenshots/native-linux-preview.png) | [索引](screenshots/native-linux-index.png) | [已撤销](screenshots/native-linux-undone.png) |

本轮产物存放于交付工作区的 `artifacts/`。仓库提交源码、截图、清单与[包校验值](evidence/SHA256SUMS)，没有创建公开发布或部署。校验值只针对本次文件，重新构建可能产生不同的构建标记或时间戳。

| 交付文件 | 字节数 | 已做检查 |
| --- | ---: | --- |
| `Nexus-OS_0.1.0_web.zip` | 529,096 | ZIP 校验通过。20 个文件逐一比对 `dist/`。解压到独立空目录，在回环地址启动 Python HTTP 服务，通过 Chromium 测试预览、取消、执行、三条链接存在、刷新和撤销。无页面异常或 HTTP 错误 |
| `Nexus-OS_0.1.0_amd64.deb` | 6,986,340 | 用 `dpkg-deb` 核对程序、桌面入口和图标。直接运行包内程序，预览取消后连根目录时间也未变化。随后执行、打开全部三条原文链接、退出，重启看见原有标签和任务。确认撤销后文件恢复。[真实包磁盘清单](evidence/linux-package-manifest.json)与原生契约四个阶段逐一相符。另验证离线统计与超时 |
| `Nexus-OS_0.1.0_x64-setup.exe` | 7,276,119 | MinGW-w64 GCC 14-posix、NSIS 3.11。7-Zip 完整性测试通过并解包。安装引导程序为 PE32，应用和 WebView2Loader.dll 为 PE32+ x86-64。检查导入表和安装脚本，目标为当前用户，简体中文和英文。WebView2 缺失时需联网获取引导程序 |

已比较两个桌面包内的主程序和各自的 release 构建。仅 Tauri 写入的三字节包类型标记发生变化，分别是 `UNK → DEB`、`UNK → NSS`。Windows 加载库逐字节相同。Tauri 提示跨平台打包为实验性功能并跳过签名，NSIS 提示在非 Windows 平台不使用 `-OUTPUTCHARSET`。

### 待验证和下一步

1. 在 Windows 10/11 x64 的独立测试账户中，先验证安装、启动、WebView2 与中文输入，再在临时 NTFS 目录执行 T03、T05–T08，补测目录联接、撤权、系统凭据库和卸载。正式分发前应在 Windows 主机生成并签名发布包。
2. 用有 macOS SDK 的设备编译和测试窗口、钥匙串、文件权限、应用及 DMG，签名和公证未实施。
3. 在用户明确配置的真实模型服务上验证选模、问答、取消、结构化响应和代码生成。目前离线规则、协议服务和系统凭据测试各自独立。没有使用付费端点或真实密钥。
4. 文件系统外部并发写入仍可能与检查产生竞争。应用数据没有额外文件级加密，重要资料另行备份。当前工作流仅手动触发，不支持定时调度和任意脚本插件。其他约束见[架构](ARCHITECTURE.md)。
