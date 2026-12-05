// ============================================================
// harness — Node 无头加载器：与浏览器相同顺序加载 core 脚本（vm）。
// ============================================================
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import vm from 'node:vm';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
globalThis.window = globalThis;

const CORE = [
  'src/core/rng.js', 'src/core/mathx.js', 'src/core/campaign.js', 'src/core/terrain.js', 'src/core/collision.js',
  'src/core/campaignWorld.js', 'src/core/world-def.js', 'src/core/state.js', 'src/core/weather.js',
  'src/core/player.js', 'src/core/weapons.js', 'src/core/ballistics.js', 'src/core/grenades.js',
  'src/core/projectiles.js',
  'src/core/nav.js', 'src/core/perception.js', 'src/core/ai.js',
  'src/core/zones.js', 'src/core/missions.js', 'src/core/interact.js', 'src/core/sim.js',
  'src/core/playerPerception.js',
  'src/core/cover.js',
  'src/core/telemetry.js',
  'src/core/perceptionBot.js',
];

export function loadCore() {
  for (const f of CORE) {
    vm.runInThisContext(readFileSync(join(ROOT, f), 'utf8'), { filename: f });
  }
  return globalThis.WN;
}

// 每次调用创建独立世界（不缓存——防跨 sim 状态泄漏）
export function worldDef(seed = 20260916) {
  return globalThis.WN.WorldDef.build(seed);
}

export function makeSim(seed = 20260916, stOverride = null, opts = {}) {
  const WN = loadCore();
  const st = stOverride ?? WN.State.create(seed);
  const wd = worldDef(seed);
  if (opts.encounterFixture) {
    // Explicit isolated combat benchmark. These authored squads are not the
    // campaign's new-game spawn list and must not be used to certify pacing.
    wd.spawns = JSON.parse(readFileSync(join(ROOT, 'test/fixtures/legacy-encounters.json'), 'utf8'));
    wd.zones = wd.zones.filter(z => ['basecamp','tundra','radar','forest','facility','commtower','core','west'].includes(z.id));
    wd.zones.forEach(z => { z.scripted = false; });
    for (const m of Object.values(st.missions)) m.status = 'locked';
    wd.inters = wd.inters.filter(i => i.type !== 'campaign');
    wd.inters.push(
      {id:'radarConsole',type:'console',x:-244.4,z:-198.4,r:1.4,label:'雷达控制台'},
      {id:'breaker',type:'breaker',x:293.2,z:-31.1,r:1.6,label:'主断路器'},
      {id:'clueCamp',type:'clue',clue:'C1',x:-276,z:116,r:2.6,label:'营地日志'},
      {id:'clueWreck',type:'clue',clue:'C2',x:113.6,z:139.1,r:1.6,label:'记录仪'},
      {id:'clueLab',type:'clue',clue:'C3',x:308.2,z:-36.6,r:2.4,label:'调查队设备'}
    );
  }
  const saved = [];
  const sim = WN.Sim.create(st, wd, { autosave: (reason) => saved.push(reason) });
  sim._saves = saved;
  // R10.10 场景隔离选项：按 id 排除指定生成单位（供导航类 fixture 隔离新增巡逻，
  // 避免在感知测试文件中出现 ground-truth 敌人表操作——H7 审计）
  if (opts.excludeIds?.length) {
    sim.enemies = sim.enemies.filter(e => !opts.excludeIds.includes(e.id));
  }
  return sim;
}

// Use only for isolated AI/weapon/perception regression scenarios.
export function makeEncounterSim(seed = 20260916, stOverride = null, opts = {}) {
  return makeSim(seed, stOverride, { ...opts, encounterFixture: true });
}

export function idleInput(over = {}) {
  return {
    mx: 0, mz: 0, run: false, crouch: false, crouchEdge: false, jump: false,
    ads: false, fire: false, fireEdge: false, reloadEdge: false, interactEdge: false,
    medEdge: false, flashEdge: false, switchTo: null,
    yaw: 0, pitch: 0, ...over,
  };
}

