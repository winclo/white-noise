# REPORT_AUTO（机器生成 — 勿手改）

- 生成时间：2026-09-26T00:34:02.128Z
- build hash：2782a6b5d0382b602b259e205045edc8e4aaaa41683f4f82df303ef4a9d4dd84
- build short：2782a6b5d038（121 文件内容字节）
- toolVersion：R9.1
- 证据时间戳：test-totals=2026-09-26T00:29:05.743Z perf=2026-09-26T00:24:28.520Z real-input=2026-09-26T00:28:10.892Z

## 测试汇总（suite=all）

**TOTAL=144 PASS=144 FAIL=0 SKIP=0 → PASS**

- durations: quick=93.2s long=58.3s total=151.5s

| 组 | tests | pass | fail | skip | timeout |
|---|---|---|---|---|---|
| core | 27 | 27 | 0 | 0 | - |
| pp | 13 | 13 | 0 | 0 | - |
| fixtures | 5 | 5 | 0 | 0 | - |
| r8 | 32 | 32 | 0 | 0 | - |
| weapons | 9 | 9 | 0 | 0 | - |
| grenades | 5 | 5 | 0 | 0 | - |
| projectiles | 6 | 6 | 0 | 0 | - |
| review | 5 | 5 | 0 | 0 | - |
| r14 | 8 | 8 | 0 | 0 | - |
| r20 | 3 | 3 | 0 | 0 | - |
| cover | 4 | 4 | 0 | 0 | - |
| squad | 5 | 5 | 0 | 0 | - |
| reportmeta | 14 | 14 | 0 | 0 | - |
| integration | 8 | 8 | 0 | 0 | - |

## R6 最终 Gate（G1-G20）

| Gate | 判定 | 依据 |
|---|---|---|
| G1 build 内容 SHA-256 | PASS | short=2782a6b5d038，覆盖 121 个文件（src/test/tools/assets/package.json/index.html/three.min.js 字节级） |
| G2 全证据 buildHash 绑定当前源码 | PASS | test-totals/perf/visual/sky/real-input 逐一比对 |
| G3 report 退出码纪律（meta-test） | PASS | 构造 FAIL/STALE 证据 → report 必须 exit≠0 |
| G4 quick 全绿 | PASS | core=27/27 pp=13/13 fixtures=5/5 weapons=9/9 |
| G5 long 全绿 | PASS | integration 8/8 |
| G6 PP/F harness 全绿 | PASS | PP1-6 + F1-5 + H1-7 |
| G7 Digit2 切换 | PASS | W2+W3 + 真实 I13 |
| G8 Digit1 切回 | PASS | W5 + 真实 I14 |
| G9 切枪后实际武器行为 | PASS | W5/W6/W7 + 真实 I15（弹药来源/挂起换弹/防吃键） |
| G10 Sprint 速度倍率 ≥1.45 | PASS | 真实输入 I18（walk/sprint 实测） |
| G11 Sprint 真人体感 ≥4/5 | BLOCKED | 真人未执行 |
| G12 黑太阳 8 方位 × 天气 | PASS | SKY1-4：{"allClear":true,"threshold":"sky 区(0.1-0.9 x 0.02-0.6) luminance<12（清屏纯黑）像素占比 <=2%；山脊剪影实测该桶 0%"} |
| G13 real-input latest 100% PASS | BLOCKED | latest 22 PASS + 2 ENV / 24；last-pass=缺失；history=147 |
| G14 K4 2v1 生存 | PASS | PerceptionBot 标准 2v1 ≥120s |
| G15 K5 任务链 | PASS | K5=pass |
| G16 perf avg ≥110 | FAIL | camp=93.1 tundra=114 facility=101.3 storm=119.4 combat=104（combat ≥105） |
| G17 >25ms 帧 ≤0.5% | PASS | camp=0.107% tundra=0% facility=0.197% storm=0% combat=0%（combat ≤1%） |
| G18 雷达 4 机位可读 | PASS | judge 终验 |
| G19 树 3 距离不再 Cone 主导 | PASS | judge 终验 |
| G20 K-7 hero room 无 blockout | FAIL | judge 终验 |

