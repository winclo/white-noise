// ============================================================
// WN.Grenades — 手榴弹（R9.4；G 键投掷）
// 弹道：固定步长积分，地形反弹（≤2 次），1.7s 引信爆炸。
// 爆炸：AoE 伤害衰减（敌 130→35 / 玩家半伤），声学事件半径 70m
// （AI 经 PP.listen 合法听到——不读真值，只发声源）。
// ============================================================
(function () {
  'use strict';
  const WN = (globalThis.WN = globalThis.WN || {});

  const FUSE = 1.7;          // 引信（s）
  const SPEED = 17;          // 初速（m/s，沿视线）
  const LOFT = 3.6;          // 上抛分量
  const GRAV = 22;
  const RADIUS = 7.5;        // 杀伤半径
  const DMG_MAX = 130, DMG_MIN = 35;

  function throwOne(sim) {
    const st = sim.st;
    if ((st.player.ammo.grenade ?? 0) <= 0 || sim.player.dead) return false;
    st.player.ammo.grenade--;
    const dir = WN.Mx.dirFrom(sim.viewYaw, sim.viewPitch);
    const eye = WN.Sim.eyePos(sim);
    sim.grenades.push({
      pos: [eye[0] + dir[0] * 0.5, eye[1] + dir[1] * 0.5, eye[2] + dir[2] * 0.5],
      vel: [dir[0] * SPEED, dir[1] * SPEED + LOFT, dir[2] * SPEED],
      fuse: FUSE, bounces: 0,
    });
    sim.events.push({ type: 'grenadeThrow' });
    sim.emitSound(eye, 'throw', 14, { byPlayer: true });
    return true;
  }

  function explode(sim, g) {
    const st = sim.st;
    const p = g.pos;
    // 敌人伤害（距离衰减 + 视线遮蔽——隔墙不炸，R9.5 评审修复）
    for (const e of sim.enemies) {
      if (!e.alive) continue;
      const d = Math.hypot(e.pos[0] - p[0], e.pos[1] + 1.0 - p[1], e.pos[2] - p[2]);
      if (d > RADIUS) continue;
      if (!WN.Collision.blastVisible(sim.world, [p[0], p[1] + 0.3, p[2]], [e.pos[0], e.pos[1] + 1.0, e.pos[2]])) continue;
      const dmg = DMG_MIN + (DMG_MAX - DMG_MIN) * (1 - d / RADIUS);
      e.hp -= dmg;
      if (e.hp <= 0) WN.Sim.killEnemy(sim, e, 'grenade');
      else { e.state = 'combat'; e.lastKnown = [p[0], p[2]]; }
    }
    // 玩家自伤（半衰减，鼓励距离投掷）
    const pl = sim.player;
    const pd = Math.hypot(pl.pos[0] - p[0], pl.pos[1] + 1.2 - p[1], pl.pos[2] - p[2]);
    if (pd < RADIUS && !pl.dead &&
        WN.Collision.blastVisible(sim.world, [p[0], p[1] + 0.3, p[2]], [pl.pos[0], pl.pos[1] + 1.1, pl.pos[2]])) {
      const dmg = (DMG_MIN + (DMG_MAX - DMG_MIN) * (1 - pd / RADIUS)) * 0.45;
      WN.PlayerSim.applyDamage(sim, dmg, [p[0], p[1], p[2]]);
    }
    sim.emitSound(p, 'explosion', 70, { byPlayer: false });
    sim.events.push({ type: 'grenadeExplode', point: [p[0], p[1], p[2]] });
  }

  // 固定步长调用
  function tick(sim, dt) {
    if (!sim.grenades || !sim.grenades.length) return;
    for (const g of sim.grenades) {
      g.fuse -= dt;
      if (g.fuse <= 0) { g.dead = true; explode(sim, g); continue; }
      g.vel[1] -= GRAV * dt;
      g.pos[0] += g.vel[0] * dt;
      g.pos[1] += g.vel[1] * dt;
      g.pos[2] += g.vel[2] * dt;
      const ground = WN.Terrain.height(g.pos[0], g.pos[2]) + 0.12;
      if (g.pos[1] < ground) {
        g.pos[1] = ground;
        if (g.bounces < 2 && Math.abs(g.vel[1]) > 2.5) {
          g.vel[1] = -g.vel[1] * 0.35;
          g.vel[0] *= 0.55; g.vel[2] *= 0.55;
          g.bounces++;
        } else { g.vel[0] *= 0.8; g.vel[2] *= 0.8; g.vel[1] = 0; }
      }
    }
    sim.grenades = sim.grenades.filter(g => !g.dead);
  }

  WN.Grenades = { throwOne, tick, FUSE, RADIUS };
})();
