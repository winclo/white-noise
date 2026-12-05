// ============================================================
// cover — R7 PHASE 2：掩体形式化测试（COV1-COV4）
// Cover = 静态碰撞几何派生的 candidate（WN.Cover），分类含真实 LOS 验证。
// ============================================================
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadCore, makeSim, clearEnemies, spawnEnemy, placePlayer, addTestWall } from './harness.js';

const W = loadCore();

test('COV1: full cover 面对 threat bearing → 真实 LOS 断开（感知级验证）', () => {
  const sim = makeSim(20260916);
  clearEnemies(sim);
  // 2.2m 高墙：雷达高地 pad（h15, r78）中心 8m 内近全平，2.2m 墙稳定 full
  // 墙 z=-187，x∈[-254,-242]；玩家在南侧 (-248,-181)，威胁在北侧 (-248,-193)
  addTestWall(sim, -254, -187.15, -242, -186.85, 2.2);
  const e = spawnEnemy(sim, { id: 'e_cov1', x: -248, z: -193, yaw: Math.PI, hp: 999, state: 'hold' });
  placePlayer(sim, -248, -181, 0);
  // 从玩家侧选掩体：威胁在墙北
  const c = W.Cover.pick(sim, sim.player.pos, [-248, 10, -193], { minD: 2, maxD: 12 });
  assert.ok(c, '应选到掩体');
  assert.equal(c.cls.heightClass, 'full', '2.2m 墙 = full cover');
  assert.ok(c.cls.blocksLOS, 'classify 应验证 LOS 遮挡');
  // 感知级终验：玩家站到掩体点 → PP.vision 看不到威胁
  const pl = sim.player;
  pl.pos = [c.x, W.Terrain.height(c.x, c.z), c.z];
  const mem = { targets: new Map(), sounds: [] };
  const vis = W.PP.vision(sim, mem);
  assert.equal(vis.filter(v => v.id === e.id).length, 0, '进入 full cover 后 LOS 必须断开');
});

test('COV2: cover 不得位于威胁同侧（遮挡侧几何 + LOS 双验证）', () => {
  const sim = makeSim(20260916);
  clearEnemies(sim);
  addTestWall(sim, -6, 259.85, 6, 260.15, 2.2); // 营地 pad 中心 10m 内（平坦区）
  placePlayer(sim, 0, 268, 0);
  // 扫掠威胁方位：每次 pick 的结果都必须满足"威胁在遮挡侧"
  for (let deg = 0; deg < 360; deg += 30) {
    const a = deg * Math.PI / 180;
    const threat = [sim.player.pos[0] + Math.sin(a) * 12 * -1, 10, sim.player.pos[2] + Math.cos(a) * 12 * -1];
    const c = W.Cover.pick(sim, sim.player.pos, threat, { minD: 2, maxD: 14 });
    if (!c) continue;
    const geo = (c.x - threat[0]) * c.nx + (c.z - threat[2]) * c.nz;
    assert.ok(geo > 0, `deg=${deg}: 掩体必须在威胁遮挡侧 (geo=${geo.toFixed(2)})`);
    assert.ok(c.cls.blocksLOS, `deg=${deg}: LOS 必须真实验证通过`);
  }
});

test('COV3: cover 必须可导航抵达（nav 可走 + 路径存在）', () => {
  const sim = makeSim(20260916);
  clearEnemies(sim);
  addTestWall(sim, -6, 259.85, 6, 260.15, 2.2); // 营地 pad 中心 10m 内（平坦区）
  placePlayer(sim, 0, 268, 0);
  const c = W.Cover.pick(sim, sim.player.pos, [0, 10, 344], { minD: 2, maxD: 12 });
  assert.ok(c, '应选到掩体');
  assert.ok(c.cls.reachable, '掩体格应可走');
  const path = W.Nav.findPath(sim.nav, sim.player.pos, [c.x, 0, c.z]);
  assert.ok(path && path.length >= 1, '应存在 nav 路径');
});

test('COV4: 不得在相邻掩体点间振荡（8s TTL 内保持同一选择）', async () => {
  const sim = makeSim(20260916);
  W.Difficulty.apply(sim, 'standard');
  clearEnemies(sim);
  addTestWall(sim, -6, 259.85, 6, 260.15, 2.2); // 营地 pad 中心 10m 内（平坦区）
  // 静态威胁：敌人在墙北侧 hold（不移动，保持威胁方位稳定）
  const e = spawnEnemy(sim, { id: 'e_cov4', x: 0, z: 254, yaw: Math.PI, hp: 999, state: 'hold' });
  placePlayer(sim, 0, 268, 0);
  const bot = { memory: W.PerceptionBot.createMemory(), intent: 'navigate', tickCount: 0, crouched: false };
  const choices = [];
  let lastCover = null, changes = 0;
  for (let t = 0; t < 60 * 30; t++) {
    const inp = W.PerceptionBot.tick(sim, bot, { waypoints: [] });
    W.Sim.tick(sim, inp);
    const key = bot._cover ? `${bot._cover.x.toFixed(1)},${bot._cover.z.toFixed(1)}` : null;
    if (key !== lastCover) { changes++; lastCover = key; choices.push({ t: +sim.time.toFixed(1), key }); }
    // 不让威胁死掉（hp 999）；玩家不主动追击——investigate 关闭：仅观察选择稳定性
    if (bot.visible.length > 0) {
      // 威胁可见时冻结战斗（不还手，避免引入额外动态）
    }
  }
  // 30s 内掩体选择变化 ≤3（含首次选择）
  assert.ok(changes <= 3, `掩体选择不得振荡 (changes=${changes}, choices=${JSON.stringify(choices)})`);
});
