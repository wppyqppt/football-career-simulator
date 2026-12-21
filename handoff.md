# 绿茵生涯（Pitchside Football Career）· 阶段交接与演进手册（Handoff）

> **交接日期**：2026-12-21  
> **合著方**：Neon（总控架构师 / 主策划） × Codex（`gpt-6.3-astra`，独立架构与玩法评审官）  
> **当前基线**：`main` 分支（Wave 9D-2 自然涌现职业人生路线：「一人一城」vs「豪门漂泊者」，Codex L4 R2 正式 GO）
> **GitHub 仓库**：`https://github.com/wppyqppt/football-career-simulator`
> **建议定性**：**Wave 9D-2 正式封版 GO 基线（Codex L4 评分 9.52/10｜0 P0 / 0 P1｜307 Vitest + 17 Playwright 真实 Chromium｜正式突破 9.5/10 路线图目标）**

---

## 一、当前交付基线快照

### 1.1 工程与测试状态
- **技术栈**：React 19 + TypeScript (`strict: true`) + Vite 6 + Tailwind CSS v4 + Zustand + Immer + Dexie (IndexedDB) + Vitest 3。
- **构建与校验**：
  - `npx tsc --noEmit`：**0 错误**
  - `npm run build`：**~1.15s，零错误零警告**（Rollup 手动分包，`dist/_redirects` 已自动拷贝适配 Cloudflare Pages SPA）
  - `npx vitest run`：**17 套测试文件 / 307 项用例 100% 通过**：
    - [src/engine/careerPaths.test.ts](src/engine/careerPaths.test.ts)（7 项）：覆盖 `#97–#98` 纯派生自然涌现路线 DAG/零雾战争泄露、deep-freeze 确定性、四路线互斥与门槛、重复历史行去重（`P2-01`）、纯租借与未解释旧主、`oathbreaker` 覆写、谈判/更衣室档位矩阵、上下文谈判提示（`P2-03`）及原型污染防御
    - [src/engine/careerPathIntegration.test.ts](src/engine/careerPathIntegration.test.ts)（4 项）：覆盖 `#97–#99` 固定种子配对续约 vs 转会非对称谈判博弈、多轮还价零复利与 JSON 往返确定性、零精确耐心数字泄露、季末已归档顺序下首季 `-3`/次季 `0` 代价（`P1-01`）、租借买断零出场撤销一人一城（`P2-02`）及自由身/退役边界
    - [src/engine/careerMuseum.test.ts](src/engine/careerMuseum.test.ts)（16 项）：覆盖 `#93–#94`、`#96`、`#100` 退役生涯博物馆纯只读冻结校验、确定性、零迷雾泄露、0 奖杯平凡英雄尊严、0 出场 `'—'` 诚实展示、乱序与同周多分钟失点救赎时序、路线投影与反转二周目挑战钩子
    - [src/storage/saveSchema.test.ts](src/storage/saveSchema.test.ts)（76 项）：覆盖 `#89–#92` 原型安全查表、21 路径统一契约幂等与零漂移、四层坏档自动化矩阵（含真实 React SSR）、Wave 9B-lite 展示存档全链路以及 Codex L4 28 轮对抗回归
    - [src/engine/codexInvariants.test.ts](src/engine/codexInvariants.test.ts)（44 项）：覆盖 Codex #1–#68 跨系统核心不变量
    - [src/engine/wave9c.test.ts](src/engine/wave9c.test.ts)（33 项）：覆盖 Wave 9C 全部不变量 `#75–#87` 与 Codex L4 六轮对抗复现（`W9C-01`–`W9C-14`、`R2-01`–`R2-06`、`R3-01`–`R3-03`、`R4-01`、`R5-01`），含真实 React `renderToStaticMarkup` 渲染防线
    - [src/store/useGameStore.test.ts](src/store/useGameStore.test.ts)（31 项）：覆盖全模式 E2E、DB 故障注入、退出保护、并发切档、跨会话退役不可逆（`#62b`）、IndexedDB 禁用容错（`#69`）、跨标签页乐观版本锁（`#71`）、`schemaVersion: 1` 无损迁移（`#72`），以及 Wave 9D-1/9D-2 `#95–#96`、`#100`、`R9-P2-01` 双端 SSR、反转二周目钩子与坏档退役全回归
  - `npm run test:e2e`（Playwright 真实 Chromium）：**2 套测试文件 / 17 项真实浏览器用例 100% 通过（~20s）**：
    - [e2e/persistence-chaos.spec.ts](e2e/persistence-chaos.spec.ts)（10 项）：实测 `indexedDB === null`、`SecurityError`、`QuotaExceededError`、写入中强制刷新、双标签页并发退役与进度防回退、退役重开不可逆 + `asCopy: true`、损坏 JSON / 分享战报拒绝、`schemaVersion: 1` 无损迁移，以及 Wave 9D-1 二周目挑战真实 IndexedDB 建档前零新建槽位（7a）与内存模式拦截（7b）
    - [e2e/mobile-lifecycle.spec.ts](e2e/mobile-lifecycle.spec.ts)（7 项）：实测 `360×800` / `390×844` / `430×932` / `1366×768` 四视口建档与全页签零溢出/零遮挡、390px 中后期全链路（含更衣室自然涌现路线卡、退役生涯博物馆路线徽章与一键二周目挑战进建档向导再返标题页无条件断言）、7 页签摸鱼全生命周期（含 360px/1366px 摸鱼退役博物馆路线展示）、真实 DOM 快捷键与弹窗焦点恢复（`#73`、`#74`、`#88`、`#95`、`#96`、`#100`）
  - **持久化评审事实源**：已同步维护 [docs/invariants.md](docs/invariants.md)（`#1–#100`）、[docs/review-ledger.md](docs/review-ledger.md)（含 Wave 9A、9C、9D-0、9D-1 与 9D-2 完整账本）与 [docs/playtest-kit.md](docs/playtest-kit.md) / [docs/playtest-midcareer-save.json](docs/playtest-midcareer-save.json)（Wave 9B-lite 盲测物料）。
    - [src/storage/persistenceCoordinator.test.ts](src/storage/persistenceCoordinator.test.ts)（5 项）：覆盖 `SaveReceipt` 三态与并发修改竞态屏障
    - [src/engine/internationalTournament.test.ts](src/engine/internationalTournament.test.ts)（8 项）：覆盖五大洲地理资格、8 队淘汰赛与 **50,000 次世界杯概率校准**
    - [src/engine/discipline.test.ts](src/engine/discipline.test.ts)（14 项）：覆盖红黄牌跨场停赛、**5,000 组配对战术克制**、主帅临场指令与加时/点球
    - [src/engine/monteCarlo100.test.ts](src/engine/monteCarlo100.test.ts)（1 项）：100 局 × 12 位置 × 1,616 赛季压测
    - [src/engine/monteCarlo300.test.ts](src/engine/monteCarlo300.test.ts)（1 项）：**300 局 × 6 人格 × 4,250 赛季**经济/转会/名人堂稀缺平衡压测
    - 其余 5 套专项单测（世界数据 12、训练比赛 15、合同生态 20、叙事引擎 10、总控核心 10）

