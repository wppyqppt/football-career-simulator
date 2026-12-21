# 绿茵生涯（Pitchside Football Career）· 架构红线与跨系统不变量注册表

> **维护规范**：本文件是仓库内持久化不变量事实源（Wave 9A 起正式维护）。任何新机制或修复在开工前与验收时均须核对此表；回归防线只增不减，严禁删除、跳过或无依据放宽以下条目。

---

## 一、五大架构红线（严禁破坏）

1. **纯球员第一视角 & 信息迷雾红线**：禁止操控全队买卖/布阵/财政；UI 与分享报告严禁泄露 `hidden.pa`、`tierErrorOffset`、`injuryProneness`、`internalSuccessProb`、`standingScore` 与精确谈判耐心值。
2. **退役绝对不可逆 & 三态诚实持久化红线**：退役 0ms 同步锁定；`saveDb.ts` 存储层硬拒绝未退役旧快照覆盖已退役 `saveId`（仅允许 `asCopy: true`）；`SaveReceipt` 严格区分 `persistent / memory / failed`，内存降级或写盘失败绝不推进 `persistedSaveRevision`。
3. **比赛唯一权威结算 & 双轨一致红线**：所有比赛按 `fixtureId` 经 `settleFixture` 幂等结算一次；直播与快模共享同一套选人、停赛、战术克制与周度 ACWR 口径；国家队与俱乐部统计/奖金/承诺/纪律严格隔离；欧冠首回合永不加时，次回合仅总比分平局才加时/点球，仅真单场决赛触发决赛点球与冠军记忆；直播时间轴严格单调非递减。
4. **合同、注册与荣誉权威归属红线**：博斯曼预签生效前全路径排他锁（含 `changeClubRegistration`），仅可经 `activatePreSignedContract` 按原锁定条款激活；自由身统一以 `getRegisteredClubId(player)` 判定；奖杯与合同夺冠奖金经 `getTrophyEligibility` / `grantPlayerTrophyOnce` / `settleTrophyBonusOnce` 幂等归属。
5. **回归防线只增不减红线**：`#1–#104` 所有单测、蒙特卡洛统计校准与 Playwright 真实浏览器验收均须持续保持绿灯。

---

## 二、核心不变量索引（`#1–#74`）

### A. 赛事赛程与洲际/国家队规则
| 编号 | 名称 | 核心约束 | 权威实现入口 | 测试防线 |
|---|---|---|---|---|
| `#1` | 21 联赛双循环完整性 | 全世界 21 联赛严格执行 `2*(N-1)` 轮且净胜球守恒 `GF === GA` | `src/engine/worldSim.ts` | `codexInvariants.test.ts` #1 |
| `#2` | 国内杯赛淘汰一致性 | 淘汰后不再生成后续杯赛对阵，夺冠正确授予奖杯 | `src/engine/worldSim.ts` | `codexInvariants.test.ts` #2 |
| `#3` | 欧冠赛制跨时代演进 | 2023 及以前 32 队 8 组双循环，2024/25 起 36 队 8 轮瑞士制且同步写入玩家战绩 | `src/engine/worldSim.ts` | `codexInvariants.test.ts` #3 |
| `#15` | 有向主客场精确配对 | 21 联赛精确产出 `N*(N-1)` 场唯一有向主客场对阵（总计 7,114 场） | `src/engine/worldSim.ts` | `codexInvariants.test.ts` #15 |
| `#16` | 欧冠附加赛至决赛全链路 | 两回合淘汰赛（含逆转与点球）完整贯通至决赛 | `src/engine/worldSim.ts`, `matchEngine.ts` | `codexInvariants.test.ts` #16 |
| `#17` | 自由身世界独立运转 | 自由球员全年跳过报价不阻断 21 联赛、杯赛与欧冠推进 | `src/engine/gameController.ts`, `worldSim.ts` | `codexInvariants.test.ts` #17 |
| `#41` | 国家队直播隔离 | 国家队进球/助攻/红牌/加时/点球绝不污染俱乐部积分、承诺、奖金或俱乐部纪律桶 | `src/engine/internationalTournament.ts`, `gameController.ts` | `codexInvariants.test.ts` #41 |
| `#42` | 国家队参赛资格与上场校验 | 未征召、伤停或国家队停赛球员绝不产生虚假国家队出场/事件 | `src/engine/internationalTournament.ts` | `codexInvariants.test.ts` #42 |
| `#45` | 国家队存档断点确定性 | 国家队淘汰赛中途 JSON 存读往返产生 100% 一致比分、胜者与冠军 | `src/engine/internationalTournament.ts`, `saveDb.ts` | `codexInvariants.test.ts` #45 |
| `#46` | 国家队跨季边界原子性 | 国家队大赛完成前不出 `pendingSeasonSummary`，年薪/年龄/合同只翻年一次 | `src/engine/gameController.ts` | `codexInvariants.test.ts` #46 |
| `#47` | 自由身国家队与跨季伤情 | 自由球员可正常征战国家队且不伪造俱乐部统计，国家队伤病延续到下季 | `src/engine/gameController.ts`, `internationalTournament.ts` | `codexInvariants.test.ts` #47 |
| `#63` | 国家队停赛双轨严格消费 | 快模与直播关闭路径均严格扣除国家队停赛（0 出场/0 进球/0 提升） | `src/engine/discipline.ts`, `gameController.ts` | `codexInvariants.test.ts` #63 |
| `#64` | 真单场决赛判定 | 世界杯 QF/SF 绝不触发 88 分钟决赛点球与夺冠记忆 | `src/engine/matchEngine.ts`, `careerMemories.ts` | `codexInvariants.test.ts` #64 |
| `#65` | 欧冠首回合零加时 | 10,000 次欧冠 QF 首回合快模产出 0 加时、0 点球 | `src/engine/matchEngine.ts` | `codexInvariants.test.ts` #65 |
| `#66` | 欧冠次回合仅总比分平局加时 | 两回合淘汰赛仅总比分打平时才触发加时与点球 | `src/engine/matchEngine.ts`, `worldSim.ts` | `codexInvariants.test.ts` #66 |

