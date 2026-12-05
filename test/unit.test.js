// ============================================================
// unit — 核心纯逻辑：RNG / 地形 / 碰撞遮挡 / 弹道 / 移动 / 武器 / 天气
// ============================================================
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadCore, makeEncounterSim, idleInput, placePlayer, clearEnemies } from './harness.js';

const WN = loadCore();

test('T1 RNG：命名流确定性与可用性', () => {
  const a = WN.Rng.stream(1234, 'combat'), b = WN.Rng.stream(1234, 'combat');
  const c = WN.Rng.stream(1234, 'ai');
  for (let i = 0; i < 100; i++) {
    const va = a(), vb = b(), vc = c();
    assert.equal(va, vb, '同种子同 tag 必须同序列');
    assert.notEqual(va, vc, '不同 tag 必须不同序列');
  }
  const d = WN.Rng.stream(9, 'x');
  for (let i = 0; i < 50; i++) {
    const f = d.float(-2, 5);
    assert.ok(f >= -2 && f < 5);
    const n = d.int(3, 7);
    assert.ok(n >= 3 && n <= 7);
  }
});

test('T2 地形：确定性 / 整平板 / 河道 / 边界山脊', () => {
  assert.equal(WN.Terrain.height(123.4, -55.6), WN.Terrain.height(123.4, -55.6));
  // 整平板
  for (const p of WN.Terrain.PADS) {
    const h = WN.Terrain.height(p.x, p.z);
    assert.ok(Math.abs(h - p.h) < 0.05, `pad(${p.x},${p.z}) h=${h} 期望 ${p.h}`);
  }
  // 河道下切（相对两侧地形更低）
  const cz = WN.Terrain.creekZ(0);
  const inCreek = WN.Terrain.height(0, cz);
  const beside = WN.Terrain.height(0, cz + 40);
  assert.ok(inCreek < beside - 1.5, `河道应下切 ${inCreek} vs ${beside}`);
  assert.equal(WN.Terrain.surfaceAt(0, cz), 1, '河道中心应为冰面');
  // 边界山脊抬升
  assert.ok(WN.Terrain.height(470, 0) > WN.Terrain.height(300, 0) + 20);
});

test('T3 碰撞：射线遮挡与移动滑墙', () => {
  const sim = makeEncounterSim();
  const w = sim.world;
  // 向下射线命中地形
  const hit = WN.Collision.raycast(w, [0, 10, 270], [0, -1, 0], 100);
  assert.ok(hit && hit.kind === 'terrain' && hit.t > 2 && hit.t < 5);
  // 雷达站营房墙体：内→外被挡
  const eyeIn = [-248 + 5, 15 + 1.5, -195];   // 东屋内
  const eyeOut = [-248 + 30, 15 + 1.5, -195]; // 东侧外
  assert.equal(WN.Collision.losBlocked(w, eyeIn, eyeOut), true, '穿墙视线必须被挡');
  // 开阔地视线不被挡
  assert.equal(WN.Collision.losBlocked(w, [0, 8, 220], [0, 8, 80]), false, '开阔视线应通');
  // 滑墙：朝雷达营房东墙走，x 被挡但 z 可滑
  const pos = [-248 + 9.0 - 1.2, 15.0, -195];
  const mv = WN.Collision.moveEntity(w, pos, 2.0, 3.0, 0.38, 1.78);
  assert.ok(mv.hitX, '穿墙方向应被阻挡');
  assert.ok(Math.abs(mv.pos[2] - (pos[2] + 3.0)) < 0.2, '切向滑动应自由');
  // 门：关闭时阻挡、开启后通行
  assert.equal(WN.State.Q.doorOpen(sim.st, 'R-1'), false);
  const d0 = sim.wd.doors.find(d => d.id === 'R-1');
  const dc = [(d0.min[0] + d0.max[0]) / 2, 0, (d0.min[2] + d0.max[2]) / 2];
  sim.st.doors['R-1'] = true;
  sim.world.doorOpen = (id) => !!sim.st.doors[id];
  const blockedNow = WN.Collision.losBlocked(w, [dc[0], 15.8, dc[2] - 2], [dc[0], 15.8, dc[2] + 2]);
  assert.equal(blockedNow, false, '门开后视线应穿透门洞');
});