### 1.2 六轮跨模型评审演进账本（Review Ledger）

| 轮次 | 提交版本 | Codex 综合 | Codex 玩家 / 架构 | Neon 自评 | 核心进展 / 结论 |
|---|---|---:|---:|---:|---|
| Round 1 | `258ce16` | 5.50 | — | 6.00 | 赛事数学（英超 38–44 场）与跨系统因果断层 |
| Round 2 | `fec5b82` | 6.80 | 7.10 / 6.50 | 7.00 | 21 联赛 Circle Method 双循环与核心框架成形 |
| Round 3 | `a7b081d` | 8.20 | 8.40 / 8.00 | 8.50 | 合同提交锁、两回合欧冠、45 季节奏降至 13.31/季 |
| Round 4 | `a617c29` | 8.40 | 8.30 / 8.50 | 8.70 | RC 收尾，定位国家队大赛、停赛、夺冠奖与存档三态 |
| Round 5 | `dcde868` | 8.54 | 8.73 / 8.35 | 8.85 | Wave 8 重磅功能落地，对抗复核揪出 4 项封版阻断 |
| Round 6 | `f7b535e` | 8.80 | **9.00** / 8.60 | 9.00 | **玩家体验达 9.0**；规则层阻断全清，仅余跨会话退役防覆写 |
| Wave 8E | `8f6a3e9` | *(已归档)* | — | **9.10** | 跨会话退役不可逆防线（`#62b`）下沉至 IndexedDB 与内存存储层 |
| Wave 9A | `6027240` | ~9.20 | 9.20 / 9.20 | 9.20 | 完成 P0-A + P0-B 真实 Chromium 闭环（155 Vitest + 15 Playwright）；捕获并修复 9 项真实浏览器/移动端/多标签页缺陷（`W9A-01`–`W9A-09`） |
| Wave 9C | `8a9e3af` | **9.38** *(9 项可评维)* | **9.42 / 9.30** | **9.40** | 完成 Top 1 十条跨赛季因果链 + Top 3 可读赛场战术线索/赛后复盘（188 Vitest + 15 Playwright）；经 Codex L4 六轮对抗审签实现 0 P0 / 0 P1 正式 GO |
| Wave 9B-lite + 9D-0 | `7b70fc1` | **9.42** *(9 项可评维)* | **9.44 / 9.35** | **9.45** | 抽离 `safeLookup.ts` + `saveSchema.ts`（`saveDb.ts` 瘦身 -469 行）、四层坏档自动化矩阵、全量日历/赛程/预算边界加固 + 9B-lite 盲测包（264 Vitest + 15 Playwright）；4 大核心引擎零改动；经 Codex L4 28 轮对抗审签实现 0 P0 / 0 P1 正式 GO |
| Wave 9D-1 | `19b6a37` | **9.47** *(9 项可评维)* | **9.52 / 9.35** | **9.50** | 落地 Top 4 只读退役生涯博物馆（`careerMuseum.ts`，0 新增持久化字段）与二周目挑战钩子，Dim 6 由 9.2 升至 9.6（293 Vitest + 17 Playwright）；8 个冻结核心文件零改动；经 Codex L4 9 轮对抗审签实现 0 P0 / 0 P1 正式 GO |
| **Wave 9D-2** | *(本轮)* | **9.52** *(9 项可评维)* | **9.57 / 9.40** | **9.55** | **落地 Top 2 自然涌现职业人生路线（「一人一城」vs「豪门漂泊者」，`careerPaths.ts`，0 新增持久化字段），谈判与更衣室非对称真实博弈、清除精确耐心数字泄露、反转二周目钩子与 R9-P2-01 全闭环（307 Vitest + 17 Playwright）；7 个冻结核心文件零改动；经 Codex L4 2 轮对抗审签实现 0 P0 / 0 P1 正式 GO，正式突破 9.5/10** |

