// ============================================================
// weapon-tac — R7 PHASE 7：切副武器的战术价值（WEAPON-TAC-1）
// 固定射击场 8m 目标：
//   A: 主武器空匣 → 原地换弹 → 首发时间
//   B: 主武器空匣 → Digit2 切副武器 → 首发时间
// Gate: B 显著更快（B < A × 0.6）——切枪必须有战术意义。
// ============================================================
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadCore, makeSim, idleInput } from './harness.js';

const W = loadCore();

function runTac(mode) {
  const sim = makeSim(20260916);
  sim.player.pos = [0, W.Terrain.height(0, 346), 346];
  sim.player.yaw = 0;
  sim.st.player.weapon = 'ar';
  sim.st.player.mag.ar = 0;
  let firstShot = -1;
  for (let t = 0; t < 60 * 6; t++) {
    const inp = idleInput({
      ads: true, fire: true, fireEdge: true, // 半自动每 tick 一次扳机边沿
      ...(mode === 'B' && t === 1 ? { switchTo: 'sg' } : mode === 'A' && t === 1 ? { reloadEdge: true } : {}),
    });
    const before = sim.st.stats.shots;
    W.Sim.tick(sim, inp);
    if (sim.st.stats.shots > before && firstShot < 0) { firstShot = t / 60; break; }
  }
  return firstShot;
}

test('WEAPON-TAC-1: 空匣切副武器显著快于原地换弹（B < A×0.6）', () => {
  const a = runTac('A');
  const b = runTac('B');
  assert.ok(a > 0, `A 换弹后应能开火 (a=${a})`);
  assert.ok(b > 0, `B 切枪后应能开火 (b=${b})`);
  assert.ok(b < a * 0.6, `切枪应显著更快: B=${b.toFixed(2)}s A=${a.toFixed(2)}s (B/A=${(b / a).toFixed(2)})`);
});

test('WEAPON-EQUIP: 切枪 equip 时间内不能开火（就位时间存在且很短）', () => {
  const sim = makeSim(20260916);
  sim.st.player.weapon = 'ar';
  // 切到 sg 后立即开火应被 equip 挡住，约 0.25s 后恢复
  W.Sim.tick(sim, idleInput({ switchTo: 'sg' }));
  assert.equal(sim.st.player.weapon, 'sg');
  assert.ok(sim.weapons.sg.equip > 0, 'equip 计时应启动');
  let shotsInEquip = 0;
  for (let t = 0; t < 10; t++) {
    const before = sim.st.stats.shots;
    W.Sim.tick(sim, idleInput({ fire: true, fireEdge: true, ads: true }));
    if (sim.st.stats.shots > before) shotsInEquip++;
  }
  assert.equal(shotsInEquip, 0, 'equip 窗口内不得开火');
});

test('WEAPON-ROLE: 两把武器角色差异成立（副武器切枪更快/主武器弹匣更大）', () => {
  const ar = W.Weapons.DEFS.ar, sg = W.Weapons.DEFS.sg;
  assert.ok(sg.equip < ar.equip, '副武器切枪就位更快（近距离反应角色）');
  assert.ok(ar.mag > sg.mag * 3, '主武器弹匣明显更大（中距持续火力角色）');
  assert.ok(ar.spreadAds < sg.spreadAds, '主武器 ADS 精度更好（中距角色）');
  assert.ok(sg.pellets > 1, '副武器近距离一次性弹丸（CQB 角色）');
});
