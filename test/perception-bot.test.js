// ============================================================
// perception-bot — PerceptionBot 记忆语义与合法性（R5 Phase 0/3/5/7）
// H1/H2：声音记忆固化语义；trace 无 ground truth；记忆字段审计。
// ============================================================
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { loadCore, makeSim, idleInput, clearEnemies, placePlayer, spawnEnemy } from './harness.js';

const W = loadCore();
const HERE = dirname(fileURLToPath(import.meta.url));

function createBot() {
  return { memory: W.PerceptionBot.createMemory(), intent: 'navigate', tickCount: 0, crouched: false };
}

// 发出一个世界声音（staging：声源在 pos，枪声半径 130）
function bang(sim, x, z) {
  sim.emitSound([x, 0, z], 'eshot', 130, { byPlayer: false });
}

test('H1: 听到声音后原地转 180°，记忆 absoluteBearing 不变', () => {
  const sim = makeSim(20260916);
  clearEnemies(sim);
  placePlayer(sim, 0, 0, 0); // 朝北
  const bot = createBot();
  bang(sim, 0, -20); // 北方 20m 枪声

  const inp1 = W.PerceptionBot.tick(sim, bot, { waypoints: [] });
  assert.ok(bot.memory.sounds.length === 1, '应记下声音');
  const abs0 = bot.memory.sounds[0].abs;
  // 北方声源、朝北的听者 → 世界方位 ≈ 0（允许 ±0.08 方位误差）
  assert.ok(Math.abs(W.Mx.angDiff(abs0, 0)) < 0.08, `北方声源 abs 应≈0 (got ${abs0.toFixed(3)})`);

  // 原地转 180° 再观察同一记忆
  sim.player.yaw = Math.PI;
  for (let i = 0; i < 5; i++) W.PerceptionBot.tick(sim, bot, { waypoints: [] });
  const abs1 = bot.memory.sounds[0].abs;
  assert.equal(abs1, abs0, '转身后记忆的世界方位必须逐位不变');
  assert.ok(Math.abs(W.Mx.angDiff(abs1, 0)) < 0.08, '转身后世界方位仍应指向北方');
  if (bot.heard.length > 0) assert.ok(!('angle' in bot.heard[0]), 'listen 输出不应再含世界系字段');
});

test('H2: 同一声音事件重复 tick，记忆不得随 yaw 漂移', () => {
  const sim = makeSim(20260916);
  clearEnemies(sim);
  placePlayer(sim, 0, 0, 0);
  const bot = createBot();
  bang(sim, 30, 0); // 东方 30m（不调用 Sim.tick → 事件停留，模拟重复观察）

  const yaws = [0, Math.PI / 2, Math.PI, -Math.PI / 2, 2.2];
  const seen = [];
  for (const y of yaws) {
    sim.player.yaw = y;
    W.PerceptionBot.tick(sim, bot, { waypoints: [] });
    seen.push([...bot.memory.sounds]);
  }
  // 无论转多少次，只能有一条记忆，且方向 = 首次听到的固化值
  assert.equal(bot.memory.sounds.length, 1, `同一事件只应记一次 (got ${bot.memory.sounds.length})`);
  const abs0 = seen[0][0].abs;
  for (let i = 1; i < seen.length; i++) {
    assert.equal(seen[i][0].abs, abs0, '重复观察不得改写已固化的方位');
  }
  // 东方声源 → 世界方位 ≈ -π/2（yaw 约定：东 = -π/2）
  assert.ok(Math.abs(W.Mx.angDiff(abs0, -Math.PI / 2)) < 0.08, `东方声源 abs 应≈-π/2 (got ${abs0.toFixed(3)})`);
});

test('H3: 声音记忆 point 是世界坐标点（bucket 中点推算），重复观察不漂移', () => {
  const sim = makeSim(20260916);
  clearEnemies(sim);
  placePlayer(sim, 0, 0, 0);
  const bot = createBot();
  bang(sim, 0, -25); // 北方 25m → bucket '10-30'
  W.PerceptionBot.tick(sim, bot, { waypoints: [] });
  const p0 = bot.memory.sounds[0].point.slice();
  assert.equal(bot.memory.sounds[0].bucket, '10-30');
  sim.player.yaw = Math.PI;
  W.PerceptionBot.tick(sim, bot, { waypoints: [] });
  assert.deepEqual(bot.memory.sounds[0].point, p0, '调查点必须固定在世界系');
  // 推算点应在声源一侧（北）
  assert.ok(p0[1] < -12 && Math.abs(p0[0]) < 12, `推算点应在北方 (${p0.map(v => v.toFixed(1))})`);
});

test('H4: damageFrom 只给 8 扇区——正后受击 → sector 0（rear），无精确方位泄露', () => {
  const sim = makeSim(20260916);
  clearEnemies(sim);
  placePlayer(sim, 0, 0, 0); // 朝北；伤害来自正南（正后）
  const ev = { from: [0, 0, 20] }; // 南方 20m
  const d = W.PP.damageFrom(ev, sim.player);
  assert.equal(d.sector, 0, `正后来击 sector 应为 0 (got ${d.sector})`);
  // 扇区中心 ≈ π（世界系南）
  assert.ok(Math.abs(W.Mx.angDiff(d.bearing, Math.PI)) < 1e-9, 'bearing 应为扇区中心（π）');
  // 输出不含源坐标
  for (const k of ['pos', 'x', 'z', 'from', 'dist', 'distance']) {
    assert.ok(!(k in d), `damageFrom 输出不应包含 '${k}'`);
  }
  // 偏 30° 仍归 rear-right（sector 1），bearing = 扇区中心而非真实方位
  const d2 = W.PP.damageFrom({ from: [10, 0, 17.3] }, sim.player); // 南偏东 30°
  assert.equal(d2.sector, 1, `南偏东 30° 应归 sector 1 (got ${d2.sector})`);
  assert.ok(Math.abs(W.Mx.angDiff(d2.bearing, Math.PI + Math.PI / 4)) < 1e-9, 'sector 1 中心 = π+45°');
});

