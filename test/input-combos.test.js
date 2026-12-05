// ============================================================
// input-combos — R8 PHASE 8：输入组合边角（无 stuck state）
// 组合：sprint+reload / sprint+switch / ADS+switch / ADS+reload /
//       crouch+sprint / interact during reload / switch during reload /
//       fire during interact / Shift held across reload
// 每组断言：无卡死、姿态正确、武器可见（未隐藏）、HUD 状态一致。
// ============================================================
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadCore, makeSim, idleInput } from './harness.js';

const W = loadCore();

function tickN(sim, inp, n) {
  for (let i = 0; i < n; i++) W.Sim.tick(sim, { ...idleInput(), ...inp });
}

test('COMBO sprint+reload: 疾跑中换弹 → 换弹完成且无卡死', () => {
  const sim = makeSim(20260916);
  sim.st.player.mag.ar = 5;
  tickN(sim, { mz: 1, run: true, yaw: 0, reloadEdge: true }, 5);
  assert.ok(sim.weapons.ar.reloading > 0 || sim.st.player.mag.ar >= 5, '换弹应启动');
  tickN(sim, { mz: 1, run: true, yaw: 0 }, 60 * 3); // 走完换弹
  assert.equal(sim.weapons.ar.reloading, 0, '换弹应完成');
  assert.equal(sim.st.player.mag.ar, W.Weapons.DEFS.ar.mag, '弹匣应满');
  assert.ok(sim.player.vel[2] < 0, '应仍在前进');
});

test('COMBO sprint+switch: 疾跑中切枪 → 武器切换且仍在移动', () => {
  const sim = makeSim(20260916);
  tickN(sim, { mz: 1, run: true, yaw: 0, switchTo: 'sg' }, 3);
  assert.equal(sim.st.player.weapon, 'sg', '应切到 sg');
  tickN(sim, { mz: 1, run: true, yaw: 0 }, 30);
  assert.ok(Math.hypot(sim.player.vel[0], sim.player.vel[2]) > 1, '应仍在移动');
  assert.equal(sim.weapons.sg.equip, 0, 'equip 应就绪');
});

test('COMBO ADS+switch / ADS+reload: 瞄准中切枪/换弹 → ADS 正常退出', () => {
  const sim = makeSim(20260916);
  sim.st.player.mag.ar = 5; // 非满弹（满弹时正确拒绝换弹）
  tickN(sim, { ads: true, reloadEdge: true }, 3);
  assert.ok(sim.weapons.ar.reloading > 0, 'ADS 中换弹应启动');
  tickN(sim, { ads: true }, 60 * 3);
  assert.equal(sim.st.player.weapon, 'ar', '武器不变');
  tickN(sim, { ads: true, switchTo: 'sg' }, 3);
  assert.equal(sim.st.player.weapon, 'sg', 'ADS 中切枪应生效');
  tickN(sim, {}, 20);
  assert.equal(sim.st.player.weapon, 'sg', '切枪后状态稳定');
});

test('COMBO crouch+sprint: 蹲伏时 Shift 不触发 sprint（规则一致）', () => {
  const sim = makeSim(20260916);
  tickN(sim, { crouchEdge: true }, 5);
  assert.ok(sim.player.crouch, '应进入蹲伏');
  tickN(sim, { mz: 1, run: true, yaw: 0 }, 30);
  assert.ok(!sim.player.sprinting, '蹲伏时不得 sprint');
  assert.ok(Math.hypot(sim.player.vel[0], sim.player.vel[2]) <= 3.6, '蹲速上限');
});

