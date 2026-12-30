# 3D 小游戏模块开发约定（v1.0）

本文写给负责实现一个或多个 3D 玩法模块的开发者。先读 `src/core/types.ts`、`src/core/content.ts`、`src/games/kit.ts`、`src/games/host.ts`，再读对应设计文档章节（`design/content/04_games.md` 与 `02_learning.md`）。

## 你的交付物

在指定文件中实现 `GameModule[]`，不要修改其他源文件、依赖或构建配置。每个模板模块提供：

```ts
export const modules: GameModule[] = [
  {
    templateId: "c01",              // 必须与 content.ts 的模板 id 一致
    missions: [ /* 3 个 MissionDef */ ],
    create(ctx) { return new MyGame(ctx); },
  },
];
```

每关一个 `MissionDef`：`id` 在全局唯一（如 `c01-m1`），`templateId` 对应模板，`objectiveId` 用 `TEMPLATES_BY_ID[id].objectiveId`，`rounds` 必须等于该关实际调用 `ctx.recordEvidence` 的次数；`difficulty` 为 1/2/3，对应“基础/进阶/挑战”。每个模板恰好 3 关。每关 3–4 轮即可，总时长按 2–4 分钟设计。

## 运行契约

- 继承 `kit.ts` 的 `BaseGame`。构造器里先 `super(ctx)`，再 `const { scene, camera, keyLight } = createGameScene(...)` 并赋值给 `this.scene`、`this.camera`。也可以不用 `BaseGame`，自己实现 `GameInstance`。
- 在 `start()` 里构建场景与 DOM；`update(dt, elapsed)` 里做动画/补间；所有 `window`/`canvas` 监听器、`setTimeout`、`setInterval`、`requestAnimationFrame` 必须在 `onDispose()` 或 `ctx.onCleanup(fn)` 中清理。**不要覆盖 `dispose()`**，若继承 `BaseGame` 请实现 `onDispose()`。
- `ctx.root` 是底部游戏面板的 DOM 容器；你负责写入/更新它（提示语、选项按钮、确认/重置按钮等）。面板用已有 CSS 类（见 `src/styles.css` 的“小游戏通用界面”段）：
  - `.game-panel`（卡片）、`.game-prompt`（大提示）、`.game-sub`（小字）、`.game-row`（横排）、`.game-btn`（按钮）、`.game-btn.primary` / `.gold` / `.dark`、`.game-options` + `.game-choice`（选项）、`.game-chip`（小标签）、`.game-feedback-line`（内联反馈）。
  - 3D 画面必须是主要玩法载体；DOM 选项只能作为无障碍的“点击步进”替代或操作按钮，不能整个游戏只剩 DOM 选择题。
- **点选/触摸 3D 物体**：用 `installTapPicker(ctx.stage.canvas, () => this.camera, () => this.interactives, (hit) => {...}, { enabled: () => !this.locked, hoverCursor: true })`。给物体根节点调用 `setPickable(obj, () => this.handlePick(...))`。把返回的清理函数加入 `this.cleanups`。还要在 DOM 面板提供等价的文字/按钮操作，让不能点 3D 的用户也能完成。
- 动画可用 `this.time`、`update` 里的简单补间/阻尼；不要引入 tween 库。相机可用固定机位加极轻微摆动；若做环绕，要限制幅度，且在移动端保证主体在中间 60% 画面内。
- 所有资源程序化生成（Three.js 几何、Canvas 文字贴图、颜色/灯光）；不下载外部模型、图片、音频、字体，不新增依赖。可用 `makeLabel`、`makeCard`、`createGameScene`、`addClouds`、`disposeThree` 等工具。
- 禁止视频/视频文件/视频播放。可以使用 `ctx.speak(text, "en-US"|"zh-CN")` 做短语音，但屏幕上必须始终有可读文字；若 TTS 不可用，游戏仍能靠文字完成（如英语听力，在检测不到语音时可显示文字提示作为无障碍回退）。
- 不要直接访问 IndexedDB、路由或全局音频；不要读写 `localStorage`。全部通过 `ctx` 交互。

## 证据与结束

- 一轮完成后（且只在该轮真正完成时）调用一次：
  `ctx.recordEvidence(kind, { errors, tags })`。
  - `independent`：第一次提交就正确且本轮没用过提示；
  - `corrected`：本轮有错误、看过反馈后自行改正；
  - `hinted`：用了提示（即使你传 independent，Host 也会按提示改成 hinted）；
  - `notDone` 仅用于确实无法继续的兜底（正常可重试的关卡不要用）。
  - `errors` 传本轮错误尝试次数（0、1、2…），供报告使用。
