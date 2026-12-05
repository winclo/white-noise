// ============================================================
// weapons-switch — R6 P0-A：数字键槽位切枪（W1-W6）+ 换弹冲突语义
// 映射：DigitN → st.player.weapons[N-1]（初始 ['ar','sg'] → 1=AR-7, 2=M-破冰）
// 视觉层（HUD/枪模）由 real-input I13-I15 在真机验证；此处钉死 sim 层语义。
// ============================================================
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadCore, makeSim, idleInput } from './harness.js';

const W = loadCore();

// 槽位映射（与 main.js keydown 一致的纯函数引用）
const slotWeapon = (st, n) => st.player.weapons[n - 1] ?? null;

test('W1: 开局武器槽 = [ar, sg]，当前 = ar（槽位1）', () => {
  const sim = makeSim(20260916);
  assert.deepEqual(sim.st.player.weapons, ['ar', 'sg', 'sniper']);
  assert.equal(sim.st.player.weapon, 'ar');
  assert.equal(slotWeapon(sim.st, 1), 'ar');
  assert.equal(slotWeapon(sim.st, 2), 'sg');
});

test('W2+W3: switchTo=槽位2武器（sg）→ active weapon 变 sg', () => {
  const sim = makeSim(20260916);
  const inp = idleInput({ switchTo: slotWeapon(sim.st, 2) });
  W.Sim.tick(sim, inp);
  assert.equal(sim.st.player.weapon, 'sg', '按 2 必须切到槽位 2 武器');
});

test('W4: HUD 槽位显示映射确定（weapon 名可从 weapons 表得出）', () => {
  const sim = makeSim(20260916);
  const inp = idleInput({ switchTo: slotWeapon(sim.st, 2) });
  W.Sim.tick(sim, inp);
  const slot = sim.st.player.weapons.indexOf(sim.st.player.weapon) + 1;
  assert.equal(slot, 2, '当前武器应显示为槽位 [2]');
});

test('W5: 切到 B 开一枪 → B mag-1、A mag 不变；切回 A（Digit1 语义）', () => {
  const sim = makeSim(20260916);
  const magA0 = sim.st.player.mag.ar, magB0 = sim.st.player.mag.sg;
  // 切到 B
  W.Sim.tick(sim, idleInput({ switchTo: slotWeapon(sim.st, 2) }));
  assert.equal(sim.st.player.weapon, 'sg');
  // 开火（自动武器需持续 fire；sg 是泵动 → fireEdge）
  let fired = false;
  for (let i = 0; i < 30; i++) {
    const before = sim.st.player.mag.sg;
    W.Sim.tick(sim, idleInput({
      yaw: 0, pitch: -0.05, ads: true, fire: true, fireEdge: true, switchTo: null, // 半自动：每 tick 扳机边沿
    }));
    if (sim.st.player.mag.sg < before) { fired = true; break; }
  }
  assert.ok(fired, 'B 应能开火');
  assert.equal(sim.st.player.mag.sg, magB0 - 1, 'B mag 应 -1');
  assert.equal(sim.st.player.mag.ar, magA0, 'A mag 不得变化');
  // 切回 A
  W.Sim.tick(sim, idleInput({ switchTo: slotWeapon(sim.st, 1) }));
  assert.equal(sim.st.player.weapon, 'ar', '按 1 应切回槽位 1');
});

test('W6: 换弹中切枪 → 语义 A（挂起换弹）：B 立即生效、状态不卡死、切回续换', () => {
  const sim = makeSim(20260916);
  // 先打一发（满弹匣不接受换弹）
  for (let i = 0; i < 30; i++) {
    const before = sim.st.player.mag.ar;
    W.Sim.tick(sim, idleInput({ fire: true, fireEdge: i === 0, ads: true }));
    if (sim.st.player.mag.ar < before) break;
  }
  assert.ok(sim.st.player.mag.ar < W.State.MAGS.ar, '应先消耗一发');
  // A 开始换弹
  W.Sim.tick(sim, idleInput({ reloadEdge: true }));
  const wsA = sim.weapons.ar;
  assert.ok(wsA.reloading > 0, 'A 应进入换弹');
  const r0 = wsA.reloading;
  // 换弹中切到 B
  W.Sim.tick(sim, idleInput({ switchTo: 'sg' }));
  assert.equal(sim.st.player.weapon, 'sg', '换弹中切枪必须立即生效（不得吃键）');
  assert.equal(wsA.reloading, r0 - 1 / 60, 'A 换弹计时挂起（切枪 tick 走 1 步尾差后冻结）');
  // B 打几 tick —— 不卡死
  for (let i = 0; i < 10; i++) W.Sim.tick(sim, idleInput({}));
  assert.equal(sim.st.player.weapon, 'sg');
  // 切回 A → 换弹继续走表
  W.Sim.tick(sim, idleInput({ switchTo: 'ar' }));
  assert.equal(sim.st.player.weapon, 'ar');
  for (let i = 0; i < 30; i++) W.Sim.tick(sim, idleInput({}));
  assert.ok(wsA.reloading < r0, `切回后换弹应继续 (r0=${r0.toFixed(2)} now=${wsA.reloading.toFixed(2)})`);
  // 走完换弹 → mag 满
  for (let i = 0; i < 60 * 4 && wsA.reloading > 0; i++) W.Sim.tick(sim, idleInput({}));
  assert.equal(wsA.reloading, 0, '换弹应完成');
  assert.equal(sim.st.player.mag.ar, W.State.MAGS.ar, 'A 弹匣应满');
});

test('W7: 不持有的武器 id 不得切枪（防静默吃键回归）', () => {
  const sim = makeSim(20260916);
  W.Sim.tick(sim, idleInput({ switchTo: 'smg' })); // 未持有
  assert.equal(sim.st.player.weapon, 'ar', '未持有武器不得切换');
});