// P22 Test Contract — fixture 前提校验
export function validateFacilityFixture(sim) {
  const doors = sim.wd.doors.map(d => d.id).sort();
  if (!(doors.includes('S-1') && doors.includes('S-2') && doors.includes('S-3')))
    throw new Error('fixture: 门不齐');
  if (sim.enemies.filter(e => e.alive).length < 6)
    throw new Error('fixture: 敌人数量不足');
  const W = globalThis.WN;
  if (!W.Nav.walkable(sim.nav, W.Nav.idx(sim.player.pos[0], sim.player.pos[2])))
    throw new Error('fixture: 出生格不可走');
  // R9 地图压缩后：S-3→实验室→大厅 的 0.35m 墙隙对 nav 网格不可穿越
  // （bot 实际经盲走通过，见 K5 wp4-wp5）——断路器可达性改从 S-1 内侧验证
  if (!W.Nav.findPath(sim.nav, [300, 0, -34], [293.2, 0, -31.1]))
    throw new Error('fixture: 大厅→断路器不可达');
  if (!sim.wx || !sim.wx.cur)
    throw new Error('fixture: 天气未初始化');
  return true;
}

// ============================================================
// 感知关卡布景 helpers（TEST FIXTURE ONLY）
// PerceptionBot 测试文件禁止出现 sim.enemies / .hp = / killEnemy 等操作——
// 所有敌况布景必须经由这里的显式 helper（staging 收口，审计可查）。
// helper 只布置"世界"，从不向 bot 泄露任何真值。
// ============================================================

// 清空全部敌人（空场）
export function clearEnemies(sim) {
  for (const e of sim.enemies) e.alive = false;
}

// 布置一个孤立敌人（固定 id/位置/朝向/巡逻线），返回句柄（供结果断言用）
export function spawnEnemy(sim, spec) {
  const e = globalThis.WN.AI.makeEnemy({
    id: spec.id ?? 'e_fx', zone: spec.zone ?? 'fixture',
    x: spec.x, z: spec.z, yaw: spec.yaw ?? 0,
    patrol: spec.patrol ?? null,
  });
  e.pos = [spec.x, globalThis.WN.Terrain.height(spec.x, spec.z), spec.z];
  e.lookYaw = e.yaw;
  if (spec.hp != null) e.hp = spec.hp;
  if (spec.state) e.state = spec.state;
  sim.enemies.push(e);
  return e;
}

// 玩家落位（仅限开局布景；运行中途移动玩家 = teleport，禁止）
export function placePlayer(sim, x, z, yaw = 0) {
  const pl = sim.player;
  pl.pos = [x, globalThis.WN.Terrain.height(x, z), z];
  pl.yaw = yaw; pl.pitch = 0; pl.vel = [0, 0, 0];
  return pl;
}

// 布置一堵独立测试墙（只进碰撞世界，不影响产品 worldDef）
export function addTestWall(sim, x0, z0, x1, z1, h = 2.2, y = null) {
  const gy = y ?? globalThis.WN.Terrain.height((x0 + x1) / 2, (z0 + z1) / 2);
  globalThis.WN.Collision.addBox(sim.world, [x0, gy, z0], [x1, gy + h, z1], { id: 'fx-wall' });
  // 与 worldDef pushBox 相同的 cover 生成规则（四面各一点，外偏 0.9m）
  const cxm = (x0 + x1) / 2, czm = (z0 + z1) / 2;
  sim.wd.covers.push(
    { x: x1 + 0.9, z: czm, y: gy, nx: 1, nz: 0 },
    { x: x0 - 0.9, z: czm, y: gy, nx: -1, nz: 0 },
    { x: cxm, z: z1 + 0.9, y: gy, nx: 0, nz: 1 },
    { x: cxm, z: z0 - 0.9, y: gy, nx: 0, nz: -1 },
  );
  return [x0, gy, z0, x1, gy + h, z1];
}

// 强制天气时刻（确定性场景：绕过天气推进）
export function forceWeather(sim, tMin) {
  sim.st.tMin = tMin;
  sim.wx = globalThis.WN.Weather.at(sim.st.seed, tMin);
  return sim.wx;
}
