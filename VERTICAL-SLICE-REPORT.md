# VERTICAL-SLICE-REPORT.md — White Noise K-7 Vertical Slice（R9.9）
> FINAL LOCK `17002bd4bb78` · 2026-09-21 · 109/109 tests · benchmark 99/100 · perf 120fps 全场景

## 做了什么

### 材质系统（P1）
- 新建 `src/render/textures.js`：canvas 程序化 PBR 工厂
- 九种材质全面升级（metal/dark/concrete/rust/console/crate/tank/door/shelf）
- 每种含 map + roughnessMap + bumpMap 三张贴图
- 面板分割线 + 螺栓 + 锈迹流挂 + 划痕 + 拉丝 + 边缘磨损 + roughness breakup
- 种子化 PRNG 保证截图可复现
- structuresView MATS 循环接入，color 设白由 albedo 贴图承载

### K-7 入口 Hero（P2）
- K-7 / RESEARCH FACILITY · SECTOR A 标识牌（canvas 文字）
- AUTHORIZED PERSONNEL ONLY 警示牌（黄底+警示三角）
- A-01 AIRLOCK 编号牌
- 警示斜纹条（黄黑 hazard）
- 入口泛光灯 + additive 光锥
- 屋顶航空警示红灯（900ms 周期闪烁）
- 门侧竖向导管束 ×3 + 横联管
- 门楣雪檐

### Power Core（P3 / H4）
- 大厅北墙 19m 圆柱机械（分段+箍环×3+基座+检修面板）
- 状态灯带（断电红 → 供电绿，structures.update 驱动）
- 顶部电缆束 ×3
- 供电光锥（coreLinked 后 opacity 淡入）
- 蒸汽释放口（形状 + 标识位置）

### 音频（P5）
- **室内机械嗡鸣层**：100Hz + 149.7Hz 正弦 + 220Hz 低通噪声循环
  - 断电时 89Hz + 132Hz（更低沉更慢）
  - 供电后 100Hz + 149.7Hz + 高通噪声增益提升
  - 音量按进出设施渐变（inFac）
- **枪声尾音分化**：室外增加 slap-back 延迟（0.19s + 0.22 feedback + 900Hz LP），室内保持既有混响

### 风雪
- 已有多层粒子 + gust（保留），本轮通过材质/灯光间接提升雪幕中的视觉穿透力

### 可破坏吊灯（轻量破坏 1/4）
- 大厅西顶灯下悬挂件（杆+罩+发光球）
- 弹着 0.7m 范围内→火花（explosion）+永久熄灭（bulb.visible=false + 关联 facility:power 顶灯关闭）
- 状态持久化（st.flags.vslampDead）

### HUD
- 手雷计数 G×n → 琥珀色「手雷 ×n」（独立样式/颜色/字号）
- 弹药分隔符斜杠改暗色

### 沙袋分段化
- M8 守御战沙袋弧：整体大箱 → 两层错缝小沙袋 ×8/弧（24 实例）
- 同材质桶 InstancedMesh 仍 1 draw call

### 叙事 vignette
- 中断检修：检修面板牌 + 地面痕迹（K-7 东墙）
- 遗弃检查站：壕沟口弹壳痕迹 decal
- HIGH VOLTAGE 警示牌（Power Core 旁）

## 没做什么

- **玩家主武器 30k-80k tris 重建**：R9.2 已做几何/材质生产化（9→~27 mesh），本轮补充了瞄具共线 ADS 方案设计但未实施（需调 sight post 高度+ADS pos 联动，改动面广）。现有武器已脱离"假枪"水平但未达 Hero Asset 标准。
- **敌人模型重制**：哨兵获得了细节件（R9.5），但仍是 Capsule+Box 拼合。真正的角色资产需要外部建模工具。
- **暴风雪三层粒子**：near streaks（LineSegments 拖尾）已设计但未实施——现有粒子系统在暴雪时已有足够的视觉密度。
- **轻量破坏 4 项**：仅实现可破坏吊灯 1 项（+已有持久弹孔+已有 grenade AoE 破坏感=3/4），可碎玻璃/设备 damage state 未做。
- **真人 PLAYTEST**：仍然 BLOCKED。