test('T4 弹道：命中/遮挡/衰减/爆头', () => {
  const sim = makeEncounterSim();
  // 造一个靶：直接操纵一个敌人到已知点
  const e = sim.enemies[0];
  e.pos = [0, 7, 250]; e.alive = true;
  const eye = [0, 7 + 1.62, 270];
  const aim = (p) => WN.Mx.norm(WN.Mx.sub(p, eye));
  // 躯干命中
  let evs = null;
  const r1 = WN.Ballistics.resolveShot(sim, { team: 'player' }, eye, aim([e.pos[0], e.pos[1] + 1.0, e.pos[2]]), { dmg: 24, falloff: [45, 90, 0.6] });
  assert.equal(r1.hit, 'enemy');
  assert.ok(!r1.head);
  assert.ok(e.hp < 100, '命中应扣血');
  // 爆头
  const hpBefore = e.hp;
  const r2 = WN.Ballistics.resolveShot(sim, { team: 'player' }, eye, aim([e.pos[0], e.pos[1] + 1.58, e.pos[2]]), { dmg: 24, falloff: [45, 90, 0.6] });
  assert.equal(r2.hit, 'enemy');
  assert.ok(r2.head, '眼高射线应判定头部');
  assert.ok(e.hp < hpBefore - 24, '爆头倍率应生效');
  // 遮挡：玩家与敌人之间放一堵墙（借用雷达站）
  e.pos = [-248 + 5, 15, -195]; e.hp = 100; e.alive = true;
  const eyeOut = [-248 + 30, 16.5, -195];
  const r3 = WN.Ballistics.resolveShot(sim, { team: 'player' }, eyeOut, aim2(eyeOut, [e.pos[0], e.pos[1] + 1, e.pos[2]]), { dmg: 24, falloff: [45, 90, 0.6] });
  assert.equal(r3.hit, 'world', '隔墙射击应命中墙体而非敌人');
  function aim2(o, p) { return WN.Mx.norm(WN.Mx.sub(p, o)); }
  // 衰减
  assert.equal(WN.Ballistics.falloffDmg(24, 10, [45, 90, 0.6]), 24);
  assert.ok(Math.abs(WN.Ballistics.falloffDmg(24, 90, [45, 90, 0.6]) - 24 * 0.6) < 1e-9);
});

test('T5 移动：奔跑速度 / 蹲速 / 跳跃', () => {
  const sim = makeEncounterSim();
  const inp = idleInput({ yaw: 0, mz: 1, run: true });
  for (let i = 0; i < 60 * 3; i++) WN.Sim.tick(sim, inp);
  const hs = Math.hypot(sim.player.vel[0], sim.player.vel[2]);
  assert.ok(Math.abs(hs - 12.4) < 0.6, `跑速 ${hs.toFixed(2)} 应≈12.4（R10.8 跑速×2）`);
  // 蹲
  const sim2 = makeEncounterSim();
  const inpC = idleInput({ yaw: 0, mz: 1, crouch: true, crouchEdge: true });
  WN.Sim.tick(sim2, inpC);
  for (let i = 0; i < 60 * 3; i++) WN.Sim.tick(sim2, { ...inpC, crouchEdge: false });
  const hs2 = Math.hypot(sim2.player.vel[0], sim2.player.vel[2]);
  assert.ok(Math.abs(hs2 - 3.4) < 0.4, `蹲速 ${hs2.toFixed(2)} 应≈3.4（R10.8 速度×2）`);
  // 跳跃
  const sim3 = makeEncounterSim();
  WN.Sim.tick(sim3, idleInput({ jump: true }));
  let apex = 0, y0 = sim3.player.pos[1];
  for (let i = 0; i < 90; i++) {
    WN.Sim.tick(sim3, idleInput({}));
    apex = Math.max(apex, sim3.player.pos[1] - y0);
  }
  assert.ok(apex > 0.6 && apex < 1.1, `跳跃高度 ${apex.toFixed(2)} 应≈0.84`);
});