> **关键说明**：冲刺 9.5/10 路线图中的全部 **P0-A、P0-B（Wave 9A）**、**Top 1、Top 3（Wave 9C）**、**持久化地基与盲测包（Wave 9B-lite + 9D-0）**、**Top 4 只读退役博物馆（Wave 9D-1）** 与 **Top 2 自然涌现路线（Wave 9D-2）** 均已**全部完成并固化为 `#1–#100` 自动化回归防线**（Codex L4 综合评分达 **9.52/10**）；当前唯一尚未填分的维度为 **Dim 9（真人盲测体感与节奏反馈）**，可直接用 [docs/playtest-kit.md](docs/playtest-kit.md) 开展 30–45 分钟真实玩家盲测，并视真机反馈决定是否拓展其余 3 条自然涌现路线（低级别逆袭 / 国家队英雄 / 重伤转型）。

---

## 二、下一步做什么？（从 ~9.0 冲刺 9.5/10 路线图）

**总原则（Neon × Codex 共识）**：当前系统广度与逻辑可信度已经足够强，**立即停止无节制功能扩张**；Wave 9 先完成「真机与真实持久化闭环」，再把精力全部投入「让已有系统彼此产生更深的情感回响与二周目差异」。

### 2.1 必须最先完成的 3 个 P0 体验与可靠性闭环（Wave 9A–9B）