**Gate 合计：PASS 16 / BLOCKED 2 / FAIL 2（共 20）**

## R7 Gate（G1-G15）

| Gate | 判定 | 依据 |
|---|---|---|
| R7-G1 R6 基础缺陷全部关闭 | PASS | Digit2/sprint/黑太阳 R6 证据 + r7-baseline 存在 + W/TAC 全绿 |
| R7-G2 evidence/buildHash 一致 | PASS | 全部证据绑定当前内容 hash |
| R7-G3 K4 ≥120s PASS | PASS | Player-Equivalent 2v1 生存 |
| R7-G4 K4 无长期站桩 | PASS | maxStandFire=0.9s |
| R7-G5 合法 cover reposition | PASS | K4 指标 covers+repositions |
| R7-G6 敌人 anchor/mover 行为 | PASS | 固定 fixture 5 seed ≥3 包抄 + 压制 |
| R7-G7 切副武器战术价值 | PASS | B 显著快于 A（<0.6×） |
| R7-G8 受击方向真人评分 ≥4 | BLOCKED | 等待真人 PLAYTEST |
| R7-G9 枪感真人评分 ≥4 | BLOCKED | 等待真人 PLAYTEST |
| R7-G10 K-7 公平度真人评分 ≥3.5 | BLOCKED | 等待真人 PLAYTEST |
| R7-G11 Standard ×5 完成 | BLOCKED | single-player repeated test 待执行 |
| R7-G12 K5 PASS | PASS | K5=pass |
| R7-G13 未因 bot 调整真人难度 | PASS | DIFF 表逐值冻结审计 |
| R7-G14 敌人最小动画集 | PASS | 视觉状态与 AI 状态一致（静态挂钩审计） |
| R7-G15 战斗 perf PASS | FAIL | combat 场景 avg≥105 / >25ms≤1% |

**R7 Gate 合计：PASS 10 / BLOCKED 4 / FAIL 1（共 15）**

## R8 RC Gate（G1-G20）

| Gate | 判定 | 依据 |
|---|---|---|
| RC-G1 release build hash 冻结 | PASS | hash=2782a6b5d038 |
| RC-G2 全部 evidence hash 一致 | PASS | release-lock 逐文件比对 |
| RC-G3 quick tests PASS | PASS | core=27 pp=13 fixtures=5 weapons=9 |
| RC-G4 long tests PASS | PASS | integration 8/8 |
| RC-G5 real-input 全 PASS（或 ENV 阻塞） | BLOCKED | latest 22 PASS + 2 ENV / 24 |
| RC-G6 真人完整主线 ×3 | BLOCKED | 等待真人执行 |
| RC-G7 自动产品主线 E2E PASS | PASS | 新存档全链 |
| RC-G8 save/reload PASS | PASS | S0-S6 全阶段 |
| RC-G9 death/respawn PASS | PASS | 5 位置 + 营地安全 |
| RC-G10 输入组合无 stuck state | PASS | 9 组合全过 |
| RC-G11 无已知 P0/P1 穿模/softlock | PASS | K-SPACE + 黑太阳回归门 |
| RC-G12 黑太阳等视觉 artifact = 0 | PASS | 32 图扫描 |
| RC-G13 Standard 难度冻结 | PASS | DIFF 表逐值审计；真人数据待 x5 |
| RC-G14 K4 战术体验 PASS | PASS | 120s + 全战术指标 |
| RC-G15 K5 任务链 | PASS | 全链 breaker→C3→S-2，trace 齐全 |
| RC-G16 完整路线 perf | PASS | camp=16.7ms tundra-mid=16.7ms radar-view=16.7ms k7-exterior=16.7ms k7-interior=16.7ms storm=16.7ms death-respawn=16.7ms |
| RC-G17 主线路线资源稳定 | PASS | geoms/mats/texs 一轮主线采样稳定（60min 长跑另见专用工具） |
| RC-G18 console errors = 0 | PASS | errors=0 |
| RC-G19 K-7 三态照明 | BLOCKED | 三态已实现；judge 待确认 |
| RC-G20 最终 Judge 六维 | BLOCKED | 等待最终 judge |