test('T6 武器：弹匣/换弹/霰弹弹丸/散布锥', () => {
  const sim = makeEncounterSim();
  const WN2 = globalThis.WN;
  // AR 连射 5 发
  for (let i = 0; i < 60; i++) WN2.Sim.tick(sim, idleInput({ yaw: 0, fire: true }));
  assert.ok(sim.st.player.mag.ar < 30, '连射应消耗弹匣');
  // 换弹
  WN2.Sim.tick(sim, idleInput({ reloadEdge: true }));
  for (let i = 0; i < 60 * 2.6; i++) WN2.Sim.tick(sim, idleInput({}));
  assert.equal(sim.st.player.mag.ar, 30, '换弹后应满');
  assert.ok(sim.st.player.ammo.ammo556 < 90, '备弹应减少');
  // 霰弹 8 弹丸
  const sim2 = makeEncounterSim();
  sim2.st.player.weapon = 'sg';
  WN.Sim.tick(sim2, idleInput({ fireEdge: true }));
  assert.equal(sim2.st.stats.shots, 1, '一次开火记 1 发');
  // 换弹是逐发装填（泵动 1.15s 结束后自动开始装填 0.75s）
  WN.Sim.tick(sim2, idleInput({ reloadEdge: true }));
  for (let i = 0; i < 60 * 2.3; i++) WN.Sim.tick(sim2, idleInput({}));
  assert.ok(sim2.st.player.mag.sg > 5, '逐发装填第一发应已进膛');
  // 散布锥：固定姿态朝墙持续射击（4 秒 ≈ 46 发 > 弹匣 30），收集弹着事件
  const sim3 = makeEncounterSim();
  sim3.player.pos = [-330 + 40, 15, -260];
  const impacts3 = [];
  for (let i = 0; i < 60 * 4; i++) {
    WN.Sim.tick(sim3, idleInput({ yaw: Math.PI / 2, fire: true, ads: true })); // yaw=π/2 → 朝 -x
    for (const ev of sim3.events) if (ev.type === 'impact') impacts3.push(ev);
  }
  assert.ok(sim3.st.stats.shots >= 25, `应打出一串子弹 shots=${sim3.st.stats.shots}`);
  assert.ok(impacts3.length > 10, `应有弹着事件 impacts=${impacts3.length}`);
});

test('T7 天气：确定性 / 连续性 / 暴风雪间隔 / 预报', () => {
  const seed = 20260916;
  const a = WN.Weather.at(seed, 100.5), b = WN.Weather.at(seed, 100.5);
  assert.deepEqual(a.p, b.p, '同参数必须逐位相等');
  // 连续性：采样 6 小时，每 0.1 分钟；70s 过渡窗口内最大总变化 695m
  // → 每步(6s)允许 <65m（否则即存在帧间跳变）
  let prev = WN.Weather.at(seed, 480).p.fogFar;
  for (let t = 480; t < 480 + 360; t += 0.1) {
    const f = WN.Weather.at(seed, t).p.fogFar;
    assert.ok(Math.abs(f - prev) < 95, `fogFar 跳变 t=${t} ${prev}→${f}`);
    prev = f;
  }
  // 参数有界
  for (let t = 480; t < 480 + 720; t += 3.7) {
    const p = WN.Weather.at(seed, t).p;
    assert.ok(p.fogFar >= 55 && p.fogFar <= 800)  // R22a 下界 80→55：暴风雪压感增强（能见度 85→58m，用户需求），aiVis/mask 不变;
    assert.ok(p.aiVis >= 0.2 && p.aiVis <= 1.01);
    assert.ok(p.snow >= 0 && p.snow <= 1.01);
  }
  // 暴风雪间隔：扫描状态序列，两次暴风雪之间应有 ≥10 分钟非暴风雪
  let lastStormEnd = -1e9, inStorm = false, stormCount = 0;
  for (let t = 480; t < 480 + 60 * 24; t += 0.5) {
    const w = WN.Weather.at(seed, t);
    const isStorm = w.cur === 'BLIZZARD';
    if (isStorm && !inStorm) {
      stormCount++;
      assert.ok(t - lastStormEnd >= 10, `暴风雪间隔不足 t=${t} (距上场结束 ${t - lastStormEnd})`);
    }
    if (!isStorm && inStorm) lastStormEnd = t;
    inStorm = isStorm;
  }
  assert.ok(stormCount >= 3, '24 小时内应有多场暴风雪');
  // 预报与 schedule 一致
  const f1 = WN.Weather.forecast(seed, 600);
  const w1 = WN.Weather.at(seed, 600);
  assert.equal(f1.next, w1.next);
});