### B. 比赛引擎、体能负荷、医疗与纪律
| 编号 | 名称 | 核心约束 | 权威实现入口 | 测试防线 |
|---|---|---|---|---|
| `#4` | 直播中 JSON 往返幂等 | 直播中保存读取保留 `fixtureId` 且永不重复结算 | `src/engine/gameController.ts`, `saveDb.ts` | `codexInvariants.test.ts` #4 |
| `#5` | 上场时间与关键瞬间边界 | 替补登场前无关键瞬间；未入选/未登场严格 0 分钟 0 负荷 | `src/engine/matchEngine.ts` | `codexInvariants.test.ts` #5 |
| `#6` | 周度负荷双轨一致 | 直播与快模使用同一套 `weekContext.matchLoad` 公式 | `src/engine/trainingAndMedical.ts`, `gameController.ts` | `codexInvariants.test.ts` #6 |
| `#54` | 赛前医疗风险单调校准 | 10,000 次试验验证 `rest === 0%` 且 `bench < inject` 显著成立 | `src/engine/trainingAndMedical.ts`, `matchEngine.ts` | `codexInvariants.test.ts` #54 |
| `#67` | 直播时间轴单调与 Space 保护 | 所有直播事件分钟非递减；`Space` 跳过长按重复与交互控件焦点 | `src/engine/matchEngine.ts`, `AppShell.tsx` | `codexInvariants.test.ts` #67, `e2e/mobile-lifecycle.spec.ts` |

### C. 合同、转会、租借、博斯曼与自由身
| 编号 | 名称 | 核心约束 | 权威实现入口 | 测试防线 |
|---|---|---|---|---|
| `#7` | 租借全生命周期与买断 | 纯租借冻结并还原母队合同自然年限，买断协议正常切换注册 | `src/engine/contractAndTransfer.ts`, `gameController.ts` | `codexInvariants.test.ts` #7 |
| `#8` | 博斯曼预签唯一性与防重复 | 最多 1 份 `preSignedContract`，二次博斯曼拒绝，签字费只发一次 | `src/engine/contractAndTransfer.ts` | `codexInvariants.test.ts` #8 |
| `#18` | 博斯曼阻断全路径注册变更 | 预签存在时阻断解约金/转会/租借/续约/买断 | `src/engine/contractAndTransfer.ts`, `gameController.ts` | `codexInvariants.test.ts` #18 |
| `#19` | 过期谈判不可提交 | 关窗或过期谈判无法提交成交 | `src/engine/contractAndTransfer.ts` | `codexInvariants.test.ts` #19 |
| `#20` | 拒绝报价同步清空谈判 | `rejectOffer` 清空对应活跃谈判，拒绝解约金强挖给予忠诚反馈 | `src/engine/gameController.ts` | `codexInvariants.test.ts` #20 |
| `#27` | 底层注册入口博斯曼硬锁 | 直接调用 `changeClubRegistration` 同样拒绝非法转会/租借/买断/伪造博斯曼 | `src/engine/gameController.ts` | `codexInvariants.test.ts` #27 |
| `#31` | 自由身清空历史合同福利 | 进入自由身清零旧合同条款福利 | `src/engine/contractAndTransfer.ts` | `codexInvariants.test.ts` #31 |
| `#36` | 博斯曼激活防伪造 | 拒绝提前激活、篡改条款、非法目标俱乐部并强制仅激活一次 | `src/engine/contractAndTransfer.ts`, `gameController.ts` | `codexInvariants.test.ts` #36 |
| `#37` | 自由身无旧肖像权与税率残余 | 不同历史 `imageRightsPercent`/`taxRate` 在自由身产生一致商业周收入 | `src/engine/contractAndTransfer.ts` | `codexInvariants.test.ts` #37 |

