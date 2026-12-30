# 星芽岛 · 小学生 3D 娱乐学习平台

> 每一次动手，都让知识发芽。

面向 6–12 岁小学生的 **3D 探索学习 PWA**。孩子操控小探索者走进星芽岛，在语文、数学、英语、科学四个学科场景里完成 12 个 3D 小游戏、36 个关卡；学习进度、掌握度和复习计划全部保存在本机浏览器，离线也能继续玩。

- **纯静态 HTML5**：Vite + TypeScript + Three.js，构建产物为 CSS/JS/PNG/SVG，无后端、无数据库服务。
- **PC / Android / iOS 浏览器**：响应式界面、触屏摇杆、安全区适配、横竖屏布局；可安装为 PWA。已在 Chromium 与 WebKit（Safari 引擎，iPhone 视口）中验证。
- **GitHub Pages 就绪**：全部资源使用相对路径，自带 GitHub Actions 部署工作流，可直接发布到 `https://<用户名>.github.io/<仓库名>/`。
- **没有视频**：没有 `<video>`、`<iframe>`、视频/音频/字体下载文件；音效由 Web Audio 合成，英语语音使用设备自带的 `speechSynthesis`，文字始终可读。
- **体积受控**：首屏 gzip 约 321 KiB，全量 gzip 约 487 KiB，资源预缓存约 1.3 MiB，远低于设计文档预算；`npm run size` 会强制校验。
- **本地优先与隐私**：无账号、无广告、无第三方统计、无外部请求；家长可用 7×8 验证进入成长手册并导出/恢复 JSON 备份。

![星芽广场](docs/screenshots/hub-desktop.png)

## 目录

