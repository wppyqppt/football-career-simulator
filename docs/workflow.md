# 绿茵生涯 · 多 Agent × Codex 工程研发工作流（Workflow v2）

> **适用范围**：本工作流用于指导 `Neon（总控架构师） + Gemini Helium (High) Workers（并行执行层） + Codex (gpt-6.3-astra, medium)（独立对抗评审官）` 的多波次迭代研发（Wave 9+ 及同类复杂前端模拟工程）。  
> **配套真相源**：[handoff.md](../handoff.md) · [docs/invariants.md](./invariants.md) · [docs/review-ledger.md](./review-ledger.md)

---

## 一、核心设计理念：为什么升级到 v2？

Wave 1–8 的实战证明「总控 + 并行 Workers + 独立异构模型对抗评审」具备极高产能，但也暴露了 5 个返工根因：
1. **Codex 介入过晚**（写完 5 轮再审 → 引发 3 轮大规模跨系统返工）；
2. **局部单测通过 ≠ 跨系统闭环**（各自全绿但组合出现跨会话退役复活、博斯曼双签字费）；
3. **无状态 `--ephemeral` 审计失忆**（每轮重复扫仓库、十维度口径漂移）；
4. **验证过度停留在 Node 层**（IndexedDB 走内存回退、UI 快捷键用源码正则替代真实 DOM）；
5. **核心巨型文件维护红区**（`gameController.ts` / `matchEngine.ts` / `worldSim.ts` 合计 ~11,900 行，多路并发修改极易互相踩踏）。

**Workflow v2 的核心转变**：从「先大干快上，后集中救火」升级为 **「契约前置预审 + 真相源持久化 + 单写者锁 + 四层分级门禁（L1–L4）」**。

---

## 二、角色分工与硬边界

| 角色 | 模型 / 工具 | 拥有权限 | 核心职责 | 严禁越界行为 |
|---|---|---|---|---|
| **总控架构师（Neon）** | 主对话模型（Coordinator） | 全局读写、派单、合入、执行 L2/L3、更新真相源、Git 提交 | 定目标、冻结接口契约、执行单写者排班、集成验收、最终拍板 | 严禁跳过预审直接铺开并行大改；严禁把互相冲突的核心文件同时派给多个 Worker |
| **执行层（Workers）** | 统一锁定 `Gemini Helium (High)` | 各自认领的**互斥文件清单** + 对应单测 | 高质量实现功能、补齐回归测试、完成 L1 自检并回报证据 | 严禁越界修改未授权的核心编排文件；严禁删除/放宽已有不变量测试 |
| **独立评审官（Codex）** | `gpt-6.3-astra`（`model_reasoning_effort="medium"`，只读沙箱） | 只读代码库 + 读真相源文档 + 执行只读分析/复现脚本 | **前置 10 分钟架构预审** + **封版对抗 diff 审计与十维度打分** | 不直接改代码；不凭记忆下结论（所有结论必须标明四态与代码行号/证据） |
| **真实浏览器验收（Playwright）** | `@playwright/test`（Chromium） | 独立 E2E 用例（`e2e/`） | 真实 DOM 交互、移动端多视口、真实 IndexedDB 故障与双标签页并发 | 严禁用源码正则替代真实 DOM 事件/焦点测试 |

---

## 三、标准 8 阶段 Wave 闭环流程

```mermaid
flowchart LR
    S0["0. 装载真相源"] --> S1["1. 定界与五问契约"]
    S1 --> S2["2. Codex 10分钟前置预审"]
    S2 --> S3["3. 冻结接口与单写者锁"]
    S3 --> S4["4. Helium Workers 并行施工 + L1"]
    S4 --> S5["5. Neon 集成 + L2 全量门禁"]
    S5 --> S6["6. L3 Playwright 真实浏览器验收"]
    S6 --> S7["7. L4 Codex 对抗验收与打分"]
    S7 -->|有 P0/P1 阻断| S3
    S7 -->|零阻断通过| S8["8. 更新三大真相源并提交"]
```

### Stage 0 · 装载真相源（2 分钟）
- 开工前 Neon 与 Codex **必须**先读取三份仓库内持久化文档，禁止凭聊天记忆开工：
  1. [handoff.md](../handoff.md)（当前基线、路线图与五大红线）
  2. [docs/invariants.md](./invariants.md)（`#1–#74+` 不变量注册表与实现入口）
  3. [docs/review-ledger.md](./review-ledger.md)（历史十维度评分与未关闭缺陷）

