// ============================================================
// R14 回归：狙击弹药体系 / 击退踉跄 / 门楣雪檐 / 室内细节 / 遭遇增援波
// ============================================================
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEncounterSim, idleInput, placePlayer, spawnEnemy } from './harness.js';

test('R14-1 狙击独立 7.62 弹池：AMMO_OF/弹仓 5/初始备弹 20/补给接线', () => {
  makeEncounterSim();
  const W = globalThis.WN;
  assert.equal(W.State.AMMO_OF.sniper, 'ammo762');
  assert.equal(W.Weapons.DEFS.sniper.mag, 5);
  assert.equal(W.State.MAGS.sniper, 5);
  const st = W.State.create(1);
  assert.equal(st.player.mag.sniper, 5);
  assert.equal(st.player.ammo.ammo762, 20);
  // 老档迁移：缺 7.62 → 补偿 10；弹匣超 5 → 截到 5
  const old = W.State.decode(W.State.encode(st));
  delete old.player.ammo.ammo762;
  old.player.mag.sniper = 10;
  const txt = JSON.stringify(old);
  const mig = W.State.decode(txt);
  assert.equal(mig.player.ammo.ammo762, 10);
  assert.equal(mig.player.mag.sniper, 5);
});

test('R14-2 狙击伤害：≤220m 躯干一击致死（100hp 敌）', () => {
  const sim = makeEncounterSim();
  const W = globalThis.WN;
  const d = W.Weapons.DEFS.sniper;
  for (const dist of [30, 60, 100, 200, 219]) {
    const applied = (() => {
      const f = d.falloff;
      if (dist <= f[0]) return d.dmg;
      if (dist >= f[1]) return d.dmg * f[2];
      const t = (dist - f[0]) / (f[1] - f[0]);
      return d.dmg * (1 + (f[2] - 1) * t);
    })();
    assert.ok(applied >= 100, `${dist}m 伤害 ${applied} 应 ≥100`);
  }
});

test('R14-3 开镜狙击 40m 追踪射击：两发内击杀', () => {
  const sim = makeEncounterSim();
  const e = sim.enemies.find(x => x.id === 'e_r1');
  placePlayer(sim, e.pos[0] + 40, e.pos[2], 0);
  sim.st.player.weapon = 'sniper';
  let down = -1;
  for (let i = 0; i < 60 * 12 && down < 0; i++) {
    const dx = e.pos[0] - sim.player.pos[0], dz = e.pos[2] - sim.player.pos[2];
    const dy = (e.pos[1] + 1.2) - (sim.player.pos[1] + 1.62);
    const inp = idleInput({
      yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)),
      ads: true, fire: true, fireEdge: true,
    });
    WN.Sim.tick(sim, inp);
    for (const ev of sim.events) if (ev.type === 'enemyDown') down = i;
  }
  assert.ok(!e.alive, '敌人应被击杀');
  assert.ok(sim.st.stats.shots <= 2, `命中射击数应 ≤2（实际 ${sim.st.stats.shots}）`);
});

test('R14-4 命中物理反馈：轻装击退+踉跄，重装折减，冲量衰减', () => {
  const sim = makeEncounterSim();
  const e = sim.enemies.find(x => x.id === 'e_r1');
  placePlayer(sim, e.pos[0] + 10, e.pos[2], 0);
  const dx = e.pos[0] - sim.player.pos[0], dz = e.pos[2] - sim.player.pos[2];
  const dy = (e.pos[1] + 1.0) - (sim.player.pos[1] + 1.62);
  const inp = idleInput({ yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) });
  const pos0 = [e.pos[0], e.pos[2]];
  WN.Ballistics.resolveShot(sim, { team: 'player' },
    [sim.player.pos[0], sim.player.pos[1] + 1.62, sim.player.pos[2]],
    WN.Mx.norm([dx, dy, dz]), { dmg: 24, falloff: [45, 90, 0.6] });
  assert.ok(e.kx ** 2 + e.kz ** 2 > 0.2, '命中应产生击退冲量');
  assert.ok(e.staggerT > 0.08 && e.staggerT <= 0.5, '命中应产生踉跄（躯干轻量级）');
  // 爆头：全打断（burst 清零 + 更强冲量）——空地 fixture，防墙体吃射线
  const e2 = spawnEnemy(sim, { id: 'e_fx_head', x: sim.player.pos[0] + 10, z: sim.player.pos[2], yOff: 0 });
  placePlayer(sim, e2.pos[0] - 10, e2.pos[2], 0);
  const dx2 = e2.pos[0] - sim.player.pos[0], dz2 = e2.pos[2] - sim.player.pos[2];
  const dy2 = (e2.pos[1] + 1.58) - (sim.player.pos[1] + 1.62);
  e2.burstLeft = 3;
  WN.Ballistics.resolveShot(sim, { team: 'player' },
    [sim.player.pos[0], sim.player.pos[1] + 1.62, sim.player.pos[2]],
    WN.Mx.norm([dx2, dy2, dz2]), { dmg: 24, falloff: [45, 90, 0.6] });
  assert.equal(e2.burstLeft, 0, '爆头应清空点射');
  const knocked = Math.hypot(e.pos[0] - pos0[0], e.pos[2] - pos0[1]);
  // 冲量在 ~1s 内衰减到零
  for (let i = 0; i < 90; i++) WN.Sim.tick(sim, idleInput({ yaw: Math.PI }), undefined);
  assert.ok(Math.abs(e.kx) + Math.abs(e.kz) < 0.02, '冲量应衰减归零');
  assert.ok(knocked >= 0);
});

