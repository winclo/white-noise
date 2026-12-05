// ============================================================
// r2 — R2 新增验证：输入契约 / 导航 fixture / 暴风雪战术量化 / 确定性
// ============================================================
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadCore, makeEncounterSim, idleInput, worldDef } from './harness.js';

const W = loadCore();

test('N1 输入契约：前进→速度/朝向；开火→弹药+事件；换弹计时', () => {
  // 前进输入 → 沿朝向的速度与位移
  const sim = makeEncounterSim(20260916);
  const yawA = 0; // 朝北 (-Z)
  for (let i = 0; i < 60; i++) W.Sim.tick(sim, idleInput({ yaw: yawA, mz: 1 }));
  const dA = Math.hypot(sim.player.pos[0] - 0, sim.player.pos[2] - 364);
  assert.ok(dA > 2.5, `1s 前进位移 ${dA.toFixed(2)}`);
  assert.ok(sim.player.pos[2] < 362, '朝北前进 z 应减小');
  // yaw 旋转 → 运动方向改变
  const sim2 = makeEncounterSim(20260916);
  for (let i = 0; i < 60; i++) W.Sim.tick(sim2, idleInput({ yaw: Math.PI / 2, mz: 1 })); // 朝西
  assert.ok(sim2.player.pos[0] < -1, `yaw=π/2 应向 -X 位移 (${sim2.player.pos[0].toFixed(2)})`);
  // 开火 → 弹药减少 + 后坐 + 统计
  const sim3 = makeEncounterSim(20260916);
  const before = sim3.st.stats.shots;
  W.Sim.tick(sim3, idleInput({ yaw: 0, fireEdge: true }));
  assert.equal(sim3.st.stats.shots, before + 1, '一次扳机一发');
  assert.equal(sim3.st.player.mag.ar, 29);
  assert.ok(sim3.recoil.p > 0, '后坐应触发');
  // 换弹计时：中途弹匣不变，计时后补满
  W.Sim.tick(sim3, idleInput({ reloadEdge: true }));
  for (let i = 0; i < 30; i++) W.Sim.tick(sim3, idleInput({}));
  assert.equal(sim3.st.player.mag.ar, 29, '换弹中途弹匣不得跳变');
  for (let i = 0; i < 60 * 2.6; i++) W.Sim.tick(sim3, idleInput({}));
  assert.equal(sim3.st.player.mag.ar, 30, '换弹完成补满');
});

test('N2 导航 fixture：起点→控制台（不 teleport/不超时/到达交互距离/无振荡）', () => {
  const sim = makeEncounterSim(20260916);
  for (const e of sim.enemies) e.alive = false; // 纯导航 fixture
  const GOAL = [-326.4, -263.4]; // 雷达控制台交互点
  const idle = idleInput;
  const face = (pl, dx, dz, rate = 0.35) => { const t = Math.atan2(-dx, -dz); return pl.yaw + W.Mx.angDiff(t, pl.yaw) * rate; };
  let path = null, pathI = 0, repathT = 0, lastPos = sim.player.pos.slice(), noProgress = 0;
  let reversals = 0, prevD = 1e9, prevSign = 0, result = 'TIMEOUT', finalD = -1;
  const t0 = Date.now();
  for (let t = 0; t < 60 * 240; t++) {
    const pl = sim.player;
    const d = Math.hypot(GOAL[0] - pl.pos[0], GOAL[1] - pl.pos[2]);
    const sign = Math.sign(prevD - d);
    if (sign !== 0 && prevSign !== 0 && sign !== prevSign && d > 2.0) reversals++;
    if (sign !== 0) { prevSign = sign; prevD = d; }
    if (d < 1.6) { result = 'ARRIVED'; finalD = d; break; }
    const movedNow = Math.hypot(pl.pos[0] - lastPos[0], pl.pos[2] - lastPos[2]);
    noProgress = movedNow < 0.02 ? noProgress + 1 / 60 : 0;
    lastPos = pl.pos.slice();
    if (noProgress > 1.2 && d <= 3.5) { result = 'WEDGE'; finalD = d; break; }
    // 门交互（与真实 walkTo 相同）
    const p = sim.prompt;
    const openIt = p && p.type === 'door' && !p.doorRef.jammed && !W.State.Q.doorOpen(sim.st, p.id);
    repathT -= 1 / 60;
    if (!path || repathT <= 0 || pathI >= path.length) {
      path = W.Nav.findPath(sim.nav, pl.pos, [GOAL[0], 0, GOAL[1]]) ?? [[GOAL[0], 0, GOAL[1]]];
      pathI = 0; repathT = 1.5;
    }
    while (pathI < path.length - 1 && Math.hypot(path[pathI][0] - pl.pos[0], path[pathI][2] - pl.pos[2]) < 1.8) pathI++;
    const wp = path[pathI];
    W.Sim.tick(sim, idle({ yaw: face(pl, wp[0] - pl.pos[0], wp[2] - pl.pos[2]), mz: 1, run: true, interactEdge: openIt }));
  }
  const wallMs = Date.now() - t0;
  finalD = Math.hypot(GOAL[0] - sim.player.pos[0], GOAL[1] - sim.player.pos[2]);
  assert.ok(result !== 'TIMEOUT', `不得超时（result=${result}）`);
  assert.ok(finalD <= 3.5, `应到达交互距离 finalD=${finalD.toFixed(2)}`);
  assert.ok(reversals < 8, `振荡次数过多 reversals=${reversals}`);
  assert.ok(wallMs < 30000, `计算时间过长 wall=${wallMs}ms`);
});

