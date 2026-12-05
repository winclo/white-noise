// ============================================================
// WN.Collision — 碰撞与射线世界（core 权威，render 只读）。
// · 静态 AABB（墙/箱/建筑）+ 垂直圆柱（树/杆/塔腿）
// · 门为动态碰撞体：查询 state.doors（关=实体，开=无）
// · raycast：AABB slab + 圆柱二次方程 + 高度场行军+二分
//   —— AI 视线、子弹、探路共用同一实现，保证"遮挡可信"
// ============================================================
(function () {
  'use strict';
  const WN = (globalThis.WN = globalThis.WN || {});
  const { clamp, sub, dot, len } = WN.Mx;

  function createWorld() {
    return {
      boxes: [],      // {min:[x,y,z],max:[x,y,z],id?,cover?:[nx,nz]}
      cyls: [],       // {x,z,r,y0,y1}
      doors: [],      // {id,min,max} 关闭时生效
      doorOpen: null, // (id)=>bool 由 sim 注入
    };
  }

  function addBox(w, min, max, opts = {}) {
    w.boxes.push({ min, max, id: opts.id ?? null, cover: opts.cover ?? null });
    return w.boxes[w.boxes.length - 1];
  }
  function addCyl(w, x, z, r, y0, y1) { w.cyls.push({ x, z, r, y0, y1 }); }
  function addDoor(w, id, min, max) { w.doors.push({ id, min, max }); }

  // ---- 高度场行军射线：步进 + 二分精化 ----
  const T = WN.Terrain;
  function rayTerrain(o, d, maxT) {
    const step = 1.6;
    if (maxT <= 0) return Infinity;
    let tPrev = 0;
    if (o[1] <= T.height(o[0], o[2])) return 0;
    for (let t = Math.min(step, maxT); t <= maxT; t = Math.min(t + step, maxT)) {
      const x = o[0] + d[0] * t, y = o[1] + d[1] * t, z = o[2] + d[2] * t;
      const dh = y - T.height(x, z);
      if (dh <= 0) {
        // 二分
        let lo = tPrev, hi = t;
        for (let i = 0; i < 9; i++) {
          const mid = (lo + hi) / 2;
          const my = o[1] + d[1] * mid - T.height(o[0] + d[0] * mid, o[2] + d[2] * mid);
          if (my <= 0) hi = mid; else lo = mid;
        }
        return hi;
      }
      if (t === maxT) break;
      tPrev = t;
    }
    return Infinity;
  }

  function rayBox(o, d, b) {
    let tmin = 0, tmax = Infinity;
    for (let i = 0; i < 3; i++) {
      const di = d[i];
      if (Math.abs(di) < 1e-9) {
        if (o[i] < b.min[i] || o[i] > b.max[i]) return Infinity;
        continue;
      }
      let t1 = (b.min[i] - o[i]) / di, t2 = (b.max[i] - o[i]) / di;
      if (t1 > t2) { const tt = t1; t1 = t2; t2 = tt; }
      if (t1 > tmin) tmin = t1;
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return Infinity;
    }
    return tmin > 0 ? tmin : (tmax > 0 ? 0 : Infinity); // 起点在盒内视为立即命中(0)
  }

  function rayCyl(o, d, c) {
    const ox = o[0] - c.x, oz = o[2] - c.z;
    const a = d[0] * d[0] + d[2] * d[2];
    const insideRadius = ox * ox + oz * oz <= c.r * c.r;
    if (insideRadius && o[1] >= c.y0 && o[1] <= c.y1) return 0;
    let best = Infinity;
    if (a >= 1e-9) {
      const b = 2 * (ox * d[0] + oz * d[2]);
      const cc = ox * ox + oz * oz - c.r * c.r;
      const disc = b * b - 4 * a * cc;
      if (disc >= 0) {
        const sq = Math.sqrt(disc);
        const t0 = (-b - sq) / (2 * a), t1 = (-b + sq) / (2 * a);
        const y0 = o[1] + d[1] * t0, y1 = o[1] + d[1] * t1;
        if (t0 >= 0 && y0 >= c.y0 && y0 <= c.y1) best = t0;
        if (t1 >= 0 && y1 >= c.y0 && y1 <= c.y1) best = Math.min(best, t1);
      }
    }
    if (Math.abs(d[1]) >= 1e-9) {
      const t0 = (c.y0 - o[1]) / d[1], t1 = (c.y1 - o[1]) / d[1];
      if (t0 >= 0 && (ox + d[0] * t0) ** 2 + (oz + d[2] * t0) ** 2 <= c.r * c.r) best = Math.min(best, t0);
      if (t1 >= 0 && (ox + d[0] * t1) ** 2 + (oz + d[2] * t1) ** 2 <= c.r * c.r) best = Math.min(best, t1);
    }
    return best;
  }

  // 主射线：返回 {t, kind} 或 null。ignoreDoorOpen 时门视为开启。
  function raycast(w, o, d, maxT = 400) {
    let best = Infinity, kind = null;
    const tt = rayTerrain(o, d, Math.min(maxT, best));
    if (tt < best) { best = tt; kind = 'terrain'; }
    for (const b of w.boxes) {
      // 2D 早期剔除
      const ex = 0.01;
      if (Math.max(o[0], o[0] + d[0] * maxT) < b.min[0] - ex || Math.min(o[0], o[0] + d[0] * maxT) > b.max[0] + ex) continue;
      if (Math.max(o[2], o[2] + d[2] * maxT) < b.min[2] - ex || Math.min(o[2], o[2] + d[2] * maxT) > b.max[2] + ex) continue;
      const t = rayBox(o, d, b);
      if (t < best) { best = t; kind = 'box'; }
    }
    for (const c of w.cyls) {
      const t = rayCyl(o, d, c);
      if (t < best) { best = t; kind = 'cyl'; }
    }
    const openFn = w.doorOpen;
    for (const dr of w.doors) {
      if (openFn && openFn(dr.id)) continue;
      const t = rayBox(o, d, dr);
      if (t < best) { best = t; kind = 'door'; }
    }
    if (kind === null || best > maxT) return null;
    return { t: best, kind, point: [o[0] + d[0] * best, o[1] + d[1] * best, o[2] + d[2] * best] };
  }

  // 两点视线（眼位高度已含在输入里）
  function losBlocked(w, a, b) {
    const d = sub(b, a);
    const L = len(d);
    if (L < 1e-4) return false;
    const dn = [d[0] / L, d[1] / L, d[2] / L];
    const hit = raycast(w, a, dn, L - 0.05);
    return hit !== null;
  }

  // 爆点可能恰好落在墙面上；沿目标方向微移起点，避免同侧目标被 t=0 误挡。
  function blastVisible(w, source, target) {
    const delta = sub(target, source);
    const L = len(delta);
    if (L < 0.15) return true;
    const offset = Math.min(0.12, L * 0.25) / L;
    const from = [source[0] + delta[0] * offset, source[1] + delta[1] * offset, source[2] + delta[2] * offset];
    return !losBlocked(w, from, target);
  }

  // ---- 水平圆柱移动（轴分离 → 自然滑墙）----
  // ent: {pos(脚), radius} ；返回是否任一轴被阻挡
  function horizBlocked(w, x, z, y0, y1, radius, ignoreDoorIds) {
    const openFn = w.doorOpen;
    const r = radius;
    for (const b of w.boxes) {
      if (y1 <= b.min[1] + 0.01 || y0 >= b.max[1] - 0.01) continue; // 垂直不重叠
      if (x > b.min[0] - r && x < b.max[0] + r && z > b.min[2] - r && z < b.max[2] + r) return true;
    }
    for (const c of w.cyls) {
      if (y1 <= c.y0 || y0 >= c.y1) continue;
      const dx = x - c.x, dz = z - c.z;
      if (dx * dx + dz * dz < (c.r + r) * (c.r + r)) return true;
    }
    for (const dr of w.doors) {
      if (openFn && openFn(dr.id)) continue;
      if (ignoreDoorIds && ignoreDoorIds.includes(dr.id)) continue;
      if (y1 <= dr.min[1] + 0.01 || y0 >= dr.max[1] - 0.01) continue;
      if (x > dr.min[0] - r && x < dr.max[0] + r && z > dr.min[2] - r && z < dr.max[2] + r) return true;
    }
    return false;
  }

  // 移动解算：返回 {pos, groundY, hitX, hitZ}
  // 子步进防隧穿：单步位移不超过 0.25m（薄墙 0.28m 安全）
  function moveEntity(w, pos, dx, dz, radius, height, opts = {}) {
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dz)) / 0.25));
    let out = { pos, groundY: WN.Terrain.height(pos[0], pos[2]), hitX: false, hitZ: false };
    for (let i = 0; i < steps; i++) {
      const r = moveEntityStep(w, [out.pos[0], out.pos[1], out.pos[2]], dx / steps, dz / steps, radius, height);
      out = {
        pos: r.pos,
        groundY: r.groundY,
        hitX: out.hitX || r.hitX,
        hitZ: out.hitZ || r.hitZ,
      };
    }
    return out;
  }

  function moveEntityStep(w, pos, dx, dz, radius, height, opts = {}) {
    const y0 = pos[1], y1 = pos[1] + height;
    let nx = pos[0], nz = pos[2];
    let hitX = false, hitZ = false;
    if (dx !== 0) {
      const tx = nx + dx;
      if (!horizBlocked(w, tx, nz, y0, y1, radius)) nx = tx;
      else {
        // 允许 ≤0.4m 台阶
        const gy = T.height(tx, nz);
        if (gy - y0 <= 0.4 && gy >= y0 - 0.1 && !horizBlocked(w, tx, nz, gy + 0.05, gy + height, radius)) { nx = tx; }
        else hitX = true;
      }
    }
    if (dz !== 0) {
      const tz = nz + dz;
      if (!horizBlocked(w, nx, tz, y0, y1, radius)) nz = tz;
      else {
        const gy = T.height(nx, tz);
        if (gy - y0 <= 0.4 && gy >= y0 - 0.1 && !horizBlocked(w, nx, tz, gy + 0.05, gy + height, radius)) { nz = tz; }
        else hitZ = true;
      }
    }
    const groundY = T.height(nx, nz);
    return { pos: [nx, pos[1], nz], groundY, hitX, hitZ };
  }

  // 脚印范围内的天花板高度（室内跳跳限制）
  function ceilingAt(w, x, z, y0) {
    let top = Infinity;
    for (const b of w.boxes) {
      if (x > b.min[0] && x < b.max[0] && z > b.min[2] && z < b.max[2]) {
        if (b.min[1] > y0 + 0.5 && b.min[1] < top) top = b.min[1];
      }
    }
    return top;
  }

  WN.Collision = { createWorld, addBox, addCyl, addDoor, raycast, losBlocked, blastVisible, moveEntity, horizBlocked, ceilingAt, rayBox, rayCyl };})();
