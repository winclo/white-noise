# VERTICAL-SLICE-BASELINE.md — White Noise K-7 Vertical Slice 基线（R9.9 / 2026-09-21）

范围冻结：Z1 Snow Approach / Z2 K-7 Exterior / Z3 Threshold / Z4 Hero Hall / Z5 Power Event / Z6 Short Exit。
系统冻结（禁止重写）：perception / lastKnown / search / suppression / ANCHOR-MOVER / flank / storm modifiers / real-input chain / E2E。

## 1. 当前最像 prototype 的 10 个视觉/听觉问题

1. **材质无历史**：墙壁/地板/设备为单色 MeshStandardMaterial + 少量随机暗斑；没有面板分割线、锈迹层次、磨砂粗糙度变化——一眼 procedural。
2. **roughness 无 breakup**：所有表面同一高光响应，灯光打上去像塑料。
3. **K-7 入口无身份**：没有 K-7 标识、没有 sector 编号、没有 warning 标记；50m 风雪里只是一个门洞。
4. **断电大厅只是"暗"**：应急红灯之外没有黑暗层次；供电后只是"变亮"——没有光锥、没有机械发光、没有 BEFORE/AFTER 的戏剧差异。
5. **Hero Hall 无视觉锚点**：大厅中心/北墙空旷，没有"这个房间是干什么的"的功能性设备。
6. **风暴单层粒子**：全屏均匀白点，无 near/mid/far 分层、无方向性、无 gust 起伏。
7. **音频无室内机械生命**：室内只有风声骤减+混响，没有通风/变压器/机械嗡鸣——"进入另一个环境"的感觉只完成一半。
8. **枪声只有单层**：transient + 低频，无室内外尾音差异、无回声 slap。
9. **哨兵敌人仍读作胶囊+盒子**：无头盔/面罩/武器道具，受击无身体反馈。
10. **主武器瞄具不共线**：ADS 时瞄具在屏幕中心下方，机瞄不可用；材质单一金属色。

## 2. 最影响第一印象的 5 个问题

1. 材质无历史（所有面一个颜色）——第一眼的"程序感"主要来源。
2. K-7 远观无标识/无灯光身份——Approach 没有"第一次看到 K-7"的瞬间。
3. 断电/供电大厅差异不足——Power Event 不像 Battlefield State Change。
4. 风雪均匀白点——暴风雪是本作身份，但读作贴图噪声。
5. 室内无声学身份——进入 K-7 后听觉上没有"换了空间"。

## 3. 本轮解决的 Production Layer 缺口

| 层 | 解决方案 |
|---|---|
| 材质 | canvas 程序化 PBR：base + panel lines + rust mottling + edge wear + roughnessMap + bumpMap（种子化 PRNG 保证截图可复现） |
| 灯光 | 入口泛光+光锥、屋顶警示红闪、大厅供电光锥、核心机械自发光（红→绿） |
| 环境 | H4 Power Core 机械（视觉锚点）、K-7 标识/警示/编号 decal 系统、叙事 vignette |
| 风雪 | near streaks 层（LineSegments 风向拖尾）+ gust 音频频段变化 |
| 音频 | 室内机械嗡鸣/变压器嗡声、室外 distant creaks、枪声室内/室外尾音分化 |
| 武器 | 瞄具共线 ADS（机瞄可用）、材质分套（金属/聚合物）、枪机后坐动画 |
| 敌人 | 哨兵：头盔+视镜+胸甲+武器道具+受击 flinch（表现层，AI 解耦） |
| 破坏 | 可击坏大厅吊灯（火花+永久熄灭）、供电蒸汽释放、持久弹孔（已有） |
| Power Event | ≥5 个状态改变：灯光序列/核心发光红→绿/机械嗡鸣/蒸汽释放/S-2 解锁/风扇旋转（已有） |

## 4. 冻结与保留

- 保留全部 AI 系统、E2E、真实输入链。
- 性能预算：Hero Hall 战斗 <150 draw calls（当前 138-174，允许 +30），平均 ≥90 FPS。
- 不扩图、不加章节、不加武器/敌型。

## 5. 基线截图

固定机位（tools/vs-capture.mjs，CAM-01~06）：before 截图存 `verify/shots/vs-before-*.png`。
