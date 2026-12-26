# Nexus OS 架构

Nexus OS 在现有操作系统内管理应用窗口和一个经授权的文件工作区。首要约束是让用户在写入前看清文件差异，在写入后能核对结果、处理冲突。可直接运行的示例见 [README](../README.md)。

## 数据从哪里来

```mermaid
flowchart TD
  A[文件 / 笔记 / 助手 / 工作流 / 代码工作台] --> B[桌面状态和任务中心]
  B --> C[领域规则和类型校验]
  C --> D{WorkspaceAPI}
  D -->|浏览器| E[Browser / IndexedDB]
  D -->|Tauri IPC| F[Rust 宿主]
  F --> G[授权与文件执行器]
  G --> H[工作区文件]
  G --> I[SQLite 任务与日志]
  F --> J[受限模型客户端]
  J -->|逐次允许的上下文| K[Ollama 或 OpenAI 兼容服务]
  K -->|回复或候选建议| C
  A --> L[QuickJS Worker]
```

| 边界 | 入口 | 职责 |
| --- | --- | --- |
| 窗口与应用 | [shell](../src/shell)、[apps](../src/apps)、[ui](../src/ui) | Zustand 分别管理布局、标签、会话、任务、设置和插件。应用只持有工作区相对路径，窗口位置按视口约束。 |
| 领域逻辑 | [domain](../src/domain) | 提取标题和知识点、构造相对链接、识别离线意图、校验模型建议和工作流、生成题目与答案。领域逻辑通过参数接收受限的文件接口。 |
| 行为契约 | [api.ts](../src/adapters/api.ts)、[protocol.ts](../src/domain/protocol.ts) | 文件、计划、确认凭据、任务状态和事件。Zod 校验版本、参数、日志与返回结构。原生端额外提供目录选择、授权和模型能力。 |
| 浏览器 | [browser.ts](../src/adapters/browser.ts) | 仅操作当前站点的沙盒。Web Locks 串行调度写任务，缺少该 API 时退回单适配器队列。每一步使用一个或多个短 IndexedDB 事务。 |
| 原生宿主 | [native.ts](../src/adapters/native.ts)、[desktop.rs](../src-tauri/src/desktop.rs) | 只暴露已注册命令。耗时文件操作在阻塞线程池中执行，进程锁保护同一数据目录，互斥锁串行访问引擎。停止信号有单独的锁。 |
| 文件与策略 | [workspace.rs](../src-tauri/src/workspace.rs)、[policy.rs](../src-tauri/src/policy.rs) | 目录能力、相对路径、版本、占用、内容上限、临时写入和禁止覆盖的移动。 |
| 执行与持久化 | [executor.rs](../src-tauri/src/executor.rs)、[storage.rs](../src-tauri/src/storage.rs) | 签发任务、二次检查、写日志、执行、复核、补偿、重启对账。 |

## 工作区与存储

两端都读取 [shared/sample.json](../shared/sample.json)。仅初始化或用户确认重建时写入示例。应用不在启动时补回被移动、改写或移除的文件。

- **桌面** 根据 Tauri 标识 `studio.nexus.desktop` 解析应用数据目录。内含 `nexus.sqlite3`、`session.lock` 和 `sample-<UUID>/`。文档正文留在文件系统。重建示例生成新的目录和授权版本，旧示例目录保留在应用数据目录，避免递归删除用户加入的文件。
- **浏览器** 使用 IndexedDB `nexus-os.preview.v1`，数据库版本 2。元数据 `nodes` 有 `folder` 索引，正文 `bodies` 按路径单独存储，`state` 存设置和身份，`tasks` 存含步骤日志的任务。升级时拆分第一版节点的正文。重建在一个事务内完成。其他标签页必须刷新后才能使用新的沙盒。
- **外部目录** 只可在桌面通过原生目录选择器添加。拒绝授权应用数据目录、其父子级或已有授权的重叠范围。每次启动、切换和访问时核对目录身份。授权目录不可用时，重启优先回到示例。撤权清除对应数据库记录，保留实际目录和文件。

