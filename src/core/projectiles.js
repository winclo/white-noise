// ============================================================
// WN.Projectiles — 敌方投掷物（R10.7）
// · 无人机（e_t*）炸弹：战斗中近顶投下，重力坠落，触地爆炸
// · 重装（e_c*/e_x*）火箭：战斗中cooldown向玩家直射，轻微下坠
// 爆炸：AoE 只伤玩家（敌不误伤），3m 内敌人受压制；
//       事件复用 grenadeExplode（FX/音频零新增接线）。
// 固定步长积分，确定性（无 timing/随机依赖，rng 走 sim.rng）。
// ============================================================
(function () {
  'use strict';
  const WN = (globalThis.WN = globalThis.WN || {});

  const GRAV_BOMB = 16;
  const GRAV_ROCKET = 1.2;
  const SPEED_ROCKET = 24;

  // 无人机炸弹：纯垂直投放（用户要求不可抛物投掷）——垂直下砸，从正下方移开即躲开
  function spawnBomb(sim, e) {
    const eye = [e.pos[0], e.pos[1] + (e.alt || 0) + 0.3, e.pos[2]];
    sim.projectiles.push({
      kind: 'bomb', pos: eye.slice(),
      vel: [0, -1.5, 0],
      grav: GRAV_BOMB, life: 6, r: 4.5, dmg: 46, dmgMin: 14,
    });
    sim.events.push({ type: 'bombDrop', id: e.id });
    sim.emitSound(eye, 'throw', 22, { byPlayer: false });
  }

  // 重装火箭：直射玩家胸口，轻下坠，触地/近身/超时爆炸
  function spawnRocket(sim, e) {
    const eye = [e.pos[0], e.pos[1] + (e.alt || 0) + 1.35, e.pos[2]];
    const pl = sim.player;
    const aim = [pl.pos[0], pl.pos[1] + 1.1, pl.pos[2]];
    let dx = aim[0] - eye[0], dy = aim[1] - eye[1], dz = aim[2] - eye[2];
    const L = Math.hypot(dx, dy, dz) || 1;
    sim.projectiles.push({
      kind: 'rocket', pos: eye.slice(),
      vel: [dx / L * SPEED_ROCKET, dy / L * SPEED_ROCKET, dz / L * SPEED_ROCKET],
      grav: GRAV_ROCKET, life: 5, r: 5.5, dmg: 60, dmgMin: 18,
    });
    sim.events.push({ type: 'rocketLaunch', id: e.id, pos: eye.slice() });
    sim.emitSound(eye, 'eshot', 90, { byPlayer: false });
  }

  function explode(sim, p) {
    const pl = sim.player;
    if (!pl.dead) {
      const d = Math.hypot(pl.pos[0] - p.pos[0], pl.pos[1] + 1.1 - p.pos[1], pl.pos[2] - p.pos[2]);
      if (d < p.r && WN.Collision.blastVisible(sim.world,
        [p.pos[0], p.pos[1] + 0.12, p.pos[2]],
        [pl.pos[0], pl.pos[1] + 1.1, pl.pos[2]])) {
        const dmg = p.dmgMin + (p.dmg - p.dmgMin) * (1 - d / p.r);
        WN.PlayerSim.applyDamage(sim, dmg, p.pos.slice());
      }
    }
    // 3m 内敌人压制（不误伤——敌方火力不结算友军血量，round1 口径）
    for (const e of sim.enemies) {
      if (!e.alive) continue;
      if (Math.hypot(e.pos[0] - p.pos[0], e.pos[2] - p.pos[2]) < 3) e.suppressed = 1.6;
    }
    sim.emitSound(p.pos, 'explosion', 70, { byPlayer: false });
    sim.events.push({ type: 'grenadeExplode', point: p.pos.slice() });
  }

  // 固定步长调用
  function tick(sim, dt) {
    if (!sim.projectiles || !sim.projectiles.length) return;
    for (const p of sim.projectiles) {
      if (p.dead) continue;
      p.life -= dt;
      const previous = p.pos.slice();
      p.vel[1] -= p.grav * dt;
      p.pos[0] += p.vel[0] * dt;
      p.pos[1] += p.vel[1] * dt;
      p.pos[2] += p.vel[2] * dt;
      const delta = WN.Mx.sub(p.pos, previous);
      const distance = WN.Mx.len(delta);
      if (distance > 0) {
        const hit = WN.Collision.raycast(sim.world, previous,
          [delta[0] / distance, delta[1] / distance, delta[2] / distance], distance);
        if (hit) {
          p.pos = hit.point;
          p.dead = true;
          explode(sim, p);
          continue;
        }
      }
      const ground = WN.Terrain.height(p.pos[0], p.pos[2]) + 0.12;
      const pl = sim.player;
      const nearPlayer = Math.hypot(pl.pos[0] - p.pos[0], pl.pos[1] + 1.0 - p.pos[1], pl.pos[2] - p.pos[2]) < 1.3;
      if (nearPlayer || p.pos[1] < ground || p.life <= 0) {
        p.dead = true;
        explode(sim, p);
      }
    }
    sim.projectiles = sim.projectiles.filter(p => !p.dead);
  }

  WN.Projectiles = { tick, spawnBomb, spawnRocket, GRAV_BOMB, SPEED_ROCKET };
})();