### Stage 1 · 需求定界与「五问契约表」（5 分钟）
每个新机制或修复在派发 Worker 前，必须先书面写清 **Wave Scope** 与 **五问契约**：
1. **谁拥有该状态？**（唯一权威字段与模块是谁，禁止双源真相）
2. **哪些入口能改它？**（列出所有高层 UI、引擎命令、跨季钩子、导入/读档入口）
3. **能否幂等重入？**（重复调用、JSON 往返、刷新重进是否产生双发/回退）
4. **边界切换后是否成立？**（读档、转会、冬窗离队、自由身、跨季、国家队大赛、退役后）
5. **双轨与端上是否一致？**（快模 vs 直播、桌面 vs 移动端、正常模式 vs 7 页签摸鱼模式）

### Stage 2 · 强制 10 分钟 Codex 前置架构预审（阻断返工的关键）
- 将 Stage 1 的设计草案 + 拟触碰文件清单交给 Codex（只读模式，见第六节模板 B）。
- Codex 只需输出 3 样东西：
  1. **可能破坏的既有不变量编号**（精确引用 `docs/invariants.md` 的 `#N`）；
  2. **高危失败模式清单**（至少 3–5 个跨系统边界场景，直接转化为本轮新增不变量编号）；
  3. **文件锁与拆分建议**（哪些文件必须单写者串行改）。
- **门禁**：未回应 Codex 提出的高危失败模式前，禁止启动并行 Worker。

### Stage 3 · 冻结契约与核心文件单写者锁
- Neon 优先落地类型契约变更（`src/engine/types.ts`）或分配唯一类型负责人，**契约冻结后再放行并行 Worker**。
- **核心编排文件单一写入负责人矩阵**（同一 Wave 内，下列文件严禁被两名 Worker 同时编辑）：

| 受保护文件 | 行数级别 | 并发策略 | 备注 |
|---|---|---|---|
| `src/engine/gameController.ts` | ~4,500 行 | **严格单写者**（或仅由 Neon 集成） | 总控状态机与跨季/退役/奖杯中枢 |
| `src/engine/matchEngine.ts` | ~4,000 行 | **严格单写者** | 直播/快模规则同源核心 |
| `src/engine/worldSim.ts` | ~3,400 行 | **严格单写者** | 21 联赛/杯赛/欧冠/主帅生态 |
| `src/engine/types.ts` | 核心契约 | **先冻结后只读** | 变更须先于 Worker 并行阶段完成 |
| `src/store/useGameStore.ts` | 状态入口 | **严格单写者** | 涉及队列锁、并发切档与持久化编排 |
| `src/storage/saveDb.ts` & `persistenceCoordinator.ts` | 持久化红线 | **严格单写者** | 涉及 `#62b` 退役防覆写与三态回执 |

- **可自由并行区域**：独立子模块（`narrativeEngine.ts`、`careerMemories.ts`、独立弹窗组件、独立测试文件、`e2e/*.spec.ts`）。

- **强制门禁：持久化字段 5 件套契约（Wave 9D-0 起生效 · `#89–#91`）**
  任何 Wave **新增持久化字段**或**新代码读取存量持久化字段**（如 `activeInstruction`、`opponentTacticalProfile`），冻结契约时必须同步交付以下 5 项，缺一不可：
  1. **字段路径、类型、枚举及合法空值**：区分 `undefined`（缺省允许）与 `null`（如 `activeInstruction` 显式可空），禁止一刀切拒空误杀合法存档；枚举集合与安全查表统一收口至 `src/engine/safeLookup.ts`。
  2. **写入来源、权威数据源及消费端清单**：列出所有读取该字段的引擎/存储/UI 文件，消费端统一使用 `safeGet` / `hasOwn` 防原型键（`__proto__` / `constructor` / `toString`）与非法类型。
  3. **外部导入拒绝规则（`importSaveFromJson`）**：声明损坏结构/非法枚举/坏引用的明确报错，统一注册于 `src/storage/saveSchema.ts` 的 `PERSISTED_FIELD_REGISTRY`。
  4. **本地加载清洗、旧档回填及引用修复规则（`normalizeLoadedGameState`）**：与导入共享同一字段契约，满足幂等性 `N(N(state)) = N(state)`，绝不静默伪造关键状态或破坏退役锁/主 RNG。
  5. **四层坏档与行为覆盖矩阵测试（`saveSchema.test.ts` 等）**：对适用场景完整覆盖：
     - **持久化四层**：外部导入拒错 → 真实存储读取清洗（含结构化克隆 `NaN`/`Infinity` 与原型键）→ 实际引擎推进/结算 → 真实 React SSR 渲染（零异常、零 `[object Object]` 泄露）；
     - **行为入口矩阵**（按功能适用性勾选）：`手动 / 自动` × `直播 / 快模` × `俱乐部 / 国家队` × `正常 / 缺席 / 退役` × `首次执行 / 重放 / JSON 往返`。

