// ============================================================
// WN.Ballistics — 射线解算（玩家/敌人共用，遮挡同一权威）
// 命中体：敌=圆柱躯干+头部球；玩家=圆柱。无穿透（round1），
// 墙体完全阻挡 → 遮挡可信可测。
// ============================================================
(function () {
  'use strict';
  const WN = (globalThis.WN = globalThis.WN || {});
  const { sub, dot, len } = WN.Mx;

  const BODY_R = 0.42, HEAD_R = 0.26, HEAD_Y = 1.58;

  function raySphere(o, d, c, r) {
    const oc = sub(o, c);
    const b = dot(oc, d);
    const cc = dot(oc, oc) - r * r;
    const disc = b * b - cc;
    if (disc < 0) return Infinity;
    const t = -b - Math.sqrt(disc);
    return t > 0 ? t : Infinity;
  }

  // 伤害随距离衰减
  function falloffDmg(base, dist, f) {
    const [f0, f1, minMul] = f;
    if (dist <= f0) return base;
    if (dist >= f1) return base * minMul;
    const t = (dist - f0) / (f1 - f0);
    return base * (1 + (minMul - 1) * t);
  }

  // shooter: {team:'player'|'hostile', id}
  function resolveShot(sim, shooter, origin, dir, opts) {
    const { dmg, falloff, maxT = 400 } = opts;
    const wallHit = WN.Collision.raycast(sim.world, origin, dir, maxT);
    const wallT = wallHit ? wallHit.t : maxT;

    let bestT = Infinity, bestE = null, bestHead = false;
    for (const e of sim.enemies) {
      if (!e.alive || (shooter.team === 'hostile')) continue; // 敌人误伤不结算（round1）
      if (shooter.team === 'player') {
        const fx = e.pos[0] - origin[0], fz = e.pos[2] - origin[2];
        if (fx * dir[0] + fz * dir[2] < 0) continue;
      }
      const alt = e.alt || 0;  // R10.7 飞行单位（无人机）命中体随高度
      const baseY = e.pos[1] + alt;
      const topY = baseY + 1.5;
      const tB = WN.Collision.rayCyl(origin, dir, { x: e.pos[0], z: e.pos[2], r: BODY_R, y0: baseY, y1: topY });
      const tH = raySphere(origin, dir, [e.pos[0], baseY + HEAD_Y, e.pos[2]], HEAD_R);
      const t = Math.min(tB, tH);
      if (t < bestT) { bestT = t; bestE = e; bestHead = tH < tB; }
    }
    // 玩家命中（敌人开火）
    if (shooter.team === 'hostile') {
      const pl = sim.player;
      const h = pl.crouchAmt > 0.5 ? 1.08 : 1.78;
      const tP = WN.Collision.rayCyl(origin, dir, { x: pl.pos[0], z: pl.pos[2], r: 0.4, y0: pl.pos[1], y1: pl.pos[1] + h });
      if (tP < bestT && tP < wallT) {
        const d = falloffDmg(dmg, tP, falloff);
        WN.PlayerSim.applyDamage(sim, d, origin.slice());
        sim.events.push({ type: 'playerHit', t: tP, point: [origin[0] + dir[0] * tP, origin[1] + dir[1] * tP, origin[2] + dir[2] * tP] });
        return { hit: 'player', t: tP };
      }
    } else if (bestE && bestT < wallT) {
      const d = falloffDmg(dmg, bestT, falloff) * (bestHead ? 2.1 : 1);
      bestE.hp -= d;
      sim.st.stats.hits++;
      bestE.detect = 1;                              // 受击立即警觉
      bestE.lastKnown = sim.player.pos.slice();
      WN.AI.enterCombat(sim, bestE);
      // R14 物理命中反馈：击退冲量 + 踉跄打断（用户：只有白闪+数字没有"打中了"）。
      // 躯干命中 = 短踉跄（火线不停，只迟滞）；爆头 = 全打断（清点射）——
      // 早期版本逐发清空 burstLeft，敌人火力被压死（K4 实测 4 发/120s），已回调。
      // 重型单位质量折减；dir 水平化避免把地面单位打进地里。
      const mass = bestE.id.startsWith('e_c') || bestE.id.startsWith('e_x') ? 0.35
        : bestE.id.startsWith('e_t') ? 0.5 : bestE.id.startsWith('sq_') ? 0.6 : 1;
      const imp = (bestHead ? 1.7 : 1) * 0.75 * mass;
      const hl = Math.hypot(dir[0], dir[2]) || 1;
      bestE.kx = (bestE.kx ?? 0) + dir[0] / hl * imp;
      bestE.kz = (bestE.kz ?? 0) + dir[2] / hl * imp;
      bestE.staggerT = Math.min(0.5, (bestE.staggerT ?? 0) + (bestHead ? 0.3 : 0.1) * mass);
      bestE.fireT = Math.max(bestE.fireT ?? 0, bestE.staggerT * 0.8); // 踉跄迟滞射击
      if (bestHead) bestE.burstLeft = 0;
      sim.events.push({ type: 'hitEnemy', id: bestE.id, head: bestHead, dmg: d, t: bestT, point: [origin[0] + dir[0] * bestT, origin[1] + dir[1] * bestT, origin[2] + dir[2] * bestT] });
      if (bestE.hp <= 0) sim.killEnemy(bestE, 'shot');
      return { hit: 'enemy', id: bestE.id, head: bestHead, t: bestT };
    }
    if (wallHit) {
      sim.events.push({ type: 'impact', kind: wallHit.kind, point: wallHit.point });
      // R7 PHASE 4：近失弹压制——弹着点 3m 内的存活敌人进入压制状态（射击延迟+失准）
      if (shooter.team === 'player') {
        for (const e of sim.enemies) {
          if (!e.alive) continue;
          if (Math.hypot(e.pos[0] - wallHit.point[0], e.pos[2] - wallHit.point[2]) < 3) e.suppressed = 1.5;
        }
      }
      return { hit: 'world', t: wallHit.t, kind: wallHit.kind };
    }
    return { hit: null };
  }

  WN.Ballistics = { resolveShot, raySphere, falloffDmg, BODY_R, HEAD_R, HEAD_Y };
})();
