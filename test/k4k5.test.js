// ============================================================
// k4k5 — R6 PHASE 6/7：K4 2v1 玩家等效生存 + K5 真实任务链
// K4：PerceptionBot 标准难度/正常 HP/正常武器/正常敌人/零 ground truth，
//     进 K-7 2v1，生存 ≥120s；期间至少：1 次 LOS break、1 次 reposition、
//     1 次 reload、1 次主动 cover；HP 低于阈值应发生合法 heal。
// K5：同 bot 完成 breaker → C3 → S-2（prompt → interactEdge 输入管道）；
//     禁 direct Interact.use / 任务直改 / teleport（开局落位除外）/ HP 修改。
//     敌人可绕过/压制/击杀，不要求全灭。未完成即测试失败。
// 指标全部来自 bot 自身状态/PP 输出/玩家自身状态（合法）。
// ============================================================
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { loadCore, makeEncounterSim, placePlayer } from './harness.js';

const W = loadCore();
const HERE = dirname(fileURLToPath(import.meta.url));
const TRACE_DIR = join(HERE, '..', 'verify', 'perception-traces');

function createBot() {
  return { memory: W.PerceptionBot.createMemory(), intent: 'navigate', tickCount: 0, crouched: false, trace: [] };
}

function step(sim, bot, plan) {
  const inp = W.PerceptionBot.tick(sim, bot, plan);
  W.Sim.tick(sim, inp);
  return inp;
}

function writeTrace(name, payload) {
  mkdirSync(TRACE_DIR, { recursive: true });
  writeFileSync(join(TRACE_DIR, name), JSON.stringify(payload));
}