### Stage 4 · Helium Workers 并行施工 + L1 自检
- 所有 Worker 统一指定 `Gemini Helium (High)`。
- 派单 Brief（模板 D）必须显式列出：**允许修改的文件白名单**、**只读参考文件**、**对应不变量编号**、**L1 必跑验收命令**。
- Worker 完成后，必须附上：修改文件清单、新增/更新的不变量测试名、L1 命令原始结果（禁止口头声称「已通过」）。

### Stage 5 · Neon 集成 + L2 全量自动化门禁
所有 Worker 完工并合入改动后（此时保持 `waiting` 暂不 `kill`，以便返修），由 Neon 统一运行 L2 门禁，任意一项失败即原地修复，不得带病进入 L3/L4：

```bash
# L2-1: 严格类型检查（要求 0 errors）
npm run typecheck

# L2-2: 7s 核心不变量快速防线
npx vitest run src/engine/codexInvariants.test.ts src/store/useGameStore.test.ts src/storage/persistenceCoordinator.test.ts

# L2-3: 全仓单测 + 50k 世界杯 + 10k 医疗 + 100/300 局 Monte Carlo（要求 100% pass）
npm test

# L2-4: 生产构建校验（要求 0 errors / 0 warnings）
npm run build
```

### Stage 6 · L3 真实浏览器与持久化故障验收（Playwright）
凡涉及 **UI 交互、布局/移动端、快捷键/焦点、摸鱼模式、存档/导入/多标签页** 的 Wave，必须运行 L3 真实 Chromium 验收：

```bash
npm run test:e2e
```

**L3 强制覆盖底线**：
- 视口：`360px`、`390px`（含安全区 `safe-area-inset-bottom`）、`430px`、`1366×768`；
- 真实 IndexedDB 故障：禁用/报错、`QuotaExceededError`、写入中刷新、双标签页并发写同一 `saveId`、退役后重启防复活（`#62b`）、旧版 `schemaVersion: 1` 导入迁移；
- **硬禁令**：禁止用读取 `.tsx` 源码字符串/正则匹配来代替真实 DOM 键盘、焦点与点击行为断言。

### Stage 7 · L4 Codex 封版对抗验收与统一打分
- L2 + L3 全绿后，调用 Codex 执行只读对抗审查（见第六节模板 C）。
- 强制要求：
  1. 先读 `docs/invariants.md` 与 `docs/review-ledger.md`，**只围绕本轮 `git diff` + 关联边界链路做深度对抗**，避免从零重复扫全仓；
  2. 所有发现必须标注四态：`已验证` / `已确认缺陷` / `尚未验证` / `建议优化`；
  3. 按 `docs/review-ledger.md` 固定十维度输出最新评分与变化原因。
- **放行标准**：**P0 阻断 = 0**，**P1 高危 = 0**（或在账本中明确记录延期原因且不违背五大架构红线）。

### Stage 8 · 更新三大真相源并单点提交
封版通过后，由 Neon 统一更新并提交（Worker 不直接做 git commit）：
1. [docs/invariants.md](./invariants.md)：登记本轮新增不变量 `#N`、权威入口与测试防线；
2. [docs/review-ledger.md](./review-ledger.md)：追加本轮评分行、刷新十维度状态矩阵、关闭已修缺陷；
3. [handoff.md](../handoff.md)：更新基线 commit、测试规模与下一波次焦点；
4. 执行单点干净提交（禁止把临时日志、`test-results/` 或未跟踪缓存提交入库）。