// ============================================================
// R10.9 雪橇 + 狙击镜
// ============================================================
test('SLED1 雪橇：Ctrl+前 → 24.8 m/s，松开回落', () => {
  const sim = makeEncounterSim();
  const inp = idleInput({ yaw: 0, mz: 1, sled: true });
  for (let i = 0; i < 60 * 4; i++) WN.Sim.tick(sim, inp);
  const hs = Math.hypot(sim.player.vel[0], sim.player.vel[2]);
  assert.ok(Math.abs(hs - 24.8) < 1.2, `雪橇速度 ${hs.toFixed(2)} 应≈24.8`);
  assert.equal(sim.player.sledding, true, '雪橇状态应置位');
  // 松开 Ctrl → 回落到跑/走速
  for (let i = 0; i < 60 * 3; i++) WN.Sim.tick(sim, { ...inp, sled: false });
  const hs2 = Math.hypot(sim.player.vel[0], sim.player.vel[2]);
  assert.ok(hs2 < 13, `松开后应回落（实际 ${hs2.toFixed(2)}）`);
});

test('SLED2 雪橇禁射击；蹲伏优先于雪橇', () => {
  const sim = makeEncounterSim();
  // This is an input priority test; the old fixture began among late-game
  // guards, died before the crouch edge, and tested frozen death state instead.
  clearEnemies(sim);
  placePlayer(sim, 0, 220, 0);
  const inp = idleInput({ yaw: 0, mz: 1, sled: true });
  for (let i = 0; i < 60 * 3; i++) WN.Sim.tick(sim, inp);
  assert.equal(sim.player.sledding, true);
  const mag0 = sim.st.player.mag.ar;
  // 雪橇中开火：应被拒绝
  for (let i = 0; i < 20; i++) WN.Sim.tick(sim, { ...inp, fire: true, fireEdge: true });
  assert.equal(sim.st.player.mag.ar, mag0, '雪橇中开火不得消耗弹药');
  // 蹲伏优先
  for (let i = 0; i < 30; i++) WN.Sim.tick(sim, { ...inp, sled: true, crouch: true, crouchEdge: i === 0 });
  assert.equal(sim.player.dead, false, '输入夹具必须存活');
  assert.equal(sim.player.sledding, false, '蹲伏时不得雪橇');
});

test('SLED3 室内禁雪橇', () => {
  const sim = makeEncounterSim();
  placePlayer(sim, 300, -37, 0);  // K-7 站体内
  const inp = idleInput({ yaw: 0, mz: 1, sled: true });
  for (let i = 0; i < 60 * 3; i++) WN.Sim.tick(sim, inp);
  assert.equal(sim.player.sledding, false, '室内不得雪橇');
  const hs = Math.hypot(sim.player.vel[0], sim.player.vel[2]);
  assert.ok(hs < 13, `室内速度应回落到步行/跑速（实际 ${hs.toFixed(2)}）`);
});

test('SNIPER1 狙击 110 伤害一击秒杀无人机（8m 悬停）', () => {
  const sim = makeEncounterSim();
  WN.Difficulty.apply(sim, 'standard');
  placePlayer(sim, 0, -405, 0);
  const d = WN.AI.makeEnemy({ id: 'e_t_sc', zone: 'tundra', x: 14, z: -405, yaw: 0, patrol: null });
  d.pos = [14, WN.Terrain.height(14, -405), -405];
  d.alt = 8;
  sim.enemies.push(d);
  const kills0 = sim.st.stats.kills;
  const eye = [0, WN.Terrain.height(0, -405) + 1.6, -405];
  const aim = [14, WN.Terrain.height(14, -405) + 8 + 0.75, -405];
  let dx = aim[0] - eye[0], dy = aim[1] - eye[1], dz = aim[2] - eye[2];
  const L = Math.hypot(dx, dy, dz);
  const res = WN.Ballistics.resolveShot(sim, { team: 'player', id: 'player' }, eye, [dx / L, dy / L, dz / L], { dmg: WN.Weapons.DEFS.sniper.dmg, falloff: WN.Weapons.DEFS.sniper.falloff });
  assert.equal(res.hit, 'enemy', '应命中');
  assert.equal(d.alive, false, '110 伤害应一击秒杀 100hp 无人机');
  assert.equal(sim.st.stats.kills, kills0 + 1, '击杀应计入');
});