### D. 荣誉、奖金、叙事、人脉、节奏与名人堂
| 编号 | 名称 | 核心约束 | 权威实现入口 | 测试防线 |
|---|---|---|---|---|
| `#9` | 联赛冠军奖牌出场门槛 | 杯赛/欧冠出场不可充抵联赛奖牌门槛；冬窗离队旧主联赛出场有效 | `src/engine/gameController.ts` | `codexInvariants.test.ts` #9 |
| `#10` | 主帅实体与任期隔离 | 自动生成主帅 ID 不覆盖历史主帅，任期先递增再参与换帅轮转 | `src/engine/worldSim.ts` | `codexInvariants.test.ts` #10 |
| `#11` | 叛徒嘘声前置条件 | 未真实转会离队绝不触发重返旧主嘘声 | `src/engine/narrativeEngine.ts` | `codexInvariants.test.ts` #11 |
| `#13` | 调度器一致性与无 PA 重随 | 节奏预设保持事件确定性；切位置/角色不重随 PA；快速三选一确定性 | `src/engine/scoutAndCreation.ts`, `gameController.ts` | `codexInvariants.test.ts` #13 |
| `#14` | 特性注册表零孤儿 ID | 导师/事件/比赛引擎无孤儿特性 ID；2/3 阶段解锁招牌专属决策 | `src/data/rolesAndTraits.ts`, `matchEngine.ts` | `codexInvariants.test.ts` #14 |
| `#21` | 0 分钟杯赛决赛无个人奖杯 | 欧冠决赛未登场不发即时或季末个人奖杯 | `src/engine/gameController.ts` | `codexInvariants.test.ts` #21 |
| `#23` | 导师必须属于当前俱乐部 | 导师请教仅限当前俱乐部导师，严格 3 周冷却与定向特性经验 | `src/engine/relationshipsAndLockerRoom.ts` | `codexInvariants.test.ts` #23 |
| `#24` | 重返旧主事件须真实客场对阵 | `arc_ot_3_return_boos` 与 `dyn_ps_return_former_club` 仅在存在真实旧主客场赛程时触发 | `src/engine/narrativeEngine.ts` | `codexInvariants.test.ts` #24 |
| `#26` | Balanced 节奏与世界杯多样性 | 3 种子 × 15 季平均停顿 ≤ 14 次/季；非前 9 强国具备合理夺冠分布 | `src/engine/gameController.ts`, `internationalTournament.ts` | `codexInvariants.test.ts` #26, `internationalTournament.test.ts` |
| `#28` | 即时决赛夺冠三处一致 | 即时夺冠奖杯在 `trophies`、`summary.trophiesWon` 与 `seasonHistory` 均唯一一致 | `src/engine/gameController.ts` | `codexInvariants.test.ts` #28 |
| `#38` | 跨转会奖杯归属准确 | 冬窗离队旧主夺冠 + 即时决赛夺冠 + 立即退役均保持准确俱乐部归属 | `src/engine/gameController.ts` | `codexInvariants.test.ts` #38 |
| `#56` | 合同夺冠奖金唯一发放 | 俱乐部夺冠奖金跨即时/季末/读档仅发一次，冬窗离队与国家队夺冠发 0 | `src/engine/gameController.ts` | `codexInvariants.test.ts` #56 |
| `#58` | 名人堂传奇梯度稀缺平衡 | 单季替补欧冠不进高阶殿堂，持续核心巨星达到顶级殿堂 | `src/engine/gameController.ts` | `codexInvariants.test.ts` #58, `monteCarlo300.test.ts` |