---

## 四、`/swarm` 实战调度细则（Neon 总控操作手册）

本节补齐 Stage 3–5 中操作 `swarm` / `post_message` / `read_board` / `swarm_wait` 的具体工程细则，避免并行踩踏、上下文丢失、无效轮询或误删工作区。

### 4.1 启动前检查（Preflight）
1. **触发边界**：仅在用户显式使用 `/swarm`、技能明确要求、或当前会话已有活跃 Swarm 时调用 `swarm` 工具；单文件文档或小修小补不拉起 Swarm。
2. **命名与锁模型**：
   - 首调 `swarm(action:"title", title:"Wave <编号> · <简短目标>")` 标识当前批次；
   - 调 `swarm(action:"models", all:true)` 核对准确模型名，本项目所有 Worker **统一锁定 `Gemini Helium (High)`**。
3. **Git 仓库前提**：使用 `workspace:"share"` 前必须确认根目录已存在有效 `.git` 仓库且工作区基线干净（Wave 1 曾因尚未 `git init` 导致 `share` 模式不可用，被迫降级 `inherit`）。

### 4.2 Workspace 隔离策略（`share` / `branch` / `inherit`）

| 场景 | 推荐 `workspace` | 原因与注意事项 |
|---|---|---|
| 并行写代码、会各自运行 `tsc` / `vitest` / `build` 的开发 Worker | `share`（首选） | 每名 Worker 拥有独立工作副本且共享 Git 对象存储，构建与临时产物互不干扰；**合入改动前严禁 `kill`** |
| 探索性大重构 / 风险实验（可能整套放弃） | `branch` | 完全独立克隆，失败可直接丢弃零污染 |
| 只读调研、代码审查、日志分析，或已划死**完全互斥白名单**的小改动 | `inherit` | 共享主工作区免合入开销；写文件类 Worker 必须在 Brief 写死可写路径白名单 |

### 4.3 Worker 编组、命名与上下文策略
- **命名规范**：小写字母/数字开头，≤ 24 字符（仅 `a-z`、`0-9`、`-`、`_`），禁止使用 `all`、`coordinator`、`coordinator-*`。建议按职责清晰命名，如 `engine-arcs`、`ui-museum`、`qa-e2e`、`refactor-trophy`。
- **默认全新会话（不传 `fork`）**：新 `add` 的 Worker 看不到主对话历史，因此 `brief` 必须**自包含**——明确目标、必读文档、白名单文件、禁碰文件、契约条目、L1 命令与汇报格式。
- **同质分片批处理**：多份独立同类型任务（例如多个独立模块单测或分片事件包）用 `tasks: [...]` 一次生成 `<name>-1`..`<name>-k`，避免手工重复 `add`。
- **谨慎使用 `fork`**：仅当新 Worker 必须继承某成员（或 `coordinator`）已有长调查上下文时才传 `fork`，普通开发任务保持干净上下文更稳、更省 token。

### 4.4 看板协作与零轮询协议（`post_message` / `read_board` / `swarm_wait`）
1. **显式点名**：所有 `brief` 与 `post_message` 全员可见，派单、纠偏、追问一律显式 `@worker-name`；全员广播才用 `@all`。
2. **禁止轮询**：派完任务后立即调用 `swarm_wait(since:<last_seen_seq>)` 休眠等待唤醒（休眠零 token 消耗），**严禁循环调用 `read_board` 或 `swarm(action:"status")` 轮询**。
3. **防漏消息游标**：`swarm_wait` 的 `since` 必须填自己**上次实际读到的最大序号**，而非盲猜最新序号，防止自己在忙时发来的消息被跳过。
4. **跨界阻塞立即上报**：Worker 施工中若发现必须改白名单外文件（特别是 `types.ts`、`gameController.ts`、`matchEngine.ts`、`worldSim.ts`、`useGameStore.ts`、`saveDb.ts`），**禁止私自修改**，必须立刻在看板 `post_message` `@coordinator` 说明所需改动，由总控或单写者统一处理后再放行。
5. **理解成员四态**：
   - `working`：执行中；
   - `waiting`：在看板休眠（**零成本**，被 `@` 立即唤醒）；
   - `stopped`：重启后未加载，发一条 `@` 消息即可自动复活恢复；
   - `killed`：永久终结且其 `share`/`branch` 工作区已删除，不可复活。