test('N3 暴风雪战术：同路径 clear vs storm 探测距离显著不同 + 声音掩蔽 + 确定性', () => {
  // 找一个暴风雪时段
  const seed = 20260916;
  let stormT = -1;
  for (let m = 480; m < 480 + 60 * 30; m += 0.25) {
    const w = W.Weather.at(seed, m);
    if (w.p.aiVis < 0.26) { stormT = m; break; } // 完全进入暴风雪（无过渡混合）
  }
  assert.ok(stormT > 0, '应存在暴风雪时段');

  const runDetection = (tMin) => {
    const sim = makeEncounterSim(seed);
    sim.st.tMin = tMin;
    sim.wx = W.Weather.at(seed, tMin);
    // 受试敌人在开阔地，背对? 正面朝玩家来向（最严苛）
    const e = sim.enemies.find(e => e.id === 'e_w1');
    e.pos = [0, W.Terrain.height(0, 100), 100];
    e.yaw = -Math.PI / 2; e.lookYaw = e.yaw; e.patrol = null; e.state = 'hold';
    for (const o of sim.enemies) if (o !== e) { o.pos = [460, W.Terrain.height(460, 460), 460]; o.patrol = null; o.state = 'hold'; }
    sim.player.pos = [90, W.Terrain.height(90, 100), 100];
    let detectDist = -1;
    for (let t = 0; t < 60 * 30; t++) {
      const pl = sim.player;
      const inp = idleInput({ mz: 1, run: false });
      inp.yaw = pl.yaw + W.Mx.angDiff(Math.atan2(-(0 - pl.pos[0]), -(100 - pl.pos[2])), pl.yaw) * 0.5;
      e.yaw = Math.atan2(-(pl.pos[0] - e.pos[0]), -(pl.pos[2] - e.pos[2]));
      e.lookYaw = e.yaw; // 受试哨兵始终朝向受试者（排除环视扫描干扰，测量纯视距机制）
      W.Sim.tick(sim, inp);
      if (e.state === 'combat' || e.detect >= 0.99) {
        detectDist = Math.hypot(pl.pos[0] - 0, pl.pos[2] - 100);
        break;
      }
      if (pl.dead) break;
    }
    return detectDist;
  };
  const dClear = runDetection(480 + 1);        // 晴冷时段（首段固定晴冷 9 分钟）
  // 暴风雪时段需要同一场景但天气为暴风雪：直接用 stormT
  const dStorm = runDetection(stormT);
  assert.ok(dClear > 20, `晴冷应在 >20m 被探测 d=${dClear.toFixed(1)}`);
  assert.ok(dStorm < dClear - 10, `暴风雪探测距离应显著更近: clear=${dClear.toFixed(1)} storm=${dStorm.toFixed(1)}`);

  // 声音掩蔽：暴风雪中 100m 外的敌人不响应枪声
  const simC = makeEncounterSim(seed);
  const eC = simC.enemies.find(e => e.id === 'e_f2');
  eC.pos = [100, W.Terrain.height(100, 0), 0]; eC.yaw = 0; eC.lookYaw = 0; eC.patrol = null; eC.state = 'hold';
  simC.player.pos = [0, W.Terrain.height(0, 0), 0];
  W.Sim.tick(simC, idleInput({ yaw: 0, fireEdge: true }));
  for (let i = 0; i < 60; i++) W.Sim.tick(simC, idleInput({}));
  const clearRespond = eC.state !== 'hold' && eC.state !== 'patrol';

  const simS = makeEncounterSim(seed);
  simS.st.tMin = stormT; simS.wx = W.Weather.at(seed, stormT);
  const eS = simS.enemies.find(e => e.id === 'e_f2');
  eS.pos = [100, W.Terrain.height(100, 0), 0]; eS.yaw = 0; eS.lookYaw = 0; eS.patrol = null; eS.state = 'hold';
  simS.player.pos = [0, W.Terrain.height(0, 0), 0];
  W.Sim.tick(simS, idleInput({ yaw: 0, fireEdge: true }));
  for (let i = 0; i < 60; i++) W.Sim.tick(simS, idleInput({}));
  const stormRespond = eS.state !== 'hold' && eS.state !== 'patrol';
  // 100m 距离：晴天 130m 半径可闻；暴风雪掩蔽后 ~71m 不可闻
  assert.ok(clearRespond && !stormRespond, `声音掩蔽应成立: clear=${clearRespond} storm=${stormRespond}`);

  // 确定性：同 seed 同输入两次运行 → 位置逐位一致
  const runTwice = () => {
    const s2 = makeEncounterSim(seed);
    for (let i = 0; i < 60 * 3; i++) W.Sim.tick(s2, idleInput({ yaw: 0.01 * Math.sin(i), mz: 1, run: i > 60 }));
    return s2.enemies.map(e => e.pos.map(v => v.toFixed(6)).join(',')).join('|') + '#' + s2.player.pos.map(v => v.toFixed(6)).join(',');
  };
  assert.equal(runTwice(), runTwice(), '确定性重放必须逐位一致');
});

