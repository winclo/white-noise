import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadCore, makeEncounterSim, placePlayer } from './harness.js';

const W = loadCore();

test('短距离地形射线返回真实交点；垂直射线命中圆柱顶面', () => {
  const world = W.Collision.createWorld();
  const ground = W.Terrain.height(0, -405);
  const hit = W.Collision.raycast(world, [0, ground + 0.3, -405], [0, -1, 0], 0.8);
  assert.equal(hit?.kind, 'terrain');
  assert.ok(Math.abs(hit.t - 0.3) < 0.01, `ground t=${hit.t}`);
  assert.equal(W.Collision.rayCyl([0, 4, 0], [0, -1, 0],
    { x: 0, z: 0, r: 0.5, y0: 0, y1: 2 }), 2);
  assert.equal(W.Collision.rayCyl([0, 4, 0], [1, -1, 0],
    { x: 0, z: 0, r: 0.5, y0: 0, y1: 2 }), Infinity,
    '从顶面上方斜射出圆柱外不应误判命中');
});

test('读档后已调查线索和已取空弹药箱不再占用交互提示', () => {
  const sim = makeEncounterSim();
  const cache = sim.wd.inters.find(it => it.type === 'ammocache');
  const clue = sim.wd.inters.find(it => it.type === 'clue');
  sim.wd.inters = [cache];
  placePlayer(sim, cache.x, cache.z);
  assert.match(W.Interact.promptText(sim, W.Interact.find(sim)), /弹药补给箱/);
  sim.st.looted[cache.id] = true;
  sim.st.intel.clues.push(clue.clue);
  const reloaded = makeEncounterSim(sim.st.seed, W.State.decode(W.State.encode(sim.st)));
  reloaded.wd.inters = reloaded.wd.inters.filter(it => it.id === cache.id || it.id === clue.id);
  placePlayer(reloaded, cache.x, cache.z);
  assert.equal(W.Interact.find(reloaded), null);
  reloaded.wd.inters = reloaded.wd.inters.filter(it => it.id === clue.id);
  placePlayer(reloaded, clue.x, clue.z);
  assert.equal(W.Interact.find(reloaded), null);
});

function isolatedSim() {
  const sim = makeEncounterSim();
  sim.world = W.Collision.createWorld();
  sim.enemies = [];
  placePlayer(sim, 0, -405);
  sim.player.hp = 100;
  return sim;
}

function addBlastWall(sim) {
  W.Collision.addBox(sim.world, [2.5, -100, -406], [2.8, 100, -404]);
}

test('火箭撞墙爆炸且墙后玩家不受伤；无墙时可命中', () => {
  const blocked = isolatedSim();
  addBlastWall(blocked);
  const y = W.Terrain.height(6, -405) + 1.1;
  blocked.projectiles.push({ kind: 'rocket', pos: [6, y, -405], vel: [-24, 0, 0],
    grav: 0, life: 2, r: 5.5, dmg: 60, dmgMin: 18 });
  for (let i = 0; i < 30 && blocked.projectiles.length; i++) W.Projectiles.tick(blocked, 1 / 60);
  assert.equal(blocked.projectiles.length, 0, '火箭应在墙面爆炸');
  const impact = blocked.events.find(ev => ev.type === 'grenadeExplode');
  assert.ok(impact && impact.point[0] >= 2.75 && impact.point[0] <= 2.85,
    `爆点应在墙面：${JSON.stringify(impact?.point)}`);
  assert.equal(blocked.player.hp, 100, '墙应遮挡爆炸伤害');

  const open = isolatedSim();
  open.projectiles.push({ kind: 'rocket', pos: [6, y, -405], vel: [-24, 0, 0],
    grav: 0, life: 2, r: 5.5, dmg: 60, dmgMin: 18 });
  for (let i = 0; i < 30 && open.projectiles.length; i++) W.Projectiles.tick(open, 1 / 60);
  assert.ok(open.player.hp < 100, '无墙时应受到火箭伤害');
});

test('手榴弹自伤遵守墙体遮挡', () => {
  const blocked = isolatedSim();
  addBlastWall(blocked);
  const pos = [4.5, W.Terrain.height(4.5, -405) + 0.4, -405];
  blocked.grenades.push({ pos: pos.slice(), vel: [0, 0, 0], fuse: 0.01, bounces: 0 });
  W.Grenades.tick(blocked, 1 / 60);
  assert.equal(blocked.player.hp, 100);

  const open = isolatedSim();
  open.grenades.push({ pos: pos.slice(), vel: [0, 0, 0], fuse: 0.01, bounces: 0 });
  W.Grenades.tick(open, 1 / 60);
  assert.ok(open.player.hp < 100);
});

test('执行任务时重复敌方脚步不会永久打断导航', () => {
  const sim = isolatedSim();
  const bot = { memory: W.PerceptionBot.createMemory(), intent: 'navigate', tickCount: 0 };
  bot.memory.sounds.push({ key: 'step-0', type: 'estep', ts: sim.time,
    point: [sim.player.pos[0] + 5, sim.player.pos[2]] });
  const plan = { waypoints: [{ x: 0, z: -390 }], currentWaypoint: 0 };
  W.PerceptionBot.tick(sim, bot, plan);
  assert.equal(bot.intent, 'navigate');
});