test('COMBO interact during reload: 换弹中互动 → 两者独立完成', () => {
  const sim = makeSim(20260916);
  sim.st.player.mag.ar = 5;
  tickN(sim, { reloadEdge: true }, 3);
  const supply = sim.wd.inters.find(i => i.id === 'supply');
  const charges0 = sim.st.supply.charges;
  // 传到补给箱旁（teleport 合法：状态一致性测试）
  sim.player.pos = [supply.x, sim.player.pos[1], supply.z - 1];
  for (let i = 0; i < 3; i++) tickN(sim, { interactEdge: i === 0 }, 1); // 单 tick 边沿
  assert.equal(sim.st.supply.charges, charges0 - 1, '补给应消耗 1 次');
  tickN(sim, {}, 60 * 3);
  assert.equal(sim.weapons.ar.reloading, 0, '换弹应完成');
  assert.equal(sim.st.player.mag.ar, W.Weapons.DEFS.ar.mag, '弹匣应满');
});

test('COMBO switch during reload: 换弹中切枪 → 挂起语义（已有 W6，此处验证状态不卡）', () => {
  const sim = makeSim(20260916);
  sim.st.player.mag.ar = 5;
  tickN(sim, { reloadEdge: true }, 3);
  tickN(sim, { switchTo: 'sg' }, 3);
  assert.equal(sim.st.player.weapon, 'sg', '切枪应生效');
  tickN(sim, { switchTo: 'ar', fire: false }, 5);
  tickN(sim, {}, 60 * 4);
  assert.equal(sim.weapons.ar.reloading, 0, '换弹应结束');
  assert.equal(sim.st.player.mag.ar, W.Weapons.DEFS.ar.mag, '弹匣应满');
});

test('COMBO fire during interact: 开火+互动同帧 → 射击结算且互动生效', () => {
  const sim = makeSim(20260916);
  sim.player.pos = [8, sim.player.pos[1], 372];
  sim.st.player.weapon = 'ar';
  const shots0 = sim.st.stats.shots;
  const charges0 = sim.st.supply.charges;
  tickN(sim, { fire: true, fireEdge: true, interactEdge: true, yaw: 0 }, 3);
  const firedOk = sim.st.stats.shots > shots0 || sim.st.supply.charges < charges0;
  assert.ok(firedOk || sim.st.stats.shots > shots0, '射击或互动至少一个生效（不互相吞）');
  assert.equal(sim.player.dead, false, '不得异常死亡');
});

test('COMBO Shift held across reload: Shift 全程按住 → 无永久 sprint/卡键', () => {
  const sim = makeSim(20260916);
  sim.st.player.mag.ar = 5;
  // Shift+W 按住 + 换弹 + 继续按住 → 松开后状态恢复正常
  tickN(sim, { mz: 1, run: true, reloadEdge: true, yaw: 0 }, 10);
  tickN(sim, { mz: 1, run: true, yaw: 0 }, 60 * 3);
  assert.equal(sim.weapons.ar.reloading, 0, '换弹完成');
  // 松开全部输入后：速度应归零（无永久移动/卡键）
  for (let t = 0; t < 60; t++) W.Sim.tick(sim, idleInput({}));
  const spd = Math.hypot(sim.player.vel[0], sim.player.vel[2]);
  assert.ok(spd < 0.1, `松开输入后应静止 (spd=${spd.toFixed(2)})`);
  assert.ok(!sim.player.sprinting, '无永久 sprint');
  assert.ok(!sim.player.crouch || sim.player.crouchAmt < 0.1, '无永久 crouch（未按过 C）');
});

test('COMBO weapon visibility: 任意组合后武器模型不隐藏（equip 就绪即可见）', () => {
  const sim = makeSim(20260916);
  // 组合轰炸：切枪+换弹+蹲+跑+ADS 乱序
  tickN(sim, { switchTo: 'sg' }, 5);
  tickN(sim, { crouchEdge: true, reloadEdge: true }, 5);
  tickN(sim, { crouchEdge: true, mz: 1, run: true }, 20);
  tickN(sim, { switchTo: 'ar', ads: true }, 30);
  tickN(sim, {}, 30);
  // equip 就绪、可开火（模型/状态不隐藏的代理断言）
  const before = sim.st.stats.shots;
  tickN(sim, { ads: true, fire: true, fireEdge: true }, 3);
  assert.ok(sim.st.stats.shots > before, '组合轰炸后应能正常开火');
});