### 4.5 换模型与安全回收规则（`model` / `kill`）
- **配额/容量受限时用 `model`，严禁 `kill` 重建**：若某 Worker 触发限流或用户要求换模型，调用 `swarm(action:"model", name:"...", model:"...")` 原地保留上下文并续做，并在看板说明切换原因。
- **暂歇不杀工，封版再回收**：
  - Wave 进行中 Worker 完工后让其保持 `waiting`（零 token），万一 L2/L3/Codex 查出返修，直接 `@` 原 Worker 接着改即可，无需重新铺垫上下文；
  - 只有完成以下 **3 步回收前检查** 后，才调用 `swarm(action:"kill", name:"...")`：
    1. 该 Worker 的 `share`/`branch` 改动已合入主工作区并核对无遗漏；
    2. L2 + L3 + Codex L4 验收全部通过，确认无需返修；
    3. 看板已归档最终结果，准备收尾交付。

---

## 五、三大巨型核心文件渐进拆解 SOP

针对 `gameController.ts`、`matchEngine.ts`、`worldSim.ts`（合计 ~11,900 行），**禁止一次性推倒重写**，遵循「小步抽离 + 黄金种子零漂移」：

1. **一次只抽离一个内聚职责**（例如：先抽 `trophyLedger.ts` 或 `seasonRollover.ts`，绝不在同一次 PR 里同时拆 3 个模块）。
2. **保留原公共导出签名**（外部调用方先零改动，降低 diff 爆炸面）。
3. **重构提交与逻辑/数值提交严格分离**：
   - Commit A（`refactor(...)`）：纯代码搬迁，使用 **3 个固定随机种子跑完整 15 季黄金对比**，要求输出 JSON 关键指标（积分、出场、薪资、奖杯、伤病、停顿次数）**100% 一致零漂移**；
   - Commit B（`feat/fix(...)`）：在清晰结构上再做玩法增强或数值调整。
4. **每抽完一个子模块，立即补齐该模块的直接边界单测**，并更新 `docs/invariants.md` 中的「权威实现入口」。

---

## 六、开箱即用命令与提示词模板

### 模板 A · 启动下一轮 Wave 的 `/swarm` 主控提示词

```markdown
/swarm

你是本轮（Wave <编号，如 9C>）的总控架构师（Neon）。请严格按照仓库内 `docs/workflow.md`（Workflow v2）推进：

1. 先阅读 `handoff.md`、`docs/invariants.md`、`docs/review-ledger.md` 与 `docs/workflow.md`。
2. 本轮目标：<1–3 句清晰目标，例如：落地 Top 1 跨赛季因果链（8 条）+ Top 3 关键战战术线索与赛后复盘>。
3. 严格执行 8 阶段流程与 `/swarm` 调度细则：
   - 先写「五问契约表」，并调用 Codex（`gpt-6.3-astra`，`model_reasoning_effort="medium"`，只读沙箱）完成 10 分钟前置架构预审；
   - 先冻结类型契约，确认 `.git` 状态正常，用 `swarm(action:"title")` 命名并 `swarm(action:"models", all:true)` 核对模型；
   - 派发的所有 Worker 统一锁定 `Gemini Helium (High)`，并行写代码优先 `workspace:"share"`（或严格互斥白名单 `inherit`），严守三大巨型文件与存储层「单写者锁」；
   - 用 `swarm_wait` 协作、禁止轮询；Worker 完工先保持 `waiting` 待验收，合入改动并过全量门禁前严禁 `kill`；
   - 集成后必须跑通 L2（`typecheck` + `npm test` + `npm run build`）与 L3（`npm run test:e2e`）；
   - 再由 Codex 执行 L4 对抗验收与十维度打分，清零全部 P0/P1 阻断；
   - 最后更新 `docs/invariants.md`、`docs/review-ledger.md`、`handoff.md`，回收无用 Worker 并完成干净提交。
4. 严禁破坏 `docs/invariants.md` 中的五大架构红线与既有 `#1–#74+` 防线。
```

### 模板 B · Codex 10 分钟前置架构预审命令（Stage 2）

```bash
/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex exec \
  -m gpt-6.3-astra \
  -c 'model_reasoning_effort="medium"' \
  -s read-only \
  --ephemeral \
  "请先阅读 handoff.md、docs/invariants.md、docs/review-ledger.md。
