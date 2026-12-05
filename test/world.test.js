// ============================================================
// world — 权威状态 / 存档 / 设施效果 / 任务-世界一致 / 区域控制 / 交互
// ============================================================
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadCore, makeSim, idleInput, worldDef } from './harness.js';

const W = loadCore();

test('W1 存档：encode/decode 往返一致 + 版本守卫 + 会话恢复', () => {
  const sim = makeSim(20260916);
  // 玩一段时间并改变世界
  for (let i = 0; i < 60 * 3; i++) W.Sim.tick(sim, idleInput({ yaw: 0.001, mz: 1, run: i > 30 }));
  sim.st.doors['R-1'] = true;
  sim.st.intel.clues.push('C1');
  sim.st.intel.pois.push('radar');
  W.Sim.syncToState(sim);
  const text = W.State.encode(sim.st);
  // 往返：字段一致
  const st2 = W.State.decode(text);
  assert.equal(st2.player.x, sim.st.player.x);
  assert.equal(st2.player.hp, sim.st.player.hp);
  assert.deepEqual(st2.doors, sim.st.doors);
  assert.deepEqual(st2.intel.clues, sim.st.intel.clues);
  assert.equal(st2.enemies.length, sim.st.enemies.length);
  // 版本守卫
  assert.throws(() => W.State.decode(JSON.stringify({ ...JSON.parse(text), v: 99 })));
  // 会话恢复：新 sim 从存档继续
  const sim2 = makeSim(20260916, st2);
  assert.equal(sim2.player.pos[0], sim.st.player.x);
  assert.equal(sim2.enemies.length, sim.st.enemies.length);
  assert.equal(W.State.Q.doorOpen(sim2.st, 'R-1'), true, '门状态必须随存档恢复');
});

test('W2 设施：雷达恢复解锁预报；供电解锁 S-2', () => {
  const sim = makeSim();
  assert.equal(W.State.Q.forecastAvailable(sim.st), false);
  sim.st.facilities.radar = true;
  assert.equal(W.State.Q.forecastAvailable(sim.st), true);
  // S-2 门：断电时交互被拒
  const door = sim.wd.doors.find(d => d.id === 'S-2');
  let res = W.Interact.use(sim, { type: 'door', doorRef: door, id: 'S-2', label: door.label });
  assert.ok(res && res.warn, '断电时 S-2 应拒绝');
  assert.equal(W.State.Q.doorOpen(sim.st, 'S-2'), false);
  sim.st.facilities.power = true;
  res = W.Interact.use(sim, { type: 'door', doorRef: door, id: 'S-2', label: door.label });
  assert.equal(res, null, '通电后 S-2 应可开');
  assert.equal(W.State.Q.doorOpen(sim.st, 'S-2'), true);
  // 卡死门永远打不开
  const t1 = sim.wd.doors.find(d => d.id === 'T-1');
  sim.st.facilities.power = true;
  res = W.Interact.use(sim, { type: 'door', doorRef: t1, id: 'T-1', label: t1.label });
  assert.ok(res && res.warn);
});

test('W3 任务进度：旧设施旗标不能跳过新的任务链', () => {
  const sim = makeSim();
  sim.st.facilities.radar = true; sim.st.facilities.power = true;
  sim.st.flags.silenceBroadcast = true;
  W.Missions.update(sim);
  assert.equal(sim.st.missions.M1.status, 'active');
  assert.equal(sim.st.missions.M2.status, 'locked');
  assert.equal(W.Missions.objectiveTarget(sim.st, sim).key, 'M1:s1');
});

test('W4 章节区域不被随机压力重新占领；后续章节不提前刷军队', () => {
  const sim = makeSim();
  for (const z of Object.values(sim.st.zones)) { z.control = 'player'; z.pressure = 999; }
  W.Zones.update(sim, 1000); W.Zones.encounterWave(sim, 1000);
  assert.equal(sim.enemies.length, 0);
  assert.ok(sim.wd.zones.every(z => z.scripted));
});

test('W5 新任务实际交互与补给消耗', () => {
  const sim = makeSim();
  sim.player.pos = [-5, W.Terrain.height(-5, 272), 272];
  const briefing = sim.wd.inters.find(i => i.campaignKey === 'M1:s1');
  W.Interact.use(sim, briefing);
  assert.ok(sim.st.campaign.steps['M1:s1'].done);
  const supply = sim.wd.inters.find(i => i.type === 'supply');
  const before = sim.st.supply.charges; W.Interact.use(sim, supply);
  assert.equal(sim.st.supply.charges, before - 1);
  assert.equal(sim.st.player.ammo.ammo556, W.State.AMMO_CAPS.ammo556);
});

test('W6 天气预报：雷达恢复前后的信息差异（信息即奖励）', () => {
  const sim = makeSim();
  const f = W.Weather.forecast(sim.st.seed, sim.st.tMin);
  assert.ok(f.text.includes('→'), '预报函数本身可用');
  // 但玩家在雷达恢复前无权使用（权威查询）
  assert.equal(W.State.Q.forecastAvailable(sim.st), false);
  sim.st.facilities.radar = true;
  assert.equal(W.State.Q.forecastAvailable(sim.st), true);
  // 预报与实况一致
  const w = W.Weather.at(sim.st.seed, sim.st.tMin);
  assert.equal(f.cur, w.cur);
});
