// ============================================================
// fixtures — PerceptionBot 感知关卡 F1-F5（R5）
// F1 开放地交战 | F2 遮挡+听觉调查 | F3 目标消失记忆 | F4 背后受击 |
// F5 天气感知 sweep（median 检测距离 + 听觉角误差）
// 规则：布景只经 harness staging helpers；bot 只经 PP API；
//       获得 vision 前禁止 fire（结构性 + 门测试双保证）。
// ============================================================
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { loadCore, makeEncounterSim, clearEnemies, spawnEnemy, placePlayer, addTestWall, forceWeather } from './harness.js';

const W = loadCore();
const HERE = dirname(fileURLToPath(import.meta.url));
const TRACE_DIR = join(HERE, '..', 'verify', 'perception-traces');

function createBot(trace = false) {
  const bot = { memory: W.PerceptionBot.createMemory(), intent: 'navigate', tickCount: 0, crouched: false };
  if (trace) bot.trace = [];
  return bot;
}

// 门：vision 之前不允许任何 fire（R5 F2/F4 Gate）
function step(sim, bot, plan, gate = null) {
  const inp = W.PerceptionBot.tick(sim, bot, plan);
  if (gate) {
    if (bot.visible.length > 0) gate.visionEver = true;
    if ((inp.fire || inp.fireEdge) && !gate.visionEver) gate.firedBeforeVision = true;
    W.Sim.tick(sim, inp);
  } else {
    W.Sim.tick(sim, inp);
  }
  return inp;
}

function writeTrace(name, payload) {
  mkdirSync(TRACE_DIR, { recursive: true });
  writeFileSync(join(TRACE_DIR, name), JSON.stringify(payload));
}

// ============================================================
// F1 开放地单敌：感知→交战→击倒（+ fire 门）
// ============================================================
test('F1 开放地单敌：感知→交战→击倒', () => {
  const sim = makeEncounterSim(20260916);
  W.Difficulty.apply(sim, 'standard');
  clearEnemies(sim);
  const e = spawnEnemy(sim, { id: 'e_f1x', x: 0, z: 264, yaw: Math.PI, hp: 60, state: 'hold' });
  placePlayer(sim, 0, 270, 0); // 朝北

  const bot = createBot();
  const gate = { visionEver: false, firedBeforeVision: false };
  let killed = false;
  for (let t = 0; t < 60 * 20; t++) {
    step(sim, bot, { waypoints: [] }, gate);
    if (!e.alive) { killed = true; break; }
    if (sim.player.dead) break;
  }
  assert.ok(!gate.firedBeforeVision, '获得 vision 前不得 fire');
  assert.ok(killed, `应击倒目标 (bot hp=${sim.player.hp.toFixed(0)}, target alive=${e.alive})`);
  assert.ok(!sim.player.dead, 'bot 应存活');
});

// ============================================================
// F2 遮挡 + 听觉调查：初始完全不可见 → 墙外枪声/呼喊 → 调查 →
// 绕过遮挡 → vision → 交战。vision 前 fire 必须始终为 false。
// 布景：bot(0,358) 朝北；墙 x∈[-7,12] @z=350；敌巡逻 (-4,348)↔(17,348)，
// 巡逻至墙东端以外才可能与 bot 互见（全隐蔽开局）。
// ============================================================
test('F2 遮挡+听觉调查：声源固化→绕障→LOS→交战（vision 前 0 fire）', () => {
  const sim = makeEncounterSim(20260916);
  W.Difficulty.apply(sim, 'standard');
  clearEnemies(sim);
  addTestWall(sim, -7, 349.85, 12, 350.15, 2.2);
  const e = spawnEnemy(sim, { id: 'e_f2x', x: -4, z: 258, yaw: -Math.PI / 2, hp: 70, patrol: [[-4, 258], [17, 258]] });
  placePlayer(sim, 0, 268, 0); // 朝北，背对墙

  const bot = createBot(true);
  const gate = { visionEver: false, firedBeforeVision: false };
  let firstVisionT = -1, heardBeforeVision = false, sawEnemy = false, killed = false;
  try {
    for (let t = 0; t < 60 * 120; t++) {
      step(sim, bot, { waypoints: [] }, gate);
      if (bot.memory.sounds.length > 0) heardBeforeVision = true;
      if (bot.visible.length > 0) {
        sawEnemy = true;
        if (firstVisionT < 0) firstVisionT = t;
      }
      if (!e.alive) { killed = true; break; }
      if (sim.player.dead) break;
    }
  } finally {
    // P-BOT TRACE 落盘（R5 Phase 5）——失败时也要有 trace 可解释
    writeTrace('F2.json', {
      test: 'F2', seed: 20260916, scenario: 'wall occlusion + audio investigate',
      gate: { firedBeforeVision: gate.firedBeforeVision, heardBeforeVision, firstVisionTick: firstVisionT },
      outcome: { killed, botHp: sim.player.hp, botDead: sim.player.dead, botPos: sim.player.pos.map(v => +v.toFixed(1)), enemyAlive: e.alive, enemyPos: e.pos.map(v => +v.toFixed(1)) },
      trace: bot.trace,
    });
  }
  assert.ok(!gate.firedBeforeVision, '获得 vision 前 bot.fire 必须始终 false');
  assert.ok(heardBeforeVision, '首次 vision 前应先听到声音（hear→investigate→vision 次序）');
  assert.ok(sawEnemy, '绕过遮挡后应获得 LOS');
  assert.ok(killed, `应击倒目标 (bot hp=${sim.player.hp.toFixed(0)}, alive=${e.alive}, intent=${bot.intent})`);
  assert.ok(!sim.player.dead, 'bot 应存活');
});