**RC Gate 合计：PASS 16 / BLOCKED 4 / FAIL 0（共 20）**

## R8+ AAA Gate（手感/叙事/视觉层）

| Gate | 判定 | 依据 |
|---|---|---|
| AAA-1 后处理管线激活（RT→全屏 quad，fps 低自动旁路） | PASS | postfx/barks 装载 PASS {"hasPostfx":true,"hasBarks":true,"debugObj":true} |
| AAA-2 AAA 层 console 零错误（含 GLSL 编译） | PASS | PASS / PASS |
| AAA-3 含 postfx 帧 avg ≥100 | PASS | avg=120.3 p50=120.5 min=106.4 |
| AAA-4 弹孔/弹壳/呼吸蒸汽真实在场 | PASS | PASS holes=6 casings=62 breaths=8 |
| AAA-5 低血/受伤渲染链不报错 | PASS | PASS |
| AAA-6 AAA 截图材料（营地/开火/低血） | PASS | PASS shots=7 |
| AAA-7 开始界面 继续/重新开始（两步确认） | PASS | 7/7 步 PASS |
| AAA-8 任务目标指引（屏幕标记/地图导航线） | PASS | 6/6 步 PASS |

**AAA Gate 合计：PASS 8 / BLOCKED 0 / FAIL 0（共 8）**

## 性能（RAF delta 直方图 + CPU 计时）

| 场景 | avg FPS | p1 FPS | <9ms | 9-12 | 12-18 | 18-25 | >25ms | sim ms/帧 | render ms/帧 | calls | tris |
|---|---|---|---|---|---|---|---|---|---|---|---|
| camp | 93.1 | 56.8 | 63.48% | 7.841% | 28.571% | 0% | 0.107% | 0.077 | 4.257 | 983 | 1423808 |
| tundra | 114 | 59.5 | 85.877% | 8.86% | 5.263% | 0% | 0% | 0.098 | 2.646 | 554 | 1043946 |
| facility | 101.3 | 57.1 | 73.524% | 9.744% | 16.535% | 0% | 0.197% | 0.136 | 2.903 | 539 | 1046041 |
| storm | 119.4 | 106.4 | 89.866% | 9.548% | 0.586% | 0% | 0% | 0.076 | 3.007 | 542 | 1023618 |
| combat | 104 | 58.8 | 77.085% | 7.67% | 15.149% | 0.096% | 0% | 0.211 | 2.877 | 598 | 1066862 |

## 真实输入链（CDP 可信输入）

- latest：22/24（2026-09-26T00:28:10.892Z）；last-pass=缺失；history=147 份

## 感知/控制关卡结论（机器数据）

- F1: PASS
- F2: PASS
- F3: PASS
- F4: PASS
- F5: PASS
- K1: PASS
- K2: PASS
- K3: PASS
- K4: PASS
- K5: PASS

## 警告

- 无

## BLOCKED（不计 FAIL，显式展示）

- G11 Sprint 真人体感：等待真人 PLAYTEST（材料就绪）
- G13 real-input：2 项因无人值守环境（屏幕锁定→pointer lock 拒绝）阻塞，白天有头重跑可恢复 100%


## FAIL BUILD

- R6 Gate FAIL: G16 perf avg ≥110
- R6 Gate FAIL: G20 K-7 hero room 无 blockout
- R7 Gate FAIL: R7-G15 战斗 perf PASS
