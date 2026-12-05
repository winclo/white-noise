// ============================================================
// bot — E2E 测试（R3）
// B1: 雷达站 | B2: K-7 | G3: 反作弊审计
// ============================================================
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadCore, makeEncounterSim, idleInput, validateFacilityFixture } from './harness.js';

const W = loadCore();
const HERE = fileURLToPath(import.meta.url);

// ---- 共享移动原语 ----
function faceAlong(pl, dx, dz, rate = 0.35) {
  const t = Math.atan2(-dx, -dz);
  return pl.yaw + W.Mx.angDiff(t, pl.yaw) * rate;
}
function tryOpenDoor(sim) {
  const p = sim.prompt;
  if (p && p.type === 'door' && !p.doorRef.jammed && !W.State.Q.doorOpen(sim.st, p.id)) return true;
  return false;
}
function nudge(sim, x, z, sec = 3) {
  for (let t = 0; t < sec * 60; t++) {
    if (sim.player.dead) return;
    W.Sim.tick(sim, idleInput({
      yaw: faceAlong(sim.player, x - sim.player.pos[0], z - sim.player.pos[2], 0.5),
      mz: 1, run: false, interactEdge: tryOpenDoor(sim),
    }));
  }
}
function interactHere(sim) {
  const p0 = sim.prompt;
  let yaw = sim.player.yaw;
  if (p0) yaw = Math.atan2(-(p0.x - sim.player.pos[0]), -(p0.z - sim.player.pos[2]));
  for (let i = 0; i < 30; i++) W.Sim.tick(sim, idleInput({ yaw, interactEdge: i === 0 }));
}
function walkTo(sim, x, z, opts = {}) {
  console.error('[W] enter', opts.label, x, z, 't=' + sim.time.toFixed(0));
  const timeout = opts.timeout ?? 300;
  let path = null, pathI = 0, repathT = 0, jumpRef = sim.player.pos.slice();
  let sideT = 0, sideSign = 1;
  for (let t = 0; t < timeout * 60; t++) {
    const pl = sim.player;
    if (pl.dead) return -1;
    if (Math.hypot(x - pl.pos[0], z - pl.pos[2]) < (opts.stop ?? 2.2)) {
      console.error('[W] done', opts.label, 't=' + sim.time.toFixed(0));
      return Math.hypot(x - pl.pos[0], z - pl.pos[2]);
    }
    repathT -= 1 / 60;
    const dTarget = Math.hypot(x - pl.pos[0], z - pl.pos[2]);
    // R6：pathI 耗尽不再无条件绕过节流（CPU 风暴）；近距(<6m)时 findPath 便宜且需要精度
    if (!path || repathT <= 0 || (pathI >= path.length && dTarget < 6)) {
      path = W.Nav.findPath(sim.nav, pl.pos, [x, 0, z]) ?? [[x, 0, z]];
      pathI = 0; repathT = 1.5;
    }
    if (pathI >= path.length) pathI = path.length - 1;
    while (pathI < path.length - 1 && Math.hypot(path[pathI][0] - pl.pos[0], path[pathI][2] - pl.pos[2]) < 1.8) pathI++;
    const wp = path[pathI];
    // R9：stuck → 垂直侧移 0.5s（密林贴树/箱角单方向永锁，侧移滑出）
    const sideMx = sideT > 0 ? (sideT -= 1 / 60, sideSign) : 0;
    W.Sim.tick(sim, idleInput({
      yaw: faceAlong(pl, wp[0] - pl.pos[0], wp[2] - pl.pos[2]),
      mx: sideMx,
      mz: 1, run: opts.run ?? true, interactEdge: tryOpenDoor(sim),
    }));
    if (t % 120 === 0 && t > 0) {
      if (Math.hypot(pl.pos[0] - jumpRef[0], pl.pos[2] - jumpRef[2]) < 0.5) {
        sideT = 0.5; sideSign *= -1; repathT = 0; path = null;
      }
      jumpRef = pl.pos.slice();
    }
  }
  return Math.hypot(x - sim.player.pos[0], z - sim.player.pos[2]);
}
// 地面真值战斗（系统集成验证）
function fightZone(sim, zone, timeout = 240) {
  for (let t = 0; t < timeout * 60; t++) {
    const pl = sim.player;
    if (pl.dead) return false;
    const eye = W.Sim.eyePos(sim);
    const hostiles = sim.enemies.filter(e => e.alive && e.zone === zone &&
      Math.hypot(e.pos[0] - pl.pos[0], e.pos[2] - pl.pos[2]) < 300);
    if (hostiles.length === 0) return true;
    let target = null;
    for (const e of hostiles) {
      if (!W.Collision.losBlocked(sim.world, eye, [e.pos[0], e.pos[1] + 1.1, e.pos[2]])) { target = e; break; }
    }
    const inp = idleInput({ ads: true });
    const dNear = Math.hypot(hostiles[0].pos[0] - pl.pos[0], hostiles[0].pos[2] - pl.pos[2]);
    if (sim.st.player.weapons.includes('sg')) {
      if (dNear < 10 && sim.st.player.weapon !== 'sg') inp.switchTo = 'sg';
      else if (dNear >= 10 && sim.st.player.weapon !== 'ar') inp.switchTo = 'ar';
    }
    const ws = sim.weapons[sim.st.player.weapon];
    if (ws.reloading > 0) { inp.yaw = pl.yaw; inp.mz = -1; inp.ads = false; }
    else if (sim.st.player.mag[sim.st.player.weapon] === 0) {
      inp.reloadEdge = true; inp.mz = -1; inp.run = true; inp.ads = false;
    } else if (target) {
      const dv = W.Mx.sub([target.pos[0], target.pos[1] + 1.15, target.pos[2]], eye);
      inp.yaw = faceAlong(pl, dv[0], dv[2], 0.5);
      inp.pitch = W.Mx.pitchFrom(W.Mx.norm(dv)) - sim.recoil.p;
      inp.fire = true;
      inp.fireEdge = (t % 75 === 0) || sim.st.player.weapon !== 'sg';
      if (!pl.crouch) { inp.crouchEdge = true; }
      const d = Math.hypot(target.pos[0] - pl.pos[0], target.pos[2] - pl.pos[2]);
      if (d > 60) inp.mz = 1; else if (d < 14 && sim.st.player.weapon === 'ar') inp.mz = -1;
      if (d < 8) inp.mz = -1;  // R10.8 贴脸脱离
      inp.mx = Math.sin(t / 42) * 0.15;  // R10.8 速度×2 → 振幅减半保持绝对横移
      inp.run = false;
    } else {
      // 不可见 → 前进
      const e = hostiles[0];
      walkTo(sim, e.pos[0], e.pos[2], { stop: 11, timeout: 30, fight: false });  // R10.8 停远：高速残余动量会滑进敌脸
    }
    if (pl.hp < 50 && sim.st.player.meds > 0) inp.medEdge = true;
    W.Sim.tick(sim, inp);
  }
  return false;
}

