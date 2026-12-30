# 附录 A 关键数据结构示例

以下示例用于说明字段关系，省略了部分时间戳、校验字段与包装结构；实际实现以 schema 文件为准。示例中的昵称、ID 与时间均为虚构。

## A.1 内容与学习目标

```json
{
  "contentVersion": "2026.12.0",
  "templateId": "m02-fraction-pizzeria",
  "objectives": [
    {
      "id": "math.g34.fraction.compare",
      "subject": "数学",
      "band": "3-4",
      "statement": "能结合图形比较同分母分数的大小，如 3/4 与 2/4。",
      "prerequisites": ["math.g34.fraction.unit"],
      "curriculumRef": "math.g34.fraction (内部教研映射)"
    }
  ],
  "missions": [
    {
      "id": "m02.g34.advanced",
      "title": "谁的一份更多",
      "difficulty": 2,
      "estimatedMinutes": 3,
      "objectiveIds": ["math.g34.fraction.compare"],
      "rounds": [
        {
          "type": "compare_same_denominator",
          "prompt": "同一张披萨，3/4 和 2/4 哪个多？",
          "cutParts": 4,
          "accepted": [{"numerator": 3, "denominator": 4}],
          "hintIds": ["cmp-l1", "cmp-l2", "cmp-l3"]
        }
      ]
    }
  ],
  "hints": {
    "cmp-l1": {"level": 1, "text": "两份披萨一样大，数一数各取了几份。"},
    "cmp-l2": {"level": 2, "text": "分母都是 4，分子大的那份更多。"},
    "cmp-l3": {"level": 3, "text": "先放好 2/4，再补上 1 份，看看 3/4 比它多多少。"}
  }
}
```

`curriculumRef` 是内部教研映射到课标内容的编号或说明，不直接复制课标原文；`accepted` 可以包含多个可接受解；`seed` 等随机参数由任务运行时提供并写入检查点。内容构建会校验目标引用、答案、提示层级与文本上限。

## A.2 进度、尝试与检查点

```json
{
  "profile": {
    "id": "p_7f3a...",
    "displayName": "小禾",
    "avatarId": "explorer-03",
    "band": "3-4",
    "settings": {
      "captions": true,
      "reduceMotion": false,
      "crossBand": true,
      "breakReminder": true
    }
  },
  "progress": [
    {
      "profileId": "p_7f3a...",
      "objectiveId": "math.g34.fraction.compare",
      "subject": "数学",
      "band": "3-4",
      "mastery": 0.71,
      "evidenceCount": 5,
      "level": "稳固",
      "highestLevel": "稳固",
      "intervalIndex": 2,
      "independentCount": 4,
      "sessionCount": 3,
      "transferPassedAt": null,
      "lastOutcome": 1.0,
      "lastPracticedAt": "2027-01-04T09:12:00.000Z",
      "nextReviewAt": "2027-01-11T09:12:00.000Z"
    }
  ],
  "missionProgress": [
    {
      "profileId": "p_7f3a...",
      "missionId": "m02.g34.advanced",
      "templateId": "m02-fraction-pizzeria",
      "difficulty": 2,
      "firstCompletedAt": "2027-01-04T09:12:00.000Z",
      "lastCompletedAt": "2027-01-04T09:12:00.000Z",
      "completionStars": 3,
      "bestResult": {"independent": false, "hintsUsed": 1},
      "attemptsCount": 1
    }
  ],
  "world": {
    "profileId": "p_7f3a...",
    "sceneId": "zone-math",
    "position": {"x": 12.4, "y": 0, "z": 8.2},
    "facing": 1.57,
    "lastStationId": "station-pizza",
    "visitedZones": ["hub", "zone-math"],
    "badges": ["first-independent"],
    "decorIds": ["plant-01"]
  },
  "session": {
    "profileId": "p_7f3a...",
    "attemptId": "a_2b8e...",
    "missionId": "m02.g34.advanced",
    "templateId": "m02-fraction-pizzeria",
    "contentVersion": "2026.12.0",
    "checkpointVersion": 1,
    "review": false,
    "seed": 20270101,
    "roundIndex": 2,
    "checkpoint": {"roundIndex": 2, "placed": ["slice-2", "slice-5"]},
    "activeMs": 180000,
    "pausedAt": null,
    "updatedAt": "2027-01-04T09:10:31.000Z"
  },
  "lastAttempt": {
    "id": "a_2b8e...",
    "profileId": "p_7f3a...",
    "missionId": "m02.g34.advanced",
    "templateId": "m02-fraction-pizzeria",
    "contentVersion": "2026.12.0",
    "difficulty": 2,
    "startedAt": "2027-01-04T09:07:00.000Z",
    "completedAt": "2027-01-04T09:12:00.000Z",
    "durationMs": 300000,
    "review": false,
    "result": {"completed": true, "stars": 3, "independent": false, "hintsUsed": 1},
    "evidence": [
      {
        "objectiveId": "math.g34.fraction.compare",
        "round": 2,
        "o": 0.6,
        "w": 0.6
      }
    ],
    "errorTags": []
  }
}
```

