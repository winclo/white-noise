// ============================================================
// WN.Nav — 寻路网格（1.5m）+ A*（二叉堆）+ 视线拉直
// 障碍 = 地形坡度 + 碰撞体（含半径膨胀）+ 锁死门
// 未锁门格强制走通（AI 开门通过），解决窄门洞格子覆盖问题
// ============================================================
(function () {
  'use strict';
  const WN = (globalThis.WN = globalThis.WN || {});

  const CELL = 1.5;
  const HALF = 480;
  const N = Math.ceil((HALF * 2) / CELL); // 640
  const AGENT_R = 0.45;
  const MIN_NY = 0.80; // 法线 y 分量下限（低于此 = 坡度 >37°，不可走）

  function idx(x, z) {
    const ix = Math.floor((x + HALF) / CELL);
    const iz = Math.floor((z + HALF) / CELL);
    if (ix < 0 || iz < 0 || ix >= N || iz >= N) return -1;
    return iz * N + ix;
  }
  const cx = (i) => (i % N) * CELL - HALF + CELL / 2;
  const cz = (i) => Math.floor(i / N) * CELL - HALF + CELL / 2;

  function markRange(grid, x0, x1, z0, z1) {
    const ix0 = Math.max(0, Math.floor((x0 + HALF) / CELL)), ix1 = Math.min(N - 1, Math.floor((x1 + HALF) / CELL));
    const iz0 = Math.max(0, Math.floor((z0 + HALF) / CELL)), iz1 = Math.min(N - 1, Math.floor((z1 + HALF) / CELL));
    for (let iz = iz0; iz <= iz1; iz++) for (let ix = ix0; ix <= ix1; ix++) grid[iz * N + ix] = 1;
  }

  function build(world, doorsDef) {
    const T = WN.Terrain;
    const blocked = new Uint8Array(N * N);
    const heights = new Float32Array(N * N);
    for (let i = 0; i < N * N; i++) heights[i] = T.height(cx(i), cz(i));
    // 坡度（中心标记：中心在陡坡 → 阻挡）
    for (let i = 0; i < N * N; i++) {
      const x = cx(i), z = cz(i);
      const nrm = T.normal(x, z);
      if (nrm[1] < MIN_NY) blocked[i] = 1;
    }
    // 碰撞体（中心标记：膨胀盒盖住格中心才阻挡，防止小箱堵一圈）。
    // R9.4：净空判定用**该格自身地形高度**而非箱体中心地形——垫层全平坦半径
    // 加大后建筑边缘地形抬升，门楣（gyF+3）对格地的净空 1.8m < 1.9m 阈值，
    // 旧写法把整条门洞判成实体墙（设施内外 nav 断连，实测踩坑）
    for (const b of world.boxes) {
      const x0 = b.min[0] - AGENT_R, x1 = b.max[0] + AGENT_R;
      const z0 = b.min[2] - AGENT_R, z1 = b.max[2] + AGENT_R;
      const ix0 = Math.max(0, Math.floor((x0 + HALF) / CELL)), ix1 = Math.min(N - 1, Math.floor((x1 + HALF) / CELL));
      const iz0 = Math.max(0, Math.floor((z0 + HALF) / CELL)), iz1 = Math.min(N - 1, Math.floor((z1 + HALF) / CELL));
      for (let iz = iz0; iz <= iz1; iz++) {
        for (let ix = ix0; ix <= ix1; ix++) {
          const ccx = ix * CELL - HALF + CELL / 2;
          const ccz = iz * CELL - HALF + CELL / 2;
          if (ccx < x0 || ccx > x1 || ccz < z0 || ccz > z1) continue;
          const g = heights[iz * N + ix];
          if (b.max[1] < g + 0.4) continue;
          // 净空 ≥1.78m（=玩家身高，与碰撞一致；门楣设计净空 1.8m——旧 1.9
          // 阈值在垫层平坦化后把 S-3 门洞唯一格判死，设施 nav 断连，实测踩坑）
          if (b.min[1] > g + 1.78) continue;
          blocked[iz * N + ix] = 1;
        }
      }
    }
    for (const c of world.cyls) {
      if (c.y1 - c.y0 < 0.4) continue;
      const x0 = c.x - c.r - AGENT_R, x1 = c.x + c.r + AGENT_R;
      const z0 = c.z - c.r - AGENT_R, z1 = c.z + c.r + AGENT_R;
      const ix0 = Math.max(0, Math.floor((x0 + HALF) / CELL)), ix1 = Math.min(N - 1, Math.floor((x1 + HALF) / CELL));
      const iz0 = Math.max(0, Math.floor((z0 + HALF) / CELL)), iz1 = Math.min(N - 1, Math.floor((z1 + HALF) / CELL));
      for (let iz = iz0; iz <= iz1; iz++) {
        for (let ix = ix0; ix <= ix1; ix++) {
          const ccx = ix * CELL - HALF + CELL / 2;
          const ccz = iz * CELL - HALF + CELL / 2;
          if (ccx < x0 || ccx > x1 || ccz < z0 || ccz > z1) continue;
          const g = heights[iz * N + ix];
          if (c.y0 > g + 2.2) continue;
          blocked[iz * N + ix] = 1;
        }
      }
    }
    // 锁死/卡死的门：中心落在门框内的格子保持阻挡；
    // 未锁门：门框内的格子强制清为可走（墙体膨胀会盖住门洞格，AI 开门通过）
    const locked = new Set();
    for (const d of doorsDef) if (d.jammed || d.locked) locked.add(d.id);
    for (const d of world.doors) {
      const shouldBlock = locked.has(d.id);
      const ix0 = Math.floor((d.min[0] + HALF) / CELL), ix1 = Math.floor((d.max[0] + HALF) / CELL);
      const iz0 = Math.floor((d.min[2] + HALF) / CELL), iz1 = Math.floor((d.max[2] + HALF) / CELL);
      for (let iz = Math.max(0, iz0); iz <= Math.min(N - 1, iz1); iz++) {
        for (let ix = Math.max(0, ix0); ix <= Math.min(N - 1, ix1); ix++) {
          const ccx = ix * CELL - HALF + CELL / 2;
          const ccz = iz * CELL - HALF + CELL / 2;
          if (ccx >= d.min[0] && ccx <= d.max[0] && ccz >= d.min[2] && ccz <= d.max[2]) {
            blocked[iz * N + ix] = shouldBlock ? 1 : 0;
          }
        }
      }
    }
    // 快速路径辅助网格：陡坡 / 任何碰撞体占用（忽略 y）/ 高度（heights 已在 build 头部计算）
    const steep = new Uint8Array(N * N);
    for (let i = 0; i < N * N; i++) {
      if (T.normal(cx(i), cz(i))[1] < MIN_NY) steep[i] = 1;
    }
    const solid = new Uint8Array(N * N);
    // R9.4：净空判定与 blocked[] 同规（逐格 1.78）——旧"箱体中心 g0 + 2.2"把
    // 大厅净空 2.1m 的结构梁判成实体，walkablePoint 全厅 false → A* 邻边全灭
    for (const b of world.boxes) {
      const x0 = b.min[0] - AGENT_R - 0.6, x1 = b.max[0] + AGENT_R + 0.6;
      const z0 = b.min[2] - AGENT_R - 0.6, z1 = b.max[2] + AGENT_R + 0.6;
      const ix0 = Math.max(0, Math.floor((x0 + HALF) / CELL)), ix1 = Math.min(N - 1, Math.floor((x1 + HALF) / CELL));
      const iz0 = Math.max(0, Math.floor((z0 + HALF) / CELL)), iz1 = Math.min(N - 1, Math.floor((z1 + HALF) / CELL));
      for (let iz = iz0; iz <= iz1; iz++) {
        for (let ix = ix0; ix <= ix1; ix++) {
          const ccx = ix * CELL - HALF + CELL / 2;
          const ccz = iz * CELL - HALF + CELL / 2;
          if (ccx < x0 || ccx > x1 || ccz < z0 || ccz > z1) continue;
          const g = heights[iz * N + ix];
          if (b.max[1] < g + 0.4 || b.min[1] > g + 1.78) continue;
          solid[iz * N + ix] = 1;
        }
      }
    }
    for (const c of world.cyls) {
      if (c.y1 - c.y0 < 0.4) continue;
      const x0 = c.x - c.r - AGENT_R - 0.6, x1 = c.x + c.r + AGENT_R + 0.6;
      const z0 = c.z - c.r - AGENT_R - 0.6, z1 = c.z + c.r + AGENT_R + 0.6;
      const ix0 = Math.max(0, Math.floor((x0 + HALF) / CELL)), ix1 = Math.min(N - 1, Math.floor((x1 + HALF) / CELL));
      const iz0 = Math.max(0, Math.floor((z0 + HALF) / CELL)), iz1 = Math.min(N - 1, Math.floor((z1 + HALF) / CELL));
      for (let iz = iz0; iz <= iz1; iz++) {
        for (let ix = ix0; ix <= ix1; ix++) {
          const g = heights[iz * N + ix];
          if (c.y0 > g + 2.2) continue;
          solid[iz * N + ix] = 1;
        }
      }
    }
    // R6 perf：walkablePoint 曾每次调用对每个圆柱调 T.height（解析函数，极贵）
    // 且对每扇锁门做 Array.find——全部缓存到 build 期
    const cylGround = world.cyls.map(c => T.height(c.x, c.z));
    const lockedDoors = doorsDef
      .filter(d => d.jammed || d.locked)
      .map(d => world.doors.find(dd => dd.id === d.id))
      .filter(Boolean);
    return { blocked, steep, solid, heights, cylGround, lockedDoors, N, CELL, HALF, world, doorsDef };
  }

  // 点级可走查询（解析，供路径平滑/直连检测使用——比格子粒度精确）
  function walkablePoint(nav, x, z) {
    // 快速路径：远离一切碰撞体且非陡坡的开阔点
    const ci = idx(x, z);
    if (ci < 0) return false;
    if (ci >= 0 && !nav.steep[ci] && !nav.solid[ci]) return true;
    const T = WN.Terrain;
    if (nav.steep[ci]) {
      const nrm = T.normal(x, z);
      if (nrm[1] < MIN_NY) return false;
    }
    const g = nav.heights[ci] !== undefined ? nav.heights[ci] : T.height(x, z);
    for (const b of nav.world.boxes) {
      if (b.max[1] < g + 0.4 || b.min[1] > g + 1.78) continue; // 与 blocked/solid 同规
      if (x > b.min[0] - AGENT_R && x < b.max[0] + AGENT_R && z > b.min[2] - AGENT_R && z < b.max[2] + AGENT_R) return false;
    }
    for (let ci2 = 0; ci2 < nav.world.cyls.length; ci2++) {
      const c = nav.world.cyls[ci2];
      if (c.y1 - c.y0 < 0.4 || c.y0 > nav.cylGround[ci2] + 2.2) continue;
      const dx = x - c.x, dz = z - c.z;
      if (dx * dx + dz * dz < (c.r + AGENT_R) * (c.r + AGENT_R)) return false;
    }
    for (const dr of nav.lockedDoors) {
      if (x > dr.min[0] - AGENT_R && x < dr.max[0] + AGENT_R && z > dr.min[2] - AGENT_R && z < dr.max[2] + AGENT_R) return false;
    }
    return true;
  }

  function walkable(nav, i) {
    return i >= 0 && nav.blocked[i] === 0;
  }

  // ---- A*（八向，禁切角，区域目标）----
  // 目标格被阻挡时（交互点在箱内等），以目标点为启发做区域搜索：
  // 命中目标点周围 REGION 内任意可行走格即成功。杜绝"替代格"猜测错误。
  const REGION = 4;
  function findPath(nav, from, to, maxExpand = 8000) { // R6：60000 时不可达搜索全展开（~1-2s/次）× 敌人重寻路 = A* 风暴；本图可达路径 <=400 格，8000 足够
    const start = idx(from[0], from[2]), goal = idx(to[0], to[2]);
    if (globalThis.__NAV_DEBUG) console.error('[fp] start', start, 'walk', !nav.blocked[start], '| goal', goal, 'walk', !nav.blocked[goal]);
    if (!walkable(nav, start)) {
      const s2 = reachableWalkable(nav, from, 6);
      if (s2 < 0) return null;
      return findPath(nav, [cx(s2), 0, cz(s2)], to, maxExpand);
    }
    const N = nav.N;
    const goalBlocked = !walkable(nav, goal);
    const gScore = new Float32Array(N * N).fill(Infinity);
    const came = new Int32Array(N * N).fill(-1);
    const closed = new Uint8Array(N * N);
    const heap = [];  // [f, i]
    const push = (f, i) => {
      heap.push([f, i]);
      let c = heap.length - 1;
      while (c > 0) {
        const p = (c - 1) >> 1;
        if (heap[p][0] <= heap[c][0]) break;
        [heap[p], heap[c]] = [heap[c], heap[p]]; c = p;
      }
    };
    const pop = () => {
      const top = heap[0], last = heap.pop();
      if (heap.length) {
        heap[0] = last;
        let c = 0;
        for (;;) {
          let l = c * 2 + 1, r = l + 1, m = c;
          if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
          if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
          if (m === c) break;
          [heap[m], heap[c]] = [heap[c], heap[m]]; c = m;
        }
      }
      return top;
    };
    // 启发：到目标点的欧氏距离（对区域目标仍然可采纳）
    const h = (i) => Math.hypot(cx(i) - to[0], cz(i) - to[2]);
    const hitGoal = (i) => goalBlocked
      ? Math.hypot(cx(i) - to[0], cz(i) - to[2]) <= REGION
      : i === goal;
    gScore[start] = 0;
    push(h(start), start);
    let expand = 0, hit = -1;
    const DIRS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]];
    while (heap.length && expand < maxExpand) {
      const [f, cur] = pop();
      if (globalThis.__NAV_DEBUG && expand < 3) console.error('[loop] pop', cur, 'walk', !nav.blocked[cur], 'goal?', hitGoal(cur));
      if (closed[cur]) continue;
      if (hitGoal(cur)) { hit = cur; break; }
      closed[cur] = 1; expand++;
      const cxi = cur % N, czi = (cur / N) | 0;
      for (const [dx, dz, cost] of DIRS) {
        const nx = cxi + dx, nz = czi + dz;
        if (nx < 0 || nz < 0 || nx >= N || nz >= N) continue;
        const ni = nz * N + nx;
        if (nav.blocked[ni] || closed[ni]) continue;
        if (dx && dz && (nav.blocked[czi * N + nx] || nav.blocked[nz * N + cxi])) continue; // 禁切角
        // 边中点物理校验：杜绝"图上可通、物理穿墙"的边
        const mx = (cx(cur) + cx(ni)) / 2, mz = (cz(cur) + cz(ni)) / 2;
        if (!walkablePoint(nav, mx, mz)) continue;
        const ng = gScore[cur] + cost;
        if (ng < gScore[ni]) {
          gScore[ni] = ng; came[ni] = cur;
          push(ng + h(ni), ni);
        }
      }
    }
    if (hit < 0) return null;
    // 回溯
    const cells = [];
    let c = hit;
    while (c >= 0 && c !== start) { cells.push(c); c = came[c]; }
    cells.push(start);
    cells.reverse();
    let pts = cells.map(i => [cx(i), 0, cz(i)]);
    pts = smooth(nav, pts);
    return pts;
  }

  function nearestWalkable(nav, i, ring) {
    if (walkable(nav, i)) return i;
    const N = nav.N, xi = i % N, zi = (i / N) | 0;
    for (let r = 1; r <= ring; r++) {
      for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const nx = xi + dx, nz = zi + dz;
        if (nx < 0 || nz < 0 || nx >= N || nz >= N) continue;
        const ni = nz * N + nx;
        if (walkable(nav, ni)) return ni;
      }
    }
    return -1;
  }

  // 线段可通行性（点级解析采样，skipFirst 跳过起点附近——用于起点卡墙的情形）
  function segmentClear(nav, a, b, skipFirst = 0) {
    const dx = b[0] - a[0], dz = b[2] - a[2];
    const L = Math.hypot(dx, dz);
    const steps = Math.max(1, Math.ceil(L / (CELL * 0.4)));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      if (t * L < skipFirst) continue;
      if (!walkablePoint(nav, a[0] + dx * t, a[2] + dz * t)) return false;
    }
    return true;
  }

  // 找到"可直连"的最近可行走格（避免选到墙另一侧的格）。
  // 采样只看中间点：起点格可能本身被阻挡（卡墙），目标格必然被阻挡（所以才找替代）。
  function reachableWalkable(nav, from, ring = 8) {
    const startI = idx(from[0], from[2]);
    if (walkable(nav, startI)) return startI;
    const N = nav.N, xi = startI % N, zi = (startI / N) | 0;
    for (let r = 1; r <= ring; r++) {
      let fallback = -1;
      for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const nx = xi + dx, nz = zi + dz;
        if (nx < 0 || nz < 0 || nx >= N || nz >= N) continue;
        const ni = nz * N + nx;
        if (!walkable(nav, ni)) continue;
        if (fallback < 0) fallback = ni;
        // 中段采样（避开起终点格自身）
        const tx = cx(ni), tz = cz(ni);
        const ddx = tx - from[0], ddz = tz - from[2];
        const L = Math.hypot(ddx, ddz);
        if (L < 0.9) return ni; // 紧邻格直接可用
        const steps = Math.max(2, Math.ceil(L / (CELL * 0.4)));
        let clear = true;
        for (let s = 1; s < steps; s++) {
          const t = s / steps;
          if (t * L < 0.7) continue;
          if (!walkablePoint(nav, from[0] + ddx * t, from[2] + ddz * t)) { clear = false; break; }
        }
        if (clear) return ni;
      }
      if (r >= 4 && fallback >= 0) return fallback; // 4 环后放宽
    }
    return nearestWalkable(nav, startI, ring);
  }

  function smooth(nav, pts) {
    // R6 perf：拉直是 O(n²) 段检查 × 每段行军 × walkablePoint（358+ 原素）。
    // 长路径（>30 格）直接返回原始 A* 格（本就可走），只对短路径精拉直。
    if (pts.length < 3 || pts.length > 30) return pts;
    const out = [pts[0]];
    let i = 0;
    while (i < pts.length - 1) {
      let j = pts.length - 1;
      for (; j > i + 1; j--) if (segmentClear(nav, pts[i], pts[j])) break;
      out.push(pts[j]); i = j;
    }
    return out;
  }

  // Power changes the navigation lock as well as the door prompt. Updating
  // these few cells avoids rebuilding the complete height grid during play.
  function unlockPoweredDoors(nav) {
    const ids = new Set(nav.doorsDef.filter(d => d.locked === 'power').map(d => d.id));
    nav.lockedDoors = nav.lockedDoors.filter(d => !ids.has(d.id));
    for (const d of nav.world.doors.filter(d => ids.has(d.id))) {
      for (let iz = Math.floor((d.min[2] - AGENT_R + HALF) / CELL); iz <= Math.floor((d.max[2] + AGENT_R + HALF) / CELL); iz++) {
        for (let ix = Math.floor((d.min[0] - AGENT_R + HALF) / CELL); ix <= Math.floor((d.max[0] + AGENT_R + HALF) / CELL); ix++) {
          const i = iz * N + ix;
          if (walkablePoint(nav, cx(i), cz(i))) nav.blocked[i] = 0;
        }
      }
    }
  }
  WN.Nav = { build, unlockPoweredDoors, findPath, idx, cx, cz, walkable, segmentClear, CELL, N, nearestWalkable };
})();