// ============================================================
function faceAlong(pl, dx, dz, rate = 0.35) {
  const t = Math.atan2(-dx, -dz);
  return pl.yaw + W.Mx.angDiff(t, pl.yaw) * rate;
}

// B3：潜行量化（感知机制直测）
// ============================================================
test('B3 潜行：蹲伏显著延长暴露时间 / 缩短暴露距离', () => {
  const H = W.Terrain.height;
  const mkScene = () => {
    const sim = makeEncounterSim(20260916);
    const e = sim.enemies.find(e => e.id === 'e_w1');
    e.pos = [0, H(0, 100), 100];
    e.yaw = -Math.PI / 2; e.lookYaw = e.yaw;
    e.patrol = null; e.state = 'hold';
    for (const o of sim.enemies) {
      if (o !== e) { o.pos = [460, H(460, 460), 460]; o.patrol = null; o.state = 'hold'; }
    }
    return { sim, e };
  };
  const timeToDetect = (crouch) => {
    const { sim, e } = mkScene();
    sim.player.pos = [32, H(32, 100), 100];
    let sent = false;
    for (let t = 0; t < 60 * 20; t++) {
      const inp = idleInput({ yaw: sim.player.yaw });
      if (crouch && !sent) { inp.crouchEdge = true; sent = true; }
      W.Sim.tick(sim, inp);
      if (e.state === 'combat' || e.detect >= 0.99) return t / 60;
      if (sim.player.dead) return 999;
    }
    return 999;
  };
  const tRun = timeToDetect(false), tCrouch = timeToDetect(true);
  assert.ok(tCrouch > tRun + 1.0, `蹲伏暴露时间应 +1s+：stand=${tRun.toFixed(2)} crouch=${tCrouch.toFixed(2)}`);
  const approach = (mode) => {
    const { sim, e } = mkScene();
    sim.player.pos = [44, H(44, 100), 100];
    let sent = false;
    for (let t = 0; t < 60 * 45; t++) {
      const pl = sim.player;
      const inp = idleInput({ mz: 1, run: mode === 'run' });
      inp.yaw = faceAlong(pl, e.pos[0] - pl.pos[0], e.pos[2] - pl.pos[2], 0.5);
      if (mode === 'crouch' && !sent) { inp.crouchEdge = true; sent = true; }
      W.Sim.tick(sim, inp);
      if (e.state === 'combat' || e.detect >= 0.99) {
        return Math.hypot(pl.pos[0] - e.pos[0], pl.pos[2] - e.pos[2]);
      }
      if (pl.dead) return -1;
    }
    return -1;
  };
  const dRun = approach('run'), dCrouch = approach('crouch');
  assert.ok(dRun > 0 && dCrouch > 0, '两种方式都应被发现');
  assert.ok(dCrouch < dRun, `蹲行暴露距离应更近：run=${dRun.toFixed(1)} crouch=${dCrouch.toFixed(1)}`);
});

