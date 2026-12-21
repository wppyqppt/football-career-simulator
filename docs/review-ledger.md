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
| **Wave 9A** | *(本轮待提交)* | **~9.20** | **9.20 / 9.20** | **Node 155 单测 + Playwright 15 项真实 Chromium** | **P0-A 多视口移动端与 7 页签摸鱼全生命周期 + P0-B 真实 IndexedDB 故障/双标签页闭环，捕获并关闭 9 项真实浏览器缺陷** |

---

## 二、统一十维度验收状态矩阵（Wave 9A 实时追踪）

| 维度 | 当前状态 | 证据来源 | 备注 |
|---|---|---|---|
| 1. 赛事数学与世界拟真度 | `已验证` | `codexInvariants.test.ts` (#1–#3, #15–#17, #64–#66), `internationalTournament.test.ts` (50k) | 21 联赛 7,114 场有向配对 + 欧冠双赛制 + 8 队国家队淘汰赛 |
| 2. 比赛核心循环与战术深度 | `已验证` | `discipline.test.ts` (5k 配对), `codexInvariants.test.ts` (#4–#6, #54, #63, #67) | 直播/快模双轨一致；Wave 9C 将做战术上下文线索与复盘 |
| 3. 合同、转会与经济平衡 | `已验证` | `codexInvariants.test.ts` (#7–#8, #18–#20, #27, #31, #36–#37, #56), `monteCarlo300.test.ts` | 博斯曼全路径排他锁 + 自由身零残余 + 300 局 6 人格校准 |
| 4. 训练、医疗与伤病负荷 | `已验证` | `trainingAndMatch.test.ts`, `codexInvariants.test.ts` (#6, #54) | ACWR 负荷双轨同源 + 10,000 次打封闭风险校准 |
| 5. 叙事、人脉与长期记忆 | `已验证` | `narrativeEngine.test.ts`, `codexInvariants.test.ts` (#10–#11, #14, #23–#24) | 已有 `careerMemories`；Wave 9C 将重点升级跨赛季因果链 |
| 6. 退役终局与名人堂稀缺性 | `已验证` | `codexInvariants.test.ts` (#12, #22, #58), `useGameStore.test.ts` (#62, #62b) | 退役不可逆已下沉至存储层；Wave 9D 扩展生涯博物馆 |
| 7. 真实浏览器持久化与多标签页 | `已验证 (Wave 9A)` | `e2e/persistence-chaos.spec.ts` (8/8), `useGameStore.test.ts` (#69–#72) | 实测 IndexedDB 禁用/抛错、`QuotaExceededError`、写入中刷新、双标签页退役与进度防回退、v1 迁移 |
| 8. 移动端适配与摸鱼模式可用性 | `已验证 (Wave 9A)` | `e2e/mobile-lifecycle.spec.ts` (7/7) + 真实截图目视复核 | 覆盖 360/390/430/1366 视口、安全区、7 页签摸鱼、真实 DOM 快捷键/焦点与 Toast/滚顶修复 |
| 9. 真人盲测体感与节奏反馈 | `尚未验证 (Wave 9B)` | 待 6–10 名真人 30–45 分钟无指导盲测 | 计划在 Wave 9A 封版部署后开展 |
| 10. 代码可维护性与核心解耦 | `建议优化 (Wave 9C+)` | 三巨头合计 ~11,900 行（`gameController.ts`/`matchEngine.ts`/`worldSim.ts`） | 遵循单写入负责人 + 一次抽离一个职责的渐进拆分策略 |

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
