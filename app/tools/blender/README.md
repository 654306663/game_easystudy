# 星芽岛探索者 · Blender 角色资产管线

这里保存四位可切换探索者的 Blender 源脚本、`.blend` 源文件生成流程和导出说明。角色造型来自 [角色原画四方案](../../../docs/prompts/探索者角色原画_四方案.md)，最终在 Blender 5.3.1 中以程序化建模落地为 3D 模型。

## 四个角色

| 角色 id | 名称 | 原画方向 | 3D 识别点 | 骨骼 |
| --- | --- | --- | --- | --- |
| `fox` | 小狐狸 | B. 动物探险队·小狐狸 | 大狐耳、奶油口鼻、蓬松大尾巴、带耳洞感的草帽、圆背包 | 23：基础 19 + `earL/earR` + `tail1/tail2` |
| `explorer` | 小探险家 | A. 动画电影小探险家 | 软草帽 + 星徽、珊瑚夹克、青绿领巾、铺盖卷背包 | 19：基础骨架 |
| `sprout` | 星芽小岛灵 | C. 星芽小岛灵 | 种子形身体、叶耳、头顶星芽与菱形水晶、花瓣斗篷、种子背包 | 22：基础 19 + `sprout` + `capeL/capeR` |
| `story` | 绘本小岛少年 | D. 绘本小岛少年 | 3.2 头身、塌软帆布帽、长围巾、旧帆布包、雀斑 | 21：基础 19 + `scarfL/scarfR` |

四套角色共用同一套基础骨架命名和两段烘焙动画（`Idle`、`Walk`），所以 Web 端切换角色时不需要重建场景，只需替换模型、保持位置与朝向即可继续走、继续玩。

最终模型规格（GLB 只读解析）：

| 角色 | 三角面 | glTF 顶点 | 骨骼 | GLB 大小 | 预览 PNG |
| --- | --- | --- | --- | --- | --- |
| `fox` | 21,794 | 11,505 | 23 | 812,720 B | `public/characters/fox.png` |
| `explorer` | 17,932 | 9,746 | 19 | 683,076 B | `public/characters/explorer.png` |
| `sprout` | 17,238 | 9,017 | 22 | 652,856 B | `public/characters/sprout.png` |
| `story` | 17,880 | 9,670 | 21 | 686,228 B | `public/characters/story.png` |

所有 GLB 均为 1 个 SkinnedMesh / 1 个 primitive / 1 个材质，带 `COLOR_0` 顶点色、无贴图，`Idle` 4.0 秒、`Walk` 0.8 秒，脚底在 Y=0、总高 2.30。`build_all.py` 已在本机一次性重建四套模型，产物规格与上表一致。

## 目录与产物

```text
app/tools/blender/
├─ character_kit.py           # 公共构建库：色板、图元、骨架、动画、导出、预览
├─ build_fox.py               # 小狐狸
├─ build_explorer.py          # 小探险家
├─ build_sprout.py            # 星芽小岛灵
├─ build_story.py             # 绘本小岛少年
├─ build_all.py               # 一键重建四个角色
├─ render_faces.py            # 从 .blend 渲染 HUD/档案用的方形头像
├─ source/<id>.blend          # 可继续在 Blender 中编辑的源文件
└─ preview_debug/             # 建模迭代时的正/背/侧面调试图（可选）
app/public/models/characters/<id>.glb   # Web 运行时模型（约 2.3 单位高）
app/public/characters/<id>.png          # 设定板 / 切换卡片用的全身预览
app/public/characters/<id>-face.png     # HUD / 档案头像
```

## 重新生成

Blender 可执行文件在本机为 `D:\Program Files\Blender\blender.exe`（5.3.1）。在仓库根目录运行：