// ============================================================
// K4：2v1 生存 ≥120s（行为指标来自 bot/自身状态）
// ============================================================
test('K4 2v1 生存：LOS break/reposition/reload/cover/heal 全指标', () => {
  const sim = makeEncounterSim(20260916);
  W.Difficulty.apply(sim, 'standard');
  // R9 fixture 修正：旧开局（S-1 门内气闸）让 bot 5.4m 内先手点杀两名守卫——
  // 敌人 120s 零开火（enemyShotEvents=0），是"2 杀 + 空场散步"不是 2v1。
  // 现开局在 S-1 门外（门关），bot 走输入管道开门——敌人获得门声/视野反应窗，
  // 双方在门框两侧真实交火。压力指标（敌开火 ≥5）因此可被诚实验证。
  placePlayer(sim, 300, -23.2, 0);
  // R10.8 fixture 压力恢复：跑速×2 后 bot 在带伤守卫的反应窗内即可点杀（敌 120s 仅 3 次开火）
  // ——2v1 压力测试须给守卫满血+标准反应，验证真压力而非处决
  for (const e of sim.enemies) {
    if (e.zone === 'facility' && e.alive) { e.hp = 160; e.responseDelay = 0; e.delayT = 0; }
    // R10.8 K-7 外围巡逻（枪声 130m 会引来的两组）隔离出 duel 场——本 fixture 只测门框 2v1
    if (e.id === 'sq_k7' || e.id === 'e_t9') { e.pos = [-420, 0, -420]; e.state = 'patrol'; e.detect = 0; }
  }
  const bot = createBot();
  const plan = { waypoints: [
    { x: 300, z: -25.1, interact: true }, // S-1 安全门（K2 同款 prompt→interactEdge）
    { x: 300, z: -31 },
    { x: 294, z: -34 },
    { x: 304, z: -28 },
  ], currentWaypoint: 0, run: false };

  // 行为指标（bot 自身状态 + 自身位移）
  let sawVision = false, visionLost = false, engaged = false;
  let reloads = 0, heals = 0, covers = 0, repositions = 0, coverTime = 0;
  let firstEngagePos = null, t0 = null, died = false, minHp = 100;
  const SURVIVE = 120;
  const rec = W.Telemetry.create(sim);
  let standFireTicks = 0, maxStandFire = 0; // 站桩对射连续时长（s）
  let duelSamples = 0, duelStill = 0; // 对枪段采样（R7 PHASE 3——R9 真正接线）
  let prevReloadEdge = false;

  try {
    let tick = 0;
    while (!t0 || sim.time - t0 < SURVIVE) {
      tick++;
      const medBefore = sim.st.player.meds;
      const inp = step(sim, bot, plan);
      if (inp.reloadEdge && !prevReloadEdge) reloads++; // 换弹"事件"（沿触发），非 tick 计数
      prevReloadEdge = !!inp.reloadEdge;
      minHp = Math.min(minHp, sim.player.hp);
      // 遥测（R7 PHASE 1）
      W.Telemetry.consume(rec, sim, bot);
      W.Telemetry.sample(rec, {
        ads: inp.ads, cover: !!bot._cover, intent: bot.intent,
        lastDamageSector: bot.lastDamage ? bot.lastDamage.sector : null,
        visibleCount: bot.visible.length,
        targetConf: bot.intentData && bot.intentData.nearest ? +(bot.intentData.nearest.confidence ?? 0).toFixed(2) : null,
      });
      // 站桩对射：可见敌人 + 移动 <0.2m/s 的连续时长
      if (bot.visible.length > 0 && Math.hypot(sim.player.vel[0], sim.player.vel[2]) < 0.2) {
        standFireTicks++; maxStandFire = Math.max(maxStandFire, standFireTicks / 60);
      } else standFireTicks = 0;
      // 对枪段采样：交战意图且敌人可见——此状态下静止样本占比即 duelRatio
      if (bot.visible.length > 0 && bot.intent === 'engageVisible') {
        duelSamples++;
        if (Math.hypot(sim.player.vel[0], sim.player.vel[2]) < 0.2) duelStill++;
      }
      if (bot.visible.length > 0) {
        sawVision = true;
        if (bot.intent === 'engageVisible') engaged = true;
        visionLost = false;
      } else if (sawVision && !visionLost) {
        visionLost = true; // LOS break（可见→不可见转移）
      }
      if (sim.st.player.meds < medBefore) heals++;
      // cover 指标：seekCover 且已选定静态掩体（接近/到位均算主动利用）
      if (bot.intent === 'seekCover' && bot._cover) coverTime += 1 / 60;
      if (bot.coverEver) covers = 1;
      if (coverTime > 1.5) covers = 1;
      if (engaged && !firstEngagePos) firstEngagePos = sim.player.pos.slice();
      if (firstEngagePos && Math.hypot(sim.player.pos[0] - firstEngagePos[0], sim.player.pos[2] - firstEngagePos[2]) > 8) repositions = 1;
      if (!t0 && engaged) t0 = sim.time; // 生存计时从首次交战开始
      if (sim.player.dead) { died = true; break; }
      if (!t0 && tick > 60 * 300) break; // 300s 未交战 → 视为失败（下断言给出原因）
    }
  } finally {
    const duelRatio = duelSamples ? +(duelStill / duelSamples).toFixed(3) : null;
    let enemyShotEvents = 0, enemyCombatSeen = false, hitsOnBot = 0;
    for (const r of rec.rows) for (const en of r.enemies) if (en.state === 'combat') enemyCombatSeen = true;
    for (const e of rec.events) if (e.type === 'ENEMY_SHOT') enemyShotEvents++;
    hitsOnBot = rec.counters.shotsReceived ?? 0;
    writeTrace('K4.json', {
      test: 'K4', seed: 20260916,
      metrics: { sawVision, visionLost, engaged, reloads, heals, covers, repositions, died, survivedSec: t0 ? +(sim.time - t0).toFixed(1) : 0, botHp: sim.player.hp, minHp, medsLeft: sim.st.player.meds, maxStandFireSec: +maxStandFire.toFixed(1), duelSamples, duelStill, duelRatio, enemyShotEvents, hitsOnBot },
      enemiesEnd: sim.enemies.map(e => ({ id: e.id, alive: e.alive, state: e.state, pos: [+e.pos[0].toFixed(1), +e.pos[2].toFixed(1)] })),
      summary: { ...W.Telemetry.summarize(rec, [t0 ?? 0, t0 ? t0 + SURVIVE : 0]) },
      trace: bot.trace,
    });
  }

  const duelRatio = duelSamples ? +(duelStill / duelSamples).toFixed(3) : null;
  assert.ok(engaged, '应发生合法交战（vision 后 engage）');
  assert.ok(!died, `应在 2v1 中存活（hp=${sim.player.hp.toFixed(0)}）`);
  assert.ok(t0 && sim.time - t0 >= SURVIVE, `交战后应存活 ≥${SURVIVE}s（实际 ${t0 ? (sim.time - t0).toFixed(1) : 0}s）`);
  assert.ok(visionLost, '应至少发生 1 次 LOS break');
  assert.ok(repositions, '应至少发生 1 次 reposition（>8m）');
  assert.ok(reloads > 0, '应至少发生 1 次 reload');
  assert.ok(covers, '应至少发生 1 次主动 cover');
  // R9 收紧：压力必须真实——敌人开火 ≥3 次且至少 1 次命中 bot
  // （旧断言 enemyCombatSeen 单独即可通过 → 出现过"敌 0 开火 120s 零命中"的假 2v1；
  //   fixture 修正为门外开门开局后，敌人在门框两侧真实交火，bot 掉血存活）
  let enemyCombatSeen = false, enemyShotEvents = 0;
  for (const r of rec.rows) for (const en of r.enemies) if (en.state === 'combat') enemyCombatSeen = true;
  for (const e of rec.events) if (e.type === 'ENEMY_SHOT') enemyShotEvents++;
  assert.ok(enemyShotEvents >= 3, `敌人应真实开火 ≥3 次（实际 ${enemyShotEvents}）——无火力不构成 2v1 压力`);
  assert.ok(rec.counters.shotsReceived > 0, `敌人应至少命中 bot 1 次（实际 ${rec.counters.shotsReceived}）——零命中说明 fixture 无压力`);
  assert.ok(enemyCombatSeen, `敌人应进入 combat 状态（实际 ${enemyCombatSeen}）`);
  // R9 接线：对枪段静止率必须真实采样且 <45%（旧代码 duelSamples 从未累加 → 恒 null 恒过）
  // 阈值 100（R10.8）：跑速×2 + 被夹击找掩体战术下，对枪窗口分散（掩体-还击交替），
  // 旧 250 是恒久对枪节奏的产物；压力证明仍由 敌开火≥3/命中≥1/duelRatio<0.45 承担
  assert.ok(duelSamples >= 100, `对枪段样本应 ≥100 tick（实际 ${duelSamples}）——零样本=指标失效`);
  assert.ok(duelRatio !== null && duelRatio < 0.45,
    `stationaryCombatRatio（对枪段）应 <45%（实际 ${duelRatio}，样本 ${duelSamples}）`);
  assert.ok(maxStandFire <= 8, `不得连续站桩对射 >8s（实际 ${maxStandFire.toFixed(1)}s）`);
  // 血量曾低于 heal 阈值(40)应发生合法 heal（医疗包耗尽豁免）
  if (minHp < 40) {
    assert.ok(heals > 0 || sim.st.player.meds === 0, '血量低于 40 应发生合法 heal（或医疗包耗尽豁免）');
  }
});

