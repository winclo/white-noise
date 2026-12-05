# R8_FEATURE_FREEZE.md — Release Candidate 冻结声明

冻结时间：2026-09-18（R8 开始）

## 冻结范围

自本文件提交起，`src/**` 仅允许以下类别的改动：

1. **bug fix** — 明确复现的缺陷（穿模 / softlock / 状态不一致 / 崩溃）
2. **polish** — 视听一致性、光照状态、反馈微调
3. **usability** — 极简 contextual hints、目标清晰度、设置项
4. **performance** — 不改变行为的性能修复
5. **consistency** — 命名/口径/HUD 统一
6. **accessibility** — 最小集合（灵敏度/音量/FOV/相机摆动）
7. **release evidence** — 证据工具、测试、报告

## 明确拒绝（R8 期间不做）

- 扩地图 / 新任务 / 新敌人种类 / 新武器
- AI 架构大改 / PP Harness 大改 / 大规模重构
- 为截图重新设计游戏
- 任何"顺手加一个系统"

## 已知允许的最小产品补齐（本冻结下明确列出）

- M5 主线终局态（当前文案为"待后续开发"——必须成为真实可触发的结局状态）
- 首次操作 contextual hints（一次性、渐隐、不入长教程）
- 当前目标行（来自活跃任务推导，非 debug 信息）
- 最小设置（灵敏度/音量/FOV/相机摆动，存设备侧 localStorage）
- K-7 三态照明视觉（unpowered / emergency / powered 的 fixture 层级变化）

## 出口条件

R8-RC-G1~G20 全部 PASS 或显式 BLOCKED（真人项），随后标记 RELEASE CANDIDATE。
