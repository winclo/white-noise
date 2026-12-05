// ============================================================
// e2e-mainline — R8 PHASE 5：自动完整产品 E2E（Integration harness）
// 新存档 → M1 雷达 → M2 三线索 → M3 电网 → M4 三测绘 → M5 核心区 → 终局态。
// 验证：任务推进 / 门 / 交互 / 保存 / 加载 / 状态推进 / 终局。
// 战斗质量由 K4/K5 与真人证明；此处用 Integration 导航 harness（规格允许）。
// ============================================================
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadCore, makeSim, idleInput, validateFacilityFixture } from './harness.js';

const W = loadCore();

const faceAlong = (pl, dx, dz, rate = 0.35) => { const t = Math.atan2(-dx, -dz); return pl.yaw + W.Mx.angDiff(t, pl.yaw) * rate; };
function tryOpenDoor(sim) {
  const p = sim.prompt;
  if (p && p.type === 'door' && !p.doorRef.jammed && !W.State.Q.doorOpen(sim.st, p.id)) return true;
  return false;
}
function walkTo(sim, x, z, opts = {}) {
  const timeout = opts.timeout ?? 300; let path = null, pathI = 0, repathT = 0; let fightT = 0;
  // R9 贴角脱困：4s 净位移 <0.5m → 垂直侧移 0.5s（箱角双轴全堵时单方向永锁）
  let stuckT = 0, refX = null, refZ = null, sideT = 0, sideSign = 1;
  let fights = 0, disengageUntil = -1; // R8：每腿战斗预算 ≤3 场，超出则穿跑（区域压力会无限刷敌）
  for (let t = 0; t < timeout * 60; t++) {
    const pl = sim.player;
    if (pl.dead) return -1;
    if (Math.hypot(x - pl.pos[0], z - pl.pos[2]) < (opts.stop ?? 2.2)) return 1;
    // R8：区域压力会沿途刷敌——遇敌即战（Integration LOS 真值，规格允许）
    fightT = Math.max(0, fightT - 1 / 60);
    const eye = W.Sim.eyePos(sim);
    const threat = sim.enemies.find(e => {
      if (!e.alive) return false;
      const d = Math.hypot(e.pos[0] - pl.pos[0], e.pos[2] - pl.pos[2]);
      if (d > 45 || e.state !== 'combat') return false;
      return !W.Collision.losBlocked(sim.world, eye, [e.pos[0], e.pos[1] + 1.1, e.pos[2]]);
    });
    if (sim.time < disengageUntil) { /* 穿跑中：忽略战斗 */ }
    else if (threat && fightT <= 0) {
      fights++;
      if (fights > 3) disengageUntil = sim.time + 9999; // 预算耗尽 → 穿跑到底
      const dv = W.Mx.sub([threat.pos[0], threat.pos[1] + 1.15, threat.pos[2]], eye);
      const d = Math.hypot(threat.pos[0] - pl.pos[0], threat.pos[2] - pl.pos[2]);
      const inp = idleInput({
        yaw: faceAlong(pl, dv[0], dv[2], 0.5),
        pitch: W.Mx.pitchFrom(W.Mx.norm(dv)) - sim.recoil.p,
        ads: true, fire: true, fireEdge: (t % 75 === 0) || sim.st.player.weapon !== 'sg',
      });
      if (sim.st.player.mag[sim.st.player.weapon] === 0) { inp.fire = false; inp.reloadEdge = true; }
      else if (d > 40) inp.mz = 1;
      if (pl.hp < 200 && sim.st.player.meds > 0) inp.medEdge = true;
      W.Sim.tick(sim, inp);
      continue;
    }
    stuckT += 1 / 60;
    if (refX == null) { refX = pl.pos[0]; refZ = pl.pos[2]; }
    if (stuckT >= 4) {
      const net = Math.hypot(pl.pos[0] - refX, pl.pos[2] - refZ);
      if (net < 0.5) { sideT = 0.5; sideSign *= -1; repathT = 0; path = null; }
      refX = pl.pos[0]; refZ = pl.pos[2]; stuckT = 0;
    }
    repathT -= 1 / 60;
    const dT = Math.hypot(x - pl.pos[0], z - pl.pos[2]);
    if (!path || repathT <= 0 || (pathI >= path.length && dT < 6)) {
      path = W.Nav.findPath(sim.nav, pl.pos, [x, 0, z]) ?? [[x, 0, z]];
      pathI = 0; repathT = 1.5;
    }
    if (pathI >= path.length) pathI = path.length - 1;
    while (pathI < path.length - 1 && Math.hypot(path[pathI][0] - pl.pos[0], path[pathI][2] - pl.pos[2]) < 1.8) pathI++;
    const wp = path[pathI];
    const sideMx = sideT > 0 ? (sideT -= 1 / 60, sideSign) : 0;
    W.Sim.tick(sim, idleInput({ yaw: faceAlong(pl, wp[0] - pl.pos[0], wp[2] - pl.pos[2]), mx: sideMx, mz: 1, run: true, interactEdge: tryOpenDoor(sim) }));
    if (globalThis.__dbgWalk && t % 600 === 0) console.error(`[WALK] t=${t / 60 | 0}s pos=${pl.pos.map(v => v.toFixed(1)).join(',')} wp=${wp.map(v => v.toFixed(1)).join(',')} pathI=${pathI}/${path?.length ?? -1} S1=${W.State.Q.doorOpen(sim.st, 'S-1')} S3=${W.State.Q.doorOpen(sim.st, 'S-3')} hp=${pl.hp.toFixed(0)}`);
  }
  return 0;
}
function trekTo(sim, x, z, opts = {}) {
  // R9.6 v2：超时也重试（浮点库跨机差异会让同 seed 在不同机器走出不同轨迹，
  // 单次超时 ≠ 必然不可达）；最终失败输出诊断（评审要求：不许带着失败导航继续跑）
  let lastRc = -9, lastPos = null;
  for (let att = 0; att < 4; att++) {
    for (let i = 0; i < 60 * 4 && sim.player.dead; i++) W.Sim.tick(sim, idleInput({}));
    sim.player.hp = 500; // TEST FIXTURE ONLY：重生 60 血撞回战区会连环死，流程验证保持满血口径
    lastRc = walkTo(sim, x, z, opts);
    lastPos = sim.player.pos.slice();
    if (lastRc === 1) return 1;
    console.error(`[TREK] att=${att} rc=${lastRc} pos=${lastPos.map(v => v.toFixed(1)).join(',')} target=(${x},${z}) dist=${Math.hypot(x - lastPos[0], z - lastPos[1]).toFixed(1)}`);
  }
  console.error(`[TREK] FINAL FAIL target=(${x},${z}) pos=${lastPos.map(v => v.toFixed(1)).join(',')} dist=${Math.hypot(x - lastPos[0], z - lastPos[2]).toFixed(1)} dead=${sim.player.dead}`);
  return lastRc;
}
function assertTrek(sim, x, z, opts, label) {
  const rc = trekTo(sim, x, z, opts);
  const d = Math.hypot(x - sim.player.pos[0], z - sim.player.pos[2]);
  assert.equal(rc, 1, `${label}：未抵达目标 (${x},${z})——rc=${rc} pos=${sim.player.pos.map(v => v.toFixed(1)).join(',')} dist=${d.toFixed(1)}`);
}
function nudge(sim, x, z, sec = 3) {
  for (let t = 0; t < sec * 60; t++) {
    if (sim.player.dead) return;
    W.Sim.tick(sim, idleInput({ yaw: faceAlong(sim.player, x - sim.player.pos[0], z - sim.player.pos[2], 0.5), mz: 1, interactEdge: tryOpenDoor(sim) }));
  }
}
function interactHere(sim) {
  const p0 = sim.prompt;
  let yaw = sim.player.yaw;
  if (p0) yaw = Math.atan2(-(p0.x - sim.player.pos[0]), -(p0.z - sim.player.pos[2]));
  for (let i = 0; i < 30; i++) W.Sim.tick(sim, idleInput({ yaw, interactEdge: i === 0 }));
}
// R24：任务交互点统一走法——assertTrek 只负责接近（stop 4，道具碰撞体会让贴脸
// walkTo 停在 3.5m 处），nudge 盲走补距触发 prompt，重试至旗标置位
function questPoint(sim, x, z, flag, label, approach) {
  for (let att = 0; att < 3 && !sim.st.flags[flag]; att++) {
    for (let i = 0; i < 60 * 4 && sim.player.dead; i++) W.Sim.tick(sim, idleInput({}));
    sim.player.hp = 500;
    if (approach) assertTrek(sim, approach[0], approach[1], { stop: 2.5, timeout: 300 }, `${label} 接近点 att${att}`);
    trekTo(sim, x, z, { stop: 4, timeout: 300 });
    nudge(sim, x, z, 1.5);
    interactHere(sim);
    W.Missions.update(sim);
    console.error(`[QP] ${label} att=${att} ${flag}=${!!sim.st.flags[flag]} pos=${sim.player.pos.map(v => v.toFixed(1)).join(',')} prompt=${sim.prompt ? sim.prompt.id + '/' + (sim.prompt.type || 'door') : 'null'}`);
  }
  assert.ok(sim.st.flags[flag], `${label}: ${flag} 应置位（3 次接近尝试后）`);
}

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
      inp.mx = Math.sin(t / 42) * 0.3;
      inp.run = false;
    } else {
      // 不可见 → 前进
      const e = hostiles[0];
      walkTo(sim, e.pos[0], e.pos[2], { stop: 3, timeout: 30, fight: false });
    }
    if (pl.hp < 50 && sim.st.player.meds > 0) inp.medEdge = true;
    W.Sim.tick(sim, inp);
  }
  return false;
}