实际存储时这些数据分布在 `profiles`、`progress`、`missionProgress`、`world`、`sessions` 与 `attempts` 仓库中；此处合并展示是为了说明关系。通关星与解锁状态以 `missionProgress` 为准，不在 `world` 中重复计数；检查点只保存恢复所必需的回合、随机种子、已操作对象与中间选择，不保存动画、粒子等表现层状态。会话顶层的 `contentVersion`、`checkpointVersion` 与 `review` 用于恢复时校验兼容性、避免把复习局误记为主线通关。

# 附录 B 玩法模块接口示意

以下 TypeScript 接口是模块协作的契约示意，不是最终代码。真实实现会增加取消信号、输入适配、错误码与测试钩子；字段以评审后的接口文档为准。

```ts
export type HintLevel = 1 | 2 | 3;

export interface Evidence {
  objectiveId: string;
  round: number;
  outcome: number; // o: 1.0 / 0.6 / 0.0
  weight: number;  // w: 1.0 / 0.6
  tags?: string[];
}

export interface Checkpoint {
  checkpointVersion: number;
  roundIndex: number;
  seed: number;
  state: unknown;       // 由具体玩法声明并校验的纯数据
  savedAt: string;
}

export interface HintResult {
  level: HintLevel;
  text: string;
  focusId?: string;
  demoClip?: string;
}

export interface GameContext {
  profileId: string;
  missionId: string;
  contentVersion: string;
  audio: AudioPort;          // 只经统一音频服务播放，不直接创建 Audio
  ui: GameUiPort;            // 字数、按钮、字幕、提示的统一出口
  emitEvidence(evidence: Evidence): void;
  markRoundComplete(round: number): void;
}

export interface LearningGame {
  readonly templateId: string;
  init(ctx: GameContext): Promise<void>;
  start(mission: MissionDefinition, checkpoint?: Checkpoint): Promise<void>;
  update(dtMs: number): void;
  pause(): void;
  resume(): void;
  requestHint(level: HintLevel): Promise<HintResult>;
  serializeCheckpoint(): Checkpoint;
  dispose(): void;
}
```

实现约定：模块不得直接访问 IndexedDB、Cache Storage、路由或全局音频；不得读写 `localStorage`；恢复时必须校验检查点版本与随机种子；`dispose()` 可重复调用并释放全部几何、材质、贴图、动画、计时器与监听器；异步操作必须响应取消，不能在被卸载后继续发出证据或推进回合。运行时会为每个关卡传入固定种子，并验证 `evidence` 的目标属于当前关卡、`round` 单调递增、结果与权重在允许集合内。

# 附录 C 术语表

<!-- widths: 24,76 -->
**表 C-1　术语与解释**

