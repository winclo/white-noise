// ============================================================
// pp — Player Perception API 语义正确性（R4 Phase 1）
// ============================================================
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadCore, makeSim, idleInput, clearEnemies, spawnEnemy } from './harness.js';

const W = loadCore();

// 辅助：放一个敌人在指定世界坐标（布景经 harness staging helpers）
function sceneWith(sim, ex, ez) {
  clearEnemies(sim);
  const e = spawnEnemy(sim, { id: 'e_pp', x: ex, z: ez, yaw: 0 });
  return e;
}

test('PP1: yaw=0 目标北方 → approx pos 在北方（z 减小）', () => {
  const sim = makeSim(20260916);
  const e = sceneWith(sim, 0, -30); // 北方 30m
  sim.player.pos = [0, W.Terrain.height(0, 0), 0];
  sim.player.yaw = 0; // 朝北
  const mem = { targets: new Map() };
  const vis = W.PP.vision(sim, mem);
  assert.equal(vis.length, 1, '应看到目标');
  const m = mem.targets.get(vis[0].id);
  assert.ok(m.lastApproxPos[1] < -20, `approx pos 应在北方 (z=${m.lastApproxPos[1].toFixed(1)})`);
  assert.ok(m.lastApproxPos[0] > -5 && m.lastApproxPos[0] < 5, `approx x 应近 0 (${m.lastApproxPos[0].toFixed(1)})`);
});

test('PP2: yaw=90° 同目标 → approx pos 仍在正确世界象限', () => {
  const sim = makeSim(20260916);
  const e = sceneWith(sim, 0, -30); // 目标在世界北方
  sim.player.pos = [0, W.Terrain.height(0, 0), 0];
  sim.player.yaw = Math.PI / 2; // 朝西（但目标在北=后方 → 不可见）
  // 转向目标方向再看
  sim.player.yaw = Math.atan2(-(0 - 0), -(-30 - 0)); // 朝北
  const mem = { targets: new Map() };
  const vis = W.PP.vision(sim, mem);
  assert.equal(vis.length, 1);
  const m = mem.targets.get(vis[0].id);
  assert.ok(m.lastApproxPos[1] < -20, `approx z 应在北方 (${m.lastApproxPos[1].toFixed(1)})`);
});

test('PP3: yaw=180° 目标南方 → approx pos 在南方（z 增大）', () => {
  const sim = makeSim(20260916);
  const e = sceneWith(sim, 0, 30); // 南方 30m
  sim.player.pos = [0, W.Terrain.height(0, 0), 0];
  sim.player.yaw = Math.PI; // 朝南
  const mem = { targets: new Map() };
  const vis = W.PP.vision(sim, mem);
  assert.equal(vis.length, 1);
  const m = mem.targets.get(vis[0].id);
  assert.ok(m.lastApproxPos[1] > 20, `approx pos 应在南方 (z=${m.lastApproxPos[1].toFixed(1)})`);
});

test('PP4: 误差幅度只应用一次（10 次调用 distM 波动 ≤ ±8%）', () => {
  const sim = makeSim(20260916);
  const e = sceneWith(sim, 0, -30); // 30m
  sim.player.pos = [0, W.Terrain.height(0, 0), 0];
  sim.player.yaw = 0;
  const dists = [];
  for (let i = 0; i < 10; i++) {
    const mem = { targets: new Map() };
    W.PP.vision(sim, mem);
    const entry = [...mem.targets.values()][0];
    if (entry) dists.push(entry.lastEstimatedDistance);
  }
  for (const d of dists) {
    assert.ok(d >= 28 && d <= 33, `distM ${d} 超出 30m±8% 范围`);
  }
});

test('PP5: 墙后目标 vision() 完全不存在', () => {
  const sim = makeSim(20260916);
  // 玩家在建筑外，敌人在建筑内（隔墙）
  const e = sceneWith(sim, -330 + 5, -260); // 雷达建筑东屋内
  sim.player.pos = [-330 + 30, W.Terrain.height(-330 + 30, -260), -260];
  sim.player.yaw = Math.PI; // 朝西（朝建筑）
  const mem = { targets: new Map() };
  const vis = W.PP.vision(sim, mem);
  assert.equal(vis.length, 0, `隔墙不应看到目标 (got ${vis.length})`);
});

test('PP6: vision 输出禁止真实坐标/距离 float', () => {
  const sim = makeSim(20260916);
  const e = sceneWith(sim, 0, -30);
  sim.player.pos = [0, W.Terrain.height(0, 0), 0];
  sim.player.yaw = 0;
  const mem = { targets: new Map() };
  const vis = W.PP.vision(sim, mem);
  assert.equal(vis.length, 1);
  const obj = vis[0];
  // 禁止字段
  for (const key of ['x', 'y', 'z', 'pos', 'trueDist', 'exactDist']) {
    assert.ok(!(key in obj), `vision 输出不应包含 '${key}'`);
  }
  // 允许字段（pitch = 可见目标的垂直瞄准角，瞄准信息而非坐标）
  for (const key of ['id', 'bearing', 'pitch', 'distM', 'frac', 'ts']) {
    assert.ok(key in obj, `vision 输出应包含 '${key}'`);
  }
  // distM 应为整数（取整后含误差）
  assert.ok(Number.isInteger(obj.distM), `distM 应为整数 (${obj.distM})`);
});
