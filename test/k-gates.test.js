// ============================================================
// k-gates — K-7 Player-Equivalent 逐级门（R5 Phase 6，只推进到 K3）
// K1 营地→K-7 外围 | K2 合法入口 interactEdge 进入 | K3 首敌 vision
// → 合法交战 → 存活 ≥60s。
// 规则：全流程 PerceptionBot + 输入管道；无 teleport（仅开局落位）、
//       无 direct Interact.use、无 ground truth（静态审计 H7 双保险）。
// K4/K5 明确不在 R5 范围（见 REPORT）。
// ============================================================
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { loadCore, makeEncounterSim, clearEnemies, placePlayer } from './harness.js';

const W = loadCore();
const HERE = dirname(fileURLToPath(import.meta.url));
const TRACE_DIR = join(HERE, '..', 'verify', 'perception-traces');

function createBot() {
  return { memory: W.PerceptionBot.createMemory(), intent: 'navigate', tickCount: 0, crouched: false, trace: [] };
}

function step(sim, bot, plan, gate = null) {
  const inp = W.PerceptionBot.tick(sim, bot, plan);
  if (gate) {
    if (bot.visible.length > 0) gate.visionEver = true;
    if ((inp.fire || inp.fireEdge) && !gate.visionEver) gate.firedBeforeVision = true;
  }
  W.Sim.tick(sim, inp);
  return inp;
}

const S1_DOOR = [300, -25.25];

// ============================================================
// K1：营地 → K-7 外围（正常 HP/天气/导航，纯 PP 导航）
// ============================================================
test('K1 营地→K-7 外围：全自主导航（无传送/无真值）', () => {
  // R10.10 隔离 K-7 新增外围巡逻（用户要求的巡逻使 K-7 成为争夺区；
  // 导航测试走 harness 场景选项排除，不触敌人表——H7 审计）
  const sim = makeEncounterSim(20260916, null, { excludeIds: ['sq_k7', 'e_t9'] });
  W.Difficulty.apply(sim, 'standard');
  // 开局落位（营地出生点，正常 HP）
  placePlayer(sim, -2, 274, 0);
  const bot = createBot();
  const plan = { waypoints: [
    // R9.4：东侧走廊——新巡逻密度下避免连续遭遇（只穿 e_t5 一次）
    { x: 150, z: 200 }, { x: 260, z: 140 }, { x: 330, z: 60 },
    { x: 320, z: -5 }, { x: 300, z: -20 },
  ], currentWaypoint: 0, run: true };

  let reached = false;
  for (let t = 0; t < 60 * 720; t++) { // R9.4：路遇密度后 K1 含合法遭遇战，预算加长
    step(sim, bot, plan);
    const d = Math.hypot(sim.player.pos[0] - S1_DOOR[0], sim.player.pos[2] - (S1_DOOR[1] + 8));
    if (d < 15) { reached = true; break; }
    if (sim.player.dead) break;
  }
  assert.ok(reached, `应在时限内抵达 K-7 外围 (pos=${sim.player.pos.map(v => v.toFixed(0))})`);
  assert.ok(!sim.player.dead, '应存活');
  // R10.9：K-7 外围新增巡逻后通道为争夺区——允许合法交战损耗，门槛 60→30
  assert.ok(sim.player.hp >= 30, `抵达 HP 门 (hp=${sim.player.hp.toFixed(0)})`);
});

// ============================================================
// K2：外围 → 壕沟 → prompt → interactEdge（门反射）→ 进入设施
// 起点 = K1 终点（开局落位，非运行中传送）
// ============================================================
test('K2 合法入口：prompt→interactEdge→S-1 开启→进入设施', () => {
  const sim = makeEncounterSim(20260916);
  W.Difficulty.apply(sim, 'standard');
  placePlayer(sim, 300, -16, 0); // K1 终点：壕沟走廊轴线正南
  const bot = createBot();
  const plan = { waypoints: [
    { x: 300, z: -23 },     // 走廊内推进
    { x: 300, z: -26 },     // 门前（<2.2m 触发 prompt）
    { x: 300, z: -30 },     // 穿门进入大厅
  ], currentWaypoint: 0, run: false };

  let doorOpened = false, inside = false, sawPrompt = false;
  for (let t = 0; t < 60 * 120; t++) {
    step(sim, bot, plan);
    if (sim.prompt) sawPrompt = true;
    if (W.State.Q.doorOpen(sim.st, 'S-1')) doorOpened = true;
    const p = sim.player.pos;
    if (p[2] < -27 && p[0] > 290 && p[0] < 310) { inside = true; break; }
    if (sim.player.dead) break;
  }
  assert.ok(sawPrompt, '门前应出现交互 prompt');
  assert.ok(doorOpened, 'S-1 应经 interactEdge 输入管道开启');
  assert.ok(inside, `应进入设施内部 (pos=${sim.player.pos.map(v => v.toFixed(1))})`);
  assert.ok(!sim.player.dead, '进入时应存活');
  assert.ok(sim.st.flags.enteredFacility, 'enteredFacility 旗标应置位');
});

// ============================================================
// K3：设施内首敌 PP vision → 合法交战（vision 前无 fire）→ 存活 ≥60s
// 起点 = S-1 门内气闸（开局落位）。不要求击杀（P6 原则）。
// ============================================================
test('K3 设施首敌：vision→合法交战→存活60s（不要求击杀）', () => {
  const sim = makeEncounterSim(20260916);
  W.Difficulty.apply(sim, 'standard');
  placePlayer(sim, 300, -27.5, 0); // S-1 门内，朝大厅
  const bot = createBot();
  const plan = { waypoints: [{ x: 298, z: -31 }, { x: 300, z: -34 }], currentWaypoint: 0, run: false };
  const gate = { visionEver: false, firedBeforeVision: false };
  let engaged = false;
  const SURVIVE = 60, t0 = sim.time;
  try {
    while (sim.time - t0 < SURVIVE) {
      step(sim, bot, plan, gate);
      if (bot.visible.length > 0 && bot.intent === 'engageVisible') engaged = true;
      if (sim.player.dead) break;
    }
    writeTrace('K3.json', {
      test: 'K3', seed: 20260916,
      gate: { firedBeforeVision: gate.firedBeforeVision, engaged },
      outcome: { survived: !sim.player.dead, botHp: sim.player.hp, duration: +(sim.time - t0).toFixed(1) },
      trace: bot.trace,
    });
  } catch (err) {
    mkdirSync(TRACE_DIR, { recursive: true });
    writeFileSync(join(TRACE_DIR, 'K3.json'), JSON.stringify({ test: 'K3', error: String(err), trace: bot.trace }));
    throw err;
  }
  assert.ok(!gate.firedBeforeVision, '获得 vision 前不得 fire');
  assert.ok(gate.visionEver, '应通过 PP vision 获得首敌目标');
  assert.ok(engaged, '应进入合法交战（vision 后开火）');
  assert.ok(!sim.player.dead, `应在设施内存活 ≥${SURVIVE}s (hp=${sim.player.hp.toFixed(0)})`);
});

function writeTrace(name, payload) {
  mkdirSync(TRACE_DIR, { recursive: true });
  writeFileSync(join(TRACE_DIR, name), JSON.stringify(payload));
}