1. **✅ [已完成 · Wave 9A] P0-A · 真实浏览器与移动端全生命周期走查**
   - 已在 `e2e/mobile-lifecycle.spec.ts` 覆盖 `360px` / `390px` / `430px` / `1366×768` 四视口建档全页签、390px 中后期全链路（打封闭/加时指令/谈判桌/自由身/世界杯/季末/退役重载）、7 页签摸鱼全生命周期与真实 DOM 快捷键/焦点恢复，并通过真机截图目视复核关闭了 Toast 遮挡（`W9A-07`）、切页未归顶（`W9A-08`）与季末弹窗自动滚底误触（`W9A-09`）。

2. **✅ [已完成 · Wave 9A] P0-B · 真实浏览器 IndexedDB 故障与多标签页演练**
   - 已在 `e2e/persistence-chaos.spec.ts` 实测全部 6 类真实浏览器故障（`indexedDB === null`、`SecurityError`、`QuotaExceededError`、写入中强制刷新、双标签页并发退役与进度防回退、退役重开不可逆 + `asCopy: true`、损坏 JSON / 分享战报拒绝与 `schemaVersion: 1` 无损迁移），并固化为 `#69–#72` 回归防线。

3. **⏭️ [下一顺位 · Wave 9B] P0-C · 真人 30–45 分钟无指导盲测**
   - 邀请 6–10 名不同类型玩家（FM 重度 / 普通球迷 / 轻度模拟），不给攻略，只观察计时与卡顿点：
     - 建档到首次有意义抉择 ≤ 2 分钟；首次感到选择产生后果 ≤ 5 分钟；Balanced 模式单季体感顺畅、连续无意义确认 ≤ 2 次；
     - 结束后重点追问 5 个问题：最爽一刻、最后悔决定、最想跳过的阶段、记住的人物、以及二周目想换什么人生。**用真实卡点而非拍脑袋调参**。

### 2.2 冲刺 9.5/10 的 Top 4 高杠杆玩法升级（Wave 9C–9D）

| 优先级 | 升级方向 | 核心设计 | 成功标准 |
|---|---|---|---|
| **✅ Top 1 (Wave 9C)** | **让世界真正记住你（跨赛季因果链）** | 基于 `src/engine/causalChains.ts` 与权威 `causalEchoes` 账本，已落地 **10 条低频高质跨赛季因果链**（恩师召唤、被挤走队友重逢、带伤夺冠旧患回声、老将导师 1:1 转型真实主帅、失点救赎、重返旧主嘘声/掌声双向互斥、青训跨年书信、国家英雄载誉归队、染红蜕变、宿敌跨年致敬），并投影至更衣室、生涯档案室、摸鱼模式与《退役人物志》。 | 已通过 `#75–#84`、`#88` 全部自动化验证与 Codex L4 GO 审签。 |
| **✅ Top 2 (Wave 9D-2)** | **自然涌现的差异化职业人生路线** | 基于零持久化纯派生内核 `src/engine/careerPaths.ts`，已落地「一人一城」vs「豪门漂泊者」（及「绿茵旅人」「旅途初启」）真实谈判与更衣室非对称收益/代价、双端定性展示与反转二周目挑战钩子（后续可按盲测反馈拓展低级别逆袭 / 国家队英雄 / 重伤转型）。 | 已通过 `#97–#100` 全量单测、300 生涯 MC、Chromium E2E 与 Codex L4 R2 正式 GO（9.52/10）。 |
| **✅ Top 3 (Wave 9C)** | **可读、可复盘的关键战战术博弈** | 基于 `src/engine/tacticalClues.ts`，为全部 3 类关键瞬间注入 2–3 条定性赛场上下文线索（严格零百分比/PA 泄露、零主 RNG 漂移），并以 `composeTacticalDebrief` 同源输出直播、俱乐部快模与国家队快模 1 句精准赛后复盘（0 分钟/停赛/伤缺/未入选诚实播报）。 | 已通过 `#85–#88` 全部单测与 Chromium E2E 强制断言验证。 |
| **✅ Top 4 (Wave 9D-1)** | **退役生涯博物馆与下档挑战推荐** | 基于纯只读投影 `src/engine/careerMuseum.ts`（0 新增持久化字段），在普通档案室与摸鱼模式同步交付平凡英雄墓志铭、生涯时间轴、十大时刻、三位最重要人物、关键抉择与 1 键二周目挑战启程（附建档向导挑战横幅）。 | 已通过 `#93–#96` 全部单测、Chromium E2E 与 Codex L4 R9 正式 GO（Dim 6 升至 9.6）。 |