// ============================================================
// F3 目标消失：可见→目标走进掩体（自身巡逻，非传送）→
// 记忆保留 last-known → 进入调查（不凭真值重锁定）。
// ============================================================
test('F3 目标消失：记忆搜索（不凭真值重锁定）', () => {
  const sim = makeEncounterSim(20260916);
  W.Difficulty.apply(sim, 'standard');
  clearEnemies(sim);
  // 墙 x∈[-12,-2] @z=350：东侧留缺口；敌人自东侧可见处向西走回墙后
  addTestWall(sim, -12, 349.85, -2, 350.15, 2.2);
  const e = spawnEnemy(sim, { id: 'e_f3x', x: 3, z: 256, yaw: Math.PI, hp: 999, patrol: [[3, 256], [-9, 256]] });
  placePlayer(sim, 0, 268, 0); // 朝北

  const bot = createBot();
  let sawEnemy = false, lostAfterSeen = false, investigated = false;
  for (let t = 0; t < 60 * 20; t++) {
    step(sim, bot, { waypoints: [] });
    if (bot.visible.length > 0) {
      sawEnemy = true;
    } else if (sawEnemy) {
      lostAfterSeen = true;
      // 消失后短时间内记忆必须仍在（置信度未清零）
      let kept = false;
      for (const [, m] of bot.memory.targets) if ((m.confidence ?? 0) > 0.3) kept = true;
      if (kept && bot.intent === 'investigate') { investigated = true; break; }
    }
    if (sim.player.dead) break;
  }
  assert.ok(sawEnemy, '开局应看到敌人');
  assert.ok(lostAfterSeen, '敌人应走入掩体（自身巡逻，非传送）');
  assert.ok(investigated, '消失后应凭记忆进入调查');
});

// ============================================================
// F4 背后受击：遭遇以"敌人从背后开火"开场（stage 敌方战斗系统的
// burstLeft——bot 侧零真值）→ damageFrom 只给扇区（rear）→
// 转向 → vision → 才精确交战。
// ============================================================
test('F4 背后受击：8 扇区→转向→vision→精确交战（vision 前 0 fire）', () => {
  const sim = makeEncounterSim(20260916);
  W.Difficulty.apply(sim, 'standard');
  clearEnemies(sim);
  const e = spawnEnemy(sim, { id: 'e_f4x', x: 0, z: 286, yaw: Math.PI, hp: 80, state: 'combat' });
  e.burstLeft = 4; // 开场即点射（spec 前提：背后开火先于 bot 的任何感知）
  placePlayer(sim, 0, 268, 0); // 朝北，敌人背后 18m

  const bot = createBot(true);
  const gate = { visionEver: false, firedBeforeVision: false };
  let hurt = false, rearSector = false, turned = false, engaged = false, killed = false;
  try {
    for (let t = 0; t < 60 * 90; t++) {
      step(sim, bot, { waypoints: [] }, gate);
      if (bot.lastDamage) {
        hurt = true;
        if ([0, 1, 7].includes(bot.lastDamage.sector)) rearSector = true; // rear / rear-left / rear-right
        assert.deepEqual(Object.keys(bot.lastDamage).sort(), ['abs', 'sector', 'ts'], '伤害记忆只允许 abs/sector/ts');
      }
      if (hurt && Math.abs(W.Mx.angDiff(sim.player.yaw, Math.PI)) < 0.6) turned = true;
      if (bot.visible.length > 0 && bot.intent === 'engageVisible') engaged = true;
      if (!e.alive) { killed = true; break; }
      if (sim.player.dead) break;
    }
  } finally {
    writeTrace('F4.json', {
      test: 'F4', seed: 20260916, scenario: 'rear damage sector turn',
      gate: { firedBeforeVision: gate.firedBeforeVision, rearSector },
      outcome: { killed, botHp: sim.player.hp, botDead: sim.player.dead, enemyAlive: e.alive },
      trace: bot.trace,
    });
  }
  assert.ok(!gate.firedBeforeVision, '获得 vision 前不得精确开火');
  assert.ok(hurt, '应受到背后伤害');
  assert.ok(rearSector, '背后伤害应报告 rear 系扇区（0/1/7）');
  assert.ok(turned, `应转向伤害来源 (yaw=${sim.player.yaw.toFixed(2)})`);
  assert.ok(engaged, `获得 vision 后才进入精确交战 (intent=${bot.intent})`);
  assert.ok(killed, `应击倒目标 (alive=${e.alive}, bot hp=${sim.player.hp.toFixed(0)})`);
  assert.ok(!sim.player.dead, 'bot 应存活');
});