### E. 退役不可逆、三态持久化与真实浏览器防线
| 编号 | 名称 | 核心约束 | 权威实现入口 | 测试防线 |
|---|---|---|---|---|
| `#12` | 退役后高层命令全拒绝 | 所有推进/训练/合同/转会/冬窗请求在退役后完全不可变 | `src/engine/gameController.ts` | `codexInvariants.test.ts` #12 |
| `#22` | 退役后底层内核零变更 | `settleFixture`、`changeClubRegistration`、`completeWeek` 退役后 100% no-op | `src/engine/gameController.ts` | `codexInvariants.test.ts` #22 |
| `#25` | 写盘失败绝不误报成功 | DB 写入异常展示危险提示且可恢复；分享报告默认剥离种子 | `src/store/useGameStore.ts`, `saveDb.ts` | `useGameStore.test.ts` #25 |
| `#29` | 非持久化环境诚实降级 | 缺少 IndexedDB 时不推进 `persistedSaveRevision`、不弹绿色保存成功提示 | `src/storage/persistenceCoordinator.ts`, `useGameStore.ts` | `useGameStore.test.ts` #29, `persistenceCoordinator.test.ts` |
| `#30` | 退出前写盘失败保留现场 | `returnToTitle` 遇存盘失败保留当前可导出游戏状态并告警 | `src/store/useGameStore.ts` | `useGameStore.test.ts` #30 |
| `#62` | 退役 0ms 同步锁防分叉 | 异步退役落盘期间并发 `advanceWeek` 绝不产生周次/存档/名人堂分叉 | `src/store/useGameStore.ts`, `persistenceCoordinator.ts` | `useGameStore.test.ts` #62 |
| `#62b` | 跨会话退役存储层硬防线 | 刷新/协调器重置后同 `saveId` 未退役快照在 `saveDb` 存储层被硬拒绝，`asCopy: true` 允许 | `src/storage/saveDb.ts` | `useGameStore.test.ts` #62b, `e2e/persistence-chaos.spec.ts` |
| `#68` | 异步读档/导入防并发覆写 | `loadSave` / `importSaveJson` 期间检测到并发修改取消状态替换 | `src/store/useGameStore.ts` | `useGameStore.test.ts` #68 |
| `#69` | **(Wave 9A)** IndexedDB 禁用/抛错启动容错 | `window.indexedDB` 为 `null` 或打开抛 `SecurityError` 时绝不卡死启动屏，诚实降级为内存暂存模式并支持 JSON 导出 | `src/storage/saveDb.ts`, `useGameStore.ts` | `useGameStore.test.ts` #69, `e2e/persistence-chaos.spec.ts` |
| `#70` | **(Wave 9A)** 真实浏览器配额耗尽保护 | `QuotaExceededError` 返回 `failed` 回执，不破坏 IndexedDB 中最后一次有效存档，展示告警并可导出 JSON | `src/storage/saveDb.ts`, `SaveLoadModal.tsx` | `e2e/persistence-chaos.spec.ts` |
| `#71` | **(Wave 9A)** 双标签页并发进度与退役防覆写 | 双标签页同开一档时，新标签页推进或退役后，旧标签页的过期写入被乐观版本锁 + `BroadcastChannel` 拦截，既不复活已退役档也不回退普通进度 | `src/storage/saveDb.ts`, `useGameStore.ts` | `useGameStore.test.ts` #71, `e2e/persistence-chaos.spec.ts` |
| `#72` | **(Wave 9A)** `schemaVersion: 1` 旧档无损迁移与坏档拒绝 | 损坏 JSON 与分享战报 JSON 被安全拒绝；缺省 Wave 8 字段的 `schemaVersion: 1` 旧档与自由身旧档无损迁移至 v2 并可正常推进 | `src/storage/saveDb.ts` | `useGameStore.test.ts` #72, `e2e/persistence-chaos.spec.ts` |
| `#73` | **(Wave 9A)** 真实 DOM 模态框快捷键隔离与焦点恢复 | 任意 `role="dialog"[aria-modal="true"]` 存在时屏蔽背景 `Space`/`s`/`t`/`c`/`h` 快捷键；关闭弹窗后焦点准确恢复至触发控件 | `src/components/layout/AppShell.tsx`, `EventDecisionModal.tsx`, `SeasonSummaryModal.tsx`, `SaveLoadModal.tsx` | `e2e/mobile-lifecycle.spec.ts` |
| `#74` | **(Wave 9A)** 多视口移动端安全区与零溢出 | `360px`/`390px`/`430px`/`1366×768` 与 7 页签摸鱼模式全链路零水平溢出、底部导航适配 `env(safe-area-inset-bottom)` 且不遮挡操作按钮 | `index.html`, `src/index.css`, `AppShell.tsx`, `StealthTableView.tsx` | `e2e/mobile-lifecycle.spec.ts` |

### 2.5 跨赛季因果链与赛场战术线索/复盘（#75–#88 · Wave 9C）