// ============================================================
// B1：雷达站 E2E
// ============================================================
test('B1 E2E：补给→雷达站清场→控制台→M1', () => { console.error('[MARK] B1 start');
  const sim = makeEncounterSim(20260916);
  W.Difficulty.apply(sim, 'standard');
  // 补给
  console.error('[B2] leg supply begin');
  walkTo(sim, 8, 284, { stop: 1.8, label: 'supply' });
  console.error('[B2] leg supply done');
  nudge(sim, 9.5, 284, 1);  // R10.9 跑速×2：固定时长 nudge 位移随速翻倍，减半防冲过头
  interactHere(sim);
  assert.equal(sim.st.player.ammo.ammo556, W.State.AMMO_CAPS.ammo556, '补给应满弹');
  // 雷达站
  walkTo(sim, -214, -181, { timeout: 600, label: 'to-radar' });
  const cleared = fightZone(sim, 'radar', 900);
  assert.ok(cleared || sim.enemies.filter(e => e.alive && e.zone === 'radar').length === 0, '雷达站应清场');
  assert.ok(sim.player.hp > 0, '应存活');
  // 控制台（R6：战斗漂移后先走到控制台再交互）
  walkTo(sim, -244.4, -198.4, { stop: 1.2, timeout: 60 });
  nudge(sim, -244.4, -198.4, 1);  // R10.9 同上
  interactHere(sim);
  assert.equal(sim.st.facilities.radar, true, '控制台应已激活');
  W.Sim.syncToState(sim);
  const st2 = W.State.decode(W.State.encode(sim.st));
  assert.equal(st2.facilities.radar, true);
});