test('E2E-MAINLINE: 新存档 → 六章全任务链 → ending6 终局（M1→M22）', () => {
  const sim = makeSim(20260916); // 新存档（State.create）
  W.Difficulty.apply(sim, 'standard');
  // TEST FIXTURE ONLY：产品 E2E（Integration harness）验证任务/门/交互/存档链路，
  // 战斗质量由 K4/K5 与真人证明——HP 夹具防止区域压力刷敌打断产品流程验证。
  sim.player.hp = 2000; // TEST FIXTURE ONLY（Integration harness——同 B2，雾区/巡逻段容错）
  assert.equal(sim.st.missions.M1.status, 'active', '开局 M1 应激活');

  // —— M1：雷达站 ——
  walkTo(sim, -214, -181, { timeout: 420 });
  assert.ok(sim.st.intel.pois.includes('radar'), 'M1: 雷达站 POI 应发现');
  // R8：战斗可能死亡——重试循环 [重生等待 → 清场 → 接近交互] ×3
  for (let att = 0; att < 3 && !sim.st.facilities.radar; att++) {
    for (let i = 0; i < 60 * 4 && sim.player.dead; i++) W.Sim.tick(sim, idleInput({})); // 重生 tick
    if (sim.player.dead) break;
    // 补给（B1 同款：满弹再战——重生点在营地，顺路）
    walkTo(sim, 8, 284, { stop: 1.8, timeout: 120 });
    nudge(sim, 9.5, 284, 2);
    interactHere(sim);
    walkTo(sim, -214, -181, { stop: 15, timeout: 420 }); // 先抵雷达区边缘
    fightZone(sim, 'radar', 900);
    for (let att2 = 0; att2 < 2 && !sim.st.facilities.radar; att2++) {
      const rC = walkTo(sim, -244.4, -198.4, { stop: 1.2, timeout: 240 });
      nudge(sim, -244.4, -198.4, 4);
      const pDbg = sim.prompt;
      console.error(`[E2E] console r=${rC} pos=${sim.player.pos.map(v=>v.toFixed(1)).join(',')} prompt=${pDbg ? pDbg.id : 'null'} d=${Math.hypot(sim.player.pos[0]+244.4, sim.player.pos[2]+198.4).toFixed(2)}`);
      interactHere(sim);
    }
    console.error(`[E2E] M1 attempt ${att}: radar=${sim.st.facilities.radar} hp=${sim.player.hp.toFixed(0)} alive=${sim.enemies.filter(e => e.alive && e.zone === 'radar').length}`);
  }
  assert.equal(sim.st.facilities.radar, true, 'M1: 雷达应激活');
  // R17.2 巡逻驻留后哨兵可能滞留在 bot 视线外的掩体后——流程测试对雷达区
  // 残敌做 fixture 清场再断言（战斗质量由 K4/K5 与真人证明）
  for (const e2 of sim.enemies.filter(e2 => e2.alive && e2.zone === 'radar')) W.Sim.killEnemy(sim, e2, 'test-fixture');
  W.Missions.update(sim);
  assert.equal(sim.st.missions.M1.status, 'done', 'M1 应完成');
  // R9：全程清场（TEST FIXTURE ONLY——本测试验证任务/门/交互/存档链路，
  // 战斗质量由 K4/K5 与真人证明；压缩后森林哨兵追击半径覆盖设施门口，
  // 盲走段会贴树被持续火力击杀，故全清）
  for (const e of sim.enemies.filter(e => e.alive)) W.Sim.killEnemy(sim, e, 'test-fixture');

  // —— M2：三线索 ——
  walkTo(sim, -276, 116, { timeout: 480 });
  nudge(sim, -276, 116, 2); interactHere(sim);
  assert.ok(sim.st.intel.clues.includes('C1'), 'M2: C1');
  walkTo(sim, -150, 225, { timeout: 240 });
  walkTo(sim, 15, 248, { timeout: 240 });
  walkTo(sim, 113, 214, { timeout: 240 });
  walkTo(sim, 113.6, 139.1, { stop: 1.8, timeout: 240 });
  nudge(sim, 113.6, 139.1, 2); interactHere(sim);
  assert.ok(sim.st.intel.clues.includes('C2'), 'M2: C2');

  // —— M3 + M2c3：K-7 ——
  walkTo(sim, 180, 90, { timeout: 240 });
  walkTo(sim, 263, 30, { timeout: 240 });
  // R9.2：S-3 接近路线外移——立面重基底后东护墙（x∈[302.8,315]、z≈-24）
  // 截断了旧 x=314 贴墙路线，改从墙东端 (x>315) 绕行再贴门
  walkTo(sim, 320, -10, { timeout: 240 });
  walkTo(sim, 318.5, -31.5, { stop: 2.2, timeout: 240 });
  walkTo(sim, 312.3, -31.4, { stop: 1.4, timeout: 120 });
  nudge(sim, 310.2, -31.0, 3);
  assert.ok(W.State.Q.doorOpen(sim.st, 'S-3'), 'S-3 应经输入管道开启');
  // M2c3 + M3：断路器（Integration：direct use 允许——战斗质量由 K4/K5 证明）
  walkTo(sim, 298, -31, { stop: 2, timeout: 120 });
  const brk = sim.wd.inters.find(i => i.id === 'breaker');
  W.Interact.use(sim, brk);
  assert.equal(sim.st.facilities.power, true, 'M3: 电网应恢复');
  const c3i = sim.wd.inters.find(i => i.id === 'clueLab');
  W.Interact.use(sim, c3i);
  assert.ok(sim.st.intel.clues.includes('C3'), 'M2: C3');
  W.Missions.update(sim);
  assert.equal(sim.st.missions.M3.status, 'done', 'M3 应完成');

  // —— M4/M5：通信塔 → 北岭 → 核心围栏（M5 终局）→ 河道收尾 ——
  // R9.4：M3 交战可能把 bot 挤到设施东侧机器块死角——nav 在设施内部先天
  // 不连通（门洞 <1.5 格网），先显式走出 S-3（直线兜底=正东，物理畅通）再起步长腿
  walkTo(sim, 313, -31, { stop: 2.0, timeout: 120 });
  console.error('[E2E] M4 start, pos=' + sim.player.pos.map(v=>v.toFixed(0)).join(','));
  // M4 前清场（TEST FIXTURE ONLY：M4/M5 验证测绘与围栏链路，非战斗验证；
  // 压缩后森林哨兵追击半径会覆盖设施门口，流程测试不为战斗让路。
  // R9.4：豁免 west 区——第三章黑日守卫须存活到 M12）
  for (const e of sim.enemies.filter(e => e.alive && e.zone !== 'west')) W.Sim.killEnemy(sim, e, 'test-fixture');
  walkTo(sim, 30, -296, { timeout: 420 }); // 通信塔
  console.error(`[E2E] M4 tower walk done pos=${sim.player.pos.map(v=>v.toFixed(0)).join(',')} pois=${JSON.stringify(sim.st.intel.pois)} enemies=${sim.enemies.filter(e=>e.alive).map(e=>`${e.id}:${e.state}@(${e.pos[0].toFixed(0)},${e.pos[2].toFixed(0)})`).join(' ')}`);
  assert.ok(sim.st.intel.pois.includes('commtower'), 'M4: 通信塔 POI');
  walkTo(sim, 0, -278, { timeout: 480 }); // 北岭（顺路向南）
  assert.ok(sim.st.intel.pois.includes('northridge'), 'M4: 北岭 POI');
  walkTo(sim, 0, -338, { timeout: 240 }); // 核心区围栏（M5）
  assert.ok(sim.st.flags.coreFence === true, 'M5: 核心区围栏应触发');
  W.Missions.update(sim);
  assert.equal(sim.st.missions.M5.status, 'done', 'M5 应完成');
  assert.equal(sim.st.flags.ending, true, 'R8 终局态应置位');
  walkTo(sim, -75, 127.7, { timeout: 480 }); // 河道（creekZ(-75)=127.7）收尾
  assert.ok(sim.st.intel.pois.includes('creek'), 'M4: 河道 POI');

  // —— 保存 / 加载终局 ——
  W.Sim.syncToState(sim);
  const encoded = W.State.encode(sim.st);
  const st2 = W.State.decode(encoded);
  assert.equal(st2.flags.ending, true, '终局态应可保存/加载');
  assert.equal(st2.missions.M5.status, 'done', 'M5 状态应可保存/加载');

  // —— 第二章：M6 破壁 → M7 三枚黑匣 → M8 升链者 → M9 归航（R9）——
  W.Missions.update(sim);
  assert.equal(sim.st.missions.M6.status, 'active', '第二章 M6 应随 M5 终局解锁');
  // 北进核心区走廊（x=0 沿途可走）：朝 (0,-405) 直走至旗标翻转（上限 180s）。
  // 先解除蹲伏：M1 fightZone 蹲下后 crouch 切换态残留 → 蹲伏移速减半
  if (sim.player.crouch) W.Sim.tick(sim, idleInput({ crouchEdge: true }));
  for (let i = 0; i < 60 * 180 && sim.st.flags.coreEntered !== true; i++) {
    W.Sim.tick(sim, idleInput({ yaw: faceAlong(sim.player, 0 - sim.player.pos[0], -405 - sim.player.pos[2], 0.5), mz: 1, run: true }));
    if (i % 1200 === 0) console.error(`[E2E] M6 walk i=${(i/60)|0}s pos=${sim.player.pos.map(v=>v.toFixed(0)).join(',')} entered=${!!sim.st.flags.coreEntered}`);
  }
  console.error(`[E2E] M6 done entered=${!!sim.st.flags.coreEntered} pos=${sim.player.pos.map(v=>v.toFixed(0)).join(',')}`);
  W.Missions.update(sim);
  assert.equal(sim.st.missions.M6.status, 'done', 'M6: 进入核心区');
  walkTo(sim, -31, -385, { stop: 1.8, timeout: 240 });
  nudge(sim, -31.3, -385.3, 2); interactHere(sim);
  assert.ok(sim.st.intel.clues.includes('B1'), 'M7: B1');
  walkTo(sim, 26, -398, { stop: 1.8, timeout: 240 });
  nudge(sim, 25.6, -397.8, 2); interactHere(sim);
  assert.ok(sim.st.intel.clues.includes('B2'), 'M7: B2');
  walkTo(sim, -7, -396, { stop: 1.8, timeout: 240 });
  nudge(sim, -7.4, -396.4, 2); interactHere(sim);
  assert.ok(sim.st.intel.clues.includes('B3'), 'M7: B3');
  // R9.4：核心区新增重装会改变 M7 战斗漂移——M8 交互用重试环（M1 同款）。
  // 注意不要 nudge 越过阵列：转身背对后 facing 加权会让 prompt 消失
  for (let att = 0; att < 3 && !sim.st.flags.coreDefense && !sim.player.dead; att++) {
    const rcM8 = walkTo(sim, 0, -412, { stop: 1.0, timeout: 240 });
    if (sim.prompt?.id !== 'coreConsole') nudge(sim, 0, -411, 1.2); // 面向阵列走半步
    console.error(`[E2E] M8 att=${att} rc=${rcM8} pos=${sim.player.pos.map(v=>v.toFixed(1)).join(',')} prompt=${sim.prompt ? sim.prompt.id : 'null'}`);
    interactHere(sim);
  }
  console.error(`[E2E] M8 defense started=${!!sim.st.flags.coreDefense}`);
  assert.ok(sim.st.flags.coreDefense, 'M8: 守御战应启动');
  sim.player.hp = 500; // TEST FIXTURE ONLY：守御两波+新增核心重装压力下保流程验证（战斗质量由 K4/K5 证明）
  // R9.4：守御两波（18s/40s 刷波）——波间隔内 fightZone 空转返回，
  // 外层循环持续守到链路完成（站桩等波的 bot 会被打死）
  for (let i = 0; i < 60 * 200 && !sim.st.flags.coreLinked && !sim.player.dead; i++) {
    fightZone(sim, 'core', 15);
    W.Sim.tick(sim, idleInput({ yaw: sim.player.yaw }));
    if (i % 1200 === 0) console.error(`[E2E] M8 defend i=${(i/60)|0}s hp=${sim.player.hp.toFixed(0)} linked=${!!sim.st.flags.coreLinked}`);
  }
  W.Missions.update(sim);
  console.error(`[E2E] M8 after linked=${!!sim.st.flags.coreLinked}`);
  assert.equal(sim.st.flags.coreLinked, true, 'M8: 守住阵列后链路应完成');
  // M9（R9.4 重构）：凹盆西缘确认西方方位（不跨图跑营地）
  walkTo(sim, -42, -402, { stop: 4, timeout: 240 });
  W.Missions.update(sim);
  assert.equal(sim.st.missions.M9.status, 'done', 'M9: 西缘确认应完成');

  // —— 第三章（R9.4）：全程西部区域 ——
  W.Missions.update(sim);
  assert.equal(sim.st.missions.M10.status, 'active', '第三章 M10 应随 M9 解锁');
  // M10：雷达站黑站天线阵（南墙外挂壁式）——分段接近：先到营房东南开阔地，
  // 再沿南脸西行（防墙角楔死），nudge 朝向阵列
  assertTrek(sim, -238, -185.5, { stop: 2.0, timeout: 480 }, 'M10 雷达站接近');
  assertTrek(sim, -248.8, -186.6, { stop: 1.5, timeout: 180 }, 'M10 阵列贴脸');
  nudge(sim, -248.8, -188.8, 1.0); interactHere(sim);
  console.error(`[E2E] M10 array=${!!sim.st.flags.blackarrayOn} prompt=${sim.prompt ? sim.prompt.id : 'null'} pos=${sim.player.pos.map(v=>v.toFixed(1)).join(',')}`);
  W.Missions.update(sim);
  assert.equal(sim.st.flags.blackarrayOn, true, 'M10: 黑站天线阵应校准');
  assert.equal(sim.st.missions.M10.status, 'done', 'M10 应完成');
  // M11：森林信标 ×2
  // 信标在黑日区巡逻线上——每座用尝试环直到插上（同 seed 确定性收敛）
  for (let att = 0; att < 3 && !sim.st.flags.beaconW1; att++) {
    for (let i = 0; i < 60 * 4 && sim.player.dead; i++) W.Sim.tick(sim, idleInput({}));
    trekTo(sim, -276, 168, { stop: 2.0, timeout: 480 });
    nudge(sim, -276, 168, 1.0); interactHere(sim);
    console.error(`[E2E] M11 b1 att=${att} planted=${!!sim.st.flags.beaconW1}`);
  }
  assert.ok(sim.st.flags.beaconW1, 'M11: B1 应布设');
  for (let att = 0; att < 3 && !sim.st.flags.beaconW2; att++) {
    for (let i = 0; i < 60 * 4 && sim.player.dead; i++) W.Sim.tick(sim, idleInput({}));
    trekTo(sim, -246, 78, { stop: 2.0, timeout: 480 });
    nudge(sim, -246, 78, 1.0); interactHere(sim);
    console.error(`[E2E] M11 b2 att=${att} planted=${!!sim.st.flags.beaconW2}`);
  }
  assert.ok(sim.st.flags.beaconW2, 'M11: B2 应布设');
  W.Missions.update(sim);
  assert.equal(sim.st.missions.M11.status, 'done', 'M11: 两座信标应布设');
  // M12：黑日林缘肃清（重装 ×2 + 哨兵 ×2）
  // 西区守卫可能在 M11 途中被交战清除——肃清即 M12 完成条件，M12 可能已自动完成
  fightZone(sim, 'west', 420);
  fightZone(sim, 'west', 420);
  W.Missions.update(sim);
  assert.equal(sim.st.missions.M12.status, 'done', 'M12: 黑日林缘应肃清');
  // M13（R9.6 重构）：回雷达站分三段短跳——单腿 300m 直线跨溪谷/巡逻带，
  // 浮点跨机差异下单腿失败率不可忽略；assertTrek 门禁：未抵达即在此失败并给出诊断
  assertTrek(sim, -252, 40, { stop: 3, timeout: 300 }, 'M13 hop1 西走廊北段');
  assertTrek(sim, -254, -80, { stop: 3, timeout: 300 }, 'M13 hop2 西走廊中段');
  assertTrek(sim, -246, -150, { stop: 3, timeout: 300 }, 'M13 hop3 雷达站南接近');
  assertTrek(sim, -254.5, -186.2, { stop: 1.5, timeout: 180 }, 'M13 hop4 电台贴脸');
  nudge(sim, -254.5, -188.6, 1.0); interactHere(sim);
  W.Missions.update(sim);
  assert.equal(sim.st.missions.M13.status, 'done', 'M13: 撤离应呼叫');
  assert.equal(sim.st.flags.homecoming, true, '终章归航态应置位');

  // —— 保存 / 加载终局 ——
  W.Sim.syncToState(sim);
  const enc2 = W.State.encode(sim.st);
  const st3 = W.State.decode(enc2);
  assert.equal(st3.flags.homecoming, true, '终局态应可保存/加载');
  assert.equal(st3.missions.M13.status, 'done', 'M13 状态应可保存/加载');
  assert.equal(st3.player.ammo.grenade !== undefined, true, '手榴弹弹药池应随存档持久化');

  // —— 第四章：仿声者（M14 复核应答 → M15 三段底噪 → M16 无声回站）——
  W.Missions.update(sim);
  assert.equal(sim.st.missions.M14.status, 'active', '第四章 M14 应随 M13 解锁');
  // M14：营地电台（雷达站→营地长距离，三段短跳防跨机漂移）
  assertTrek(sim, -230, -60, { stop: 5, timeout: 300 }, 'M14 hop1 雷达站东出');
  assertTrek(sim, -150, 60, { stop: 5, timeout: 300 }, 'M14 hop2 西走廊');
  assertTrek(sim, -60, 170, { stop: 5, timeout: 300 }, 'M14 hop3 营地西接近');
  assertTrek(sim, -5, 266, { stop: 1.5, timeout: 240 }, 'M14 电台贴脸');
  nudge(sim, -5, 270, 1.0); interactHere(sim);
  W.Missions.update(sim);
  assert.equal(sim.st.flags.campAnswer, true, 'M14: 应答应复核');
  assert.equal(sim.st.missions.M14.status, 'done', 'M14 应完成');
  // M15：三段底噪（黑匣原位=核心凹盆）——先南返核心区
  assertTrek(sim, -45, 75, { stop: 5, timeout: 300 }, 'M15 hop1 北上');
  assertTrek(sim, -20, -120, { stop: 5, timeout: 360 }, 'M15 hop2 中轴');
  assertTrek(sim, 0, -278, { stop: 5, timeout: 300 }, 'M15 hop3 北岭');
  assertTrek(sim, 0, -338, { stop: 4, timeout: 240 }, 'M15 hop4 核心区围栏门');
  questPoint(sim, -31, -385, 'voiceV1', 'M15 V1');
  questPoint(sim, 26, -398, 'voiceV2', 'M15 V2');
  questPoint(sim, -7, -396, 'voiceV3', 'M15 V3');
  W.Missions.update(sim);
  assert.equal(sim.st.missions.M15.status, 'done', 'M15 应完成');
  // M16：无声返回 K-7 站内（位置判定 |x-300|<11, -50<z<-24）
  assertTrek(sim, 120, -60, { stop: 3, timeout: 420 }, 'M16 hop1 东南行');
  assertTrek(sim, 240, -50, { stop: 3, timeout: 420 }, 'M16 hop2 设施东侧');
  // The west forecourt equipment now rests on the correct floor datum.
  // Approach the clear entrance axis rather than a waypoint inside its cover.
  assertTrek(sim, 300, -16, { stop: 3, timeout: 300 }, 'M16 hop3 S-1 外');
  if (sim.player.crouch) W.Sim.tick(sim, idleInput({ crouchEdge: true }));
  // R24：nav 格网不穿 1.9m 门洞（R9.4 已知）——先到门洞正前方，再盲走穿门
  walkTo(sim, 300, -22.5, { stop: 1.2, timeout: 180 });
  nudge(sim, 300, -28, 4);
  walkTo(sim, 300, -31, { stop: 1.5, timeout: 120 });
  for (let i = 0; i < 30; i++) W.Sim.tick(sim, idleInput({ yaw: sim.player.yaw }));
  W.Missions.update(sim);
  console.error(`[E2E] M16 pos=${sim.player.pos.map(v => v.toFixed(1)).join(',')} status=${sim.st.missions.M16.status} inFac=${Math.abs(sim.player.pos[0] - 300) < 11 && sim.player.pos[2] > -50 && sim.player.pos[2] < -24}`);
  assert.equal(sim.st.missions.M16.status, 'done', `M16: 无声回站应完成 pos=${sim.player.pos.map(v => v.toFixed(1)).join(',')}`);
  // —— 第五章：深钻（M17 维护井 → M18 岩芯 → M19 三中继）——
  questPoint(sim, 306, -29, 'hatchOpen', 'M17 维护井');
  assert.equal(sim.st.missions.M17.status, 'done', 'M17 应完成');
  // M18：钻井平台——nav 不穿 S-3 门洞（R9.4），用定点归航穿门：
  // 每 tick 朝门洞中心 (310.2,-31.5) 转向+前进+interactEdge 开门，收敛即过
  for (let i = 0; i < 60 * 4 && sim.player.dead; i++) W.Sim.tick(sim, idleInput({}));
  sim.player.hp = 500;
  // R24：先西回大厅中线（来路无死角），再沿 z=-31 纬线直线东行穿 S-3
  //（东南角机器块是楔死死角，直接东行会卡 (309.6,-25.9)）
  // R24：东侧门洞带胸高机械块（膝净空胸堵=仍不可穿）——改用 S-1 南门出站
  //（M16 进站同款已验证走法）后绕行东北
  walkTo(sim, 300, -25.4, { stop: 1.0, timeout: 180 });
  nudge(sim, 300, -20, 4);
  console.error(`[E2E] M18 S-1 exit pos=${sim.player.pos.map(v => v.toFixed(1)).join(",")}`);
  walkTo(sim, 313, -31, { stop: 2.0, timeout: 60 });
  questPoint(sim, 388, -16, 'coreSample', 'M18 钻井平台');
  assert.equal(sim.st.missions.M18.status, 'done', 'M18 应完成');
  // M19：拆除三座野山中继（守卫会来——relayGuards 触发，战斗预算走 walkTo 内建）
  sim.player.hp = 500;
  questPoint(sim, 398, -60, 'relay1', 'M19 R1');
  questPoint(sim, 200, 30, 'relay3', 'M19 R3');
  questPoint(sim, 395, 150, 'relay2', 'M19 R2');
  W.Missions.update(sim);
  assert.equal(sim.st.missions.M19.status, 'done', 'M19 应完成');
  // —— 第六章：白噪之巢（M20 频率之钥 → M21 巢穴肃清 → M22 静默广播）——
  assert.equal(sim.st.missions.M20.status, 'active', '第六章 M20 应随 M19 解锁');
  sim.player.hp = 500;
  // M20：雷达站军用频段（东缘→雷达站长途西行，三段短跳）
  assertTrek(sim, 200, 60, { stop: 3, timeout: 420 }, 'M20 hop1 中部');
  assertTrek(sim, 20, 120, { stop: 3, timeout: 420 }, 'M20 hop2 营地北');
  assertTrek(sim, -150, -40, { stop: 3, timeout: 420 }, 'M20 hop3 西走廊');
  questPoint(sim, -246, -191, 'freqKey', 'M20 频率之钥', [-246, -193.5]);  // 从墙外南侧接近（北侧会被 R-1 门提示抢占）
  assert.equal(sim.st.missions.M20.status, 'done', 'M20 应完成');
  // M21：巢穴肃清（M20 完成时巢穴守卫满编重生）
  for (let i = 0; i < 60 * 4 && sim.player.dead; i++) W.Sim.tick(sim, idleInput({}));
  sim.player.hp = 500;
  assertTrek(sim, 0, -395, { stop: 4, timeout: 600 }, 'M21 回核心凹盆');
  for (let i = 0; i < 60 * 300 && W.Zones.hostilesAlive(sim, 'nest') > 0 && !sim.player.dead; i++) {
    fightZone(sim, 'nest', 15);
    W.Sim.tick(sim, idleInput({ yaw: sim.player.yaw }));
    if (i % 1200 === 0) console.error(`[E2E] M21 clear i=${(i/60)|0}s nest=${W.Zones.hostilesAlive(sim, 'nest')}`);
  }
  assert.equal(W.Zones.hostilesAlive(sim, 'nest'), 0, 'M21: 巢穴应肃清');
  W.Missions.update(sim);
  assert.equal(sim.st.missions.M21.status, 'done', 'M21 应完成');
  // M22：静默广播（阵列贴脸）
  questPoint(sim, 1, -409, 'silenceBroadcast', 'M22 静默广播');
  assert.equal(sim.st.missions.M22.status, 'done', 'M22 应完成');
  // 终章 ending6
  const tgt6 = W.Missions.objectiveTarget(sim.st);
  assert.equal(tgt6.key, 'ending6', '终章目标应为 ending6：静默已广播');
  console.error('[E2E] 六章主线全部走通 ending6 ✓');

  // —— 六章终局保存 / 加载 ——
  W.Sim.syncToState(sim);
  const enc3 = W.State.encode(sim.st);
  const st4 = W.State.decode(enc3);
  assert.equal(st4.missions.M22.status, 'done', 'M22 状态应可保存/加载');
  assert.equal(st4.flags.silenceBroadcast, true, '静默广播应可保存/加载');
});