| 编号 | 名称 | 核心规则 | 权威文件 | 回归用例 |
|---|---|---|---|---|
| `#75` | **(Wave 9C)** 因果账本唯一权威与冻结幂等 | `GameState.causalEchoes` 为唯一权威账本；每条因果链在 `build()` 冻结 `causalMeta` 身份并在 `resolve()` 先置校验，缺失/损坏元数据 fail-closed，重放与跨 JSON 往返绝不重复结算 | `src/engine/causalChains.ts`, `narrativeEngine.ts`, `types.ts` | `wave9c.test.ts` (#75, W9C-02, R2-06, R3-03) |
| `#76` | **(Wave 9C)** 因果调度 A 级预算与单季上限 | 全部 10 条因果事件模板均为 `A` 级（零 `S` 级），单季实际因果剧情触发上限 `<= 2`（被动导师转型不占额度），超出上限在调度与结算前双层拦截 | `src/engine/causalChains.ts`, `narrativeEngine.ts` | `wave9c.test.ts` (#76, W9C-02 & W9C-14) |
| `#77` | **(Wave 9C)** 恩师召唤守门禁 | 严格尊重博斯曼 `preSignedContract` 排他锁、非自由身避开转会窗尾周（W≤8 / W≤29）与 `negotiationCooldowns`，永不直接改写合同，仅向 `pendingOffers` 投递合法报价 | `src/engine/causalChains.ts`, `gameController.ts` | `wave9c.test.ts` (#77, W9C-04 & W9C-05) |
| `#78` | **(Wave 9C)** 老将导师 1:1 转型真实主帅 | 季末合资格老将导师（`age >= 36, affinity >= 35`）1:1 写入唯一 `ManagerEntity`（`currentClubId: null` 防双主帅），并从 `mentor_session` 与旧球员导师剧情线中彻底排除 | `src/engine/causalChains.ts`, `gameController.ts`, `storyEvents.ts` | `wave9c.test.ts` (#78, W9C-06) |
| `#79` | **(Wave 9C)** 人脉稳定 ID 与跨年真相 | 异队重逢绑定稳定 NPC ID 与真实 `formerClubId`；宿敌跨年严格按真实 `firstMetSeason` 计算（<10 年绝不虚标「十年」）；损坏人脉 ID 导入拒错并安全清洗 | `src/engine/causalChains.ts`, `relationshipsAndLockerRoom.ts`, `saveDb.ts` | `wave9c.test.ts` (#79, W9C-07, R4-01) |
| `#80` | **(Wave 9C)** 重返旧主赛程双向互斥 | `causal_former_club_reception`、`arc_ot_3_return_boos`、`dyn_ps_return_former_club` 同场客战旧主严格双向互斥（`markFormerClubFixtureConsumed`）；已踢/已完成背誓重放绝不回落至忠诚加冕奖励 | `src/engine/causalChains.ts`, `src/data/storyEvents.ts` | `wave9c.test.ts` (#80, W9C-03, R2-05, R3-02) |
| `#81` | **(Wave 9C)** 带伤夺冠旧患回声实证隔离 | 严格仅采信比赛级 `memory.bodyPart`（俱乐部与国家队同步写入），永不挪用无关后发伤病历史，且回声事件零二次伤病、零 ACWR 负荷污染、零重复奖杯 | `src/engine/causalChains.ts`, `gameController.ts` | `wave9c.test.ts` (#81, W9C-08) |
| `#82` | **(Wave 9C)** 跨季时间因果与状态合法性 | 已救赎失点不可触发未救赎弧线；国家英雄归队需在籍俱乐部且不在进行中大赛内（不因新季初预建下夏大赛误阻）；所有跨季回忆严格晚于源赛季 | `src/engine/causalChains.ts` | `wave9c.test.ts` (#82) |
| `#83` | **(Wave 9C)** 退役后因果与事件零突变 | 退役后 `resolveStoryEventChoice`、`autoResolveEventByPersonality`、`promoteRetiringMentorsToManagers`、`recordCausalEchoOnce` 及《退役人物志》投影 100% 零状态/RNG 变更 | `src/engine/causalChains.ts`, `narrativeEngine.ts`, `mediaTemplates.ts` | `wave9c.test.ts` (#83, W9C-01) |
| `#84` | **(Wave 9C)** 全入口存档校验与损坏字段清洗 | `loadGameSlot` 与 `importSaveFromJson` 共用 `normalizeLoadedGameState`，校验/清洗全部 10 类 Wave 9C 字段及存量 `activeInstruction`/`opponentTacticalProfile`，并保留国家队实时断点 | `src/storage/saveDb.ts`, `src/engine/tacticalClues.ts` | `wave9c.test.ts` (#84, W9C-09, R2-03, R3-01, R4-01, R5-01) |
| `#85` | **(Wave 9C)** 赛场战术上下文线索迷雾与 RNG 隔离 | 全部 3 类关键瞬间输出 2–3 条定性线索（零 `%`/PA/内部概率泄露、90 分钟常规赛不误报加时）；线索生成与因果手动/自动结算及新闻 ID 完全隔离主生涯 RNG | `src/engine/tacticalClues.ts`, `matchEngine.ts`, `narrativeEngine.ts` | `wave9c.test.ts` (#85, W9C-11, R2-04, R5-01) |
| `#86` | **(Wave 9C)** 双轨同源战术复盘与零分钟诚实播报 | 直播、俱乐部快模、国家队快模共用 `composeTacticalDebrief`；停赛/伤缺/未入选/替补未登场（含全部 5 处快模缺席路径）绝不编造场上表现 | `src/engine/tacticalClues.ts`, `matchEngine.ts`, `gameController.ts` | `wave9c.test.ts` (#86, W9C-10, R2-01, R2-02) |
| `#87` | **(Wave 9C)** 国家队与俱乐部战术完全隔离 | 国家队赛事战术线索与复盘严格忽略俱乐部主帅姓名与战术风格，国家队淘汰赛快模全量填充诚实 `tacticalDebrief` | `src/engine/tacticalClues.ts`, `internationalTournament.ts`, `gameController.ts` | `wave9c.test.ts` (#87, R2-01) |
| `#88` | **(Wave 9C)** 多视口与摸鱼模式只读 UI 集成 | 标准 390px 与 7 页签摸鱼模式完整展示战术线索、强制断言赛后复盘、转型主帅徽章与跨赛季因果回响录，且刷新重载后持久留存、零水平溢出 | `ScheduleMatchTab.tsx`, `LockerRoomTab.tsx`, `CareerArchiveTab.tsx`, `StealthTableView.tsx` | `e2e/mobile-lifecycle.spec.ts` |

### 2.6 统一持久化契约、原型安全与 9B-lite 盲测物料（#89–#92 · Wave 9B-lite + 9D-0）

| 编号 | 名称 | 核心规则 | 权威文件 | 回归用例 |
|---|---|---|---|---|
| `#89` | **(Wave 9D-0)** 原型安全查表与零原型链泄露 | 零运行时依赖叶模块 `safeLookup.ts` 提供 `safeGet`/`hasOwn`/`isDangerousProtoKey`/`isSafeEntityKey` 与全仓唯一权威枚举白名单（含 `CLUB_COMPETITION_TYPE_SET` / `INTL_COMPETITION_TYPE_SET` / `QUALITATIVE_ODDS_SET` / `CAREER_MEMORY_TAG_SET` / `MATCH_SELECTION_STATUS_SET`），动态字典查表与导入/分享报告彻底免疫 `__proto__`/`constructor`/`toString` 污染，同时不误伤普通展示文本 | `src/engine/safeLookup.ts`, `src/data/rolesAndTraits.ts`, `src/engine/causalChains.ts`, `src/engine/tacticalClues.ts` | `saveSchema.test.ts` (#89) |
| `#90` | **(Wave 9D-0)** 统一持久化 Schema 契约、幂等性与跨边界完整性 | `saveSchema.ts` 集中维护 21 路径 `PERSISTED_FIELD_REGISTRY`、外部导入校验与本地加载清洗，满足严格幂等 `N(N(s)) === N(s)`、固定种子差分零漂移、6 大国际赛 `8/4/2` 签表拓扑与规范 ID 守恒、俱乐部/国际命名空间与赛事分类隔离、过滤前重复 ID 检测与俱乐部直播断点全字段身份对账、根部整数日历权威修复与 `weekContext`/`schedulerBudget` 跨季完整重置及同季未来周次拦截 | `src/storage/saveSchema.ts`, `src/storage/saveDb.ts` | `saveSchema.test.ts` (#90, R1–R28) |
| `#91` | **(Wave 9D-0)** 四层自动化坏档矩阵与 5 件套契约门禁 | `PERSISTED_FIELD_REGISTRY` 与四层矩阵（Layer 1 外部导入拒错 → Layer 2 真实存储加载清洗 → Layer 3 实际引擎推进/结算 → Layer 4 真实 React SSR 渲染零异常/零 `[object Object]`）保持 100% 双向全覆盖，并写入 `docs/workflow.md` 强制 5 件套契约 | `src/storage/saveSchema.test.ts`, `docs/workflow.md` | `saveSchema.test.ts` (#91) |
| `#92` | **(Wave 9B-lite)** 可复现真人盲测主持包与中后期展示档 | 交付完整盲测主持协议与真引擎生成的中后期展示存档（`PLAYTEST-9B-MID-05`，2029 W6 皇马 vs 巴萨），全量通过导入、副本加载、推进与重新导出往返校验 | `docs/playtest-kit.md`, `docs/playtest-midcareer-save.json`, `scripts/generate-playtest-save.ts` | `saveSchema.test.ts` (#92) |

### I. 只读退役生涯博物馆与二周目挑战钩子（`#93–#96` · Wave 9D-1）
| 编号 | 名称 | 核心约束 | 权威实现入口 | 测试防线 |
|---|---|---|---|---|
| `#93` | **(Wave 9D-1)** 博物馆纯只读投影、确定性与零迷雾泄露 | `buildCareerMuseum(state)` 深度冻结输入零变更、重复调用字节级一致、零新增持久化字段/IndexedDB 表、严禁访问或输出 `hidden.pa`/`tierErrorOffset`/`injuryProneness`/`internalSuccessProb`/`standingScore`/`prngState` | `src/engine/careerMuseum.ts` | `careerMuseum.test.ts` (#93) |
| `#94` | **(Wave 9D-1)** 平凡英雄尊严与事实真实性 | 0 奖杯忠诚/伤愈复出球员仍拥有温润有尊严的墓志铭与足迹总结；0 出场提前退役诚实显示 `'—'`（绝不伪造 `6.60`/`0.00`）；失点救赎与遗憾按 `(season, week, minute)` 严格时序配对；缺失周/季绝不伪造未来 `W50` | `src/engine/careerMuseum.ts`, `src/data/mediaTemplates.ts` | `careerMuseum.test.ts` (#94), `useGameStore.test.ts` |
| `#95` | **(Wave 9D-1)** 二周目挑战原子切换、并发互斥与原档保护 | `startRun2FromChallenge` 严格执行 9 字段权威对账（`matchesRun2ChallengeHook`）与 `await` 前深冻结；与 `returnToTitle`/`loadSave`/`importSaveJson` 共享互斥锁与代际令牌；严格遵守 `#29/#30` 退出守卫（内存降级/落盘失败保留原退役档）；建档确认前零新建槽位且原退役档 100% 不可变 | `src/store/useGameStore.ts`, `src/engine/careerMuseum.ts`, `src/components/creation/CreationWizard.tsx` | `useGameStore.test.ts` (#95a–#95d, R2), `e2e/persistence-chaos.spec.ts` (7a/7b) |
| `#96` | **(Wave 9D-1)** 双端一致、原型安全与坏档退役全链路容错 | 普通模式（`CareerArchiveTab`、`AppShell`、`LeftDossier`、`PlayerCard`、`StartScreen` 名人堂）与摸鱼模式（`StealthTableView` Tab #6/#7）共享显示清洗器与 `safeGet`；`retireCareer()` 与 `composeRetirementBiography()` 在调用冻结内核前全量归一化坏值 `age`/`nationality`/`imprints`/`currentSeasonStats`/`competitionStats`/`seasonHistory`，绝不崩溃或泄露 `[object Object]`/`NaN` | `src/engine/careerMuseum.ts`, `src/store/useGameStore.ts`, `src/data/mediaTemplates.ts`, `src/components/tabs/CareerArchiveTab.tsx`, `src/components/common/StealthTableView.tsx`, `src/components/layout/StartScreen.tsx` | `careerMuseum.test.ts`, `useGameStore.test.ts` (#96, R2–R8), `e2e/mobile-lifecycle.spec.ts` |

### J. 自然涌现职业人生路线（`#97–#100` · Wave 9D-2）
| 编号 | 名称 | 核心约束 | 权威实现入口 | 测试防线 |
|---|---|---|---|---|
| `#97` | **(Wave 9D-2)** 永久履历真实性、路线互斥与零持久化膨胀 | 零新增持久化字段与零 RNG 消耗；`evaluateEmergentCareerPath(state)` 纯派生四条互斥路线（`one_club_icon` / `elite_nomad` / `wandering_journeyman` / `uncommitted`）；按 `Set<number>` 去重赛季并去重完全重复历史行；纯租借不计入永久东家且保留母队身份；租借买断或零出场永久转会立即撤销 `one_club_icon`；未解释 `formerClubIds` 保守 fail-closed；`oathbreaker` 覆写 `loyal_totem` | `src/engine/careerPaths.ts` | `careerPaths.test.ts` (#97, P2-01), `careerPathIntegration.test.ts` (P2-02) |
| `#98` | **(Wave 9D-2)** 谈判合法性、非对称单次增益与零耐心数字泄露 | `getCareerPathNegotiationProfile` 严格在合法性校验（`#8/#18/#19/#20/#27/#36/#77`）之后生效，基于未加成基准单次计算（绝不多轮复利叠加）；「一人一城」享母队续约诚意但离队遇阻力，「豪门漂泊者」享在约转会/博斯曼签字费优势但现东家续约更谨慎；自由身/租借/退役保持中性；同步清除 `contractAndTransfer.ts` 与旧档 `ContractTransferTab` 中的精确耐心数字泄露 | `src/engine/careerPaths.ts`, `src/engine/contractAndTransfer.ts`, `src/engine/gameController.ts`, `src/components/tabs/ContractTransferTab.tsx` | `careerPaths.test.ts`, `careerPathIntegration.test.ts` (#98), `useGameStore.test.ts` (#100) |
| `#99` | **(Wave 9D-2)** 更衣室首季代价、永久加盟支持下限与事务边界 | `getDistinctSeasonsAtCurrentClub(state)` 免疫季末已合并 `seasonHistory` 偏移，确保「豪门漂泊者」新队首季正确触发 `-3` 瞬态 `standingScoreDelta`（次季恢复 `0`）且不改既有基础公式；仅在永久俱乐部转会/博斯曼到队时按转会前身份应用非叠加 `Math.max` 支持度下限（`52`/`58`），租借/回归/买断/自由身/退役零加成 | `src/engine/careerPaths.ts`, `src/engine/relationshipsAndLockerRoom.ts`, `src/engine/gameController.ts` | `careerPathIntegration.test.ts` (#99, P1-01) |
| `#100` | **(Wave 9D-2)** 双端同源定性展示、反转二周目钩子与 R9-P2-01 闭环 | 普通模式（`LockerRoomTab`、`ContractTransferTab`、`CareerArchiveTab`）与摸鱼模式（`StealthTableView` Tab #5/#7）共享 `careerPaths.ts` 定性报告与 `getCareerPathNegotiationHint`（零 `%`/隐藏数字）；博物馆注入反转二周目挑战钩子（`hook_path_elite_nomad` / `hook_path_one_club_icon`）且新档纯净起步（`uncommitted`）；显式覆盖 `StealthTableView(activeTab="history")` 污染历史行回归（`R9-P2-01`） | `src/engine/careerMuseum.ts`, `src/data/mediaTemplates.ts`, `src/components/tabs/LockerRoomTab.tsx`, `src/components/tabs/ContractTransferTab.tsx`, `src/components/tabs/CareerArchiveTab.tsx`, `src/components/common/StealthTableView.tsx` | `careerMuseum.test.ts`, `useGameStore.test.ts` (#100, R9-P2-01), `e2e/mobile-lifecycle.spec.ts` |

### K. 球场上的心理战与场内战术自适应（`#101–#104` · Wave 11）
| 编号 | 名称 | 核心约束 | 权威实现入口 | 测试防线 |
|---|---|---|---|---|
| `#101` | **(Wave 11)** 场内战术记忆有界与完场释放 | `LiveMatchState.tacticalMemory` 严格为单场瞬态字段，`recentPatterns` 滑动截断上限 `<= 8`、`feintsSucceeded`/`timesReadByOpponent` 上限 `<= 8`、`adaptationLevel` 严格限定为 `0 \| 1 \| 2` 且与 `anticipatedPattern` 保持非空一致性；终场结算关闭 `activeLiveMatch` 后随直播态释放，绝不污染永久存档或跨场泄露 | `src/engine/tacticalMindGames.ts`, `src/engine/matchEngine.ts`, `src/engine/types.ts` | `tacticalMindGames.test.ts` (#101) |
| `#102` | **(Wave 11)** 心理战纯定性迷雾边界与四位置对称反制 | `ATT`/`MID`/`DEF(CDM)`/`GK` 四类位置均具完整动作模式分类与专属反制变招（`buildCounterFeintChoice`），连续重复触发预判惩罚与升级，反制成功重置对手布防，第 78 分钟起进入体能松动窗口缓解惩罚；全部线索、选项徽章、赛后心理战复盘句与双端 HUD（`ScheduleMatchTab`、`StealthTableView`）严格零 `%`、零概率小数与零 `internalSuccessProb` 泄露，0 分钟缺阵严格不编造心理战复盘（沿守 `#86`） | `src/engine/tacticalMindGames.ts`, `src/engine/tacticalClues.ts`, `src/components/tabs/ScheduleMatchTab.tsx`, `src/components/common/StealthTableView.tsx` | `tacticalMindGames.test.ts` (#102) |
| `#103` | **(Wave 11)** 快模反作弊盲选与同种子确定性 | 心理战评估、反制变招构建与战术记忆更新严格零 RNG 消耗、零外部状态突变；自动托管/快模（`pickAutoPlayChoice`、`finishLiveMatchImmediately`）不偷看隐藏概率或作弊选优，同一对种子驱动真实 `initLiveMatch` + `stepLiveMatch` + `resolveKeyMomentChoice` 达成 100% 比特级确定性复现 | `src/engine/tacticalMindGames.ts`, `src/engine/matchEngine.ts` | `tacticalMindGames.test.ts` (#103) |
| `#104` | **(Wave 11)** `tacticalMemory` 与 `KeyMomentChoice` 扩展字段双层 Schema 校验与旧档兼容 | `saveSchema.ts` 导出 `TACTICAL_PATTERN_SET` 与 `isValidMatchTacticalMemory`，同步校验 `KeyMomentChoice` 可选字段 `mindGameTag`/`mindGameTone`/`isCounterFeint`；合法含 `tacticalMemory` 存档导出/导入无损往返，畸形结构在 `validateSaveData` 严厉拒错并在 `sanitizeLoadedGameState` 安全剥离而不崩档，缺省 `tacticalMemory` 的旧档 100% 向后兼容 | `src/storage/saveSchema.ts` | `tacticalMindGames.test.ts` (#104), `saveSchema.test.ts` |