### 2.3 明确不建议现在做的方向（防功能膨胀）
- ❌ 继续扩充几十个联赛/上千支球队（21 联赛 394 队已完全充足，感知边际递减）
- ❌ 加入足球经理式全队买卖/布阵操控（直接违背纯球员第一视角定位）
- ❌ 开发 2D/3D 全场物理比赛引擎（改变产品形态、吞噬全部研发预算）
- ❌ 接入在线大模型 API 或多人联机/云账户（破坏纯离线零成本定位）
- ❌ 一次性推倒重写模拟内核或盲目刷测试数量（应渐进解耦、按风险覆盖率建防线）

---

## 三、现有工作流程坦诚复盘与改进规范

### 3.1 过去 8 轮「Neon 总控 + 多路 Helium Worker + Codex 独立对抗评审」复盘
这套三元协同架构**产能极高且对抗纠偏效果惊人**（1 天内把项目从 5.5 拉升到 ~9.0，Codex 独立抽测揪出了 25+ 个单测全部绿灯但真实存在的跨系统漏洞），但也暴露了 **5 个明显流程痛点**：

1. **并行开发快于架构约束收敛（最大返工源）**：Wave 1–5 先大面积写完功能/UI，Wave 6 才首次请 Codex 做跨系统不变量评审，导致 Wave 6–8 连续进行了三轮深度返工重整。
2. **局部测试全绿 ≠ 跨系统闭环**：Worker A 写好退役、Worker B 写好导入、Worker C 写好自动保存，各自单测全绿，但合在一起仍发生退役状态分叉或博斯曼双签字费。
3. **无状态 `--ephemeral` 评审缺乏持久化事实源**：Codex 每次重新启动时拿不到上轮十维度原表与已关闭缺陷账本，导致重复扫描仓库、统计口径前后偶发漂移。
4. **验证过度偏向 Node 层**：`vitest.config.ts` 仅跑 `environment: 'node'`，部分 UI 快捷键/交互靠源码正则断言，真实 DOM、手机触屏与浏览器 IndexedDB 验证明显滞后。
5. **三大巨型核心文件已进入维护红区**：
   - `src/engine/gameController.ts`：~4,500 行
   - `src/engine/matchEngine.ts`：~4,000 行
   - `src/engine/worldSim.ts`：~3,400 行
   - 三文件合计 **~11,900 行**，多路 Worker 并行修改极易埋下隐式副作用与重复结算规则。

### 3.2 下一阶段立刻落地的 5 条流程改进规范

1. **建立仓库内持久化评审事实源**：将本 `handoff.md` 作为核心交接锚点，后续迭代建议配套维护 `docs/invariants.md`（不变量编号与实现入口）和 `docs/review-ledger.md`（统一十维度评分表与缺陷开关账本），每次 Codex 评审先读事实源再独立核验，严格区分「已验证 / 已确认缺陷 / 尚未验证 / 建议优化」。
2. **Wave 开工前强制 10 分钟「Codex 架构预审」**：
   > `Neon 定目标` → `Codex 预审不变量与失败场景` → `冻结类型与行为契约` → `Worker 并行实现` → `Neon 集成与 L2 压测` → `Codex 对抗验收` → `Playwright/真机验收` → `更新 handoff 并提交`  
   每个新机制开工前必须书面回答 5 问：① 谁拥有状态？② 哪些入口能改它？③ 能否幂等重入？④ 读档/转会/跨季后是否成立？⑤ 快模与直播是否共享同一规则？