SQLite 启用外键、WAL 和 `synchronous=FULL`。迁移 [001](../src-tauri/migrations/001_core.sql) 创建工作区、设置、任务与操作日志，迁移 [002](../src-tauri/migrations/002_root_identity.sql) 增加目录身份。缺失身份的旧外部授权必须重新选择。遇到更新版本的数据库会拒绝打开。

| 数据 | 持久化位置与约束 |
| --- | --- |
| Workspace / DocumentRef | `workspace` 存授权和激活状态。文件引用为相对路径、类型、大小、修改时间与版本，按目录列举，不为浏览递归加载正文。 |
| Setting / Conversation / Message | 桌面 `setting(workspace,key)`、浏览器 `state` 的 `ui:` 键。包括 `desktop`、`chat`、`models`、`preferences`、`jobs`、`workflows`、`plugins`。 |
| 草稿 | `draft:<相对路径>` 保存版本和未提交文本。另有 `workflowDraft` 和 `codeDraft`。原生写入排队，退出和切换前等待完成。代码输入副本不会作为草稿保存。 |
| Plan / Task / OperationLog | 计划在任务载荷中，原生 `task` 保存最新版本，`operation_log` 以任务 ID、计划版本、步骤序号为键。事件在持久化后通知 UI，重启以持久化数据为准。 |

**隐私边界**　本地会话、记忆、草稿和任务预览可能包含输入文本或生成的全文。它们没有额外的应用层加密。清除会话不清除文件和任务。模型密钥走单独的凭据通道，禁止写入上述键。

## 一次归档的生命周期

1. 助手首先看明确勾选的路径。没有选择时，按问题指定目录或当前目录找候选项。读取受限的 UTF-8 文本，生成带版本的来源清单。数量不符时要求缩小范围，缺目标时可在同一会话补充相对路径。
2. [notes.ts](../src/domain/notes.ts) 在内存中推演移动后的路径，使用原文快照生成索引。计划把 `mkdir`、`move`、`create` 逐项列出。只读依赖也加入 `guards`。排除文件、修改文件名或重新规划会重新推演链接和内容。
3. 适配器验证目标空闲、父目录、来源版本和数量上限，签发 `{id, version, workspace, epoch}`。修订沿用 ID 并增加版本。对话用 `taskId` 引用该任务。关闭预览不执行，取消会记录状态，两者都不写工作区文件。
4. 用户确认只提交上述四个字段和命令。执行端重新取回计划、比对授权与版本。重复确认、工作区失效、来源变动或目标占用会阻止执行。每个步骤先持久化开始记录，再操作，随后记录完成时间和实际结果版本。
5. 文件全部写入后，再检查输出和只读来源。成功才打开结果、迁移标签路径和刷新文件。停止或失败时停止启动新步骤，按逆序补偿，保留失败信息。

### 状态与恢复

| 状态 | 用户可见含义与后续动作 |
| --- | --- |
| `pending` | 待确认。可关闭、取消或检查后执行，归档和索引允许重新签发。 |
| `queued` / `running` | 已接受确认，排队或执行中。请求停止时已完成的步骤需要补偿。 |
| `done` | 所有步骤已复核。可打开生成的文件并申请撤销。若撤销预检查失败，保留已完成状态和冲突原因，允许处理冲突后再试。 |
| `undoing` | 原生正在逆序恢复，逐步记录恢复时间。浏览器将反向操作放在一个事务中。 |
| `cancelled` / `failed` | 已取消或失败。执行中失败且补偿完整时保留步骤结果和原因，重新规划需要新的确认。 |
| `recovery` | 重启发现中断、结果归属不明或补偿未完成。先核对冲突和已恢复的条目，用户可请求继续恢复。 |
| `undone` | 任务造成的改动已完全撤销。文件夹修改时间可能随实际写入变化。 |

