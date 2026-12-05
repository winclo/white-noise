// ============================================================
// projectiles — R10.7 敌方投掷物（无人机炸弹 / 重装火箭 / 飞行高度）
// 全部走权威状态与 sim 管道；爆炸只伤玩家（敌不误伤）。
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

test('PJ1 无人机飞行高度：爬升到 8m+ 悬停，死亡后坠落', () => {
  const sim = makeSim(20260921);
  W.Difficulty.apply(sim, 'standard');
  placePlayer(sim, 0, -405, 0);
  const d = makeEnemyAt(sim, 'e_t_pj', 6, -405);
  d.state = 'combat';
  for (let i = 0; i < 60 * 8; i++) W.AI.tick(sim, d, 1 / 60); // 8 秒
  assert.ok(d.alt >= 7.8, `无人机应爬升到 ~8m 悬停（实际 alt=${d.alt.toFixed(2)}）`);
  const altAir = d.alt;
  d.alive = false;
  for (let i = 0; i < 60 * 1.2; i++) W.AI.tick(sim, d, 1 / 60); // 1.2s 坠落
  assert.equal(d.alt, 0, '被击落应坠落（10m/s 衰减）');
  assert.ok(altAir > 7.8);
});

test('PJ2 飞行命中体：玩家朝 8m 高度的无人机射击可命中', () => {
  const sim = makeSim(20260921);
  W.Difficulty.apply(sim, 'standard');
  placePlayer(sim, 0, -405, 0);
  const d = makeEnemyAt(sim, 'e_t_pj', 10, -405, 50);
  d.alt = 8;
  const ground = W.Terrain.height(0, -405);
  const eye = [0, ground + 1.6, -405];
  // 朝无人机躯干中心（10m 前、8m 高 +0.75 躯干中点）
  const aim = [10, ground + 8 + 0.75, -405];
  let dx = aim[0] - eye[0], dy = aim[1] - eye[1], dz = aim[2] - eye[2];
  const L = Math.hypot(dx, dy, dz);
  const dir = [dx / L, dy / L, dz / L];
  const res = W.Ballistics.resolveShot(sim, { team: 'player', id: 'player' }, eye, dir, { dmg: 30, falloff: [25, 70, 0.5] });
  assert.equal(res.hit, 'enemy', '应命中悬停中的无人机');
  assert.equal(d.hp < 50, true, '无人机应受伤害');
});

test('PJ3 无人机投弹：战斗中近顶投下 ≤2 颗，落地爆炸伤玩家', () => {
  const sim = makeSim(20260921);
  W.Difficulty.apply(sim, 'standard');
  placePlayer(sim, 0, -405, 0);
  const d = makeEnemyAt(sim, 'e_t_pj', 5, -405);
  W.AI.enterCombat(sim, d);  // enterCombat 内部置 combat 并装填炸弹（勿预置 state——会早退）
  assert.equal(d.bombsLeft, 2, '进入战斗应装填 2 颗炸弹');
  for (let i = 0; i < 60 * 10; i++) {
    W.AI.tick(sim, d, 1 / 60);
    W.Projectiles.tick(sim, 1 / 60);
  }
  assert.ok(d.bombsLeft <= 0, '投弹应耗尽（近顶悬停）');
  assert.ok(sim.st.stats && true);
  // 玩家应被爆炸波及（炸弹朝玩家落点投）
  assert.ok(sim.player.hp < 100, `玩家应受炸弹 AoE 伤害（hp=${sim.player.hp}）`);
});

test('PJ4 重装火箭：战斗中冷却发射，命中近身爆炸伤害', () => {
  const sim = makeSim(20260921);
  W.Difficulty.apply(sim, 'standard');
  placePlayer(sim, 0, -405, 0);
  const m = makeEnemyAt(sim, 'e_c_pj', 25, -405);
  W.AI.enterCombat(sim, m);
  let launched = 0;
  for (let i = 0; i < 60 * 12; i++) {
    const before = sim.projectiles.length;
    W.AI.tick(sim, m, 1 / 60);
    if (sim.projectiles.length > before) launched++;
    W.Projectiles.tick(sim, 1 / 60);
  }
  assert.ok(launched >= 1, '战斗 12s 内应发射至少 1 枚火箭');
  assert.ok(sim.player.hp < 100, `玩家站桩不动应被火箭波及（hp=${sim.player.hp}）`);
});

test('PJ5 敌方爆炸不误伤友军；远距玩家不受伤害', () => {
  const sim = makeSim(20260921);
  W.Difficulty.apply(sim, 'standard');
  placePlayer(sim, 0, -405, 0);
  const near = makeEnemyAt(sim, 'e_c_pj2', 2, -405); // 爆点旁的敌人
  const far = makeEnemyAt(sim, 'e_c_pj3', 30, -405);
  placePlayer.id = 0;
  sim.player.pos = [200, W.Terrain.height(200, -405), -405]; // 玩家远离
  sim.projectiles.push({ kind: 'bomb', pos: [2, W.Terrain.height(2, -405) + 0.5, -405], vel: [0, 0, 0], grav: 10, life: 5, r: 4.5, dmg: 46, dmgMin: 14 });
  for (let i = 0; i < 30; i++) W.Projectiles.tick(sim, 1 / 60);
  assert.equal(near.alive, true, '爆炸不应误伤附近敌人');
  assert.equal(sim.player.hp, 100, '远处玩家不应受伤');
  assert.ok(sim.events.some(e => e.type === 'grenadeExplode'), '应有爆炸事件（FX/音频接线复用）');
});

test('PJ6 弹道事件：玩家 muzzle→tracer 起点在枪口位（非视线轴心）', () => {
  // 该项为 render 侧行为（fx.spawnTracer 飞行弹段），core 只验证事件序列存在
  const sim = makeSim(20260921);
  W.Difficulty.apply(sim, 'standard');
  placePlayer(sim, 0, -405, 0);
  const e = makeEnemyAt(sim, 'e_r_pj', 8, -405);
  e.state = 'combat';
  W.AI.enterCombat(sim, e);
  for (let i = 0; i < 60 * 6; i++) { W.AI.tick(sim, e, 1 / 60); }
  assert.ok(sim.events.some(ev => ev.type === 'enemyMuzzle'), '敌人开火应有 muzzle 事件（fx 枪口焰+弹道的数据源）');
});
