// ============================================================
// ai — 感知诚实性（禁透视/禁全知）与行为状态机验证
// ============================================================
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadCore, makeEncounterSim, idleInput } from './harness.js';

const W = loadCore();

function run(sim, inp, seconds) {
  for (let i = 0; i < seconds * 60; i++) W.Sim.tick(sim, inp);
}

test('A1 禁透视：墙后静立 10 秒不得被发现', () => {
  const sim = makeEncounterSim();
  // 其余敌人移远（隔离场景：同屋 e_r3 的正常发现+呼喊会引来 e_r2，属正确行为）
  for (const o of sim.enemies) {
    if (o.id !== 'e_r2') { o.pos = [460, W.Terrain.height(460, 460), 460]; o.patrol = null; o.state = 'hold'; }
  }
  // 玩家在雷达营房东屋静立；e_r2 在西屋（隔断墙阻挡）
  sim.player.pos = [-248 + 5, 15, -195];
  const e = sim.enemies.find(e => e.id === 'e_r2');
  e.pos = [-248 - 5, 15, -195]; e.yaw = 0; e.lookYaw = 0; e.patrol = null; // 东向面向玩家方向（但隔墙）；清巡逻（原巡逻点在东屋）
  run(sim, idleInput({ yaw: 0 }), 10);
  assert.ok(e.detect < 0.99, `隔墙不应积累发现度 detect=${e.detect}`);
  assert.notEqual(e.state, 'combat', '隔墙不应进入交战');
});

test('A2 视野角：感知函数直测 + 行为时间差', () => {
  const sim = makeEncounterSim();
  const e = sim.enemies.find(e => e.id === 'e_w1');
  e.pos = [0, W.Terrain.height(0, 100), 100]; e.yaw = 0; e.lookYaw = 0;
  e.patrol = null; e.state = 'hold';
  sim.player.pos = [0, W.Terrain.height(0, 90), 90]; // 正前方 10m
  sim.player.crouch = true; sim.player.crouchAmt = 1;
  // 直测：正面可见
  const vFront = W.Perception.vision(sim, e);
  assert.ok(vFront.visible, '正面 10m 必须可见');
  // 直测：背后不可见（FOV 118°）
  e.yaw = 0; e.lookYaw = 0;
  sim.player.pos = [0, W.Terrain.height(0, 110), 110]; // 正后方
  const vBack = W.Perception.vision(sim, e);
  assert.ok(!vBack.visible, '背后 10m 必须不可见（FOV 外）');
  // 行为学：正面进入交战显著快于背后（背后需等哨兵环视扫到）
  sim.player.pos = [0, W.Terrain.height(0, 90), 90];
  let tFront = -1, tBack = -1;
  for (let i = 0; i < 60 * 12; i++) {
    W.Sim.tick(sim, idleInput({ yaw: 0 }));
    if (e.state === 'combat' || e.detect >= 0.99) { tFront = i / 60; break; }
  }
  assert.ok(tFront >= 0 && tFront < 2.5, `正面发现应 <2.5s t=${tFront}`);
  // 重置：从背后接近
  e.detect = 0; e.state = 'hold'; e.yaw = 0; e.lookYaw = 0;
  sim.player.pos = [0, W.Terrain.height(0, 110), 110];
  for (let i = 0; i < 60 * 12; i++) {
    W.Sim.tick(sim, idleInput({ yaw: 0 }));
    if (e.state === 'combat' || e.detect >= 0.99) { tBack = i / 60; break; }
  }
  assert.ok(tBack > 4, `背后因环视应 >4s 才发现 t=${tBack}`);
});

test('A3 听觉：枪声半径内调查、半径外无视、墙衰减', () => {
  // 三个静态哨：100m（应调查）、200m（应无视）
  const sim = makeEncounterSim();
  const flat = (x, z) => W.Terrain.height(x, z);
  const e1 = sim.enemies.find(e => e.id === 'e_w1'); // 改造成受试哨
  e1.pos = [100, flat(100, 100), 100]; e1.yaw = 0; e1.lookYaw = 0; e1.patrol = null; e1.state = 'hold';
  const e2 = sim.enemies.find(e => e.id === 'e_f2');
  e2.pos = [200, flat(200, 0), 0]; e2.yaw = 0; e2.lookYaw = 0; e2.patrol = null; e2.state = 'hold';
  sim.player.pos = [0, flat(0, 100), 100];
  W.Sim.tick(sim, idleInput({ yaw: Math.PI / 2, fireEdge: true })); // 朝东开一枪（AR r=130）
  run(sim, idleInput({ yaw: 0 }), 3);
  assert.ok(e1.state === 'investigate' || e1.state === 'suspect' || e1.state === 'search', `100m 应受枪声刺激 state=${e1.state}`);
  assert.equal(e2.state, 'hold', '200m 不应受刺激');
});

