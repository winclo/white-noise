// ============================================================
// WN.Sim — 模拟编排器（固定步长 60Hz，权威状态唯一入口）
// · 输入命令 → 玩家/武器/敌人/区域/任务 全部在此推进
// · 声音事件总线：AI 听觉与玩家音频同源
// · 确定性：同 seed + 同输入脚本 = 同结果（bot 重放验证）
// ============================================================
(function () {
  'use strict';
  const WN = (globalThis.WN = globalThis.WN || {});
  const { dirFrom, norm, sub } = WN.Mx;
  const D2R = Math.PI / 180;

  function create(st, wd, opts = {}) {
    const sim = {
      st, wd,
      world: wd.world,
      zones: wd.zones,
      nav: WN.Nav.build(wd.world, wd.doors.map(d => d.locked === 'power' && st.facilities.power ? { ...d, locked: null } : d)),
      player: WN.PlayerSim.create(st),
      weapons: WN.Weapons.liveState(st),
      enemies: [],
      events: [],           // 每帧事件（渲染/音频消费后清空）
      recoil: { p: 0, y: 0 },
      wx: WN.Weather.at(st.seed, st.tMin),
      rngs: {},
      autosave: opts.autosave ?? (() => {}),
      time: 0, slowT: 0, missionT: 0, revealT: 0,
      prompt: null, deadT: 0, respawned: false,
      populatedZones: new Set(wd.spawns.map(s => s.zone)),
      grenades: [],         // R9.4：投掷中的手榴弹
      projectiles: [],      // R10.7：敌方投掷物（无人机炸弹/重装火箭）
      viewYaw: st.player.yaw, viewPitch: st.player.pitch,
    };
    WN.AI.bindSim(sim);
    sim.world.doorOpen = (id) => !!st.doors[id]; // 门碰撞/视线以权威状态为准（防"幻影门"）
    for (const s of wd.spawns) {
      const e = WN.AI.makeEnemy(s);
      e.pos = depenetrate(sim, e.pos, WN.AI.MOVE_R, 1.75);
      sim.enemies.push(e);
    }
    sim.player.pos = depenetrate(sim, sim.player.pos, WN.PlayerSim.RADIUS, 1.78);
    if (st.enemies) {
      sim.enemies = st.enemies.map(WN.AI.fromSave);
    }
    sim.rng = (tag) => (sim.rngs[tag] = sim.rngs[tag] ?? WN.Rng.stream(st.seed, tag));
    // 实例方法绑定（子系统以 sim.xxx() 调用）
    sim.weaponDef = () => WN.Sim.weaponDef(sim);
    sim.emitSound = (pos, type, r, data) => WN.Sim.emitSound(sim, pos, type, r, data);
    sim.killEnemy = (e, cause) => WN.Sim.killEnemy(sim, e, cause);
    sim.onEnemyAlert = (e) => WN.Sim.onEnemyAlert(sim, e);
    sim.onPlayerDeath = () => WN.Sim.onPlayerDeath(sim);
    sim.zoneEverPopulated = (id) => sim.populatedZones.has(id);
    return sim;
  }

  function weaponDef(sim) {
    const wid = sim.st.player.weapon;
    return wid ? WN.Weapons.DEFS[wid] : null;
  }

  function emitSound(sim, pos, type, r, data = {}) {
    const snd = {
      pos: [pos[0], pos[1] ?? 0, pos[2]],
      type, r,
      byPlayer: data.byPlayer ?? true,
      share: data.share ?? null,
    };
    sim.events.push({ type: 'sound', ...snd });
    WN.Perception.hear(sim, snd);
  }

  function killEnemy(sim, e, cause) {
    if (!e.alive) return;
    e.alive = false;
    e.deathT = 0;
    sim.st.stats.kills++;
    sim.events.push({ type: 'enemyDown', id: e.id, pos: e.pos.slice() });
    emitSound(sim, e.pos, 'allyDown', 30, { byPlayer: false });
    // 弹药掉落（R9.4：必掉 + 加量 + 手榴弹概率；重装双倍）
    const rng = sim.rng('loot');
    const heavy = e.id.startsWith('e_c') || e.id.startsWith('e_x');
    // R10.8 掉落偏向当前持械弹药（用户反馈"捡到的子弹没有用"——随机弹药多半对不上手上的枪）
    const curAmmo = WN.Weapons.DEFS[sim.st.player.weapon]?.ammo ?? 'ammo556';
    const r2 = rng();
    const kind = r2 < 0.68 ? curAmmo : r2 < 0.88 ? (curAmmo === 'ammo556' ? 'ammo12' : 'ammo556') : (curAmmo === 'ammo9' ? 'ammo12' : 'ammo9');
    const n = (kind === 'ammo12' ? 5 : kind === 'ammo9' ? 14 : kind === 'ammo762' ? 5 : 12) * (heavy ? 2 : 1);
    sim.st.player.ammo[kind] = Math.min(WN.State.AMMO_CAPS[kind], (sim.st.player.ammo[kind] ?? 0) + n);
    sim.events.push({ type: 'toast', text: `缴获弹药 ×${n}` });
    if (rng() < (heavy ? 0.9 : 0.3)) {
      sim.st.player.ammo.grenade = Math.min(WN.State.AMMO_CAPS.grenade, (sim.st.player.ammo.grenade ?? 0) + 1);
      sim.events.push({ type: 'toast', text: '缴获手榴弹 +1' });
    }
  }

  function onEnemyAlert(sim, e) {
    // 友军被呼喊唤醒由声音事件处理；这里记录区域警觉等级
    const zs = sim.st.zones[e.zone];
    if (zs) zs.pressure = zs.pressure; // 预留：警觉影响压力
  }

  function onPlayerDeath(sim) {
    sim.st.stats.deaths++;
    sim.deadT = 0;
  }

  function respawn(sim) {
    const st = sim.st;
    st.player.hp = 60;
    const cp = st.campaign.checkpoint;
    st.player.x = cp.x; st.player.y = WN.Terrain.height(cp.x, cp.z); st.player.z = cp.z; st.player.yaw = 0;
    const pl = sim.player;
    pl.pos = [cp.x, st.player.y, cp.z]; pl.vel = [0, 0, 0]; pl.dead = false; pl.hp = 60;
    pl.yaw = 0; pl.pitch = 0;
    for (const e of sim.enemies) {
      if (e.alive && (e.state === 'combat' || e.state === 'search')) {
        e.state = e.patrol ? 'patrol' : 'hold';
        e.detect = 0; e.cover = null; e.burstLeft = 0;
      }
    }
    sim.autosave('返回最近安全检查点');
    sim.events.push({ type: 'respawn' });
  }

  // ---- 开火 ----
  function playerFire(sim, inp, dt) {
    const wid = sim.st.player.weapon;
    const ws = sim.weapons[wid];
    if (!ws) return;
    const fired = WN.Weapons.tryFire(sim, ws, inp);
    if (!fired) return;
    const d = WN.Weapons.DEFS[wid];
    const eye = eyePos(sim);
    const base = dirFrom(sim.viewYaw, sim.viewPitch);
    const right = norm([-base[2], 0, base[0]]);
    const up = norm([
      right[1] * base[2] - right[2] * base[1],
      right[2] * base[0] - right[0] * base[2],
      right[0] * base[1] - right[1] * base[0],
    ]);
    const sprd = WN.Weapons.currentSpread(sim, ws, inp) * D2R;
    const origin = [
      eye[0] + base[0] * 0.25 + right[0] * 0.10,
      eye[1] + base[1] * 0.25 - 0.05,
      eye[2] + base[2] * 0.25 + right[2] * 0.10,
    ];
    for (let i = 0; i < d.pellets; i++) {
      const rng = sim.rng('combat');
      const a = sprd * Math.sqrt(rng());
      const th = rng() * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const ct = Math.cos(th), stt = Math.sin(th);
      const dir = norm([
        base[0] * ca + right[0] * sa * ct + up[0] * sa * stt,
        base[1] * ca + right[1] * sa * ct + up[1] * sa * stt,
        base[2] * ca + right[2] * sa * ct + up[2] * sa * stt,
      ]);
      WN.Ballistics.resolveShot(sim, { team: 'player' }, origin, dir, { dmg: d.dmg, falloff: d.falloff });
    }
  }

  function eyePos(sim) {
    const pl = sim.player;
    return [pl.pos[0], pl.pos[1] + (1.62 + (0.98 - 1.62) * pl.crouchAmt), pl.pos[2]];
  }

  // ---- POI / 迷雾 / 区域旗标（0.5s 低频）----
  const VANTAGE = [
    { id: 'creek', name: '冻结河道', x: -75, z: null, r: 30 }, // z 用 creekZ
    { id: 'northridge', name: '北岭瞭望点', x: 0, z: -285, r: 32 },
  ];

  function slowUpdate(sim, dt) {
    const st = sim.st;
    // POI 发现
    for (const poi of sim.wd.pois) {
      if (st.intel.pois.includes(poi.id)) continue;
      const d = Math.hypot(sim.player.pos[0] - poi.x, sim.player.pos[2] - poi.z);
      if (d < (poi.landmark ? 95 : 45)) {
        st.intel.pois.push(poi.id);
        sim.events.push({ type: 'poiFound', id: poi.id, name: poi.name });
      }
    }
    for (const v of VANTAGE) {
      if (st.intel.pois.includes(v.id)) continue;
      const vz = v.id === 'creek' ? WN.Terrain.creekZ(v.x) : v.z;
      const d = Math.hypot(sim.player.pos[0] - v.x, sim.player.pos[2] - vz);
      if (d < v.r) {
        st.intel.pois.push(v.id);
        sim.events.push({ type: 'poiFound', id: v.id, name: v.name });
      }
    }
    // 迷雾揭示
    WN.Missions.reveal(sim, sim.player.pos[0], sim.player.pos[2], 30);
    // 旗标
    const p = sim.player.pos;
    if (Math.abs(p[0] - 300) < 10.8 && p[2] > -39 && p[2] < -20) st.flags.enteredFacility = true;
    if (Math.hypot(p[0], p[2] + 352) < 41) st.flags.coreFence = true;
    if (Math.hypot(p[0], p[2] + 405) < 40) st.flags.coreEntered = true; // 第二章 M6
  }

  // 出生脱困：若实体嵌在碰撞体内，螺旋外推到最近的自由位置
  function depenetrate(sim, pos, r, h) {
    if (!WN.Collision.horizBlocked(sim.world, pos[0], pos[2], pos[1], pos[1] + h, r)) return pos;
    for (let ring = 1; ring <= 20; ring++) {
      for (let k = 0; k < 8 * ring; k++) {
        const a = (k / (8 * ring)) * Math.PI * 2;
        const x = pos[0] + Math.cos(a) * 0.35 * ring;
        const z = pos[2] + Math.sin(a) * 0.35 * ring;
        const y = WN.Terrain.height(x, z);
        if (!WN.Collision.horizBlocked(sim.world, x, z, y, y + h, r)) return [x, y, z];
      }
    }
    return pos;
  }

  // ---- 主 tick ----
  function tick(sim, inp, dt = 1 / 60) {
    const st = sim.st;
    sim.time += dt;
    st.tMin += dt / 60;
    sim.wx = WN.Weather.at(st.seed, st.tMin);
    sim.events.length = 0;

    // 玩家朝向（视角 = 输入 + 后坐偏移）
    sim.player.yaw = inp.yaw ?? sim.player.yaw;
    sim.player.pitch = inp.pitch ?? sim.player.pitch;
    sim.viewYaw = sim.player.yaw + sim.recoil.y;
    sim.viewPitch = sim.player.pitch + sim.recoil.p;

    if (sim.player.dead) {
      sim.deadT += dt;
      if (sim.deadT > 2.2) respawn(sim);
      sim.enemies.forEach(e => WN.AI.tick(sim, e, dt));
      return;
    }

    // 玩家与武器
    WN.PlayerSim.tick(sim, sim.player, inp, dt);
    const wid = sim.st.player.weapon;
    const ws = sim.weapons[wid];
    if (ws) {
      WN.Weapons.tick(sim, ws, inp, dt);
      if (inp.fire || inp.fireEdge) playerFire(sim, inp, dt);
      if (inp.reloadEdge) WN.Weapons.startReload(sim, ws);
    }
    if (inp.switchTo && st.player.weapons.includes(inp.switchTo) && inp.switchTo !== wid) {
      st.player.weapon = inp.switchTo;
      const wd2 = WN.Weapons.DEFS[inp.switchTo];
      if (sim.weapons[inp.switchTo]) sim.weapons[inp.switchTo].equip = wd2?.equip ?? 0.35; // R7 PHASE 6/7
      sim.events.push({ type: 'switch', wid: inp.switchTo });
    }
    // R9.4：手榴弹（G 投掷 + 弹道/引信积分）
    if (inp.throwEdge) WN.Grenades.throwOne(sim);
    WN.Grenades.tick(sim, dt);
    WN.Projectiles.tick(sim, dt);
    if (inp.medEdge && st.player.meds > 0 && sim.player.hp < 100) {
      st.player.meds--;
      sim.player.hp = Math.min(100, sim.player.hp + 55); // 修复：必须作用于活玩家（此前误写存档副本）
      sim.events.push({ type: 'med' });
    }
    if (inp.flashEdge) {
      st.player.flashlight = !st.player.flashlight;
      sim.events.push({ type: 'flashlight', on: st.player.flashlight });
    }
    // 交互
    sim.prompt = WN.Interact.find(sim);
    if (inp.interactEdge) {
      const res = WN.Interact.use(sim, sim.prompt);
      if (res?.toast) sim.events.push({ type: 'toast', text: res.toast, good: !res.warn, warn: res.warn });
    }
    // 后坐回稳
    const d = weaponDef(sim);
    const rec = (d?.recoilRec ?? 7) * D2R;
    sim.recoil.p = Math.max(0, sim.recoil.p - rec * dt * (1 + sim.recoil.p * 8));
    sim.recoil.y -= sim.recoil.y * Math.min(1, dt * rec * 2);

    // 敌人
    for (const e of sim.enemies) WN.AI.tick(sim, e, dt);
    WN.Missions.tick(sim, dt, inp);
    WN.Zones.encounterWave(sim, dt);  // R14 遭遇弧线：交战升级增援拍

    // 区域 / 任务（低频）
    const zEv = WN.Zones.update(sim, dt / 60);
    for (const ev of zEv) sim.events.push(ev);
    sim.missionT += dt;
    if (sim.missionT > 0.5) {
      sim.missionT = 0;
      slowUpdate(sim, dt);
      for (const ev of WN.Missions.update(sim)) sim.events.push(ev);
    }
  }

  // 同步 state（存档前调用）：玩家姿态 + 敌人快照
  function syncToState(sim) {
    const st = sim.st;
    const pl = sim.player;
    st.player.x = pl.pos[0]; st.player.y = pl.pos[1]; st.player.z = pl.pos[2];
    st.player.yaw = pl.yaw; st.player.pitch = pl.pitch;
    st.player.hp = pl.hp; st.player.crouch = pl.crouch;
    st.enemies = sim.enemies.map(WN.AI.toSave);
  }

  // 供渲染/音频的视角
  function viewInfo(sim) {
    const eye = eyePos(sim);
    return { eye, yaw: sim.viewYaw, pitch: sim.viewPitch };
  }

  WN.Sim = { create, tick, syncToState, viewInfo, eyePos, emitSound, killEnemy, onEnemyAlert, onPlayerDeath, weaponDef };
})();