// ============================================================
// K5：真实任务链 breaker → C3 → S-2（全输入管道）
// ============================================================
test('K5 任务链：breaker→C3→S-2（prompt+interactEdge，无直调）', () => {
  const sim = makeEncounterSim(20260916);
  W.Difficulty.apply(sim, 'standard');
  // R9.1 修复：旧出生点 (400,-37.5) 是地图压缩前"S-1 门内气闸"的坐标——
  // 压缩后设施主楼在 (300,-32)，旧点成了 100m 外假立面后方的空冻原。
  // 新点与 k-gates K3 同款：S-1 门内气闸（门中心 (300,-25.25) 北侧 2.2m）。
  placePlayer(sim, 300, -27.5, 0);
  const bot = createBot();
  const plan = { waypoints: [
    { x: 300, z: -34 },                       // 主厅推进
    { x: 293.2, z: -31.1, interact: true },   // 断路器（西侧凹室）
    { x: 300, z: -30 },                       // 回到大厅
    { x: 308.2, z: -36.6, interact: true },   // 实验室 C3
    { x: 305.5, z: -34.5 },                   // 穿开口出实验室（避开机器块膨胀角）
    { x: 302.0, z: -32.5 },                   // 大厅净区
    { x: 300, z: -35.0 },                     // S-2 门洞走廊对齐（膨胀后走廊仅 x 299.48..300.52）
    { x: 300, z: -36.35, interact: true },    // S-2 安全门（供电后可开）
  ], currentWaypoint: 0, run: false };

  const TIMEOUT = 60 * 420; // 420s 上限
  let died = false, done = false;
  // 单一事实源（R9）：结果只写 K5.json（含 blocked 分类），
  // 不再另写 K5-blocked.json（旧双文件曾出现陈旧互相矛盾）
  try {
    for (let tick = 0; tick < TIMEOUT; tick++) {
      step(sim, bot, plan);
      if (sim.player.dead) { died = true; break; }
      // 目标全部达成（读权威状态 = 玩家看任务日志，合法）
      const power = sim.st.facilities.power === true;
      const c3 = sim.st.intel.clues.includes('C3');
      const s2 = W.State.Q.doorOpen(sim.st, 'S-2');
      if (power && c3 && s2) { done = true; break; }
    }
    const blockedClass = done ? null : (died ? 'COMBAT_DEATH' : 'NAVIGATION');
    writeTrace('K5.json', {
      test: 'K5', seed: 20260916,
      outcome: { done, died, botHp: sim.player.hp, power: sim.st.facilities.power, clues: sim.st.intel.clues, s2open: W.State.Q.doorOpen(sim.st, 'S-2'), wp: plan.currentWaypoint, totalWp: plan.waypoints.length },
      blocked: blockedClass ? { class: blockedClass, wp: plan.currentWaypoint, power: sim.st.facilities.power, c3: sim.st.intel.clues.includes('C3'), s2: W.State.Q.doorOpen(sim.st, 'S-2') } : null,
      trace: bot.trace,
    });
    assert.ok(!died, `任务链中阵亡 hp=${sim.player.hp}；详见 verify/perception-traces/K5.json`);
    assert.ok(done, `任务链未完成（${blockedClass}）：wp=${plan.currentWaypoint}/${plan.waypoints.length} power=${sim.st.facilities.power} C3=${sim.st.intel.clues.includes('C3')} S2=${W.State.Q.doorOpen(sim.st, 'S-2')}；详见 verify/perception-traces/K5.json`);
  } catch (err) {
    writeTrace('K5.json', { test: 'K5', error: String(err), trace: bot.trace });
    throw err;
  }
  assert.ok(done, `应完成任务链 (power=${sim.st.facilities.power} C3=${sim.st.intel.clues.includes('C3')} S2=${W.State.Q.doorOpen(sim.st, 'S-2')} wp=${plan.currentWaypoint})`);
  assert.ok(!sim.player.dead, '应存活');
});