- 每轮记录后更新本关进度并进入下一轮；最后一轮记录后稍等约 0.9–1.2 秒（让反馈动画播完），调用 `ctx.finish()`。不要在没有证据时 finish。
- `requestHint(level: 1|2|3): string`：返回当前轮的提示句。level 1 指向线索/高亮，level 2 给规则/思路，level 3 给更具体的示范；等级由 Host 的提示按钮递增（0.9–1.1 秒内连点不重复计）。可在 level 3 时在场景里高亮正确答案。
- `ctx.feedback("...", "good"|"bad"|"info")` 会显示 2.2 秒的全局 toast；重要反馈都应同时写进你自己的面板里。
- 结算、掌握度、存档、星级都由 Host/App 处理，不需要在模块里实现。

## 内容与教学要求

- 以 `content.ts` 里的 `TEMPLATES_BY_ID[templateId].objectiveId` 为准；每个模板聚焦 1 个主目标，不分心加新知识。三年级以下用短句、大按钮；五年级以上可更完整，但不低幼化。
- 每关 3 轮，尽量让三轮有递进：基础→变式→迁移；同模板三关分别为基础/进阶/挑战。题目数据写在模块里（可读、可追溯），不要随机生成不可验证的题目。
- 难度自适应：连续两轮独立完成可以稍难一点；有错误/提示时给更明确的支架；不显示“降级/笨”等标签；不设倒计时，不扣奖励，不羞辱错误。
- 具体教学口径（已与设计文档对齐）：
  - C-01 汉字积木坊：只做左右/上下结构拼装，**锁定正字方向、不允许旋转或镜像**；每轮既要做对部件位置，也要指出表意部件/选对它的意思。示例字族：青（清/晴/请/情）、包（抱/跑/炮/饱）、苗/良等；不要考书写笔顺。
  - C-02 诗词灯阵：使用公版古诗（如《春晓》《绝句》《望庐山瀑布》），按上下句顺序点灯；不考默写，不考标点细节。
  - C-03 成语飞桥：语境选择，正确项唯一；每题给一句明显语境，错误项要合理但明显不合语境；不考生僻成语。
  - M-01 果园装箱：20 以内分合/加减；3 轮：单箱装 N 个 → 已知总数与一箱，求另一箱 → 加减混合/逆向；有“确认”按钮，错误可调整后再确认。
  - M-02 分数披萨店：3–4 年级只做“初步认识分数、分数单位、同分母比较、同分母加减”；**不要把等值分数（2/8=1/4）作为掌握目标**。所有比较/加减必须同一整体或两张等大披萨。披萨要真的按份数等分/取份（或点击切片），不能只用文字做题。
  - M-03 几何搭建师：单位立方体在网格上叠放，点格子加、切“拆除”后点格子减；每关 3 轮，确认后检查目标长方体（可含体积/表面积问答）。体积=方块数；表面积=上下左右前后外露面数；题目尺寸 2×2×2、3×2×2、4×2×1 等。
  - E-01 字母回声谷：1–2 年级**只评听辨首音、基础词汇听辨**，不评字母—音素对应/拼写。每轮 3 个图片+单词选项，先听后选，也可显示文字（无障碍回退）；要点可重听。
  - E-02 单词集市：按中文词义把打乱的字母按顺序点成单词；可选字母牌与“退格/清空/确认”；词长 3–5 个字母，3 轮递进。
  - E-03 问路小镇：每轮先出现 2–3 个问句选项（含礼貌问句），选对后再出现方向指令（如 “Go straight, then turn right at the library.”），在 3D 小镇用路口方向按钮/路牌走出正确路线（1–2 个转向），到达后回应/致谢。错误可重试。语音用 `ctx.speak`，文字始终可见。
  - S-01 光影剧场：幕布上的影子由 3D 灯、偶和幕布位置决定（可用真实阴影或程序化投影），拖动/按钮移动灯，观察影子大小和左右位置；每轮任务明确（让影子变大/变小/移到左边/匹配目标影子），点“开演”确认。
  - S-02 电路小屋：3D 电路板，有电池、开关、灯泡、导线槽、材料检测台；合上开关点亮；导体/绝缘体分类并说明用途；故障排查只针对断路/开关未闭合/灯泡损坏，不模拟短路、不把绝缘体当坏件。每关 3 轮；先定位再修复、给理由。
  - S-03 生态补给站：3D 生态箱中有草、兔、狐、鸟、虫、鱼等；每轮按“谁被谁吃”的顺序点选生物组成食物链（可加太阳），或补全缺失环节、选择数量变化后的结果；每关 3 轮，3D 中展示连接线与种群条变化。

## 自检

1. 在 `app` 目录执行 `npx.cmd tsc --noEmit`（只需自己模块通过；如果别的模块尚未完成导致报错，关注自己文件的错误）。
2. 不要运行 `npm run build` 之外的写操作，不要改 `package.json`、`index.html`、`styles.css`、`kit.ts`、`host.ts`、`content.ts`。
3. 检查：每关 3 轮、证据次数等于 `rounds`、最后一轮后调用 `finish()`、错误后能重试、提示三级都有内容、移动端下方 DOM 面板不遮挡必须的点选对象（关键 3D 对象不要放在屏幕底部 35%）、游戏结束/退出时监听器和定时器已清理。