```powershell
# 单个角色（迭代时用）
& 'D:\Program Files\Blender\blender.exe' -b --factory-startup --python 'app\tools\blender\build_fox.py'

# 一次重建全部四个模型、GLB、预览与 .blend
& 'D:\Program Files\Blender\blender.exe' -b --factory-startup --python 'app\tools\blender\build_all.py'

# 生成方形头像（需 source/*.blend 已存在）
& 'D:\Program Files\Blender\blender.exe' -b --factory-startup --python 'app\tools\blender\render_faces.py'

# 构建并验证 Web 端角色切换
cd app
npm run build
npm run test:characters
```

所有导出都经过 `character_kit.validate_glb` 校验：必须得到恰好一个 SkinnedMesh、顶点色 `COLOR_0`、`Idle` 与 `Walk` 两段动画和一张蒙皮。

## 造型约定

- Blender 中角色面向 **-Y**，Z 朝上；导出后自动变成 Three.js 的 +Z 朝前。
- 建模结束后 `CharacterBuilder.finalize()` 会把角色统一适配到 2.30 单位高、脚底落在 y=0，保证四人视角大小一致。
- 颜色全部写入顶点色 `Col`，不使用外部贴图；材质颜色在 Blender 里是线性色，到 Web 端由 `MeshToonMaterial` 读取，继续使用场景的 4 阶卡通渐变。
- 每个部件刚性绑定到一根骨头；在允许范围内只加少量角色专属骨（狐耳/尾巴、叶冠/斗篷、围巾两端），总数不超过 24。
- 动画由 `character_kit.build_actions()` 采样烘焙：4 秒 Idle 与 0.8 秒 Walk（30 fps 采样，首尾闭合）。Web 端用 `AnimationMixer` 按移动速度混合 Idle/Walk，行走速度越快步频越高。
- Blender 里的预览用柔和棚拍光 + 透明背景；Web 端另加细描边（反向外壳）与青色接触阴影。预览图由同一批模型、同一批材质渲染，所以切换卡片和场景里的造型一致。

## Web 端连接方式

`src/world/characterModel.ts` 在启动时并行加载四个 GLB：

1. 用 `SkeletonUtils.clone` 实例化所选角色；
2. 将顶点色材质替换为共享卡通渐变贴图的 `MeshToonMaterial`；
3. 添加薄反向外壳描边、地面软阴影与 `AnimationMixer`；
4. 通过 `WorldEngine.refreshCharacter()` 原地替换模型，不重建场景、不改变角色位置与学习状态；
5. 选中的 `avatar` id 写入本地档案，刷新、切换档案或导入旧备份后都能恢复（旧版 `panda → explorer`、`rabbit → sprout`、`tiger → story` 的档案头像值在读取时迁移）。

启动时如果某个 GLB 加载失败，`characterModel.ts` 会退回旧版程序化角色并在控制台给出 `[characters]` 警告，不会阻断课程或档案进入。只要 `npm run build` 后四个模型文件在 `dist/models/characters/` 中，就不会走兜底路径。

## 验证

- `npm run test:characters`：四张角色卡加载、四个 GLB 均为 Blender 来源、切换后立即生效且恢复交互、Walk 动画骨骼确实在动、刷新保留选择、移动端切换面板无横向溢出，截图写入 `app/screenshots/characters/`。
- `npm run test:e2e`：现有完整学习闭环回归，并验证默认小狐狸模型、角色切换、刷新保留与离线缓存。
- `npm run size`：检查加入 GLB 后的体积与资源策略门禁。

本次最终验证：`test:characters` 15 / 15、`test:e2e` 134 / 134、`test:safari` 16 / 16、`size` 10 / 10；构建后 SW 预缓存 22 项、原始 5496.9 KiB，首屏 gzip 359.9 KiB。

## 原画提示词

四套角色的原画设定板提示词在 [探索者角色原画_四方案.md](../../../docs/prompts/探索者角色原画_四方案.md)。本次建模以其中的 A/B/C/D 四套方向为原画依据，并将提示词中不可见的细节（如花瓣形斗篷、叶片厚度、围巾端点、铺盖卷绑带等）转换成可在 Blender 中权重绑定的实际几何体。