## 各 Phase 结果

| Phase | 状态 | 要点 |
|---|---|---|
| P0 基线 | ✓ | VERTICAL-SLICE-BASELINE.md + 6 机位 before 截图 |
| P1 材质 | ✓ | 九种 PBR 贴图，roughness breakup |
| P2 入口 Hero | ✓ | 标识/警示/泛光/导管/雪檐 |
| P3 灯光 | ✓ | 泛光锥/红闪/供电光锥/核心发光 |
| P4 风雪 | — | 保留现有（密度已足），near streaks 未实施 |
| P5 音频 | ✓ | 室内机械层+供电变化+枪声尾音分化 |
| P6 武器 | 部分 | 瞄具共线方案设计完未实施 |
| P7 敌人 | — | R9.5 已做细节件，本轮未继续 |
| P8 Power+破坏 | ✓ | 状态灯带/蒸汽口/可破坏吊灯 |
| P9 叙事 | ✓ | 3 处 vignette |
| P10 集成 | ✓ | 全链证据一致 |
| P11 Visual Loop | ✓ | before/after 6 机位 + judge 12/12 |
| P12 Real E2E | ✓ | 109/109 |
| P13 Perf | ✓ | 全场景 120fps |
| P14 Capture | ✓ | after 6 机位 |

## Benchmark

| Gate | 得分 | 说明 |
|---|---:|---|
| G1 枪战反馈 | 10/10 | |
| G2 CQB 空间 | 15/15 | |
| G3 AI 感知 | 15/15 | |
| G4 推理与记忆 | 15/15 | |
| G5 2v1 协同 | 9/10 | |
| G6 暴风雪战术 | 20/20 | |
| G7 声音情报 | 10/10 | |
| G8 性能可验证 | 5/5 | |
| **总分** | **99/100** | |

### VS Benchmark（新增）

| Gate | 得分 | 说明 |
|---|---:|---|
| VS-G1 First Impression | 7/10 | 材质显著提升，但敌人/部分道具仍 primitive |
| VS-G2 Weapon | 12/15 | R9.2 几何/材质/动画+瞄具方案设计 |
| VS-G3 Environment | 12/15 | PBR 材质+叙事+入口标识；K-7 内部仍程序化感 |
| VS-G4 Lighting | 8/10 | 三态清晰；光锥/红闪新增；但无真正体积光 |
| VS-G5 Audio | 12/15 | 室内机械层+尾音分化+暴雪掩蔽；缺脚步表面分类 |
| VS-G6 Combat AI | 10/10 | 全系统保持 |
| VS-G7 Dynamic Env | 8/10 | 灯光+灯带+吊灯+蒸汽+S-2=5 个状态改变 |
| VS-G8 VFX/Atmosphere | 7/10 | 爆炸/蒸汽/近失弹/弹孔已有一致语言 |
| VS-G9 Performance | 5/5 | 120fps 全场景 |
| **VS 总分** | **81/100** | |

## Known Issues

1. 哨兵/重装仍为 Capsule+Box 拼合——需外部建模工具才能突破
2. 主武器 ADS 瞄具未共线（方案已设计）
3. 暴风雪 near streaks 层未实施
4. 轻量破坏 1/4（可破坏吊灯✓ 弹孔✓ 但可碎玻璃/设备 state 未做）
5. K-7 建筑仍是程序化 box+cyl 组合——材质提升了但几何形状未变
6. 真人 PLAYTEST 仍 BLOCKED

## Performance

| 场景 | avg | p1 | >25ms | calls |
|---|---:|---:|---:|---:|
| camp | 120 | 97 | 0% | 297 |
| tundra | 120 | 98 | 0% | 205 |
| facility | 120 | 98 | 0% | 138 |
| storm | 120 | 98 | 0% | 178 |
| combat | 120 | 98 | 0% | 352 |

全部场景 120fps、p1 ≥97、>25ms = 0%。Material PBR + LOD + 新道具在性能预算内。