| 术语 | 解释 |
| --- | --- |
| 学段 | 1–2 年级、3–4 年级、5–6 年级三个学习阶段；档案选择一个当前学段 |
| 玩法模板 | 一套可复用的 3D 玩法规则与代码模块，例如“分数披萨店”；一个模板对应一个主要学段 |
| 关卡 | 模板下的一次完整任务，含 3–5 轮；v1.0 每个模板有基础、进阶、挑战三关 |
| 站点 | 学科场景中进入某玩法的 3D 交互点；每区 3 个，12 个站点对应 12 个模板 |
| 星芽广场 | 星芽岛中央枢纽，连接四个学科门，中央有星芽树 |
| 星芽树 | 用已掌握目标驱动生长的场景化进度表达；不排名、不枯萎 |
| 学习目标 | 可观察、可评估的知识/能力描述；每关绑定 1–2 个目标 |
| 学习证据 | 每轮操作结束后，指向目标的结果记录，包含结果质量 `o` 与可靠性权重 `w` |
| 掌握度 | 由多条证据按带权指数滑动平均计算出的 0–1 估计，不等同于考试分数 |
| 独立性 | 是否使用提示、是否经反馈后改正等过程信息；单独呈现，不用于扣奖励 |
| 复习调度 | 根据独立完成/受助完成/未完成更新复习间隔，并在到期时推荐复习任务 |
| 检查点 | 回合边界保存的可恢复状态（种子、回合、已操作对象、暂存结果等） |
| 原子事务 | 一次 IndexedDB `readwrite` 事务中的全部写入要么都成功、要么都不生效 |
| 单写者 | 同一浏览器源同一时间只允许一个标签页写入；由 Web Locks 的 origin 级写锁保护，其他标签页只读 |
| 内容包 | 按学科/玩法组织的 3D 资产、音频、内容 JSON 与清单；按需下载与缓存 |
| 资源缓存 | Cache Storage 中的同源静态资源；可重新下载，与学习数据分离 |
| Service Worker | 浏览器后台脚本，用于拦截同源资源请求、提供离线缓存与更新管理 |
| PWA | 可安装的 Web 应用；本项目的安装形态，不等同于原生 App |
| 首屏 | 进入星芽广场并达到可交互所需下载的 HTML/CSS/JS、共享场景/角色与杂项资源 |
| 全量离线包 | 首屏 + 四个学科包 + 余量的全部 v1.0 内容，可一次下载供离线使用 |
| L1 / L2 / L3 | 三级提示：指向、规则、分解示范；使用提示会降低本轮证据权重 |
| 空间操作 | 在 3D 中完成的搭建、切割、连接、寻路、观察调参或安排模拟，而非仅用 3D 做背景 |

# 附录 D 参考依据

以下外部资料用于课程标准、法规与技术规范依据；具体关卡目标与题目均为本项目原创或教研映射，不替代课标原文。外部链接最后核对日期为 2026 年 12 月。

1. 教育部：《教育部关于印发义务教育课程方案和课程标准（2022年版）的通知》（教材〔2022〕2号）。[通知原文](http://www.moe.gov.cn/srcsite/A26/s8001/202204/t20220420_619921.html)；[课程方案 PDF](http://www.moe.gov.cn/srcsite/A26/s8001/202204/W020220420582343217634.pdf)；[语文课程标准 PDF](http://www.moe.gov.cn/srcsite/A26/s8001/202204/W020220420582344386456.pdf)；[数学课程标准 PDF](http://www.moe.gov.cn/srcsite/A26/s8001/202204/W020220510531636118932.pdf)；[英语课程标准 PDF](http://www.moe.gov.cn/srcsite/A26/s8001/202204/W020220420582349487953.pdf)；[科学课程标准 PDF](http://www.moe.gov.cn/srcsite/A26/s8001/202204/W020220420582355009892.pdf)。
2. 全国人民代表大会常务委员会：《中华人民共和国个人信息保护法》。[原文](http://www.npc.gov.cn/npc/c2/c30834/202108/t20210820_313088.html)。
3. 国家互联网信息办公室：《儿童个人信息网络保护规定》。[原文](https://www.cac.gov.cn/2019-08/23/c_1124913903.htm)。
4. 中华人民共和国国务院：《未成年人网络保护条例》（国务院令第 766 号）。[原文](https://www.gov.cn/zhengce/content/202310/content_6911288.htm)。
5. MDN Web Docs：[IndexedDB API](https://developer.mozilla.org/zh-CN/docs/Web/API/IndexedDB_API)、[Cache](https://developer.mozilla.org/zh-CN/docs/Web/API/Cache)、[Service Worker API](https://developer.mozilla.org/zh-CN/docs/Web/API/Service_Worker_API)、[StorageManager.persist()](https://developer.mozilla.org/zh-CN/docs/Web/API/StorageManager/persist)。
6. Three.js 文档：[WebGLRenderer](https://threejs.org/docs/pages/WebGLRenderer.html)（说明当前渲染器使用 WebGL2，且自 r163 起不再支持 WebGL1）。
7. W3C：[Web Content Accessibility Guidelines (WCAG) 2.2](https://www.w3.org/TR/WCAG22/)。
8. web.dev：[Learn PWA — Capabilities](https://web.dev/learn/pwa/capabilities?hl=zh-cn)（Cache API、IndexedDB、WebGL2 等 PWA 能力概览）。
9. glTF-Transform：[文档与优化工具](https://gltf-transform.dev/)（GLB 的去重、量化、meshopt 与 KTX2 纹理压缩管线参考）。
10. WebKit：[Full Third-Party Cookie Blocking and More](https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/)（Safari 对脚本可写存储的 7 天上限，以及主屏幕 Web App 的计数差异；具体行为以目标 iOS/iPadOS 版本实测为准）。
