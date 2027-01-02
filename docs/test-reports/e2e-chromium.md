# 星芽岛 E2E smoke 报告

- 时间：2027-01-02T04:28:32.051Z → 2027-01-02T04:32:46.254Z（254 秒）
- 浏览器：Chromium 131.0.6778.33
- 测试地址：http://127.0.0.1:49376/xingya-test/（模拟 GitHub Pages 项目子路径）
- 结果：**145 / 145 通过**

## 检查项

| 结果 | 检查项 | 详情 |
| --- | --- | --- |
| ✅ PASS | 桌面：首次打开显示创建档案页 |  |
| ✅ PASS | 桌面：WebGL2 画布就绪 |  |
| ✅ PASS | 创建档案：保存并进入主城 |  |
| ✅ PASS | 主城：首次出现操作引导 |  |
| ✅ PASS | 主城：主角为 Blender 导出的 SkinnedMesh（≤24 骨） | source=blender, character=fox, triangles=21794, bones=23, meshes=explorer-body+explorer-outline |
| ✅ PASS | 主城：世界与角色采用卡通渲染 | toon materials=145, character toon=true |
| ✅ PASS | 主城：水面波纹与岸边细节已加入 | {"water-ripples":true,"rowboat":true,"shore-reeds":true,"koi":true,"fireflies":true,"butterfly":true} |
| ✅ PASS | 主城：四个学科门 |  |
| ✅ PASS | 扩张后的岛屿：可探索地面半径为原来的 2 倍，外圈环路已生成 | groundR=25.45, metrics={"zone":"hub","islandRadius":25.8,"walkRadius":24.75,"npcCount":7} |
| ✅ PASS | 主城：7 位随机伙伴，名字与角色不重复，出生点附近有 2 位 | 豆豆·风筝手 / 布丁·故事姐姐 / 阿星·岛民向导 / 花卷·小厨师 / 小柚·邮差 / 小鹿·星象迷 / 云朵·花匠 |
| ✅ PASS | 随机伙伴：自动走近后开启多句对话 | 豆豆 · 第 1 / 3 句 · 我沿着外圈小路放了一上午风筝，走到哪儿，风就跟到 |
| ✅ PASS | 伙伴对话：可逐句继续并在最后一句关闭 | 我沿着外圈小路放了一上午 / 小岛变大以后，能跑的地方 / 等它歇够了，我带它去看四 |
| ✅ PASS | 伙伴对话：靠近后按 E 可再次交谈并轮换台词 | 哇，今天的风正好！快看，我的风筝飞过外圈小路啦！ |
| ✅ PASS | 跳跃：空格起跳、离地高度与姿态叠加生效并正常落地 | 峰值 0.81，拉伸 1.055，落地 y=0.000，count=1 |
| ✅ PASS | 主城：W 键移动探索者 | -3.70,7.79 → -3.70,7.17 |
| ✅ PASS | 角色切换：提供四套 Blender 角色，当前项唯一 |  |
| ✅ PASS | 角色切换：立即替换为星芽小岛灵并恢复交互 | {"avatar":"sprout","characterId":"sprout","source":"blender","bones":22,"modalClosed":true,"inputEnabled":true,"currentH |
| ✅ PASS | 学科地图：四张学科卡 |  |
| ✅ PASS | 学科地图：显示 12 个玩法 |  |
| ✅ PASS | 地图前往：探索者自动走进齿轮工坊 |  |
| ✅ PASS | 学科场景：三个站点（含 3D 出口） |  |
| ✅ PASS | 学科场景：回到广场入口可交互 |  |
| ✅ PASS | 数学场景：也有 4 位随机伙伴，且全岛昵称不重复 | 小北·图形设计师 / 乐乐·装箱小能手 / 泡芙·披萨小师傅 / 可可·齿轮小助手 |
| ✅ PASS | c01：任务板有 3 关 | 汉字积木坊 |
| ✅ PASS | c01：进入「汉字积木坊」 | 0 / 4 轮 |
| ✅ PASS | c01：游戏 DOM 面板已渲染 |  |
| ✅ PASS | c01：三级提示系统可用（当前 L1） | 提示 1/3 · 指向 先读句子，想想这个字的意思：水很干净、很清澈。再把和这个意思 |
| ✅ PASS | c01：退出前二次确认 |  |
| ✅ PASS | c02：任务板有 3 关 | 诗词灯阵 |
| ✅ PASS | c02：进入「诗词灯阵」 | 0 / 4 轮 |
| ✅ PASS | c02：游戏 DOM 面板已渲染 |  |
| ✅ PASS | c02：三级提示系统可用（当前 L1） | 提示 1/3 · 指向 第一句从“春眠”写起：春天睡觉，不知不觉天就亮了。哪盏灯上写 |
| ✅ PASS | c02：退出前二次确认 |  |
| ✅ PASS | c03：任务板有 3 关 | 成语飞桥 |
| ✅ PASS | c03：进入「成语飞桥」 | 0 / 3 轮 |
| ✅ PASS | c03：游戏 DOM 面板已渲染 |  |
| ✅ PASS | c03：三级提示系统可用（当前 L1） | 提示 1/3 · 指向 先找句子里的关键词：“每天坚持”“整整一个月没有间断”。 |
| ✅ PASS | c03：退出前二次确认 |  |
| ✅ PASS | m01：任务板有 3 关 | 果园装箱 |
| ✅ PASS | m01：进入「果园装箱」 | 0 / 3 轮 |
| ✅ PASS | m01：游戏 DOM 面板已渲染 |  |
| ✅ PASS | m01：三级提示系统可用（当前 L1） | 提示 1/3 · 指向 看看木牌：箱子要装 6 个。再数一数树上的果子，一颗一颗摘进 |
| ✅ PASS | m01：退出前二次确认 |  |
| ✅ PASS | m02：任务板有 3 关 | 分数披萨店 |
| ✅ PASS | m02：进入「分数披萨店」 | 0 / 3 轮 |
| ✅ PASS | m02：游戏 DOM 面板已渲染 |  |
| ✅ PASS | m02：三级提示系统可用（当前 L1） | 提示 1/3 · 指向 订单要 2 等份。先想一想：360° 平均分成 2 份，每份 |
| ✅ PASS | m02：退出前二次确认 |  |
| ✅ PASS | m03：任务板有 3 关 | 几何搭建师 |
| ✅ PASS | m03：进入「几何搭建师」 | 0 / 3 轮 |
| ✅ PASS | m03：游戏 DOM 面板已渲染 |  |
| ✅ PASS | m03：三级提示系统可用（当前 L1） | 提示 1/3 · 指向 看看蓝图：长 2、宽 2、高 2。先用“放置方块”铺满第一层 |
| ✅ PASS | m03：退出前二次确认 |  |
| ✅ PASS | e01：任务板有 3 关 | 字母回声谷 |
| ✅ PASS | e01：进入「字母回声谷」 | 0 / 3 轮 |
| ✅ PASS | e01：游戏 DOM 面板已渲染 |  |
| ✅ PASS | e01：三级提示系统可用（当前 L1） | 提示 1/3 · 指向 再听一遍，注意 ball 开头的第一个声音，它是 /b/。 |
| ✅ PASS | e01：退出前二次确认 |  |
| ✅ PASS | e02：任务板有 3 关 | 单词集市 |
| ✅ PASS | e02：进入「单词集市」 | 0 / 4 轮 |
| ✅ PASS | e02：游戏 DOM 面板已渲染 |  |
| ✅ PASS | e02：三级提示系统可用（当前 L1） | 提示 1/3 · 指向 先听一听单词的发音，再看看招牌上的空格：从左到右，一个字母一 |
| ✅ PASS | e02：退出前二次确认 |  |
| ✅ PASS | e03：任务板有 3 关 | 问路小镇 |
| ✅ PASS | e03：进入「问路小镇」 | 0 / 3 轮 |
| ✅ PASS | e03：游戏 DOM 面板已渲染 |  |
| ✅ PASS | e03：三级提示系统可用（当前 L1） | 提示 1/3 · 指向 目的地是 bakery（面包店）。礼貌的问句要先说 Excu |
| ✅ PASS | e03：退出前二次确认 |  |
| ✅ PASS | s01：任务板有 3 关 | 光影剧场 |
| ✅ PASS | s01：进入「光影剧场」 | 0 / 3 轮 |
| ✅ PASS | s01：游戏 DOM 面板已渲染 |  |
| ✅ PASS | s01：三级提示系统可用（当前 L1） | 提示 1/3 · 指向 灯离小兔越近，影子就越大。试试“灯靠近小兔”。 |
| ✅ PASS | s01：退出前二次确认 |  |
| ✅ PASS | s02：任务板有 3 关 | 电路小屋 |
| ✅ PASS | s02：进入「电路小屋」 | 0 / 3 轮 |
| ✅ PASS | s02：游戏 DOM 面板已渲染 |  |
| ✅ PASS | s02：三级提示系统可用（当前 L1） | 提示 1/3 · 指向 找一找还空着的导线：电池的“＋”端和开关左端的两个金色端点还 |
| ✅ PASS | s02：退出前二次确认 |  |
| ✅ PASS | s03：任务板有 3 关 | 生态补给站 |
| ✅ PASS | s03：进入「生态补给站」 | 0 / 3 轮 |
| ✅ PASS | s03：游戏 DOM 面板已渲染 |  |
| ✅ PASS | s03：三级提示系统可用（当前 L1） | 提示 1/3 · 指向 先找找谁是不吃别的生物的“生产者”，从它开始点。 |
| ✅ PASS | s03：退出前二次确认 |  |
| ✅ PASS | 全部 12 个模板都能在真实 App 中启动并退出 |  |
| ✅ PASS | 中途退出不产生学习记录 |  |
| ✅ PASS | M-02：基础关已解锁 |  |
| ✅ PASS | M-02：不平均的切分被真实判定（非自动吸附） | {"round":"cut","phase":"cut","cuts":[120],"knifeAngle":120,"locked":false,"errors":1} |
| ✅ PASS | M-02：不等分给出角度反馈与重切引导 | 还不太平均：最大的一块约 240°，最小的一块约 120°，每块应接近 180°。点“重切”再来 |
| ✅ PASS | M-02：重切到 180° 被判定为平均二分 | {"round":"cut","phase":"serve","cuts":[180],"knifeAngle":180,"locked":false,"errors":1} |
| ✅ PASS | M-02：第 1 轮完成（反馈后改正） |  |
| ✅ PASS | M-02：三等分核验通过 | {"round":"cut","phase":"serve","cuts":[120,240],"knifeAngle":240,"locked":false,"errors":0} |
| ✅ PASS | M-02：四等分核验通过 | {"round":"cut","phase":"serve","cuts":[90,180,270],"knifeAngle":270,"locked":false,"errors":0} |
| ✅ PASS | M-02：完成结算弹窗 |  |
| ✅ PASS | M-02：三星与解锁提示 |  |
| ✅ PASS | M-02：证据摘要为 独立2 + 改正1 | 数学 · 齿轮工坊 · 基础 分数披萨店 · 完成！  平均分一分 · 获得的 3 枚通关星已记入成长手册  本轮学习证据 独立完成 2 次 · 反馈后改正 1 次 使用提示或重试也没关系，你完成了这次练习。 本轮尝试中 |
| ✅ PASS | M-02：IndexedDB 已保存关卡与证据 | [{"id":"math.g34.fraction.intro","evidence":3,"sessions":1,"mastery":0.6695,"level":"起步"}] |
| ✅ PASS | M-02：错误标签被记录 | [{"mission":"m02-m1","errors":1,"independent":false,"tags":["切分不等"]}] |
| ✅ PASS | M-02：掌握度按证据更新且未一次刷满 | 0.6695 |
| ✅ PASS | M-02：完成基础关后进阶关解锁 |  |
| ✅ PASS | M-02：比较方向错误被反馈 | 你选了“右边多”，再数一数：左边 3 块、右边 2 块，每块都是 1/4，所以应该是“左边多”。 |
| ✅ PASS | M-02：比较正确后进入下一轮 | 1 / 3 轮 |
| ✅ PASS | 中途退出不保存未完成关卡 |  |
| ✅ PASS | 刷新：仍是原档案 |  |
| ✅ PASS | 刷新：进度保留，未完成关不出现 | ["m02-m1"] |
| ✅ PASS | 刷新：回到数学场景 | math |
| ✅ PASS | 刷新：切换后的 Blender 角色与选择保留 | {"avatar":"sprout","characterId":"sprout","source":"blender"} |
| ✅ PASS | 家长验证：错误答案被拦截 |  |
| ✅ PASS | 成长手册：四学科报告 |  |
| ✅ PASS | 成长手册：统计卡与最近练习 |  |
| ✅ PASS | 成长手册：显示分数披萨目标进度 | 文 语文 · 字林书院  识字 · 古诗 · 成语  不到 1 分钟 · 完成 0 次练习 形旁表意与拼字 汉字积木坊 · 1–2 年级 0% 探索中 古诗顺序与意象 诗词灯阵 · 3–4 年级 0% |
| ✅ PASS | 导出：文件名与 JSON 格式 | xingya-backup-小探索者-202701020431.json |
| ✅ PASS | 导出：带 SHA-256 校验与完整数据 |  |
| ✅ PASS | 导入：校验通过并恢复为新档案 | 1 → 2 |
| ✅ PASS | 导入：学习进度随备份恢复 | 备份已恢复为新档案“小探索者”。 |
| ✅ PASS | 成长手册：列出两个本地档案 |  |
| ✅ PASS | 档案切换：回到原档案并关闭弹窗 |  |
| ✅ PASS | 导出提示：记录最近导出时间 | lastExportAt |
| ✅ PASS | Service Worker：已激活并接管页面 | {"active":"activated","controller":true} |
| ✅ PASS | Service Worker：作用域匹配 GitHub Pages 子路径 | http://127.0.0.1:49376/xingya-test/ |
| ✅ PASS | Service Worker：版本化预缓存完整 | 22 项 / xingya-shell-4def641927df |
| ✅ PASS | 离线：断网刷新仍从缓存启动 | {"online":false,"bootHidden":true} |
| ✅ PASS | 离线：本机档案与进度可用 | ["m02-m1"] |
| ✅ PASS | 离线：无网络也能进入 3D 玩法 |  |
| ✅ PASS | 移动端创建档案页：无横向溢出 | 390/390 |
| ✅ PASS | 移动端：移动端点按友好的表单 |  |
| ✅ PASS | 移动端：触发触摸版引导 | 拖动左下角的摇杆在广场上走动，点地面也能自动走过去。走到发光的学科门进入 |
| ✅ PASS | 移动端：区域横幅不遮挡教学卡，消失后引导恢复 | {"ribbonDuring":{"tutorialVisible":false,"ribbonVisible":true,"overlap":0,"tutorialSeen":false},"ribbonAfter":{"tutorial |
| ✅ PASS | 移动端：显示虚拟摇杆与触摸提示 |  |
| ✅ PASS | 移动端：显示可点击的跳跃按钮 |  |
| ✅ PASS | 移动端主城：无横向溢出 | 390/390 |
| ✅ PASS | 移动端：点击跳跃按钮能起跳并落地 | 峰值 0.81 |
| ✅ PASS | 移动端：拖动虚拟摇杆可移动角色 | 0.00,8.20 → 0.00,5.94 |
| ✅ PASS | 移动端：伙伴对话弹窗适配 390 宽屏且按钮可点 | {"sw":390,"iw":390,"cardLeft":10,"cardRight":380,"bubbleWidth":336,"nextHeight":46,"line":"手机小探索者，你来得正好，帮我扶一下灯笼骨架。"} |
| ✅ PASS | 移动端：伙伴对话可完整读完并关闭 |  |
| ✅ PASS | 移动端：地图四学科完整列出 |  |
| ✅ PASS | 移动端学科地图：无横向溢出 | 390/390 |
| ✅ PASS | 移动端：长弹窗滚动后关闭按钮仍固定可见 | {"scrolled":true,"closeTop":25,"closeBottom":65,"closeRight":365,"cardBottom":834,"vw":390,"vh":844} |
| ✅ PASS | 移动端：任务板可用 |  |
| ✅ PASS | 移动端：游戏中底部面板在视口内 |  |
| ✅ PASS | 移动端：游戏面板无横向溢出 | {"sw":372,"cw":372} |
| ✅ PASS | 移动端：完成一轮并进入第二轮 | 1 / 3 轮 |
| ✅ PASS | 横屏：游戏面板不超出视口且留有 3D 区域 | {"rootTop":189,"rootBottom":384,"topBottom":56,"ih":390,"iw":844,"sw":844} |
| ✅ PASS | 横屏：主城摇杆、跳跃与返回按钮可见 |  |
| ✅ PASS | 移动横屏主城：无横向溢出 | 844/844 |
| ✅ PASS | 全程无 console.error 或未捕获异常 |  |

## 已启动的模板

| 模板 | 名称 | 关卡数 | 首关轮数 | L1 提示摘要 |
| --- | --- | --- | --- | --- |
| c01 | 汉字积木坊 | 3 | 0 / 4 轮 | 提示 1/3 · 指向 先读句子，想想这个字的意思：水很干净、很清澈。再把和这个意思有关的偏旁放进发光的字槽。 |
| c02 | 诗词灯阵 | 3 | 0 / 4 轮 | 提示 1/3 · 指向 第一句从“春眠”写起：春天睡觉，不知不觉天就亮了。哪盏灯上写着“不觉晓”？ |
| c03 | 成语飞桥 | 3 | 0 / 3 轮 | 提示 1/3 · 指向 先找句子里的关键词：“每天坚持”“整整一个月没有间断”。 |
| m01 | 果园装箱 | 3 | 0 / 3 轮 | 提示 1/3 · 指向 看看木牌：箱子要装 6 个。再数一数树上的果子，一颗一颗摘进箱子。 |
| m02 | 分数披萨店 | 3 | 0 / 3 轮 | 提示 1/3 · 指向 订单要 2 等份。先想一想：360° 平均分成 2 份，每份应该是多少度？ |
| m03 | 几何搭建师 | 3 | 0 / 3 轮 | 提示 1/3 · 指向 看看蓝图：长 2、宽 2、高 2。先用“放置方块”铺满第一层。 |
| e01 | 字母回声谷 | 3 | 0 / 3 轮 | 提示 1/3 · 指向 再听一遍，注意 ball 开头的第一个声音，它是 /b/。 |
| e02 | 单词集市 | 3 | 0 / 4 轮 | 提示 1/3 · 指向 先听一听单词的发音，再看看招牌上的空格：从左到右，一个字母一个字母地拼。 |
| e03 | 问路小镇 | 3 | 0 / 3 轮 | 提示 1/3 · 指向 目的地是 bakery（面包店）。礼貌的问句要先说 Excuse me，再说 where is the ...。 |
| s01 | 光影剧场 | 3 | 0 / 3 轮 | 提示 1/3 · 指向 灯离小兔越近，影子就越大。试试“灯靠近小兔”。 |
| s02 | 电路小屋 | 3 | 0 / 3 轮 | 提示 1/3 · 指向 找一找还空着的导线：电池的“＋”端和开关左端的两个金色端点还没连上。 |
| s03 | 生态补给站 | 3 | 0 / 3 轮 | 提示 1/3 · 指向 先找找谁是不吃别的生物的“生产者”，从它开始点。 |

## 截图

- 01-desktop-onboarding.png
- 02-desktop-hub-tutorial.png
- 03-desktop-npc-dialogue.png
- 04-desktop-jump.png
- 05-desktop-hub.png
- 06-desktop-character-switch.png
- 07-desktop-hub-sprout.png
- 08-desktop-map.png
- 09-desktop-math-zone.png
- 10-game-c01.png
- 11-game-c02.png
- 12-game-c03.png
- 13-game-m01.png
- 14-game-m02.png
- 15-game-m03.png
- 16-game-e01.png
- 17-game-e02.png
- 18-game-e03.png
- 19-game-s01.png
- 20-game-s02.png
- 21-game-s03.png
- 22-m02-cut-start.png
- 23-m02-unequal-feedback.png
- 24-m02-serve.png
- 25-m02-four-slices.png
- 26-m02-result-m1.png
- 27-m02-compare-start.png
- 28-m02-compare-taken.png
- 29-desktop-after-reload.png
- 30-desktop-handbook.png
- 31-desktop-after-import.png
- 32-desktop-offline-hub.png
- 33-desktop-offline-game.png
- 34-mobile-onboarding.png
- 35-mobile-hub-tutorial.png
- 36-mobile-hub.png
- 37-mobile-hub-after-joystick.png
- 38-mobile-npc-dialogue.png
- 39-mobile-map.png
- 40-mobile-m02-board.png
- 41-mobile-m02-cut.png
- 42-mobile-m02-serve.png
- 43-mobile-m02-round2.png
- 44-mobile-landscape-game.png
- 45-mobile-landscape-hub.png

## 说明

- 本测试通过自带的静态服务器把 `dist/` 挂在 `/xingya-test/` 子路径下，以验证 GitHub Pages 项目站的相对路径与 Service Worker 作用域。
- 这是真实 Chromium 中的端到端功能测试；Safari / iOS 真机与 Android 真机不在自动化范围内，发布前建议按 README 的真机清单复核。