3. **核心巨型文件实行「单一写入负责人」+ 渐进式拆分**：
   - 同一 Wave 内，`types.ts`、`gameController.ts`、`worldSim.ts`、`matchEngine.ts`、`useGameStore.ts`、`persistenceCoordinator.ts`、`saveDb.ts` 禁止多路 Worker 同时改动；
   - 渐进拆分三巨头时严格遵守：**一次只抽离一个职责、保留公共入口、固定种子行为对比零漂移、重构提交与数值平衡提交严格分离**。
4. **分层验收（解决只读沙箱与 Node 盲区）**：
   - **L1（Worker）**：`tsc --noEmit` + 专项单测；
   - **L2（Neon / CI）**：全仓 152+ 单测 + 300 局 Monte Carlo + 生产构建；
   - **L3（Playwright 真实浏览器）**：360/390/430px + 桌面全周期 E2E + 真实 IndexedDB 故障演练；
   - **L4（Codex）**：专注对抗边界推理、跨系统 diff 审计与小范围脚本复现。
5. **测试断言严禁依赖源码正则替代行为测试**：新补 UI 交互防线（快捷键、焦点、自由身展示）必须由 DOM / Playwright 真实事件回放验证。

---

## 四、给下一任维护者的 5 条架构红线（严禁破坏）

1. **纯球员第一视角 & 信息迷雾红线**
   - 绝不允许玩家买卖队友、排全队阵型或干预俱乐部财政。
   - 全 UI 严禁泄露 `hidden.pa`、`tierErrorOffset`、`injuryProneness`、`internalSuccessProb`、`standingScore` 及谈判精确耐心数值（统一走 `QualitativeBadge`、`patienceToQualitativeLabel` 与定性文案）。
2. **退役绝对不可逆 & 三态诚实持久化红线**（`saveDb.ts` / `persistenceCoordinator.ts` / `useGameStore.ts`）
   - 退役必须 0ms 同步锁定，所有高层与底层写入入口拒绝修改已退役生涯；
   - **严禁删除 `saveDb.ts` 存储层的退役防覆写检查**（跨会话、刷新、协调器重置后同 `saveId` 旧快照一律拒绝，仅允许 `asCopy: true` 创建独立副本）；
   - 严格区分 `SaveReceipt` 三态（`persistent / memory / failed`），内存降级绝不推进 `persistedSaveRevision` 或提示「已安全保存至本地数据库」。
3. **比赛唯一权威结算 & 双轨规则一致红线**（`matchEngine.ts` / `worldSim.ts` / `internationalTournament.ts` / `discipline.ts` / `gameController.ts`）
   - 所有比赛按 `fixtureId` 经 `settleFixture` 幂等结算一次，JSON 往返绝不重赛；
   - 直播与快模共享同一套选人、停赛、战术克制与周度 ACWR 负荷口径（0 分钟 = 0 负荷）；
   - 国家队与俱乐部统计、奖金、承诺、纪律桶严格隔离；欧冠首回合永不加时，次回合仅总比分平局才加时/点球，仅 `isTrueSingleLegFinal` 触发决赛点球与冠军记忆；直播事件分钟严格单调非递减。
4. **合同、注册与荣誉权威归属红线**（`contractAndTransfer.ts` / `gameController.ts` / `worldSim.ts`）
   - 博斯曼预签生效前全路径排他锁（含底层 `changeClubRegistration`），仅能通过 `activatePreSignedContract` 在到达 `startSeason` 时以原锁定条款激活；
   - 全仓统一使用 `getRegisteredClubId(player)` 隔离自由球员与历史俱乐部；
   - 个人奖杯与合同夺冠奖金严格通过 `getTrophyEligibility` / `grantPlayerTrophyOnce` / `settleTrophyBonusOnce` 唯一判定并幂等发放，即时夺冠、年度总结与赛季履历保持 100% 一致。
