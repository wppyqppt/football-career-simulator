# 绿茵生涯（Pitchside Football Career）· 跨轮评审与验证账本（Review Ledger）

> **维护规范**：本账本是统一十维度评审评分与缺陷开关的持久化事实源。所有条目严格标注四态：`已验证` / `已确认缺陷` / `尚未验证` / `建议优化`。

---

## 一、历史评审演进总表

| 轮次 | 基线提交 | 综合评分 | 玩家视角 / 架构工程 | 验证环境 | 核心结论 |
|---|---|---:|---:|---|---|
| Round 1 | `258ce16` | 5.50 | — | Node + 代码审计 | 定位英超场次失真与跨系统因果断层 |
| Round 2 | `fec5b82` | 6.80 | 7.10 / 6.50 | Node + 单测 | 21 联赛 Circle Method 双循环与核心框架成形 |
| Round 3 | `a7b081d` | 8.20 | 8.40 / 8.00 | Node + 45 季压测 | 合同提交锁、两回合欧冠、Balanced 节奏降至 13.31/季 |
| Round 4 | `a617c29` | 8.40 | 8.30 / 8.50 | Node + 单测 | RC 收尾，锁定国家队大赛、纪律停赛、夺冠奖与存档三态缺口 |
| Round 5 | `dcde868` | 8.54 | 8.73 / 8.35 | Node + 300 局 MC | Wave 8 重磅落地，对抗复核揪出 4 项封版阻断 |
| Round 6 | `f7b535e` | 8.80 | **9.00** / 8.60 | Node + 151 单测 | 玩家视角达 9.0；规则层阻断清零，仅余跨会话退役存储层防覆写 |
| Wave 8E | `8f6a3e9` | ~9.00 | 9.00 / 8.95 | Node + 152 单测 | `#62b` 跨会话退役不可逆防线下沉至 `saveDb.ts` |
| Wave 9A | `6027240` | ~9.20 | 9.20 / 9.20 | Node 155 单测 + Playwright 15 项真实 Chromium | P0-A 多视口移动端与 7 页签摸鱼全生命周期 + P0-B 真实 IndexedDB 故障/双标签页闭环，关闭 9 项真实浏览器缺陷 |
| Wave 9C | `8a9e3af` | **9.38** *(9 项可评维度均值)* | **9.42 / 9.30** | Node 188 单测 (含 33 项 Wave 9C) + Playwright 15 项 + Codex L4 6 轮对抗审签 | Top 1 十条跨赛季因果链 + Top 3 赛场战术上下文线索/赛后复盘全量落地；0 P0 / 0 P1 正式 GO |
| Wave 9B-lite + 9D-0 | `7b70fc1` | **9.42** *(9 项可评维度均值)* | **9.44 / 9.35** | Node 264 单测 (含 76 项 `saveSchema.test.ts`) + Playwright 15 项 + Codex L4 28 轮对抗审签 | 统一持久化 Schema 抽取（`safeLookup.ts` + `saveSchema.ts`）、四层坏档矩阵、全量国际/俱乐部/日历/预算边界加固 + 9B-lite 盲测包；4 大核心引擎文件零改动；0 P0 / 0 P1 正式 GO |
| Wave 9D-1 | `19b6a37` | **9.47** *(9 项可评维度均值)* | **9.52 / 9.35** | Node 293 单测 (含 15 项 `careerMuseum.test.ts` + 29 项 `useGameStore.test.ts`) + Playwright 17 项 + Codex L4 9 轮对抗审签 | Top 4 只读退役生涯博物馆（0 新增持久化字段）与二周目挑战钩子；8 个核心引擎/存储文件零改动；全链路双端渲染与退役坏档归一化闭环；0 P0 / 0 P1 正式 GO |
| **Wave 9D-2** | *(本轮提交)* | **9.52** *(9 项可评维度均值)* | **9.57 / 9.40** | **Node 307 单测 (17 套，含 `careerPaths.test.ts` 7 项 + `careerPathIntegration.test.ts` 4 项) + Playwright 17 项 + Codex L4 2 轮对抗审签** | **Top 2 自然涌现职业人生路线（「一人一城」vs「豪门漂泊者」，0 新增持久化字段，7 个冻结核心文件零改动），谈判与更衣室真实非对称收益/代价、反转二周目钩子与 R9-P2-01 全闭环；0 P0 / 0 P1 正式 GO（突破 9.5/10 目标）** |