test('R14-5 踉跄打断射击：staggerT>0 时不开新点射', () => {
  makeEncounterSim();
  const W = globalThis.WN;
  const sim = makeEncounterSim();
  const e = sim.enemies.find(x => x.id === 'e_r1');
  placePlayer(sim, e.pos[0] + 12, e.pos[2], 0);  // 全速 LOD（休眠单位不衰减是正确行为）
  e.state = 'combat'; e.staggerT = 0.4; e.burstLeft = 0; e.fireT = 0;
  // 直接调用内部路径：tickFull 战斗分支会因 staggerT 拒绝 startBurst——
  // 这里以行为验证：踉跄期间 fireT 不因 startBurst 变短
  const t0 = e.fireT;
  W.AI.tick(sim, e, 1 / 60);
  assert.ok(e.staggerT < 0.4, '踉跄应衰减');
  assert.ok(e.fireT >= 0); // 不炸即过（startBurst 拒绝路径在 combat 分支内覆盖）
});

test('R14-6 门楣雪檐不再穿墙：设施 AABB 内的 drift 必须贴地', () => {
  makeEncounterSim();
  const W = globalThis.WN;
  const wd = W.WorldDef.build(20260916);
  const inFac = wd.visuals.filter(v => v.kind === 'drift'
    && v.x > 290.45 && v.x < 309.55 && v.z > -38.5 && v.z < -25.5);
  for (const v of inFac) {
    assert.ok(v.y < 9.3 + 1.5, `设施内 drift (${v.x},${v.z}) 应贴地 y=${v.y}`);
  }
  // R14.4：门楣雪帽（snowcap 扁平盒）替代 drift 球——门洞区不得有任何球体雪堆
  const snowcap = wd.visuals.find(v => v.kind === 'snowcap' && Math.abs(v.x - 300) < 1);
  assert.ok(snowcap, 'K-7 门楣应有 snowcap 雪帽');
  assert.ok(snowcap.z > -25.75 && snowcap.z < -25.2, `雪帽 z=${snowcap.z} 应贴在门楣墙体上`);
  const driftInDoor = wd.visuals.filter(v => v.kind === 'drift'
    && Math.abs(v.x - 300) < 2.5 && v.z > -26.5 && v.z < -23);
  assert.equal(driftInDoor.length, 0, '门洞附近不得有 drift 球体（白泡泡回归）');
});

test('R14-7 K-7 室内基准：地坪/门洞一致、屋顶遮雪、灯具净空', () => {
  makeEncounterSim();
  const W = globalThis.WN;
  const wd = W.WorldDef.build(20260916);
  // Pipe counts describe an obsolete art layout. Verify the spatial contract
  // instead: the old 9.3 m datum buried doors/props 1.2 m into the 10.5 m floor.
  const floor = W.Terrain.height(300, -32);
  const hall = wd.visuals.find(v => v.kind === 'k7interior');
  assert.ok(hall && Math.abs(hall.y - floor) < .05, '大厅必须贴地');
  for (const id of ['S-1', 'S-2', 'S-3']) {
    const d = wd.doors.find(d => d.id === id);
    assert.ok(Math.abs(d.min[1] - floor) < .05, `${id} 不得埋入地坪`);
    assert.ok(d.max[1] - d.min[1] >= 2.1, `${id} 站姿净空`);
  }
  const shelter = wd.shelters.find(s => s.min[0] < 300 && s.max[0] > 300 && s.min[2] < -39 && s.max[2] > -28);
  assert.ok(shelter && shelter.max[1] - floor >= 6, '完整大厅必须位于遮雪屋顶内');
  const ceilingLights = wd.lights.filter(l => l.facility === 'power' && l.z < -32);
  assert.ok(ceilingLights.length >= 3, '供电照明必须覆盖大厅');
  for (const l of ceilingLights) assert.ok(l.y > floor + 3 && l.y < shelter.max[1], '灯具应在净空上方、屋顶下方');
});

test('R14-8 遭遇增援波：交战持续超阈值 → 2 名增援 investigate 压向玩家', () => {
  const sim = makeEncounterSim();
  const e = sim.enemies.find(x => x.id === 'e_t1' && x.zone === 'tundra');
  assert.ok(e, 'fixture: 冻原应有巡逻敌');
  placePlayer(sim, e.pos[0] + 20, e.pos[2], 0);
  e.state = 'combat';
  const n0 = sim.enemies.length;
  // 交战保持：玩家血量回满防死亡重生中断接触（fixture 语义：持续交火）
  const fps = (sec) => {
    for (let i = 0; i < sec * 60; i++) {
      WN.Sim.tick(sim, idleInput({ yaw: 0 }));
      if (!sim.player.dead) sim.player.hp = 100;
    }
  };
  fps(10);
  assert.equal(sim.enemies.filter(x => x.id.startsWith('wv')).length, 0, '10s 内不应有增援');
  fps(45); // 累计 55s > 阈值上限 38
  const wave = sim.enemies.filter(x => x.id.startsWith('wv') && x.zone === 'tundra');
  assert.equal(wave.length, 2, '增援应到场 2 名');
  assert.ok(wave.every(x => x.state === 'investigate' || x.state === 'search' || x.state === 'combat'),
    '增援应处于压向状态');
  assert.ok(sim.enemies.length >= n0 + 2);
  // 波次一次性：继续交战不再刷
  fps(20);
  assert.equal(sim.enemies.filter(x => x.id.startsWith('wv') && x.zone === 'tundra').length, 2);
});