5. **回归防线只增不减红线**
   - 严禁为图省事删除、跳过或无依据放宽 `#1–#100`（含 `#62b` 与 Wave 9A/9C/9D-0/9D-1/9D-2 全量不变量）任何一条不变量与大样本概率断言。

---

## 五、快速接手命令与核心入口索引

```bash
npm install
npm run dev        # 本地开发服务（http://localhost:5173）
npm run typecheck  # TypeScript 严格模式校验
npm run build      # 生产构建（产物位于 dist/，含 _redirects）
npm test           # 运行全部 17 套 Vitest 测试 / 307 项用例（约 93s，含 100+300 局 Monte Carlo）
npm run test:e2e   # 运行全部 2 套 Playwright 真实 Chromium 测试 / 17 项用例（约 20s）
npx vitest run src/engine/careerPaths.test.ts src/engine/careerPathIntegration.test.ts src/engine/careerMuseum.test.ts src/engine/codexInvariants.test.ts src/engine/wave9c.test.ts src/storage/saveSchema.test.ts src/store/useGameStore.test.ts src/storage/persistenceCoordinator.test.ts  # 11s 快速核心不变量回归
```

- **核心类型契约**：[src/engine/types.ts](src/engine/types.ts) / [src/engine/constants.ts](src/engine/constants.ts) / [src/engine/safeLookup.ts](src/engine/safeLookup.ts)
- **三大权威内核**：[src/engine/gameController.ts](src/engine/gameController.ts) / [src/engine/worldSim.ts](src/engine/worldSim.ts) / [src/engine/matchEngine.ts](src/engine/matchEngine.ts)
- **专项子内核**：[src/engine/careerPaths.ts](src/engine/careerPaths.ts) / [src/engine/careerMuseum.ts](src/engine/careerMuseum.ts) / [src/engine/causalChains.ts](src/engine/causalChains.ts) / [src/engine/tacticalClues.ts](src/engine/tacticalClues.ts) / [src/engine/internationalTournament.ts](src/engine/internationalTournament.ts) / [src/engine/discipline.ts](src/engine/discipline.ts) / [src/engine/trainingAndMedical.ts](src/engine/trainingAndMedical.ts) / [src/engine/contractAndTransfer.ts](src/engine/contractAndTransfer.ts) / [src/engine/relationshipsAndLockerRoom.ts](src/engine/relationshipsAndLockerRoom.ts) / [src/engine/careerMemories.ts](src/engine/careerMemories.ts)
- **存储与状态**：[src/storage/saveSchema.ts](src/storage/saveSchema.ts) / [src/storage/saveDb.ts](src/storage/saveDb.ts) / [src/storage/persistenceCoordinator.ts](src/storage/persistenceCoordinator.ts) / [src/store/useGameStore.ts](src/store/useGameStore.ts)
- **强制不变量防线**：[src/engine/careerPaths.test.ts](src/engine/careerPaths.test.ts) / [src/engine/careerPathIntegration.test.ts](src/engine/careerPathIntegration.test.ts) / [src/engine/careerMuseum.test.ts](src/engine/careerMuseum.test.ts) / [src/storage/saveSchema.test.ts](src/storage/saveSchema.test.ts) / [src/engine/codexInvariants.test.ts](src/engine/codexInvariants.test.ts) / [src/engine/wave9c.test.ts](src/engine/wave9c.test.ts) / [src/engine/monteCarlo300.test.ts](src/engine/monteCarlo300.test.ts)
- **盲测物料**：[docs/playtest-kit.md](docs/playtest-kit.md) / [docs/playtest-midcareer-save.json](docs/playtest-midcareer-save.json) / [scripts/generate-playtest-save.ts](scripts/generate-playtest-save.ts)
