// ============================================================
// WN.Zones — 区域控制（少量明确规则，非随机重置）
// control: hostile(敌占) / player(肃清) / restored(已恢复) / empty(无人)
// 规则：
//   R1 区域内敌对全灭 → player
//   R2 设施激活 → restored（radar / facility.zone）
//   R3 player/restored 区域累积威胁压力（暴风雪 ×1.75），
//      ≥3 且玩家距离 >350m → 敌方小队再占领（control→hostile）
//   R4 安全区（营地）永不刷新敌人
// ============================================================
(function () {
  'use strict';
  const WN = (globalThis.WN = globalThis.WN || {});

  const THRESHOLD = 3;
  const SPAWN_DIST = 350;

  function hostilesAlive(sim, zoneId) {
    return sim.enemies.filter(e => e.alive && e.zone === zoneId).length;
  }

  // ---- R14 遭遇弧线「紧张升级」拍：交战持续 22-38s（逐区域掷签）后到场增援
  // 一波（2 人，从区域缘 investigate 压向枪声源）。每区域每次占领至多一次。
  // 释放拍由既有 zoneCleared（肃清 toast+autosave+音频）承担。
  // 设施区（室内自己的弧线）/ core（M8 守御导演）/ nest（M21 定制遭遇）不参与。
  function encounterWave(sim, dt) {
    const st = sim.st;
    const D = sim.encounter ?? (sim.encounter = {});
    for (const z of sim.zones) {
      if (z.scripted || z.safe || z.id === 'facility' || z.id === 'nest') continue;
      if (z.id === 'core' && st.flags.coreDefense === 1) continue;
      const zs = st.zones[z.id];
      if (!zs || zs.control !== 'hostile') continue;
      const d = D[z.id] ?? (D[z.id] = { combatT: 0, threshold: 22 + sim.rng('director')() * 16, done: false });
      if (d.done) continue;
      const inCombat = sim.enemies.filter(e => e.alive && e.zone === z.id && e.state === 'combat').length;
      const alive = sim.enemies.filter(e => e.alive && e.zone === z.id).length;
      if (inCombat > 0 && alive >= 2) d.combatT += dt;
      else d.combatT = Math.max(0, d.combatT - dt * 2);
      if (d.combatT >= d.threshold) {
        // R17 出生点安全化：边界钳制 + 碰撞拒绝（全部落点失败则降阈值重试）
        const pl = sim.player;
        let spawned = 0;
        for (let i = 0; i < 2; i++) {
          for (let attempt = 0; attempt < 8; attempt++) {
            const a = sim.rng('director')() * Math.PI * 2;
            const rr = 55 + sim.rng('director')() * 20;
            let x = pl.pos[0] + Math.cos(a) * rr, zz = pl.pos[2] + Math.sin(a) * rr;
            // R20：±195 硬编码是旧图口径——东缘中继（x≈398）作战时候选点被钳到 200m 外。
            // 改 BOUNDS 相对钳制（可玩硬边界内收 15m）
            const B = WN.Terrain.BOUNDS - 15;
            x = Math.max(-B, Math.min(B, x));
            zz = Math.max(-B, Math.min(B, zz));
            const y = WN.Terrain.height(x, zz);
            if (WN.Collision.horizBlocked(sim.world, x, zz, y, y + 1.75, 0.4)) continue;
            const id = `wv${st.stats.kills}_${z.id}_${i}_${Math.floor(st.tMin)}`;
            const e = WN.AI.makeEnemy({ id, zone: z.id, x, z: zz, yaw: a + Math.PI, patrol: null });
            e.state = 'investigate';
            e.lastKnown = [pl.pos[0], pl.pos[1], pl.pos[2]];
            e.investigateT = 0;
            sim.enemies.push(e);
            st.enemies = null;
            spawned++;
            break;
          }
        }
        if (spawned > 0) {
          d.done = true;
          sim.events.push({ type: 'directorWave', zone: z.id });
          sim.emitSound(pl.pos, 'shout', 40, { byPlayer: false });
        } else {
          d.combatT = d.threshold * 0.7;  // 全部落点无效：稍后重试
        }
      }
    }
  }

  function update(sim, dtMin) {
    const st = sim.st;
    const events = [];
    for (const z of sim.zones) {
      if (z.safe || z.scripted) continue;
      let zs = st.zones[z.id];
      if (!zs) { zs = st.zones[z.id] = { control: 'hostile', pressure: 0 }; }
      const n = hostilesAlive(sim, z.id);
      // R2 设施恢复覆盖
      if (z.id === 'radar' && st.facilities.radar && zs.control !== 'hostile') zs.control = 'restored';
      if (z.id === 'facility' && st.facilities.power && zs.control !== 'hostile') zs.control = 'restored';
      // R1 肃清
      if (zs.control === 'hostile' && n === 0 && sim.zoneEverPopulated(z.id)) {
        zs.control = 'player';
        events.push({ type: 'zoneCleared', zone: z.id, name: z.name });
      }
      // R3 威胁压力
      if (zs.control === 'player' || zs.control === 'restored') {
        if (!z.nospawn) {
          const mul = WN.Weather.pressureMul(st.seed, st.tMin);
          zs.pressure += dtMin * mul;
          const dp = Math.hypot(sim.player.pos[0] - z.x, sim.player.pos[2] - z.z);
          if (zs.pressure >= THRESHOLD && dp > SPAWN_DIST) {
            zs.pressure = 0;
            spawnSquad(sim, z);
            zs.control = 'hostile';
            events.push({ type: 'zoneThreat', zone: z.id, name: z.name });
          }
        }
      }
    }
    return events;
  }

  // 小队刷新点：区域边缘、远离玩家
  function spawnSquad(sim, z) {
    const st = sim.st;
    const dp0 = Math.hypot(sim.player.pos[0] - z.x, sim.player.pos[2] - z.z);
    const ang0 = Math.atan2(z.z - sim.player.pos[2], z.x - sim.player.pos[0]);
    const n = (z.id === 'radar' || z.id === 'facility') ? 3 : 2;
    for (let i = 0; i < n; i++) {
      const a = ang0 + Math.PI + (i - (n - 1) / 2) * 0.55;
      let x = z.x + Math.cos(a) * z.r * 0.55;
      let zz = z.z + Math.sin(a) * z.r * 0.55;
      const id = `sq${st.stats.kills}_${i}_${Math.floor(st.tMin)}`;
      const sp = { id, zone: z.id, x, z: zz, yaw: WN.Rng.stream(st.seed, id)() * 6.28, patrol: null };
      const e = WN.AI.makeEnemy(sp);
      e.state = 'hold';
      sim.enemies.push(e);
      sim.st.enemies = null; // 快照失效，下次保存重算
    }
  }

  WN.Zones = { update, hostilesAlive, encounterWave, THRESHOLD, SPAWN_DIST };
})();
