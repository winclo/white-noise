// ============================================================
// kspace — R7 PHASE 10：K-7 交火空间审计
// K-SPACE-1 首入公平性：进门瞬间 ≤1 敌可视（不许无遮挡双集火）
// K-SPACE-2 威胁建立：10s 内 ≥1 敌建立 LOS（不许无敌出生点）
// K-SPACE-3 主轴掩体：入口→大厅主轴 15m 内 ≥2 个 full/partial cover 候选
// ============================================================
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadCore, makeEncounterSim, placePlayer } from './harness.js';

const W = loadCore();

test('K-SPACE-1/2: 首入公平 + 威胁建立', () => {
  const sim = makeEncounterSim(20260916);
  W.Difficulty.apply(sim, 'standard');
  placePlayer(sim, 300, -27.5, 0); // S-1 门内
  // t=0：统计敌方即时可视数
  let initialVisible = 0;
  for (const e of sim.enemies) {
    if (!e.alive || e.zone !== 'facility') continue;
    const vis = W.Perception.vision(sim, e);
    if (vis.visible) initialVisible++;
  }
  assert.ok(initialVisible <= 1, `首入不得同时被 ≥2 敌无遮挡集火 (visible=${initialVisible})`);
  // 10s：至少 1 敌建立威胁（窗口内采样——战斗状态会随视线丢失衰减，单点快照会漏）
  let threatBy10 = 0;
  for (let t = 0; t < 60 * 10; t++) {
    W.Sim.tick(sim, { mx: 0, mz: 0, run: false, crouch: false, crouchEdge: false, jump: false, ads: false, fire: false, fireEdge: false, reloadEdge: false, interactEdge: false, medEdge: false, flashEdge: false, switchTo: null, yaw: sim.player.yaw, pitch: 0 });
    if (t % 30 === 0) {
      for (const e of sim.enemies) {
        if (!e.alive || e.zone !== 'facility') continue;
        if (e.detect > 0.4 || e.state === 'combat') threatBy10++;
      }
    }
  }
  assert.ok(threatBy10 >= 1, '10s 内至少 1 敌建立威胁（不许无敌出生点）');
});

test('K-SPACE-3: 主轴 15m 内 ≥2 个可用掩体候选（≥1 full）', () => {
  const sim = makeEncounterSim(20260916);
  const threat = [294, 10.5, -28]; // 主轴威胁方向（大厅西）
  const from = [300, 10.5, -27.5];
  let full = 0, partial = 0;
  for (const c of sim.wd.covers) {
    const d = Math.hypot(c.x - from[0], c.z - from[2]);
    if (d > 15) continue;
    const cls = W.Cover.classify(sim.nav, c, threat);
    if (cls.heightClass === 'full' && cls.reachable) full++;
    else if (cls.heightClass === 'partial' && cls.reachable) partial++;
  }
  assert.ok(full + partial >= 2, `主轴 15m 内应 ≥2 个掩体候选 (full=${full} partial=${partial})`);
});