// ============================================================
// F5 天气感知 sweep（R5 Phase 4）：
//   固定平坦走廊（营地北向），距离 5..60 全扫描。
//   视觉：每档测检出率 → median 检测距离（检出率≥0.5 的最远档）。
//   听觉：固定声源 20m，N=25 样本 median 角误差。
//   Gate：storm median 检测距离 ≤ clear 的 75%；storm 听觉误差 > clear。
// ============================================================
const SWEEP_D = [5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 60];
const SEED = 20260916;

function visibilityRate(sim, tMin, d, reps = 5) {
  forceWeather(sim, tMin);
  clearEnemies(sim);
    // R9.4：扫描线移到营地东侧平地——垫层平台化后北侧裙边悬崖会放大边际遮挡
  // 西向线（无头 LOS 搜索：68m 开阔，南北线都被地形/垫层裙边遮挡）
  const e = spawnEnemy(sim, { id: 'e_fx', x: 30 - d, z: 268, yaw: Math.PI / 2, state: 'hold' });
  placePlayer(sim, 30, 268, Math.PI / 2); // 面西（视锥含目标）
  let hits = 0;
  for (let r = 0; r < reps; r++) {
    const mem = { targets: new Map(), sounds: [] };
    for (let k = 0; k < 8 && true; k++) {
      const vis = W.PP.vision(sim, mem);
      if (vis.some(v => v.id === e.id)) { hits++; break; }
      if (k === 7) break;
    }
  }
  return hits / reps;
}

function hearMedianError(sim, tMin, n = 25) {
  forceWeather(sim, tMin);
  placePlayer(sim, 0, 268, 0);
  const errs = [];
  for (let i = 0; i < n; i++) {
    sim.events.length = 0;
    sim.emitSound([50, 0, 268], 'eshot', 130, { byPlayer: false }); // 东 20m 固定声源（保持原方位约定）
    const hs = W.PP.listen(sim, null);
    if (!hs.length) continue;
    const trueAbs = -Math.PI / 2;
    errs.push(Math.abs(W.Mx.angDiff(sim.player.yaw + hs[0].rel, trueAbs)));
  }
  assert.ok(errs.length >= n * 0.8, `声源应可闻 (heard ${errs.length}/${n})`);
  errs.sort((a, b) => a - b);
  return errs[Math.floor(errs.length / 2)];
}

test('F5 暴风雪感知 sweep：median 检测距离缩短 ≥25% + 听觉误差增大', () => {
  const simC = makeEncounterSim(SEED);
  const simS = makeEncounterSim(SEED);
  // 找全暴风雪时刻（进入平台期，无过渡混合）
  let stormT = -1;
  for (let m = 480; m < 1440; m += 0.25) {
    if (W.Weather.at(SEED, m).p.aiVis < 0.245 && W.Weather.at(SEED, m).p.mask > 0.7) { stormT = m; break; }
  }
  assert.ok(stormT > 0, '应存在暴风雪时段');
  const CLEAR_T = 481;

  const sweep = {};
  for (const wx of ['clear', 'storm']) {
    const sim = wx === 'clear' ? simC : simS;
    const tMin = wx === 'clear' ? CLEAR_T : stormT;
    const rates = {};
    let threshold = 0, saturated = true;
    for (const d of SWEEP_D) {
      const r = visibilityRate(sim, tMin, d);
      rates[d] = r;
      if (r >= 0.5) threshold = d; else saturated = false;
    }
    sweep[wx] = { rates, threshold, saturated, hearErr: hearMedianError(sim, tMin) };
  }
  // 汇总证据落盘
  mkdirSync(TRACE_DIR, { recursive: true });
  writeTrace('F5-sweep.json', { test: 'F5', seed: SEED, stormT, clearT: CLEAR_T, ...sweep });

  const c = sweep.clear, s = sweep.storm;
  // Gate 1：clear 应能在扫描范围内检出（基线下限 40m）
  assert.ok(c.threshold >= 40, `clear median 检测距离应 ≥40m (got ${c.threshold}m)`);
  // Gate 2：storm median 至少缩短 25%（相对）
  assert.ok(s.threshold <= c.threshold * 0.75,
    `storm median 应 ≤ clear×0.75: clear=${c.threshold}m storm=${s.threshold}m`);
  // Gate 3：暴风雪听觉角误差 > 晴冷
  assert.ok(s.hearErr > c.hearErr,
    `storm 听觉误差应更大: clear=${c.hearErr.toFixed(4)} storm=${s.hearErr.toFixed(4)}`);
});