---

## 二、统一十维度验收状态矩阵（Wave 9D-2 Codex L4 R2 终审 GO）

| 维度 | Codex 评分 | 当前状态 | 证据来源 | 备注 |
|---|---:|---|---|---|
| 1. 赛事数学与世界拟真度 | 9.5 | `已验证` | `codexInvariants.test.ts` (#1–#3, #15–#17, #64–#66), `internationalTournament.test.ts` (50k) | 21 联赛 7,114 场有向配对 + 欧冠双赛制 + 6 项洲际/世界杯淘汰赛 |
| 2. 比赛核心循环与战术深度 | **9.6** | `已验证 (Wave 9C)` | `discipline.test.ts` (5k 配对), `codexInvariants.test.ts`, `wave9c.test.ts` (#85–#87) | 3 类关键瞬间 2–3 条定性战术线索 + 直播/快模/国家队同源 1 句复盘，零百分比泄露与零主 RNG 漂移 |
| 3. 合同、转会与经济平衡 | **9.5** | `已验证 (Wave 9D-2)` | `careerPathIntegration.test.ts` (#98), `codexInvariants.test.ts` (#7–#8, #18–#20, #27, #31, #36–#37, #56), `monteCarlo300.test.ts` | 新增「一人一城」母队续约诚意 vs「豪门漂泊者」转会/博斯曼签字费非对称博弈（单次无复利，同步清除精确耐心数字泄露），300 局 MC 全指标绿灯 |
| 4. 训练、医疗与伤病负荷 | 9.4 | `已验证` | `trainingAndMatch.test.ts`, `codexInvariants.test.ts` (#6, #54), `wave9c.test.ts` (#81), `saveSchema.test.ts` | ACWR 负荷双轨同源 + 坏档加载后 `medical` 完整 10 部位自愈与 `weekContext` 负荷防污染 |
| 5. 叙事、人脉与长期记忆 | **9.7** | `已验证 (Wave 9C+9D-2)` | `careerPaths.test.ts` (#97), `careerPathIntegration.test.ts` (#99), `wave9c.test.ts` (#75–#83) | 10 条跨赛季因果链 + 4 条自然涌现路线真实收益与更衣室首季代价，绝不在建档时选数值流派 |
| 6. 退役终局与名人堂稀缺性 | **9.7** | `已验证 (Wave 9D-1+9D-2)` | `careerMuseum.test.ts` (#93–#94, #100), `useGameStore.test.ts` (#62, #62b, #95–#96, #100), `e2e/persistence-chaos.spec.ts` | 退役生涯博物馆与《退役人物志》完整融合自然涌现路线并自动生成反转二周目挑战钩子（一人一城 ↔ 豪门漂泊者） |
| 7. 真实浏览器持久化与多标签页 | **9.6** | `已验证 (Wave 9A+9C+9D-0+9D-1)` | `saveSchema.test.ts` (76/76, #89–#92), `e2e/persistence-chaos.spec.ts` (10/10), `useGameStore.test.ts` (#69–#72, #95) | 统一 `saveSchema.ts` 21 路径契约 + 四层坏档矩阵 + 零新增持久化字段保持 100% 存档兼容 |
| 8. 移动端适配与摸鱼模式可用性 | **9.5** | `已验证 (Wave 9A+9C+9D-1+9D-2)` | `e2e/mobile-lifecycle.spec.ts` (7/7), `useGameStore.test.ts` (R9-P2-01, #100) | 双端同步呈现自然涌现路线与上下文谈判风向，零溢出、零隐藏数字泄露，关闭 R9-P2-01 摸鱼历史页直测 |
| 9. 真人盲测体感与节奏反馈 | **N/A** | `9B 物料就绪，待真人盲测` | [docs/playtest-kit.md](./playtest-kit.md), [docs/playtest-midcareer-save.json](./playtest-midcareer-save.json), `saveSchema.test.ts` (#92) | 已交付可复现盲测主持包与真实引擎中后期展示档（2029 W6 皇马 vs 巴萨），待真实玩家盲测后评分 |
| 10. 代码可维护性与核心解耦 | **9.2** | `已验证 (Wave 9D-0+9D-1+9D-2)` | `src/engine/careerPaths.ts`, `src/engine/careerMuseum.ts`, `src/engine/safeLookup.ts`, `src/storage/saveSchema.ts` | 零循环依赖纯派生叶模块 `careerPaths.ts` 与公开报告/内部配置严格隔离；7 个核心冻结文件零改动 |

---

## 三、Wave 9A 缺陷发现与关闭账本

| ID | 严重级别 | 发现阶段 | 问题描述 | 状态 | 对应不变量 / 回归用例 |
|---|---|---|---|---|---|
| `W9A-01` | **P0 阻断** | Wave 9A 审计 | `hydrateStorage()` 未捕获 IndexedDB 打开/读取异常，且 `isIndexedDbAvailable()` 对 `window.indexedDB === null` 误判为 `true`，导致无痕/禁用存储浏览器永久卡死在启动屏 | `已验证关闭` | `#69` (`useGameStore.test.ts` + `persistence-chaos.spec.ts` 1a/1b) |
| `W9A-02` | **P0 高危** | Wave 9A 审计 | 双标签页同时打开同一未退役存档时，旧标签页写入会静默覆盖新标签页推进的进度（仅退役档有 `#62b` 保护） | `已验证关闭` | `#71` (`useGameStore.test.ts` + `persistence-chaos.spec.ts` 4a/4b) |
| `W9A-03` | **P1 中高** | Wave 9A 审计 | `importSaveFromJson` 对 `schemaVersion: 1` 旧档未补齐 Wave 8 新增字段（`discipline`、`careerMemories`、`paidTrophyBonusIds` 等），且对自由身空 `clubId` 过于严格 | `已验证关闭` | `#72` (`useGameStore.test.ts` + `persistence-chaos.spec.ts` 6) |
| `W9A-04` | **P1 中高** | Wave 9A 审计 | `AppShell` 全局键盘监听在事件尾声等弹窗打开时仍可能穿透触发后台推进/切页；事件与季末弹窗缺少焦点恢复 | `已验证关闭` | `#73` (`mobile-lifecycle.spec.ts` Test 7) |
| `W9A-05` | **P1 中高** | Wave 9A 审计 | `index.html` 缺少 `viewport-fit=cover`，移动端固定底栏缺少 `env(safe-area-inset-bottom)` 留白与 `100dvh` 适配 | `已验证关闭` | `#74` (`mobile-lifecycle.spec.ts` Tests 1–6) |
| `W9A-06` | **P2 体验** | Wave 9A 审计 | 标题页导入弹窗缺少「作为新存档副本导入」选项、`Escape` 关闭、焦点恢复以及非持久化存储提示横幅 | `已验证关闭` | `#69`, `#73` (`persistence-chaos.spec.ts` 1a/5) |
| `W9A-07` | **P0 遮挡** | Playwright 实测 | 顶部 Toast 永不自动消失且固定在 `top-16`，在 360/390/430px 移动端与摸鱼模式下直接覆盖球员档案栏与 7 页签导航导致触摸失效；桌面端亦轻压右上角页签 | `已验证关闭` | `#74` (Toast 改移底部安全区之上 / 桌面右下角 + 非危险通知自动淡出 + z-index 分层) |
| `W9A-08` | **P1 性能与滚动** | Playwright 实测 | ① 导出存档 2 空格缩进超 700 KB，粘贴/上传到 `<textarea>` 阻塞主线程排版（改紧凑 JSON 缩减 ~70% 且文件上传直通解析）；② 切页/导入/进入关键战/建档切步未自动归顶，首屏停在页面中部 | `已验证关闭` | `#74` (`saveDb.ts`, `StartScreen.tsx`, `AppShell.tsx`, `CreationWizard.tsx`) |
| `W9A-09` | **P1 防误触** | 截图目视复核 | `SeasonSummaryModal` 打开时自动聚焦底部「迈入新赛季」按钮导致手机端跳过顶部年终特刊标题直接滚到底部，且存在误触不可逆新赛季结算风险 | `已验证关闭` | `#73`, `#74` (`SeasonSummaryModal.tsx` 聚焦容器 `preventScroll: true` + `scrollTop = 0`) |

---

## 四、Wave 9C 缺陷发现与关闭账本（Codex L4 六轮对抗审签全闭环）

| ID | 严重级别 | 发现轮次 | 问题描述 | 状态 | 对应不变量 / 回归用例 |
|---|---|---|---|---|---|
| `W9C-01` | **P0 退役破界** | Codex R1 | `resolveStoryEventChoice` 与 `autoResolveEventByPersonality` 缺少顶层 `state.player.retired` 拦截，退役后直接调用仍可修改状态与 RNG | `已验证关闭` | `#83` (`wave9c.test.ts` `W9C-01`) |
| `W9C-02` | **P0 幂等与上限** | Codex R1 | 因果模板 `resolve()` 未绑定冻结身份，重复自动结算同一事件可落入其它客场赛程并突破单季 2 次上限 | `已验证关闭` | `#75`, `#76` (`causalMeta` 冻结 + `getCausalResolveGuard`, `wave9c.test.ts` `W9C-02 & W9C-14`) |
| `W9C-03` | **P1 单向互斥** | Codex R1 | 重返旧主互斥仅新阻旧、未旧阻新，结算旧事件后 `causal_former_club_reception` 仍可在同场触发 | `已验证关闭` | `#80` (`markFormerClubFixtureConsumed` 双向互斥, `wave9c.test.ts` `W9C-03`) |
| `W9C-04` / `W9C-05` | **P1 窗口与冷静期** | Codex R1 | 恩师召唤在转会窗尾周（W9/W30）触发后推周落出窗外导致静默失败，且未校验 `negotiationCooldowns` | `已验证关闭` | `#77` (`wave9c.test.ts` `W9C-04 & W9C-05`) |
| `W9C-06` | **P1 身份残留** | Codex R1 | `storyEvents.ts` 的 `getMentorNpc` 未过滤 `retiredToManagerId`，已转型主帅导师仍会触发旧球员导师剧情线 | `已验证关闭` | `#78` (`wave9c.test.ts` `W9C-06`) |
| `W9C-07` / `W9C-09` | **P1 迁移与坏档** | Codex R1 | 旧档 `rival_league` 缺 `firstMetSeason` 永不跨年；损坏 `causalEchoes: [null]` 可绕过导入并崩坏计数 | `已验证关闭` | `#79`, `#84`, `#72` (`saveDb.ts`, `wave9c.test.ts` `W9C-07 & W9C-09`) |
| `W9C-08` | **P1 伤病错配** | Codex R1 | `resolveRealInjuredBodyPart` 回退读取全局 `bodyPartHistory` 会将无关后发 ACL 伤病错归于早年带伤夺冠夜 | `已验证关闭` | `#81` (严格仅认比赛级 `memory.bodyPart` 并同步国家队记录, `wave9c.test.ts` `W9C-08`) |
| `W9C-10` | **P1 停赛复盘** | Codex R1 | 俱乐部停赛/伤缺先扣减停赛场次再调用快模，导致 `tacticalDebrief` 误报「全场待命」而非「停赛/伤缺」 | `已验证关闭` | `#86` (`forcedSelectionStatus`, `wave9c.test.ts` `W9C-10`) |
| `W9C-11`–`W9C-14` | **P2 细节与测试** | Codex R1 | 90 分钟常规赛误标加时、E2E 复盘断言带条件跳过、手写 mock 缺真实主帅实体、单季 3 候选上限测试不全 | `已验证关闭` | `#85`, `#88` (`tacticalClues.ts`, `stateFixtures.ts`, `mobile-lifecycle.spec.ts`, `wave9c.test.ts`) |
| `R2-01` / `R2-02` | **P1 缺席路径遗漏** | Codex R2 | 国家队停赛快模与关键战未入选大名单回退快模漏传 `forcedSelectionStatus` | `已验证关闭` | `#86`, `#87` (`gameController.ts`, `wave9c.test.ts` `R2-01` / `R2-02`) |
| `R2-03` | **P1 可选字段崩 UI** | Codex R2 | `causalEchoes` 可选字段（如 `choiceLabel: { bad: true }`）绕过导入校验导致 React 渲染抛出异常 | `已验证关闭` | `#72`, `#84` (`isValidCausalEchoRecord` 全可选字段校验, `wave9c.test.ts` `R2-03`) |
| `R2-04` | **P1 主 RNG 污染** | Codex R2 | 手动结算因果事件生成新闻 ID 消耗主生涯 RNG 流，导致呈现层新闻影响后续比赛随机序列 | `已验证关闭` | `#85` (`rng.fork` 完全隔离手动/自动因果结算与新闻 ID, `wave9c.test.ts` `R2-04`) |
| `R2-05` / `R2-06` | **P2 重放与空元数据** | Codex R2 | 直接重放已结算 `dyn_ps_return_former_club` 或剥离 `causalMeta` 的过期因果事件仍发放奖励 | `已验证关闭` | `#75`, `#80` (`wave9c.test.ts` `R2-05 & R2-06`) |
| `R3-01` | **P1 复盘/线索崩 UI** | Codex R3 | 损坏 `fixtures[].result.tacticalDebrief` 或 `contextClues` 对象绕过导入并在 `ScheduleMatchTab` 触发 React 崩溃 | `已验证关闭` | `#72`, `#84`, `#86` (`saveDb.ts` 导入拒错+加载清洗 + 真实 React SSR 单测 `R3-01`) |
| `R3-02` / `R3-03` | **P2 誓言回退与元数据** | Codex R3 | `arc_ot_3_return_boos` 在赛程已踢后重放误落入忠诚分支；`causalMeta` 可选字段（如 `builtWeek` 对象）未校验 | `已验证关闭` | `#75`, `#80` (`isValidCausalMeta` 共享校验器 + `arc_ot_3_return_boos` fail-closed, `R3-02`/`R3-03`) |
| `R4-01` | **P1 人脉坏值阻推周** | Codex R4 | 损坏 `retiredToManagerId` / `formerClubId`（如 `{ toString: "bad" }`）在周度推进字典查表抛出 `TypeError` 阻断推进 | `已验证关闭` | `#72`, `#79`, `#84` (补齐全部 10 类 Wave 9C 持久化字段校验与清洗, `wave9c.test.ts` `R4-01`) |
| `R5-01` / `R5-02` | **P1 战术指令查表 / P2 Hook 顺序** | Codex R5 | 存量 `activeLiveMatch.activeInstruction` 损坏值在新 `tacticalClues.ts` 查表抛 `TypeError`；`LockerRoomTab` 新 `useMemo` 位于早期返回后 | `已验证关闭` | `#72`, `#84`, `#85`, `#86` (`hasOwnProperty` 安全查表 + `saveDb.ts` 指令/画像校验 + Hook 前移, `wave9c.test.ts` `R5-01`) |

---

## 五、Wave 9B-lite + Wave 9D-0 缺陷发现与关闭账本（Codex L4 28 轮对抗审签全闭环）

| 批次 | 严重级别 | 收口问题域 | 状态 | 对应不变量 / 回归用例 |
|---|---|---|---|---|
| `R1–R3` (`P1-01..05`, `R2-P1-01..04`, `R3-P1-01..02`) | **P1 持久化地基** | `seasonHistory`/`fixtures`/`medical` 10 部位自愈、自由身对象 `clubId`、世界实体字典自有 `__proto__` 剥离、直播断点全量结构校验与统一 `loadGameSlot` 修复 | `已验证关闭` | `#89`, `#90`, `#91` (`saveSchema.test.ts`) |
| `R4–R7` (`R4..R7-P1`) | **P1 直播断点与赛果** | 直播 `events[]`/`pendingMoment`/`pendingPreMatchDilemma`/`oddsLabel`/`memoryTagsTriggered`/`finalResult` 全量校验；AI 对战劫持玩家国家队断点与损坏国家代码拦截 | `已验证关闭` | `#89`, `#90` (`saveSchema.test.ts`) |
| `R8–R18` (`R8..R18-P1`) | **P1 六大国际淘汰赛拓扑** | 6 大洲际/世界杯赛制严格按 `type` 推导 `8/4/2` 签表、43 国与足联资格校验、确定性规范 ID `${tid}_${stage}_${i}`、连续轮次与晋级配对守恒、权威比分/点球胜者推导、未赛清空 `extraTime`、`world` 与 `pending` 独立快照零交叉污染 | `已验证关闭` | `#90` (`saveSchema.test.ts` `R8–R18`) |
| `R19–R22` (`R19..R22-P1`) | **P1 命名空间与对阵身份隔离** | 俱乐部 `fixtures[]` 与国际大赛已生成/预留轮次（`qf/sf/final` 与 `intl_`）严格隔离、强制俱乐部赛事分类 (`CLUB_COMPETITION_TYPE_SET`)、过滤前重复 ID 歧义检测、俱乐部直播断点全字段身份对账 (`matchesClubFixtureIdentity`)、权威 `pending` 优先的 `weekContext.completedFixtureIds` 过期锁清理 | `已验证关闭` | `#89`, `#90` (`saveSchema.test.ts` `R19–R22`) |
| `R23–R28` (`R23..R28-P1`, `R28-P2-01`) | **P1 日历与调度预算完整性** | 根部整数日历权威修复（`Math.floor` 优先于冲突嵌套 `weekContext` 防跳赛）、跨季 `2200→2201` 无悬崖往返、非权威嵌套 `weekContext` 清零防 ACWR/训练污染、`schedulerBudget` 跨季完整重置与同季未来周次冷却标记拦截 | `已验证关闭` | `#90` (`saveSchema.test.ts` `R23–R28`，含 R28-P2-01 精确断言加固) |

---

## 六、Wave 9D-1 缺陷发现与关闭账本（Codex L4 九轮对抗审签全闭环）

| 批次 | 严重级别 | 收口问题域 | 状态 | 对应不变量 / 回归用例 |
|---|---|---|---|---|
| `R1` (`P1-01..04`, `P2-01..03`) | **P1 原子锁与双端容错** | 同 ID 伪造二周目钩子与异步 `await` 篡改（9 字段 `matchesRun2ChallengeHook` + 冻结）、跨入口并发互斥（`Run-2 × returnToTitle × loadSave × importSaveJson`）、摸鱼荣誉页/档案室坏档容错、无周次事件禁止伪造未来 `W50`、0 出场归档季拒绝打印 `6.60`/`0.00`、4 条失点乱序时序配对 | `已验证关闭` | `#94`, `#95`, `#96` (`careerMuseum.test.ts`, `useGameStore.test.ts` `Round2`) |
| `R2–R4` (`R2..R4-P1`, `R2-P2-01/02`) | **P1 全界面显示清洗** | 单字段对象污染（`age`/`nationality`/`nationalTeamCaps`/`nationalTeamAssists`）贯通 `AppShell`/`LeftDossier`/`PlayerCard`/`CareerArchiveTab`/`StealthTableView`/`StartScreen` 全改用 `safeGet` + `sanitizeDisplayInt` + `sanitizeOptionalDisplayText`；缺失赛季禁止 `hasExactWeek: true`；同周多分钟失点按 `minute` 排序 | `已验证关闭` | `#94`, `#96` (`careerMuseum.test.ts`, `useGameStore.test.ts` `Round3`–`Round4`) |
| `R5–R7` (`R5..R7-P1`, `R6-P2-01`) | **P1 退役管道全量归一化** | 活跃坏档执行真实 `retireCareer()` / `composeRetirementBiography()` / `buildHallOfFameEntry()` 前在 Store 入口全量归一化 `age`/`nationality`/`imprints`/`currentSeasonStats`/`competitionStats`/`seasonHistory`/`trophies`/`relationships`/`medical`/`finance`；`StartScreen` 暴露 `initialDrawerTab` 支持名人堂抽屉直测 | `已验证关闭` | `#96` (`useGameStore.test.ts` `Round5`–`Round7`) |
| `R8` (`R8-P1-01`) | **P1 赛季统计行逐字段构造** | `CareerArchiveTab` 与 `StealthTableView` 消除 `SeasonStats` 原始对象透传，逐字段归一化 `age`/`leagueName`/`clubName`/`trophies` 等全部展示列 | `已验证关闭` | `#96` (`useGameStore.test.ts` `Round8`) |
| `R9` (`R9-P2-01`) | **P2 回归加固** | `useGameStore.test.ts` 显式传入污染历史行并直测 `StealthTableView(activeTab="history")`（已于 Wave 9D-2 关闭） | `已验证关闭 (Wave 9D-2)` | `useGameStore.test.ts` `Round9 R9-P2-01` |

---

## 七、Wave 9D-2 缺陷发现与关闭账本（Codex L4 两轮对抗审签全闭环）

| 批次 | 严重级别 | 收口问题域 | 状态 | 对应不变量 / 回归用例 |
|---|---|---|---|---|
| `R1` (`P1-01`) | **P1 季末去重偏移** | `finalizeSeasonAndAdvance` 先归档本季再调 `getSeasonsAtCurrentClub` 导致新队首季被算作 2 季、掩盖 `elite_nomad` 首季 `-3` 代价；新增 `getDistinctSeasonsAtCurrentClub` 独立去重并在保留原更衣室基础公式下传入路径配置 | `已验证关闭` | `#99` (`careerPathIntegration.test.ts` `Codex R1 P1-01`) |
| `R1` (`P2-01`) | **P2 重复历史行** | `careerPaths.ts` 增加 `seenExactHistoryRows` 精确去重，避免完全重复的历史行虚增出场跨越档位门槛 | `已验证关闭` | `#97` (`careerPaths.test.ts` `Codex R1 P2-01`) |
| `R1` (`P2-02`) | **P2 租借买断零出场** | `careerPaths.ts` 增加 `hasPermanentMoveAway`，永久非租借注册变更至新队（含 `loan_buyout` 零出场阶段）立即取消 `one_club_icon` | `已验证关闭` | `#97` (`careerPathIntegration.test.ts` `Codex R1 P2-02`) |
| `R1` (`P2-03`) | **P2 自由身提示冲突** | 修正文案为「在约博斯曼预签」，新增上下文感知 `getCareerPathNegotiationHint` 使自由身/租借谈判隐藏非生效横幅 | `已验证关闭` | `#98`, `#100` (`careerPaths.test.ts` `Codex R1 P2-03`, `ContractTransferTab.tsx`) |
| `R2` (`R2-P2-01..03`) | **P2 非阻断边缘项** | ① 同季离队后回归原俱乐部未归档前计数偏移；② 跨年断档（如缺 2028 年历史）下连续效力判定；③ 向不存在俱乐部 ID `'missing'` 查询谈判提示时未校验俱乐部实体存在 | `建议优化 (非阻断)` | 纳入后续边缘硬化清单 |
