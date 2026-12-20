# 绿茵生涯 · 职业足球生涯模拟器（硬核拟真版）

纯前端、完全离线运行的“球员第一视角”硬核足球生涯模拟 Web 应用。不接入任何外部大模型 API，由纯 TypeScript 确定性模拟引擎与离线条件事件/报刊模板引擎驱动。

## 快速开始

```bash
npm install
npm run dev
```

打开终端提示的本地地址（默认 `http://localhost:5173`）即可开始游玩。

### 常用命令

```bash
npm run dev        # 启动本地开发服务器
npm run typecheck  # TypeScript 严格类型校验 (strict: true)
npm run build      # 生产环境构建（已配置自动分包）
npm run preview    # 本地预览生产构建产物
npm test           # 运行全部自动化单元测试与 Monte Carlo 平衡性压测
```

## 核心架构

- `src/engine/` — 100% 纯 TypeScript 确定性模拟内核（零 React/DOM 依赖，自定义 Mulberry32 种子 PRNG）
  - `trainingAndMedical.ts`：52 周训练、ACWR 急慢性负荷伤病模型、10 部位终身伤病史、关键战打封闭博弈、出场时间驱动成长与位置差异化衰老、特性三段进化
  - `matchEngine.ts`：战术契合判定、常规赛泊松快速模拟、关键战 `0'–45'–90'` 文字直播与 3–4 选 1 战术决策（纯定性概率标签，零原始百分比泄露）
  - `contractAndTransfer.ts`：多轮拉锯谈判桌（耐心值/税率/地位承诺/分类解约金/浮动条款）、转会竞品雷达对比、租借买断、冬窗、博斯曼免签、生活方式棘轮与私人保障团队
  - `relationshipsAndLockerRoom.ts`：持久化主帅信任与跳槽/恩师召唤、同位置竞争者/长期宿敌/导师、更衣室 3 大派系与 5 档队长阶梯、经纪人体系、生涯印记（含`忠诚图腾 → 背誓者`翻转）
  - `worldSim.ts` & `gameController.ts`：21 联赛全球动态推演、欧冠历史赛制演变（`2024/25` 前 32 队小组赛 → `2024/25` 起 36 队瑞士轮）、智能快进调度器与传奇殿堂结算
  - `narrativeEngine.ts`：101 个结构化条件事件、8 条多阶段连锁剧情弧、4 种媒体风格报刊生成器与 800–1200 字《退役人物志》
- `src/data/` — 分层离线真实世界数据包（43 国、21 联赛、394 俱乐部、80 名帅、12 个历史时代快照 `2014/15–2025/26`、48 战术角色、32 特性、16 经纪人）与自定义 JSON 补丁包校验器
- `src/storage/saveDb.ts` — 基于 Dexie.js (IndexedDB) 的多槽位存档、传奇殿堂、自定义数据包存储与 JSON 导入/导出
- `src/components/` — 战术球场深色/浅色/一键「摸鱼模式」三套主题、定制 SVG 雷达图/人体伤病图/ACWR 仪表盘/俯视球场选位与桌面/移动端响应式交互工作台
