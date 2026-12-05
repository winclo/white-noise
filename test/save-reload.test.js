// ============================================================
// save-reload — R8 PHASE 6：Save/Reload 全流程（S0-S6）
// 每阶段：syncToState → encode → decode → 以解码状态重建 sim →
// 校验 player/HP/ammo/weapon/mission/doors/enemy/weather/difficulty。
// ============================================================
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadCore, makeSim, idleInput } from './harness.js';

const W = loadCore();

function saveAndReload(sim) {
  W.Sim.syncToState(sim);
  const encoded = W.State.encode(sim.st);
  const decoded = W.State.decode(encoded);
  return makeSim(sim.st.seed, decoded);
}

// 推进到指定阶段的辅助（teleport 摆位合法：验证的是存档/加载，不是导航）
function driveTo(sim, stage) {
  const T = W.Terrain;
  if (stage === 'S0') { /* 新存档 */ }
  if (stage === 'S1') { // K-7 前：tundra 中部
    sim.player.pos = [100, T.height(100, 100), 100];
    sim.st.tMin = 500;
  }
  if (stage === 'S2') { // 进入 K-7 后
    sim.player.pos = [300, T.height(300, -30), -30];
    sim.st.flags.enteredFacility = true;
    sim.st.doors['S-3'] = true;
  }
  if (stage === 'S3') { // breaker 后
    sim.st.facilities.power = true;
    sim.st.missions.M3.status = 'done';
  }
  if (stage === 'S4') { // 战斗后
    sim.st.stats.kills = 3;
    sim.player.hp = 67;
    sim.st.player.mag.ar = 7;
    if (sim.enemies[3]) sim.enemies[3].hp = 40;
  }
  if (stage === 'S5') { // 任务完成后
    sim.st.missions.M1.status = 'done';
    sim.st.missions.M3.status = 'done';
    sim.st.intel.clues = ['C1', 'C2', 'C3'];
  }
  if (stage === 'S6') { // 终局
    sim.st.missions.M5.status = 'done';
    sim.st.flags.ending = true;
  }
  sim.st.tMin += 3; // 天气推进一点
  W.Sim.syncToState(sim);
}

const STAGES = ['S0', 'S1', 'S2', 'S3', 'S4', 'S5', 'S6'];

for (const stage of STAGES) {
  test(`SAVE-RELOAD ${stage}: 全字段恢复一致`, () => {
    const sim1 = makeSim(20260916);
    W.Difficulty.apply(sim1, 'standard');
    driveTo(sim1, stage);
    W.Sim.syncToState(sim1);
    const before = {
      pos: sim1.player.pos.map(v => +v.toFixed(2)),
      hp: sim1.player.hp,
      ammo: JSON.stringify(sim1.st.player.ammo),
      weapon: sim1.st.player.weapon,
      mag: JSON.stringify(sim1.st.player.mag),
      missions: JSON.stringify(sim1.st.missions),
      doors: JSON.stringify(sim1.st.doors),
      enemies: JSON.stringify(sim1.enemies.map(e => ({ id: e.id, hp: e.hp, alive: e.alive, state: e.state }))),
      tMin: +sim1.st.tMin.toFixed(3),
      ending: !!sim1.st.flags.ending,
      clues: JSON.stringify(sim1.st.intel.clues),
    };
    const sim2 = saveAndReload(sim1);
    const after = {
      pos: sim2.player.pos.map(v => +v.toFixed(2)),
      hp: sim2.player.hp,
      ammo: JSON.stringify(sim2.st.player.ammo),
      weapon: sim2.st.player.weapon,
      mag: JSON.stringify(sim2.st.player.mag),
      missions: JSON.stringify(sim2.st.missions),
      doors: JSON.stringify(sim2.st.doors),
      enemies: JSON.stringify(sim2.enemies.map(e => ({ id: e.id, hp: e.hp, alive: e.alive, state: e.state }))),
      tMin: +sim2.st.tMin.toFixed(3),
      ending: !!sim2.st.flags.ending,
      clues: JSON.stringify(sim2.st.intel.clues),
    };
    assert.deepEqual(after.pos, before.pos, `位置应一致`);
    assert.equal(after.hp, before.hp, 'HP 应一致');
    assert.equal(after.ammo, before.ammo, '弹药应一致');
    assert.equal(after.weapon, before.weapon, '武器应一致');
    assert.equal(after.mag, before.mag, '弹匣应一致');
    assert.equal(after.missions, before.missions, '任务应一致');
    assert.equal(after.doors, before.doors, '门应一致');
    assert.equal(after.enemies, before.enemies, '敌人状态应一致');
    assert.equal(after.tMin, before.tMin, '天气时刻应一致');
    assert.equal(after.ending, before.ending, '终局态应一致');
    assert.equal(after.clues, before.clues, '线索应一致');
    // 难度档：重建后应用同一难度并逐值一致
    W.Difficulty.apply(sim2, 'standard');
    assert.equal(W.Difficulty.of(sim2).acc, W.Difficulty.of(sim1).acc, '难度应一致');
  });

  test(`SAVE-RELOAD ${stage}: 重载后可继续推进（不卡死/不复活异常/门不重锁）`, () => {
    const sim1 = makeSim(20260916);
    W.Difficulty.apply(sim1, 'standard');
    driveTo(sim1, stage);
    const sim2 = saveAndReload(sim1);
    W.Difficulty.apply(sim2, 'standard');
    // 继续推进 10s：不报错、玩家不被卡死、门状态不被重置
    const startPos = sim2.player.pos.slice();
    for (let t = 0; t < 60 * 10; t++) {
      W.Sim.tick(sim2, idleInput({ mz: 1, run: true, yaw: sim2.player.yaw }));
    }
    const moved = Math.hypot(sim2.player.pos[0] - startPos[0], sim2.player.pos[2] - startPos[2]);
    assert.ok(moved > 1, `玩家应可继续移动（实际 ${moved.toFixed(2)}m）`);
    assert.ok(!sim2.player.dead, '不应死亡');
    // 门：若之前是开的，加载后仍应可开（不被重锁死）
    for (const d of sim2.wd.doors) {
      if (d.jammed) continue;
      if (d.locked === 'power' && !sim2.st.facilities.power) continue;
      const wasOpen = W.State.Q.doorOpen(sim2.st, d.id);
      const p = { type: 'door', doorRef: d, id: d.id, label: d.label };
      W.Interact.use(sim2, p);
      assert.equal(W.State.Q.doorOpen(sim2.st, d.id), !wasOpen, `${d.id} 应可切换开关状态`);
    }
  });
}
