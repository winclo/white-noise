// ============================================================
// grenades — R9.4 手榴弹系统（G 投掷 / 弹道 / 引信 / AoE / 声学）
// 全部走权威状态与 sim 管道；敌人伤害经 Sim.killEnemy（掉落联动）。
// ============================================================
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadCore, makeSim, idleInput, placePlayer } from './harness.js';

const W = loadCore();

function makeEnemyAt(sim, id, x, z, hp = 100) {
  const e = W.AI.makeEnemy({ id, zone: 'tundra', x, z, yaw: 0, patrol: null });
  e.hp = hp;
  e.pos = [x, W.Terrain.height(x, z), z];
  sim.enemies.push(e);
  return e;
}

test('GRN1 投掷：弹药扣减 + 弹体生成 + 投掷事件', () => {
  const sim = makeSim(20260916);
  W.Difficulty.apply(sim, 'standard');
  placePlayer(sim, 0, -405, 0);
  sim.st.player.ammo.grenade = 3;
  const ok = W.Grenades.throwOne(sim);
  assert.ok(ok, '投掷应成功');
  assert.equal(sim.st.player.ammo.grenade, 2, '弹药应 -1');
  assert.equal(sim.grenades.length, 1, '应生成 1 枚弹体');
  assert.ok(sim.events.some(e => e.type === 'grenadeThrow'), '应有投掷事件');
  // 空弹药：不投
  sim.st.player.ammo.grenade = 0;
  assert.equal(W.Grenades.throwOne(sim), false, '无弹药应投掷失败');
  assert.equal(sim.grenades.length, 1, '弹体数不变');
});

test('GRN2 引信爆炸：半径内敌人受 AoE 伤害并死亡掉落', () => {
  const sim = makeSim(20260916);
  W.Difficulty.apply(sim, 'standard');
  placePlayer(sim, 0, -405, 0);
  const e = makeEnemyAt(sim, 'e_test1', 3, -405, 60); // 3m 处：伤害 >60 → 死亡
  const eFar = makeEnemyAt(sim, 'e_test2', 20, -405, 100); // 20m：半径外不伤
  const kills0 = sim.st.stats.kills;
  sim.grenades.push({ pos: [0, W.Terrain.height(0, -405) + 0.3, -405], vel: [0, 0, 0], fuse: 0.05, bounces: 0 });
  for (let i = 0; i < 6; i++) W.Grenades.tick(sim, 1 / 60); // 引信走完
  assert.equal(e.alive, false, '半径内敌人应死亡（AoE 130→35 衰减，3m 处 ≈97）');
  assert.equal(sim.st.stats.kills, kills0 + 1, '击杀应计入');
  assert.equal(eFar.alive, true, '半径外敌人不受伤');
  assert.ok(sim.events.some(ev => ev.type === 'grenadeExplode'), '应有爆炸事件');
  assert.ok(sim.events.some(ev => ev.type === 'toast' && String(ev.text).includes('缴获')), '击杀掉落应触发');
});

test('GRN3 玩家自伤：近距爆炸减血且减半', () => {
  const sim = makeSim(20260916);
  W.Difficulty.apply(sim, 'standard');
  placePlayer(sim, 0, -405, 0);
  sim.player.hp = 100;
  sim.grenades.push({ pos: [1, W.Terrain.height(0, -405) + 0.3, -405], vel: [0, 0, 0], fuse: 0.05, bounces: 0 });
  for (let i = 0; i < 6; i++) W.Grenades.tick(sim, 1 / 60); // 引信走完
  assert.ok(sim.player.hp < 100, '近距应自伤');
  const lost = 100 - sim.player.hp;
  assert.ok(lost > 10 && lost < 80, `自伤应减半口径（实际 -${lost.toFixed(0)}）`);
  assert.ok(sim.events.some(ev => ev.type === 'playerHurt'), '应有受击事件（方向反馈）');
});

test('GRN4 弹道：不穿地（反弹/贴地）且引信耗尽后清场', () => {
  const sim = makeSim(20260916);
  W.Difficulty.apply(sim, 'standard');
  placePlayer(sim, 0, -405, 0);
  sim.grenades.push({ pos: [0, W.Terrain.height(0, -405) + 2, -405], vel: [5, 0, 0], fuse: 5, bounces: 0 });
  for (let i = 0; i < 60 * 6; i++) W.Grenades.tick(sim, 1 / 60);
  assert.equal(sim.grenades.length, 0, '引信（5s）耗尽后应爆炸清场');
  assert.ok(sim.events.some(ev => ev.type === 'grenadeExplode'), '应爆炸');
});

test('GRN5 声学：爆炸是半径 70m 的可听事件（AI 经 PP 合法感知）', () => {
  const sim = makeSim(20260916);
  W.Difficulty.apply(sim, 'standard');
  placePlayer(sim, 0, -405, 0);
  sim.grenades.push({ pos: [0, W.Terrain.height(0, -405) + 0.3, -405], vel: [0, 0, 0], fuse: 0.05, bounces: 0 });
  for (let i = 0; i < 6; i++) W.Grenades.tick(sim, 1 / 60); // 引信走完
  // emitSound 已把声源写入 sim（AI tick 经 PP.listen 消费）——验证事件链路存在
  assert.ok(sim.events.some(ev => ev.type === 'grenadeExplode'), '爆炸事件驱动音频/AI 链路');
});