我们即将启动 Wave <编号>，目标如下：
<粘贴本轮目标 + 五问契约表 + 拟修改文件清单>

请作为独立架构评审官做 10 分钟前置预审（只读不改代码），仅输出：
1. 可能触发冲突的既有不变量编号（引用 #N）；
2. 至少 5 个高危跨系统失败模式（直接给出建议新增的不变量编号与验收条件）；
3. 单写者文件锁与最小改动边界建议；
4. 是否存在违背五大架构红线的风险。"
```

### 模板 C · Codex 封版对抗验收与十维度打分命令（Stage 7）

```bash
/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex exec \
  -m gpt-6.3-astra \
  -c 'model_reasoning_effort="medium"' \
  -s read-only \
  --ephemeral \
  "请先阅读 docs/invariants.md、docs/review-ledger.md、handoff.md，并重点审查本轮相对 <BASE_COMMIT> 的 git diff 与新增测试（含 e2e）。
L2/L3 自动化结果摘要：<粘贴 typecheck / vitest / build / playwright 实测结果>。

请执行独立对抗验收，输出：
1. 核验本轮新增/修改的不变量是否真正闭环（严格标注四态：已验证 / 已确认缺陷 / 尚未验证 / 建议优化）；
2. 按严重级别列出所有剩余缺陷（P0 阻断 / P1 高危 / P2 建议），每条必须附带精确文件、行号与复现路径；
3. 按 docs/review-ledger.md 固定十维度给出本轮评分（玩家视角 / 架构工程 / 综合分）及相对上轮的分数变动依据；
4. 明确给出结论：是否允许封版（GO / NO-GO）。"
```

### 模板 D · Helium Worker 标准派单 Brief（Stage 4）

```markdown
【角色与范围】你负责 Wave <编号> 的 <模块名> 实现。
【必须先读】`docs/invariants.md`（重点核对 #<相关编号>）、`<相关权威文件>`。
【允许修改的白名单文件】仅限：
- `<file-1>`
- `<file-2>`
（白名单之外的文件严禁修改；如发现需要改 `types.ts` 或三大核心文件，立即汇报总控由单写者统一处理。）
【必须满足的契约与不变量】
1. <契约 1>
2. <契约 2>
【L1 完工自检与看板回报（缺一不可）】
- 运行 `npm run typecheck` 为 0 错误；
- 运行 `<针对性 vitest 或 playwright 命令>` 100% 通过；
- 若遇到需要改动白名单外文件，立即 `post_message` `@coordinator` 申请协调，严禁私自越界；
- 完工后在看板 `@coordinator` 汇报：改动文件清单、新增测试名称、L1 原始输出摘要，然后保持 `waiting` 待联调或返修。
```

---

## 七、工作流反模式清单（明确禁止）

- ❌ **无预审直接全员并行**：跳过 Stage 1–2 直接起 4–5 个 Worker 改核心引擎。
- ❌ **多 Worker 同改巨型文件**：同一 Wave 让多个 Worker 同时写 `gameController.ts` / `matchEngine.ts` / `worldSim.ts` / `useGameStore.ts`。
- ❌ **未合入先 `kill` 或把 `kill` 当暂停**：`kill` 会永久删掉 `share`/`branch` 工作区且不可复活；暂歇保持 `waiting`（零 token），封版合入后再回收。
- ❌ **循环轮询看板**：用反复 `read_board` / `status` 替代 `swarm_wait(since:...)` 白烧上下文。
- ❌ **源码正则替代 DOM 测试**：写 `expect(sourceCode).toContain('Escape')` 来声称弹窗快捷键已通过验证。
- ❌ **Node 回退冒充浏览器存储通过**：只跑 `memorySaves` 回退就宣称 IndexedDB 与多标签页安全。
- ❌ **为了过测试放宽红线**：删改或跳过 `#1–#74+` 中任何一条不变量或 Monte Carlo 阈值来让 CI 变绿。
- ❌ **不更新真相源直接收工**：代码改完但 `docs/invariants.md`、`docs/review-ledger.md`、`handoff.md` 停留在上一轮，导致下一轮 Codex 与接手者重新失忆。
