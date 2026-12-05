// ============================================================
// death-respawn — R8 PHASE 7：死亡/重生链路（多位置）
// 每个位置：主动致死 → 验证死亡 UI/输入/重生/任务/敌人/弹药/位置。
// 禁止：重生到敌人枪口 / geometry 内 / 任务永久无法继续。
// ============================================================
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadCore, makeSim, idleInput, clearEnemies, spawnEnemy, placePlayer } from './harness.js';

const W = loadCore();

const LOCATIONS = [
  ['tundra', 100, 100],
  ['forest', -360, 150],
  ['k7-door', 400, -30],
  ['k7-inside', 400, -41],
  ['mission-c3', 408, -46],
];

for (const [name, x, z] of LOCATIONS) {
  test(`DEATH-RESPAWN ${name}: 死亡 → 重生 → 状态一致`, () => {
    const sim = makeSim(20260916);
    W.Difficulty.apply(sim, 'standard');
    // 布景：推进任务状态 + 敌人在旁（死亡时敌人存活）
    sim.st.missions.M3.status = 'active';
    sim.st.facilities.power = false;
    placePlayer(sim, x, z, 0);
    W.Sim.syncToState(sim);

    // 主动致死（直接伤害；来源=位置外，不依赖敌人）
    W.PlayerSim.applyDamage(sim, 999, [x, 0, z + 50]);
    assert.equal(sim.player.dead, true, `${name}: 应死亡`);
    assert.ok(sim.player.hp <= 0, 'HP 应为 0');

    // 重生 tick（2.5s）
    for (let t = 0; t < 60 * 3 && sim.player.dead; t++) {
      W.Sim.tick(sim, idleInput({ mz: 1, yaw: sim.player.yaw }));
    }
    assert.equal(sim.player.dead, false, `${name}: 应重生`);
    assert.ok(sim.player.hp >= 55, `重生 HP 应 ≥55 (got ${sim.player.hp})`);

    // 重生位置 = 营地（(-2,364) 附近），不在 geometry 内
    const p = sim.player.pos;
    const distCamp = Math.hypot(p[0] - sim.st.campaign.checkpoint.x, p[2] - sim.st.campaign.checkpoint.z);
    assert.ok(distCamp < 8, `重生点应在营地 (d=${distCamp.toFixed(1)})`);
    assert.ok(!W.Collision.horizBlocked(sim.world, p[0], p[2], p[1], p[1] + 1.7, 0.38), '重生点不得在 geometry 内');

    // 输入可用（移动）
    const pos0 = sim.player.pos.slice();
    for (let t = 0; t < 30; t++) W.Sim.tick(sim, idleInput({ mz: 1, yaw: sim.player.yaw, run: true }));
    const moved = Math.hypot(sim.player.pos[0] - pos0[0], sim.player.pos[2] - pos0[2]);
    assert.ok(moved > 0.5, `重生后应可移动 (moved=${moved.toFixed(2)})`);

    // 任务状态保留（M3 仍 active，不永久卡死）
    assert.equal(sim.st.missions.M3.status, 'active', '任务状态应保留');

    // 武器/弹药保留
    assert.ok(sim.st.player.weapons.includes('ar'), '武器应保留');
    assert.ok(sim.st.player.ammo.ammo556 > 0, '弹药应保留');
  });
}

test('DEATH-RESPAWN respawn-safe: 营地重生点到敌人距离 ≥ 安全值（不到枪口）', () => {
  const sim = makeSim(20260916);
  W.Difficulty.apply(sim, 'standard');
  // 在营地旁放一个敌人（最近可能的威胁），玩家死亡后重生的最近敌人距离
  const near = spawnEnemy(sim, { id: 'e_near', x: -30, z: 340, yaw: 0, hp: 100, state: 'hold' });
  placePlayer(sim, -30, 340, 0);
  W.PlayerSim.applyDamage(sim, 999, [-30, 0, 360]);
  for (let t = 0; t < 60 * 3 && sim.player.dead; t++) {
    W.Sim.tick(sim, idleInput({}));
  }
  const p = sim.player.pos;
  const d = Math.hypot(near.pos[0] - p[0], near.pos[2] - p[2]);
  assert.ok(d > 15, `重生点距最近敌人应 ≥15m (d=${d.toFixed(1)})`);
});