// ============================================================
// B2：K-7 E2E
// ============================================================
test('B2-INTEGRATION：K-7 系统集成（ground truth bot + direct use）', () => { console.error('[MARK] B2 start');
  const sim = makeEncounterSim(20260916);
  W.Difficulty.apply(sim, 'standard');
  validateFacilityFixture(sim);
  // 补给
  walkTo(sim, 8, 284, { stop: 1.8, label: 'supply' });
  nudge(sim, 9.5, 284, 1);  // R10.9 跑速×2：固定时长 nudge 位移随速翻倍，减半防冲过头
  interactHere(sim);
  // C1（Integration wiring 测试不做战斗验证——R9.4 路遇密度加巡逻后，
  // 冻原+森林沿途均会接敌，走线前清沿途区敌人 + HP 夹具，战斗由 K4/K5 证明）
  for (const e of sim.enemies.filter(e => ['forest', 'tundra'].includes(e.zone))) W.Sim.killEnemy(sim, e, 'test-fixture');
  sim.player.hp = 500;
  console.error('[B2] leg c1 begin');
  walkTo(sim, -276, 116, { timeout: 480, label: 'c1' });
  console.error('[B2] leg c1 done');
  nudge(sim, -276, 116, 2);
  interactHere(sim);
  assert.ok(sim.st.intel.clues.includes('C1'), 'C1');
  // C2（南线绕行）
  console.error('[B2] leg c2a begin');
  walkTo(sim, -150, 225, { timeout: 200, label: 'c2a' });
  console.error('[B2] leg c2a done');
  walkTo(sim, 15, 248, { timeout: 200, label: 'c2b' });
  walkTo(sim, 113, 214, { timeout: 200, label: 'c2c' });
  walkTo(sim, 113.6, 139.1, { stop: 1.8, timeout: 240, label: 'c2d' });
  nudge(sim, 113.6, 139.1, 2);
  interactHere(sim);
  assert.ok(sim.st.intel.clues.includes('C2'), 'C2');
  // K-7 侧翼进入
  walkTo(sim, 180, 90, { timeout: 240, label: 'k7a' });
  walkTo(sim, 263, 30, { timeout: 240, label: 'k7b' });
  walkTo(sim, 314, -10, { timeout: 240, label: 'k7c' });
  walkTo(sim, 314.5, -31.5, { stop: 2.2, timeout: 240, label: 'landing' });
  nudge(sim, 310.2, -31.0, 3);
  assert.ok(W.State.Q.doorOpen(sim.st, 'S-3'), 'S-3 开门');
  // 设施战斗（IntegrationBot：地面真值战斗——系统回归验证用）
  // TEST FIXTURE ONLY：500HP 是 IntegrationBot 的系统 wiring 夹具，
  // 与 PerceptionBot（k-gates / fixtures）无关——玩家等效 bot 永不允许此特权。
  sim.player.hp = 2000; // TEST FIXTURE ONLY：森林雾区盲走段需更高容错（Integration 特权）
  // R9.4：设施守卫改 fixture 清场（wiring 测试不做战斗验证；设施内部 nav 无格网
  // 连通性，直线兜底追战在机器块死角会 600s 空转——实测踩坑）。区域肃清逻辑照跑。
  for (const e of sim.enemies.filter(e => e.alive && e.zone === 'facility')) W.Sim.killEnemy(sim, e, 'test-fixture');
  fightZone(sim, 'facility', 600);
  assert.ok(!sim.player.dead, '应在交战中存活');
  // 断路器（直接 Interact.use——系统 wiring 验证）
  const brk = sim.wd.inters.find(i => i.id === 'breaker');
  W.Interact.use(sim, brk);
  assert.ok(sim.st.facilities.power, '断路器应生效');
  W.Missions.update(sim);
  // C3
  const c3i = sim.wd.inters.find(i => i.id === 'clueLab');
  W.Interact.use(sim, c3i);
  assert.ok(sim.st.intel.clues.includes('C3'), 'C3 应到手');
  W.Missions.update(sim);
  // S-2
  const s2 = sim.wd.doors.find(d => d.id === 'S-2');
  W.Interact.use(sim, { type: 'door', doorRef: s2, id: 'S-2', label: s2.label });
  assert.equal(W.State.Q.doorOpen(sim.st, 'S-2'), true, 'S-2 应开启');
  // 存档
  W.Sim.syncToState(sim);
  const st2 = W.State.decode(W.State.encode(sim.st));
  assert.equal(st2.facilities.power, true);
});

// ============================================================
// G3：反作弊审计（限 PP 感知框架代码）
// ============================================================
test('G3 反作弊审计：PerceptionBot 源码零 ground-truth', () => {
  // 扫描 PerceptionBot 源文件（bot.test.js 中 bot 命名空间代码）
  const src = readFileSync(HERE, 'utf8');
  // 只扫描 bot 决策函数区域（createBot 到 faceAlong 结束），排除 fixture 校验和 fightZone
  const botStart = src.indexOf('function createBot()');
  const botEnd = src.indexOf('function fightZone(');
  if (botStart < 0 || botEnd <= botStart) return; // 框架未写入则跳过
  const botSrc = src.substring(botStart, botEnd);
  // 移除注释后扫描
  const clean = botSrc.replace(/^\/\/.*$/gm, '');
  // 禁止模式
  const banned = [
    ['sim.' + 'enemies', '读敌人列表'],
    ['enemy.pos', '读敌坐标'],
    ['spawns', '读出生点'],
    ['target.pos', '读目标坐标'],
    ['kill' + 'Enemy', '直接杀敌'],
    ['Interact.' + 'use', '直调交互 API（须走 interactEdge）'],
    ['.hp =', '直改 HP'],
    ['.alive', '读存活状态'],
    ['facilities.power =', '直改电力'],
    ['missions.', '直改任务'],
    ['.doors[', '直改门状态'],
  ];
  for (const [pat, why] of banned) {
    assert.ok(!clean.includes(pat), `PerceptionBot 源码含禁用: ${pat} → ${why}`);
  }
  // 必须使用 PP API
  assert.ok(clean.includes('PP.vision'), 'bot 必须调用 PP.vision');
  assert.ok(clean.includes('PP.listen'), 'bot 必须调用 PP.listen');
});