- [立即体验](#立即体验)
- [界面预览](#界面预览)
- [部署到 GitHub Pages](#部署到-github-pages)
- [功能一览](#功能一览)
- [12 个 3D 玩法与 36 关](#12-个-3d-玩法与-36-关)
- [操作方式](#操作方式)
- [学习记录与进度规则](#学习记录与进度规则)
- [体积与媒体策略](#体积与媒体策略)
- [浏览器支持与测试范围](#浏览器支持与测试范围)
- [项目结构](#项目结构)
- [测试](#测试)
- [已知边界与后续迭代](#已知边界与后续迭代)
- [设计文档与依据](#设计文档与依据)

## 立即体验

环境要求：Node.js 20+（当前在 Node 26 与 npm 11 下验证）、现代浏览器。

> ⚠️ **不要直接双击 `app/index.html` 或 `app/dist/index.html`。** 浏览器在 `file://` 协议下会拦截 ES 模块（控制台常见报错：`Access to script at 'file:///.../src/main.ts' from origin 'null' has been blocked by CORS policy`），页面会一直停在“正在布置小岛…”。请使用下面的本地 HTTP 服务，或部署后的 `https://` 地址访问。

```bash
cd app
npm install
npm run dev          # 本地开发：http://localhost:5173/
# 或者先构建、再启动生产预览：
npm run build
npm start            # http://127.0.0.1:4173/ （等同于 npm run preview）
```

其他常用命令：

```bash
cd app
npm run build        # 类型检查 + Vite 构建 + 注入 Service Worker
npm run preview      # http://127.0.0.1:4173/（不强制端口）
npm run start:lan    # 构建后让同一 Wi-Fi 下的手机访问：http://<电脑局域网IP>:4173/
npm run size         # 体积、媒体与相对路径门禁，报告写入 screenshots/size-report.txt
```

**Windows 一键启动：** 直接双击项目根目录的 [`start-xingya.bat`](start-xingya.bat)。它会自动安装依赖（首次）、构建（首次）、启动 `http://127.0.0.1:4173/` 并尝试打开默认浏览器；保持弹出的命令行窗口开启即可，关闭窗口即停止服务。

> 首次进入只需起一个昵称、选一个探索者形象和学段（1–2 / 3–4 / 5–6 年级），勾选“进度只保存在本机”的说明即可。不需要注册或手机号。

### 常见问题：页面一直 loading / 卡在“正在布置小岛…”

1. **先看地址栏协议**：只有 `http://` 或 `https://` 才能运行；`file://` 一定会卡住。若你是双击 `index.html` 打开的，请改用 `npm run dev` / `npm start` / `start-xingya.bat`，或访问已部署的 GitHub Pages 地址。
2. **确认本地服务仍在运行**：终端里应显示 `Local: http://127.0.0.1:4173/` 或 `http://localhost:5173/`，并且不要关闭该终端。若端口被占用，Vite 会自动换端口，请以终端打印的地址为准。
3. **不要打开错的文件**：应访问服务地址，而不是 `app/index.html`、`app/dist/index.html` 或 `src/main.ts`。直接打开时页面现在会显示明确的“请通过本地服务器打开”提示，而不是无限转圈。
4. **浏览器缓存了旧版本**：强制刷新（`Ctrl+F5` / `Cmd+Shift+R`），或尝试无痕窗口；Service Worker 会在新版本安装后清理旧缓存。
5. **仍无法启动**：打开浏览器开发者工具 Console 查看错误；启动失败时应用会显示友好错误与“重新加载”按钮（常见原因是 WebGL2 被禁用，可在 Chrome/Edge 设置中开启“硬件加速”后重启浏览器）。把 Console 报错发来即可继续定位。
6. **手机访问**：手机与电脑连同一 Wi-Fi；运行 `npm run dev` 后用终端打印的 Network 地址，或运行 `npm run start:lan` 后访问 `http://<电脑局域网IP>:4173/`。首次可能需要在 Windows 防火墙中允许 Node.js 访问专用网络。

## 界面预览

| 星芽广场（桌面 1440×900） | 学科地图 |
| --- | --- |
| ![星芽广场](docs/screenshots/hub-desktop.png) | ![学科地图](docs/screenshots/map.png) |
| 创建探索者（首次进入） | 数学场景 · 齿轮工坊 |
| ![创建探索者](docs/screenshots/onboarding.png) | ![数学场景](docs/screenshots/zone-math.png) |
| 汉字积木坊（语文 · 1–2） | 分数披萨店 · 真实切分（数学 · 3–4） |
| ![汉字积木坊](docs/screenshots/game-c01.png) | ![分数披萨店切分](docs/screenshots/m02-cut.png) |
| 分数披萨店 · 同分母比较（选中份数带金色描边） | 分数披萨店 · 关卡结算 |
| ![同分母比较](docs/screenshots/m02-compare.png) | ![关卡结算](docs/screenshots/m02-result.png) |
| 问路小镇（英语 · 5–6） | 光影剧场（科学 · 1–2） |
| ![问路小镇](docs/screenshots/game-e03.png) | ![光影剧场](docs/screenshots/game-s01.png) |
| 手机主城 · WebKit / Safari 引擎（390×844） | 手机分数披萨店 · WebKit / Safari 引擎 |
| ![手机主城](docs/screenshots/hub-mobile.png) | ![手机分数披萨](docs/screenshots/m02-mobile.png) |
| 成长手册 / 家长中心 | 离线状态（Service Worker） |
| ![成长手册](docs/screenshots/handbook.png) | ![离线主城](docs/screenshots/offline-hub.png) |

更多截图见 [`docs/screenshots/`](docs/screenshots/)（含更多玩法、手机横屏等）；端到端测试会自动在 `app/screenshots/smoke/` 生成全部 12 个模板与移动端横竖屏截图，WebKit 检查在 `app/screenshots/safari/` 生成 iPhone 视口截图。全部界面与 3D 场景均为本项目程序化生成。

## 部署到 GitHub Pages

仓库已经包含 [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml)。**不需要** gh-pages 分支，也不需要手工上传 `dist/`。

1. 在 GitHub 新建一个仓库（例如 `xingya-island`）。公开仓库可直接用免费 Pages；私有仓库需要账户支持 Pages。
2. 把本项目的 `main` 分支推上去。
3. 打开仓库 **Settings → Pages → Build and deployment**，把 **Source** 设为 **GitHub Actions**。
4. 打开 **Actions** 页，等待 **Deploy to GitHub Pages** 工作流完成（也可以在 Actions 里手动 `Run workflow`）。首次运行会自动执行 `npm ci`、`npm run build`、`npm run size`，然后把 `app/dist` 发布为 Pages 站点。
5. 访问 `https://<你的用户名>.github.io/<仓库名>/`。

本工作区已初始化本地 `main` 分支并包含首个提交，通常你只需要添加远程仓库并推送：

```bash
git remote add origin https://github.com/<你的用户名>/<仓库名>.git
git push -u origin main
```

如果是在其他目录重新开始，或想自行重建提交历史：

```bash
git init -b main
git add .
git commit -m "feat: 星芽岛 v1.0"
git remote add origin https://github.com/<你的用户名>/<仓库名>.git
git push -u origin main
```

> 首个提交使用中性作者标识 `Xingya Island <xingya@localhost>`；推送前可先设置你自己的 Git 身份并按需 `git commit --amend --reset-author`。

**为什么放在子路径也能用？**

- `vite.config.ts` 的 `base: "./"` 让 `index.html` 引用 `./assets/...`、`./icons/...`、`./manifest.webmanifest`。
- Service Worker 用 `self.registration.scope` 解析预缓存 URL，并在激活时接管当前作用域；在 `/xingya-island/` 这类子路径下同样能离线启动。
- 应用是状态式导航，没有前端路由，不需要 404 回退；导航请求由 Service Worker 返回缓存的 `index.html`。
- 仓库名为 `<用户名>.github.io` 时站点位于域名根目录，上述配置同样适用；自定义域名亦不需要改代码。

如果仓库设置了分支保护或组织策略，允许 `GitHub Actions` 运行并授予 Pages 写权限即可。工作流文件已声明 `pages: write`、`id-token: write` 权限。

> 发布后，每次推送到 `main` 都会重新构建、校验体积并发布。构建产物中的 `sw.js` 版本号来自所有静态文件的内容哈希，新版本安装后会清理旧缓存。

## 功能一览

### 3D 世界与探索

- **星芽广场**：星芽树、花丛、石灯、4 座会呼吸发光的学科门。四个学科门以扇形排布在广场北侧，手机竖屏也能一眼看到全部四个入口。
- **四个学科场景**：
  - 字林书院（语文）：宝塔、银杏、灯笼廊与三座学习站点；
  - 齿轮工坊（数学）：齿轮塔、座钟、木箱与三座学习站点；
  - 回声码头（英语）：灯塔、帆船、彩旗、海鸥与三座学习站点；
  - 万象实验室（科学）：温室、巨型叶、实验台与三座学习站点。
- **可操控角色**：程序化低多边形探索者，行走/待机动画与背包，跟随所选头像配色。
- **多种移动方式**：键盘 `WASD` / 方向键；拖拽画面转视角；点击地面自动寻路；点击学科门/站点自动走过去并触发；触屏虚拟摇杆；场景内数字键 `1–3` 自动走向对应站点。
- **相机**：第三人称跟随，桌面/平板/手机竖屏/手机横屏分别取景；朝向自动看向前方，让学科门和站点保持在可见区域。
- **自动寻路**：以星芽树/喷泉为单一圆形障碍做绕行，点击远处目标不会卡在中央。
- **地图**：随时打开“学科地图”，查看 4 个学科、12 个玩法、完成度与当前所在位置；在广场点“走进某场景”会自动走到学科门，角色亲自穿过门再切换场景。
- **教学卡**：首次进入广场和学科场景时给出对应设备的操作说明；可关闭，之后不再重复弹出。

### 学习闭环

- **任务板**：每个站点有基础 / 进阶 / 挑战三关，完成前一关解锁下一关。显示每关学习目标、轮数、预计时间、完成次数与已获通关星。
- **3D 玩法 + 等价按钮**：每个玩法以 3D 操作为主（真实切分、搭建、连线、移动光源、拼字、点灯、拼词、走路线等），同时在底部面板提供可点击的等价按钮，不依赖精确拖拽，键鼠与触屏都能完成。
- **三级提示**：每轮可请求提示（L1 指向 → L2 规则 → L3 分解示范/高亮），使用提示不会扣奖励或锁关；本轮证据会按“提示后完成”记录。
- **即时反馈**：反馈解释原因而不是只显示红叉；答错通常可调整后重试。
- **学习证据**：每轮记录一次独立完成 / 反馈后改正 / 提示后完成 / 需要再练，以及错误次数与错误标签（如切分不等、取份不符、比较方向错误、运算错误等）。
- **结算**：完成一关后弹出结算卡：3 枚通关星、证据摘要、学习目标与掌握度前后变化、计划复习日期、解锁的下一关。全部学习数据保存在本机。

### 进度、掌握度与成长手册

- **多档案**：最多 4 个本地档案，独立进度、独立世界位置、独立设置；支持新建、切换、删除。
- **IndexedDB 单写者**：档案、进度、关卡、尝试、世界状态、元数据全部保存在本机 IndexedDB；完成一关时用**单个事务**原子写入尝试、进度、关卡和世界状态。
- **掌握度模型**：起始 0.35，使用 EWMA（α = 0.25）按证据加权更新：独立完成 `o=1, w=1`；反馈后改正 `o=0.6, w=1`；提示后完成 `o=0.6, w=0.6`。全部依赖提示的证据最多停在 0.6 左右。
- **等级门槛**：探索中（证据 <3 或掌握度 <0.45）→ 起步 → 稳固（≥0.65、≥3 条证据、≥2 次练习）→ 熟练（≥0.82、≥5 条证据、跨练习且取得“迁移证据”）。挑战关独立完成，或间隔 ≥7 天的复习独立完成，才算迁移证据；一次游戏内表现出色不会直接刷成“熟练”。
- **复习计划**：完成关卡按 `[1, 3, 7, 14, 30]` 天排期；全独立则延长一档，出现提示/改正/未完成则缩短一档；成长手册显示“今日待复习”数量与最近复习日期。
- **成长手册（家长中心）**：通过简单家长验证（7×8）后查看：4 项统计、四学科逐目标进度条与等级、最近 5 次练习、档案切换、声音/语音/减少动态/文字大小、存储用量与持久化状态、导出备份、恢复备份、安装提示、删除当前档案。
- **备份**：导出 JSON 含档案、进度、关卡、尝试、世界位置，并带 SHA-256 校验；导入时校验格式、大小与完整性，作为新档案恢复（重新分配 ID），最多 4 个档案。
- **自动保存**：世界位置、区域、教学卡状态防抖保存；切后台/离开页面时立即保存；结算失败时提供“再试一次保存”而不丢当前完成数据。

### PWA 与离线

- Web App Manifest、192/512 图标、maskable 图标、Apple Touch Icon、主题色与启动背景色。
- Service Worker 按构建内容哈希生成版本，预缓存 `index.html`、CSS/JS、manifest 与所有图标；缓存优先、导航回退到应用外壳；激活时清理旧版本缓存。
- Chromium 支持 `beforeinstallprompt` 安装；iOS 在成长手册中给出“分享 → 添加到主屏幕”的说明；提供了页面内安装引导。
- iOS Safari 对脚本可写存储有 7 天无访问清理策略，应用会请求持久存储（支持时）并提示定期导出备份；**重要学习记录请定期导出**。

### 无障碍与设备适配

- 所有主要交互都有真实 `<button>` 与可见文字；世界内支持键盘移动、交互与数字键快捷前往站点。
- 焦点可见样式；弹窗 `role="dialog"`、`aria-modal`；状态区 `aria-live`；图标按钮带 `aria-label`。
- “减少动态效果”会关闭界面过渡与动画；同时尊重系统 `prefers-reduced-motion`。
- 三档字号（标准 / 115% / 130%）。
- 安全区（刘海、底部 Home 条）适配；手机竖屏、手机横屏、平板、桌面分别布局；触摸设备隐藏键盘提示并显示摇杆。

## 12 个 3D 玩法与 36 关

| 学科 | 模板 | 年级 | 核心 3D 操作 | 关卡主题 |
| --- | --- | --- | --- | --- |
| 语文 | C-01 汉字积木坊 | 1–2 | 从传送带/积木架选偏旁，锁正字方向拼进字槽；指出表意部件并选字义 | 青字族左右拼字 / 包字族左右与上下 / 青包综合挑战 |
| 语文 | C-02 诗词灯阵 | 3–4 | 按诗句顺序点击 3D 灯笼点亮诗句；灯笼按序亮起、荷塘与灯廊氛围 | 五言绝句 / 七言绝句·山河 / 七言绝句·四时 |
| 语文 | C-03 成语飞桥 | 5–6 | 读语境选 3D 桥板，桥板飞入合拢；再选理由说明 | 晨光溪谷 / 云雾峡谷 / 落霞长峡 |
| 数学 | M-01 果园装箱 | 1–2 | 点 3D 树上的果子摘入木箱，多摘可放回；20 以内分合与加减 | 装满箱 / 两箱分一分 / 又摘来又运走 |
| 数学 | M-02 分数披萨店 | 3–4 | 旋转/拖动披萨刀自由切分（不自动吸附，按角度容差判定等分）；取份、比较同分母、同分母加减 | 平均分一分 / 比一比谁更多 / 订单算一算 |
| 数学 | M-03 几何搭建师 | 5–6 | 在 4×4 网格上点击放置/拆除单位立方体，搭长方体；体积与表面积 | 方块小仓库 / 长方体刷漆 / 薄板大挑战 |
| 英语 | E-01 字母回声谷 | 1–2 | 听首音/单词/短指令，点 3D 回声石（图片 + 单词）；语音不可用时文字回退 | 首音回声石 / 单词回声石 / 指令回声石 |
| 英语 | E-02 单词集市 | 3–4 | 按中文词义点 3D 字母牌拼词，可退格/清空/确认；错序定位首个不匹配 | 三字母 / 四字母 / 五字母 |
| 英语 | E-03 问路小镇 | 5–6 | 先选礼貌问句，再听/读路线，在 3D 小镇路口点路牌转向，走到目的地并回应 | 一问一转向 / 路口大挑战 / 小镇指路员 |
| 科学 | S-01 光影剧场 | 1–2 | 移动 3D 灯的位置与远近，观察幕布上的影子大小/左右变化；点“开演”验证 | 让影子变大/变小/移位置 / 影子对比 |
| 科学 | S-02 电路小屋 | 3–4 | 连接电池—开关—灯泡；检测并区分导体/绝缘体；先定位再修复断路 | 点亮小屋 / 导体与绝缘体 / 故障排查 |
| 科学 | S-03 生态补给站 | 5–6 | 按“谁被谁吃”顺序点选生物组成食物链，看连接线与种群条变化；数量变化推理 | 连出食物链 / 补全食物网 / 数量变化 |

每个模板恰好 3 关（基础 / 进阶 / 挑战），每关 3–4 轮；关卡数据、题目与提示均写在模块源码中，方便教研复核与修改。关卡 ID 形如 `c01-m1`、`m02-m3`，全局唯一。

> 教学设计口径：C-01 不旋转、不镜像，不考笔顺；M-02 只做初步认识分数、分数单位、同分母比较与同分母加减，**不把等值分数作为 3–4 掌握目标**，也不自动吸附到正确切法；S-02 不模拟短路，不把绝缘体当坏件；E-01 只评首音听辨与基础词汇，不评字母—音素对应或拼写；问路先问句再路线。完整口径见设计文档。

## 操作方式

| 场景 | 电脑（键鼠） | 手机 / 平板 |
| --- | --- | --- |
| 探索世界 | `WASD` / 方向键移动；拖动画面旋转视角；点击地面自动走；`E` / `Enter` 交互；场景内 `1–3` 自动走向站点 | 左下虚拟摇杆移动；点地面自动走；点学科门 / 站点自动走过去并触发；点屏幕下方“进入/查看”按钮 |
| 返回 / 地图 | 右上“学科地图”“成长手册”；场景内“回到星芽广场”按钮 | 同左，顶部为图标按钮；地图卡片按钮全宽 |
| 小游戏 | 点击 3D 对象直接操作；底部面板按钮提供等价点击路径；右上“提示”可连续升级 L1→L3；左上“退出”二次确认 | 同上，面板会自动换行并在内部滚动；3D 目标位于面板上方 |
| 家长中心 | 右上“成长手册”→ 回答 7×8 进入 | 同左 |

## 学习记录与进度规则

### 存储结构（IndexedDB `xingya` v1）

| 存储 | 主键 | 内容 |
| --- | --- | --- |
| `profiles` | `id` | 昵称、头像、学段、设置、创建/活跃时间 |
| `progress` | `[profileId, objectiveId]` | 掌握度、证据数、独立数、练习次数、等级、最高等级、迁移标记、复习间隔与日期 |
| `missionProgress` | `[profileId, missionId]` | 首通时间、最近完成、尝试次数、最好成绩 |
| `attempts` | `id`（索引 profileId、profileId+completedAt） | 每次完成的证据明细、错误标签、用时、是否独立、提示次数 |
| `world` | `profileId` | 当前区域、位置、朝向、访问过的区域、已看教学卡 |
| `meta` | `key` | 当前档案、最近导出时间、持久存储标记 |
| `dailyStats`、`sessions` | — | 为设计文档中的后续统计/复习会话预留，当前版本尚未写入 |

### 已实现与设计预留

- **已实现**：证据权重、EWMA 掌握度、等级门槛、跨练习计数、挑战关迁移证据、复习日期推演、解锁与通关星、尝试/错误标签、成长手册报告、备份校验、原子结算、自动化保存与失败重试。
- **设计预留但当前版本尚未实现**：独立的“今日复习”任务流（`review` 会话与不发主线星的复习结算）、`dailyStats`/`sessions` 聚合、90 天原始尝试归档、星芽树随掌握度生长、尝试记录 90 天自动裁剪、学习数据 5 MiB 上限的自动归档裁剪。当前所有数据规模都很小（示例流程约几十 KB），不会触及上限。
- 家长验证是简单的本地防误入，不是安全边界；任何能操作设备的人都可以打开家长中心。

## 体积与媒体策略

当前构建（`npm run size` 实测，gzip level 9）：

| 指标 | 实测 | 设计预算 |
| --- | --- | --- |
| 首屏（HTML + 入口 JS/CSS + manifest，gzip） | 约 320.6 KiB | ≤ 4.0 MiB |
| 全量 gzip 传输 | 约 487.0 KiB | ≤ 24.0 MiB |
| 资源预缓存（原始字节，10 项） | 约 1.29 MiB | ≤ 32.0 MiB |
| 单文件最大 | 约 1.03 MiB（含 Three.js 的入口 JS） | ≤ 4.5 MiB |
| 视频文件 / `<video>` / `<iframe>` | 0 | 0 |
| 音频、字体等媒体下载 | 0 | 0（短音效 Web Audio 合成，语音用设备 TTS） |
| Source map | 0 | 0 |

完整报告见 [`docs/test-reports/size-report.txt`](docs/test-reports/size-report.txt)（运行后同时写入 `app/screenshots/size-report.txt`）。`npm run size` 在任一硬门禁失败时返回非零退出码；CI 会运行该命令。

> 所有美术资产都是运行时程序化生成：Three.js 几何体、Canvas 文字贴图、纯 CSS 纹理与内联 SVG 图标。没有下载模型、图片、音频、字体或第三方 CDN 脚本。唯一运行时依赖 Three.js 被完整打包进入口 JS，因此离线时无需任何外部请求。

## 浏览器支持与测试范围

| 环境 | 支持 | 本次验证 |
| --- | --- | --- |
| 桌面 Chromium（Chrome / Edge 等） | ✅ | ✅ 自动化完整流程（1366×768，真实 Chromium） |
| Android 浏览器（Chrome / 系统 WebView / 国产 Chromium 内核） | ✅ | ✅ Chromium 移动模拟（390×844 触屏、844×390 横屏）+ 触屏布局专项；**未做 Android 真机测试** |
| iOS Safari（15.4+） | ✅（按 iOS 兼容写法） | ✅ Playwright WebKit 18.2（Safari 引擎）在 iPhone 390×844 视口通过 **16 项检查**（含完整 M-02 基础关、IndexedDB 刷新保留、家长中心）；⚠️ **未做 iPhone 真机测试**，请发布前按下方清单在 Safari 真机过一遍 |
| Firefox 桌面 | ✅（使用标准 WebGL2/IndexedDB/Service Worker） | ⚠️ 未在本次自动化中覆盖 |
| 旧浏览器 / 无 WebGL2 | ❌ 会显示启动失败提示与重试按钮 | 启动失败引导已实现 |

**必须满足**：WebGL2（启用硬件加速）、IndexedDB、Service Worker（离线）；`speechSynthesis` 为可选项，缺失时英语听说类游戏自动显示文字回退，不影响完成。

### 发布前 iOS / Android 真机复核清单

1. 在 iPhone Safari 打开 Pages 地址，创建档案并进入主城，确认竖屏能看到四个学科门；拖动左下摇杆与点地面都能移动。
2. 打开任一游戏，确认底部面板可滚动、3D 主体不被遮挡；横屏时面板不溢出。
3. 英语 E-01/E-03 点击“再听一遍”，确认设备有可用英文语音；若无语音，点“看文字提示”仍可完成。
4. 完成一关后刷新页面，确认进度还在；退出游戏再进，确认档案仍在。
5. 用“分享 → 添加到主屏幕”安装，断开网络后从桌面图标启动，确认可进入游戏。
6. 在成长手册中导出备份；清除网站数据或换设备后导入恢复。
7. Android Chrome 额外确认“安装应用”提示与返回手势；部分国产浏览器不支持 PWA 安装时，仍可按普通网页使用。

### 本次自动化实际覆盖

见 [测试](#测试)、[`docs/test-reports/e2e-chromium.md`](docs/test-reports/e2e-chromium.md) 与 [`docs/test-reports/webkit-iphone.md`](docs/test-reports/webkit-iphone.md)；运行测试后报告同时写入 `app/screenshots/smoke/` 与 `app/screenshots/safari/`。

- 桌面 Chromium：创建档案、主城移动、地图自动前往学科、全部 12 个模板启动/提示/退出、M-02 基础关完整通关（含错误切分→重切→改正）、进阶关解锁与同分母比较、错误比较反馈、中途退出不保存、刷新恢复位置与进度、家长验证、成长手册、导出 + 校验、导入恢复为新档案、切换档案、Service Worker 预缓存、断网刷新、断网进入玩法。
- 移动视口（Chromium 触屏模拟）：创建档案、竖屏主城、虚拟摇杆拖动移动、地图四学科、任务板、M-02 切分与取份、横屏游戏与主城布局、无横向溢出检查。
- WebKit（Safari 引擎，iPhone 390×844 视口）：创建档案、主城、触屏引导、虚拟摇杆、地图、M-02 三关基础关完整通关（含结算三星）、刷新后 IndexedDB 保留、家长验证与成长手册、无控制台异常。

## 项目结构

```text
.
├─ app/                              # 可运行产品（Vite + TypeScript + Three.js）
│  ├─ index.html                     # 应用外壳（引导页、主城 HUD、游戏 HUD、弹窗、toast）
│  ├─ public/
│  │  ├─ manifest.webmanifest        # PWA 清单（相对 start_url/scope）
│  │  ├─ sw.js                       # Service Worker 模板（构建时注入版本与预缓存表）
│  │  ├─ icons/                      # 192/512/maskable/Apple Touch 图标与 logo.svg
│  │  └─ .nojekyll                   # GitHub Pages 原样发布
│  ├─ scripts/
│  │  ├─ build-sw.mjs                # 扫描 dist 生成版本化 sw.js 与 build-info.json
│  │  ├─ size-report.mjs             # 体积/媒体/相对路径/预缓存门禁
│  │  └─ smoke.mjs                   # 端到端自动化（见“测试”）
│  ├─ src/
│  │  ├─ app.ts                      # 应用控制器：启动、档案、场景切换、弹窗、结算、家长中心
│  │  ├─ main.ts                     # 入口与 Service Worker 注册
│  │  ├─ styles.css                  # 全部界面样式与响应式规则
│  │  ├─ core/
│  │  │  ├─ types.ts / content.ts    # 数据模型与 12 模板/目标/学科配置
│  │  │  ├─ learning.ts              # 证据、掌握度、等级、复习排期
│  │  │  ├─ db.ts                    # IndexedDB、原子结算、备份校验与导入
│  │  │  ├─ stage.ts                 # 共享 WebGL 渲染器与质量分级
│  │  │  ├─ audio.ts                 # Web Audio 合成音效 + 语音合成
│  │  │  └─ util.ts
│  │  ├─ world/
│  │  │  ├─ world.ts                 # 主城/四学科场景、角色、相机、输入与寻路
│  │  │  ├─ art.ts                   # 程序化建筑、植被、地标、灯光
│  │  │  └─ character.ts             # 低多边形探索者模型与行走动画
│  │  ├─ games/
│  │  │  ├─ kit.ts / host.ts         # 游戏基类、工具、HUD、证据与提示契约
│  │  │  ├─ GAME_DEV_GUIDE.md        # 玩法模块开发约定
│  │  │  ├─ chinese.ts               # C-01 / C-02 / C-03
│  │  │  ├─ math.ts                  # M-01 / M-03
│  │  │  ├─ fraction-pizza.ts        # M-02 分数披萨店（真实切分/比较/加减）
│  │  │  ├─ english.ts               # E-01 / E-02 / E-03
│  │  │  ├─ science.ts               # S-01 / S-02 / S-03
│  │  │  └─ index.ts                 # 注册表与关卡查询
│  │  └─ ui/icons.ts                 # 内联 SVG 图标与品牌标志
│  ├─ screenshots/
│  │  ├─ size-report.txt             # 最近一次体积报告
│  │  └─ smoke/                      # 冒烟截图、报告与备份样本（运行时生成）
│  ├─ package.json / package-lock.json / tsconfig.json / vite.config.ts
│  └─ scripts/smoke.mjs
├─ docs/screenshots/                 # README 引用的精选截图
├─ docs/test-reports/                # Chromium / WebKit 测试报告与体积报告（已提交）
├─ design/                           # 设计文档源文件（Markdown、生成脚本、图表）
├─ .github/workflows/deploy.yml      # GitHub Pages 自动部署
├─ start-xingya.bat                  # Windows 一键启动本地预览（自动安装/构建/打开浏览器）
├─ 星芽岛_小学生娱乐学习平台_设计文档_v1.0.docx
├─ 星芽岛_小学生娱乐学习平台_设计文档_v1.0.pdf
└─ README.md
```

## 测试

### 端到端冒烟

```bash
cd app
npm run build
npm run test:e2e
```

`scripts/smoke.mjs` 会：

1. 启动本地静态服务器，把 `dist/` 挂在 `/xingya-test/` 子路径下（模拟 GitHub Pages 项目站），并校验 Service Worker 作用域。
2. 在真实 Chromium 中运行桌面端完整闭环与移动端布局检查；测试结束后把截图、`report.json`、`REPORT.md` 写入 `app/screenshots/smoke/`。
3. 任一断言失败或出现控制台错误时返回非零退出码。

**浏览器准备**：脚本会依次尝试环境变量 `PLAYWRIGHT_CHROMIUM_EXECUTABLE`、`CHROME_PATH`、本机 Chrome/Edge，以及 Playwright 自带的 Chromium。如都没有：

```bash
cd app
npx playwright install chromium
```

也可以指定本机浏览器：

```powershell
$env:PLAYWRIGHT_CHROMIUM_EXECUTABLE = "C:\Program Files\Google\Chrome\Application\chrome.exe"
npm run test:e2e
```

> 无头软件渲染（SwiftShader）下帧率较低，自动寻路等按游戏时间推进的步骤会明显慢于真机；脚本已给这些步骤留出较长等待。

### 体积与策略门禁

```bash
cd app
npm run build
npm run size
```

检查首屏/全量/缓存/单文件预算、视频与音视频/字体下载、source map、相对资源路径、`<video>/<iframe>`、Service Worker 预缓存注入。任何一项失败都会让命令失败，GitHub Actions 中也会执行。

### Safari / WebKit 引擎检查（可选）

```bash
cd app
npm run build
npx playwright install webkit     # 或设置 PLAYWRIGHT_WEBKIT_EXECUTABLE
npm run test:safari
```

`scripts/safari-check.mjs` 使用 Playwright WebKit 在 iPhone 390×844 触屏视口下验证创建档案、主城、虚拟摇杆、地图、分数披萨基础关完整通关、IndexedDB 刷新保留、家长验证与成长手册，并把截图与报告写入 `app/screenshots/safari/`。它用于补充 iOS Safari 兼容性证据，**不能替代 iPhone 真机测试**（无法覆盖真机语音、安装到主屏幕与系统存储回收行为）。

### 本次验证记录

环境：Windows、Node.js 26.15.1、npm 11.21.3；无头软件 WebGL（SwiftShader）。测试日期 2026-12-30。

| 验证 | 命令 / 引擎 | 结果 |
| --- | --- | --- |
| 体积与资源策略 | `npm run size`（最终构建） | **10 / 10 项通过**：首屏 gzip 320.6 KiB、全量 gzip 487.0 KiB、预缓存原始字节 1294.5 KiB（SW 预缓存 10 项）、单文件最大 1053.6 KiB；无视频/音频/字体下载、无 source map、无 `<video>/<iframe>`、资源全为相对路径、SW 版本与预缓存已注入 |
| Chromium 端到端 | `npm run test:e2e`（Chromium 131.0.6778.33，模拟 GitHub Pages 子路径 `/xingya-test/`） | **126 / 126 项通过**，用时 228 秒：桌面 1366×768 全流程（含全部 12 模板启动/提示/退出、M-02 基础关含错误重切、进阶关解锁与比较、刷新恢复、家长验证、成长手册、导出/导入、档案切换、SW 预缓存、断网刷新与断网进玩法）+ 移动 390×844（摇杆、地图、任务板、M-02 切分取份）+ 横屏 844×390；无 console.error / 未捕获异常 |
| WebKit / Safari 引擎 | `npm run test:safari`（WebKit 18.2，iPhone 390×844 触屏 + iPhone UA） | **16 / 16 项通过**：创建档案、WebGL 主城、触摸引导、摇杆移动、地图、M-02 基础关完整通关（三星结算）、IndexedDB 刷新保留、家长中心/成长手册；无 console 错误 |
| 12 模板巡查 | 开发期巡查 + `npm run test:e2e` 自动覆盖 | 12/12 模板进入第 1 关、DOM 面板渲染、L1 提示显示、退出二次确认均正常，无控制台错误；自动化截图见 `app/screenshots/smoke/` |
| M-02 三关完整流程 | 开发期额外自动化（基础 / 进阶 / 挑战各 3 轮） | 9 轮全部通过（含错误→改正路径）；解锁链 `m1 → m2 → m3`；掌握度 35% → 86%，练习次数 3、独立证据 6，等级到达“熟练”；错误标签 `切分不等`、`比较方向错误`、`运算错误` 均正确写入尝试记录 |

完整逐项清单与截图索引：

- [Chromium E2E 报告（126 项）](docs/test-reports/e2e-chromium.md) · [原始 JSON](docs/test-reports/e2e-chromium.json)
- [WebKit / Safari 引擎 iPhone 视口报告（16 项）](docs/test-reports/webkit-iphone.md)
- [体积与资源策略报告](docs/test-reports/size-report.txt)

> 说明：自动化在无头软件渲染下运行，帧率明显低于真机；自动寻路、长按移动等按游戏时间推进的步骤因此耗时更长。真机上的移动与动画会更流畅。WebKit 由 Playwright 提供，运行在 Windows 上，不等同于真实 iOS 设备；真机清单见上文。

## 已知边界与后续迭代

- **范围是“可玩基线”**：v1.0 覆盖四科 × 三学段 × 12 模板 × 3 关 = 36 关，不是全教材题库；题目为内置的少量代表性变式，用于验证学习闭环与 3D 玩法。
- **无云同步 / 无教师端 / 无账号**：数据只在本机。换设备或清除站点数据前请导出备份。
- **没有独立复习任务入口**：复习日期与待复习统计已实现；把到期目标自动组成复习会话（`review=true`，不发主线星）留待下一迭代。
- **统计聚合与自动归档未启用**：`dailyStats`、`sessions` 与 90 天裁剪是设计预留；成长手册的最近练习直接读取 `attempts`。
- **星芽树为场景地标**：不随掌握度改变外观；等级与进度在成长手册中呈现。
- **语音依赖设备**：`speechSynthesis` 的英文音色与可用性取决于浏览器/系统；没有语音时游戏自动显示文字回退，不影响完成。音效为合成音，没有背景音乐。
- **家长验证是防误入而非安全机制**。
- **iOS 真机、Android 真机与 Firefox 未在本次自动化中实测**；布局已按 iOS 安全区、触屏与 WebKit 兼容实践编写，但发布前应完成上文真机清单。
- **真实硬件性能**：在部分低端设备上会自动切到低质量渲染（关闭抗锯齿/阴影、降低像素比）；如遇掉帧可关闭其他应用或减少动态效果。
- **游戏内 3D 点选坐标与布局**在桌面 1280–1366 宽、手机 390×844 与 844×390 下已验证；其他极端宽高比（如折叠屏内屏）建议目检。

## 设计文档与依据

产品与系统设计已整理为 60 页文档（目录页码已核对，含 5 张原创示意图、数据结构示例、范围边界、验收标准、20 周排期与风险登记）：

- [设计文档（Word 可编辑版）](<星芽岛_小学生娱乐学习平台_设计文档_v1.0.docx>)
- [设计文档（PDF 定稿版）](<星芽岛_小学生娱乐学习平台_设计文档_v1.0.pdf>)
- [设计文档源文件与重建说明](<design/README.md>)

设计与实现中的教育口径参考了[教育部《义务教育课程方案和课程标准（2022年版）》](http://www.moe.gov.cn/srcsite/A26/s8001/202204/t20220420_619921.html)；iOS 存储策略参考 [WebKit 官方说明](https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/)。完整参考文献见设计文档附录 D。

## 第三方与内容声明

- 运行时依赖 [Three.js](https://threejs.org/)（MIT License），其余为原创代码与浏览器原生 API。
- 场景、角色、道具、图标、插画与界面全部由本项目程序化生成或手写 CSS/SVG，未使用第三方图片或 3D 模型。
- 古诗文使用公版文本；字词、成语、英语词汇与科学题目为原创教学示例。
- 音效由 Web Audio 振荡器实时合成；语音由浏览器/操作系统自带语音服务提供，不随项目分发音频文件。

---

**星芽岛 v1.0** · 让每一次动手，都成为看得见的学习证据。