撤销先检查所有待恢复的条目。索引或程序须仍为本任务写入的版本，移动后的笔记须保持原版本且原位置空闲，新建目录须身份一致、未加入其他文件。检查包含文件管理器没有显示的目录项。满足条件后，从最后一个已完成步骤依次回退。只删除本任务新建、内容未变的文件和空目录。

原生文件系统与 SQLite 无法共用一个事务。若进程恰在文件系统调用和写入完成日志之间退出，目标虽存在但归属不确定，系统会保留现场并提示人工处理。已恢复部分可从每步的 `restored` 识别。浏览器将文件变更与完成日志放在同一事务。两端都不在重启后自动重放写入。错误码见 [errors.ts](../src/domain/errors.ts) 与 [fault.rs](../src-tauri/src/fault.rs)。

## 权限和资源上限

- 目录授权绑定工作区 ID、随机授权版本和目录身份。Unix 识别设备与 inode，Windows 通过打开的句柄核对卷号、文件索引与创建时间。工作区路径逐段检查，拒绝绝对路径、空段、`.`、`..`、盘符、保留设备名、链接和特殊文件。Windows 另拒绝重解析点，文件读取检查多重硬链接。
- 列表版本使用元数据，执行器签发时对文件补充内容摘要，目录移动会有界遍历下级。单目录最多列出 2,000 项。文本默认 512 KiB，可设 64 KiB 至 2 MiB。计划最多 50 个变更、合计新建文本不超过 2 MiB。原生单文件移动上限 16 MiB，目录移动限 2,000 项及 32 MiB。
- 新文件先写同目录独占临时文件并同步，再以不覆盖的方式移动到目标。Linux 和 macOS 使用 `renameat_with`，Windows 使用 `MoveFileW`。笔记显式保存独立于批量任务，替换前再次比较完整版本，冲突保留草稿。手动保存不在批量撤销范围内。
- 权限模型假定应用数据目录和本机账户可信。文件系统外部写入与检查之间仍可能发生竞争，尤其是其他进程同时替换父目录。建议只授权可信目录，重要资料请另行备份。异常退出可能留下 `.nexus-*.tmp`，检查归属和内容后再处理。
- Markdown 跳过原始 HTML，禁用图片加载，只有解析为工作区内相对路径的链接可以打开。宿主 [capabilities](../src-tauri/capabilities) 只给主窗口事件和退出所需的核心能力，不开放 Shell 或通用文件系统命令。

### 模型、后台协作和插件

1. [离线规则](../src/domain/offline.ts) 只解析用户输入。文件正文用作资料，不提供执行指令。在线请求由 [Rust 客户端](../src-tauri/src/providers.rs) 发起，拒绝重定向。本机服务限回环地址，云端要求 HTTPS。用户发起连接测试时请求模型列表，普通请求只给指定服务。
2. [发送范围](../src/shell/models.ts) 逐次确认。选区只发该段，选择名称时没有正文，选择仅提问时也去掉上轮问答。历史引用限同一会话、端点和模型最近一次无附件短问答。最大问答引用 8 KiB、总上下文 512 KiB、单帧 256 KiB、回复 1 MiB。停止请求通过独立取消令牌传递。
3. 服务凭据以授权版本和规范化端点区分，保存在 [Vault](../src-tauri/src/vault.rs) 的进程内存中。用户可选系统凭据库。需要删除系统条目时，请在撤回授权或重建示例前使用「移除当前服务凭据」。旧工作区失效不会自动删除凭据库中的独立条目。
4. [模型建议](../src/domain/models.ts) 只接受澄清问题或版本 1 的 `files.move`、`notes.createIndex`。必须只引用本次许可的路径，先移动后索引，本地重算索引内容。未知工具或路径不一致直接拒绝。普通答复只渲染为文本或安全 Markdown。
5. [四角色协作](../src/domain/quiz.ts) 是确定性规则。规划者核对目标，资料员并行读取，撰写者生成题目与参考答案，校对者核对数量、编号和来源。默认并发 3、30 秒、24 次调用。角色不执行文件写入。关闭内部窗口后可继续，应用退出前提示处理，重启时标记未完成生成。记忆由用户显式保存，当前能自动采用的偏好是为索引附自测题。
6. [工作流](../src/domain/workflow.ts) 只支持手动触发的单链，最多 16 个节点。执行前检查结构、循环、连线类型、参数和输入，写入必须经过确认节点及正式预览。试运行不签发任务。
7. [代码工作台](../src/domain/program.ts) 将最多 64 KiB 源码和 512 KiB JSON 输入副本传给 [独立 Worker](../src/adapters/quickjs.worker.ts)。每次新建 QuickJS WASM 实例，限制 16 MiB 堆、512 KiB 栈、1 秒执行时间和标准输出、错误各 16 Ki 字符。宿主另有含启动时间在内的 4.5 秒兜底计时，停止直接终止 Worker。没有向访客提供文件、网络、模块加载或 Tauri 回调。
8. [应用中心](../src/domain/plugins.ts) 校验本地 [声明式清单](../shared/plugins.json) 的 ID、版本、权限和工具组合。安装和调用均核对权限。插件停用后入口消失，运行中读取的后续处理也会复核状态。卸载只变更本地插件状态，不删除文档。