test('H5: P-BOT TRACE 只含感知输出/记忆/意图/自身输入（无 ground truth 字段）', () => {
  const sim = makeSim(20260916);
  W.Difficulty.apply(sim, 'standard');
  clearEnemies(sim);
  const e = spawnEnemy(sim, { id: 'e_h5', x: 0, z: -18, yaw: Math.PI, hp: 60, state: 'hold' });
  placePlayer(sim, 0, 0, 0);
  const bot = createBot();
  bot.trace = [];
  for (let t = 0; t < 60 * 6; t++) {
    const inp = W.PerceptionBot.tick(sim, bot, { waypoints: [] });
    W.Sim.tick(sim, inp);
    if (!e.alive) break;
  }
  assert.ok(bot.trace.length > 8, `trace 应有记录 (got ${bot.trace.length})`);
  const json = JSON.stringify(bot.trace);
  for (const banned of ['"pos"', '"x":', '"z":', 'truePos', 'enemyPos', 'hp', 'alive', 'state']) {
    assert.ok(!json.includes(banned), `trace 不得含 ground truth 字段 ${banned}`);
  }
  const hasVision = bot.trace.some(r => r.vision.length > 0);
  assert.ok(hasVision, 'trace 应记录到视觉观测');
  for (const r of bot.trace) {
    for (const v of r.vision) {
      assert.deepEqual(Object.keys(v).sort(), ['bearing', 'distM', 'frac', 'id', 'pitch'], 'vision 条目字段受限');
      assert.ok(Number.isInteger(v.distM), 'distM 应为整数粗距');
    }
    // R9：self = bot 自身位置（自身状态合法，非敌人 ground truth；不含坐标字段名）
    assert.deepEqual(Object.keys(r).sort(), ['heard', 'input', 'intent', 'mem', 'self', 't', 'vision'], 'trace 行字段受限');
  }
});

// ============================================================
// 静态审计（R5 Phase 3/7）：PerceptionBot 源码 + 感知测试文件的禁用 token
// ============================================================
test('H6: PerceptionBot 记忆/源码静态审计——无 ground truth 通道', () => {
  const botSrc = readFileSync(join(HERE, '../src/core/perceptionBot.js'), 'utf8')
    .replace(/^\/\/.*$/gm, '');
  // 记忆字段黑名单（R5 Phase 3 明确要求）
  for (const field of ['damagePos', 'enemyPos', 'truePos', 'sourcePos']) {
    assert.ok(!botSrc.includes(field), `PerceptionBot 禁止记忆字段: ${field}`);
  }
  // 源码禁用 API（bot 只能走 PP + 自身状态 + 碰撞触觉）
  const banned = [
    ['sim.enemies', '读敌人列表'],
    ['killEnemy', '直接杀敌'],
    ['Interact.use', '直调交互 API'],
    ['.hp =', '改 HP'],
    ['spawns', '读出生点表'],
  ];
  for (const [pat, why] of banned) {
    assert.ok(!botSrc.includes(pat), `PerceptionBot 源码含禁用 ${pat} → ${why}`);
  }
  assert.ok(botSrc.includes('PP.vision'), '必须用 PP.vision');
  assert.ok(botSrc.includes('PP.listen'), '必须用 PP.listen');
  assert.ok(botSrc.includes('PP.damageFrom'), '必须用 PP.damageFrom');
});

test('H7: 感知测试文件分层审计——fixtures/pp/k-gates 无 IntegrationBot 特权', () => {
  // PerceptionBot 测试文件禁止：直接改 HP / 直调交互 / 读敌人表 / 传送
  const files = ['fixtures.test.js', 'pp.test.js', 'k-gates.test.js'];
  const banned = [
    ['player.hp =', '直改玩家 HP（TEST FIXTURE ONLY 特权仅限 bot.test.js）'],
    ['enemy.hp =', '直改敌人 HP'],
    ['.hp =', '直改 HP'],
    ['WN.Interact.use', '直调交互（必须走 interactEdge 输入管道）'],
    ['Interact.use', '直调交互'],
    ['sim.enemies', '直接操作敌人表（须用 harness staging helpers）'],
    ['killEnemy', '直接杀敌'],
    ['teleport', '传送'],
  ];
  for (const f of files) {
    let src;
    try {
      src = readFileSync(join(HERE, f), 'utf8').replace(/^\/\/.*$/gm, '');
    } catch {
      continue; // 文件尚未创建（分阶段提交）时跳过
    }
    for (const [pat, why] of banned) {
      assert.ok(!src.includes(pat), `${f} 含禁用 ${pat} → ${why}`);
    }
  }
  // IntegrationBot（bot.test.js）允许 fixture，但必须显式标注
  const b2 = readFileSync(join(HERE, 'bot.test.js'), 'utf8');
  assert.ok(/TEST FIXTURE ONLY/.test(b2), 'bot.test.js 的 ground-truth fixture 必须标注 TEST FIXTURE ONLY');
});