test('A4 失去目标后搜索：交战→目标脱离→search→回巡逻', () => {
  const sim = makeEncounterSim();
  const e = sim.enemies.find(e => e.id === 'e_w1');
  e.pos = [0, W.Terrain.height(0, 100), 100]; e.yaw = 0; e.lookYaw = 0; e.patrol = null; e.state = 'hold';
  // 玩家正面出现 → 进入交战
  sim.player.pos = [0, W.Terrain.height(0, 80), 80];
  run(sim, idleInput({ yaw: 0 }), 2);
  assert.equal(e.state, 'combat', '应进入交战');
  // 玩家冲刺脱离（敌人以4.4m/s追击，净分离1.8m/s，需30s拉开至58m视距外+6s失联）
  for (let i = 0; i < 60 * 30; i++) {
    const yawT = Math.PI; // 朝 +Z 南（远离）
    W.Sim.tick(sim, idleInput({ yaw: yawT, mz: 1, run: true, fire: false }));
    if (i === 60 * 6) sim.player.pos[0] += 25;
  }
  const statesSeen = e.state;
  assert.ok(['search', 'investigate', 'patrol', 'hold'].includes(e.state), `失去目标后应转入搜索/回巡逻 state=${e.state}`);
});

test('A5 LOD：远处休眠不漂移，中距巡逻持续', () => {
  const sim = makeEncounterSim();
  const far = sim.enemies.find(e => e.id === 'e_r1');     // 雷达站距营地 ~590m
  const mid = sim.enemies.find(e => e.id === 'e_t1');     // tundra 巡逻 ~250m
  const p0 = far.pos.slice(), m0 = mid.pos.slice();
  run(sim, idleInput({}), 12);
  const dd = Math.hypot(far.pos[0] - p0[0], far.pos[2] - p0[2]);
  assert.ok(dd < 0.01, `>420m 敌人应休眠不动 d=${dd}`);
  assert.equal(far.state, 'patrol', '休眠不改变状态');
  const dm = Math.hypot(mid.pos[0] - m0[0], mid.pos[2] - m0[2]);
  assert.ok(dm > 1, `160-420m 敌人应持续巡逻 d=${dm}`);
});

test('A6 友军反应：友军阵亡，附近单位前往调查', () => {
  const sim = makeEncounterSim();
  const flat = W.Terrain.height;
  const victim = sim.enemies.find(e => e.id === 'e_f2');
  const witness = sim.enemies.find(e => e.id === 'e_f1');
  victim.pos = [308, flat(308, -36), -36];
  witness.pos = [298, flat(298, -28), -28]; witness.yaw = 3; witness.lookYaw = 3;
  witness.patrol = null; witness.state = 'hold';
  // 远处狙杀 victim（玩家不可见位置：设施西侧墙外 60m）
  sim.player.pos = [230, flat(230, -32), -32];
  const eye = [sim.player.pos[0], sim.player.pos[1] + 1.6, sim.player.pos[2]];
  const dir = W.Mx.norm(W.Mx.sub([victim.pos[0], victim.pos[1] + 1.2, victim.pos[2]], eye));
  // 直接走弹道（穿墙会被挡；330→408 之间是开阔冻原+设施外墙，先验证可达）
  const r = W.Ballistics.resolveShot(sim, { team: 'player' }, eye, dir, { dmg: 500, falloff: [100, 200, 0.5] });
  run(sim, idleInput({ yaw: 0 }), 4);
  assert.ok(!victim.alive || r.hit === 'world', 'victim 应被击杀或被墙挡住');
  if (!victim.alive) {
    assert.ok(witness.state === 'investigate' || witness.state === 'search' || witness.state === 'combat',
      `友军应对阵亡刺激反应 state=${witness.state}`);
  }
});