## 扩展示例

### 增加一个只读应用

例如增加「最近文档」。在 [registry.ts](../src/shell/registry.ts) 的 `AppId` 联合类型加入 `'recent'`，从 lucide-react 导入 `History`，将下面的描述加入 `registry`。

```ts
{ id: 'recent', title: '最近文档', icon: History, accepts: [], single: true, dock: false }
```

新增 `src/apps/Recent.tsx`。从桌面状态获取当前工作区历史，点击时仍走现有文件打开流程。

```tsx
import { attempt, openDoc, useDesk } from '../shell/store'

export function Recent() {
  const paths = useDesk(s => s.recent)
  return (
    <div className="scroll fill">
      {paths.length === 0 && <p>还没有打开过文档</p>}
      {paths.map(path => (
        <button key={path} onClick={() => attempt(() => openDoc(path))}>
          {path}
        </button>
      ))}
    </div>
  )
}
```

在 [Desktop.tsx](../src/shell/Desktop.tsx) 导入组件，给 `apps` 增加 `recent: Recent`。应用注册表驱动启动器、命令搜索和 Dock。当前窗口管理器按应用 ID 单实例运行。新增测试应覆盖工作区切换、失效路径、键盘打开和关闭。

### 复用现有工具生成文件

下面的动作只提出创建文本文件的建议，不持有直接写入能力。调用方用 `attempt` 处理异步错误，目标占用时用户可改名或取消。

```ts
import { join, validPath } from '../domain/files'
import { makeProposal } from '../domain/protocol'
import { propose } from '../shell/taskStore'

export function suggestChecklist(folder: string) {
  const target = validPath(join(folder, '复习清单.md'))
  return propose(makeProposal('新建复习清单', [
    { kind: 'create', target, text: '# 复习清单\n\n- [ ] 第一章\n' },
  ]))
}
```

真正增加一种写操作时，先在工具表声明权限、输入输出、取消、撤销和限额，再同时实现 TypeScript 与 Rust 的参数校验、预检查、执行、结果校验及逆操作。新增类型默认不对模型、插件开放。用失败注入、冲突、重启和重复确认测试证明恢复行为，再决定是否允许建议该操作。

### 校验两端一致性

运行 `pnpm test:contract`，脚本在独立 Chromium 上演示归档，并在 Rust 临时目录中使用同一组样例独立生成预览。它逐阶段比较相对路径和文件 SHA-256，确认取消时修改时间未变，撤销后恢复原树。默认输出到 `test-results/`，在 Bash 中加 `CAPTURE=1` 会更新 [浏览器清单](evidence/browser-manifest.json) 和 [原生清单](evidence/native-manifest.json)。分别使用毫秒与纳秒记录修改时间，不跨机器比较绝对时间。
