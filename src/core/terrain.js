// ============================================================
// WN.Terrain — 解析式确定性高度场（渲染网格与碰撞查询同源）。
// 不用采样网格：height(x,z) 纯函数，任何子系统询问得到逐位相同结果。
// 世界 1000×1000m，北为 -Z。四周山脊自然围合。
// ============================================================
(function () {
  'use strict';
  const WN = (globalThis.WN = globalThis.WN || {});
  const { clamp, lerp, smooth } = WN.Mx;
  const { hashStr } = WN.Rng;

  // ---- 晶格值噪声（确定性，无状态）----
  function lattice(ix, iz, salt) {
    let h = (hashStr(salt) ^ Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return (((h ^ (h >>> 16)) >>> 0) / 4294967296) * 2 - 1; // [-1,1]
  }
  function vnoise(x, z, scale, salt) {
    const fx = x / scale, fz = z / scale;
    const ix = Math.floor(fx), iz = Math.floor(fz);
    const tx = smooth(fx - ix), tz = smooth(fz - iz);
    const a = lattice(ix, iz, salt), b = lattice(ix + 1, iz, salt);
    const c = lattice(ix, iz + 1, salt), d = lattice(ix + 1, iz + 1, salt);
    return lerp(lerp(a, b, tx), lerp(c, d, tx), tz);
  }

  // ---- 地点整平板（与 world-def 一致；rf 内全平坦，rf→r 平滑衰减）----
  // R9 地图压缩：POI 半径整体 ×0.75（跑图时间 -33%），站点内部尺寸不变
  // R9.4：rf = 全平坦半径（覆盖站点全部建筑）——旧曲线自中心立即衰减，
  // 站点边缘结构（雷达发电机房/天线塔/围栏）坐空悬浮 2-6m（用户实测"房屋悬空"）
  const PADS = [
    { x: 0, z: 270, r: 92, rf: 22, h: 7.0 },      // 营地（裙边 70m≈8°：rf 平台化后旧 30m 裙边成 12m 剪切悬崖，挡死北侧视线——F5 实测）
    { x: -248, z: -195, r: 78, rf: 36, h: 15.0 }, // 雷达站高地
    { x: 300, z: -30, r: 66, rf: 28, h: 10.5 },   // 科研设施
    { x: 30, z: -322, r: 54, rf: 14, h: 17.0 },   // 通信塔
    { x: -270, z: 112, r: 60, rf: 16, h: 9.0 },   // 森林营地
    { x: 0, z: -405, r: 62, rf: 38, h: 24.0 },    // 事故核心区凹盆（第二章；山脊中的可走口袋）
    ...WN.Campaign.SITES.map(({ x, z, h, r, rf }) => ({ x, z, h, r, rf })),
  ];

  // 冻结河道中心线：z(x)（R9 压缩 ×0.75）
  const creekZ = (x) => 154 + 31.5 * Math.sin(x / 97.5) + 10.5 * Math.sin(x / 35.25 + 1.7);

  function padWeight(x, z) {
    let strength = 0, weighted = 0, total = 0;
    for (const p of PADS) {
      const d = Math.hypot(x - p.x, z - p.z);
      if (d >= p.r) continue;
      if (d <= p.rf) return { w: 1, h: p.h };
      const w = 1 - smooth(clamp((d - p.rf) / (p.r - p.rf), 0, 1));
      // Smoothly blend overlapping skirts. Choosing the largest pad previously
      // produced a vertical height jump at its bisector when heights differed.
      const influence = Math.pow(w, 4) / Math.max(1e-12, (1 - w) * (1 - w));
      weighted += p.h * influence; total += influence; strength = Math.max(strength, w);
    }
    return { w: strength, h: total ? weighted / total : 0 };
  }

  // 主高度函数（唯一权威）
  function height(x, z) {
    let h = 6
      + vnoise(x, z, 210, 't1') * 13
      + vnoise(x, z, 64, 't2') * 4.6
      + vnoise(x, z, 17, 't3') * 1.1;
    // 北缘与四周边界山脊（自然围合，阻挡越界与远视）——R9 压缩 430→360
    const edge = Math.max(Math.abs(x), Math.abs(z));
    if (edge > 360) {
      // 山脊高度渐近上限；旧二次式在网格外缘会冲到 500m 以上，
      // 从营地读作遮天的垂直白墙，而不是远处的山。
      const undul = 0.3 + 0.7 * (0.5 + 0.5 * vnoise(x, z, 110, 'ridge')) + 0.12 * (vnoise(x, z, 40, 'ridge2') - 0.5);
      const tt = edge - 360;
      const rise = 142 * (1 - Math.exp(-(tt * tt) / (76 * 76)));
      h += rise * Math.max(0.22, undul);
    }
    // 冻结河道下切
    const dc = Math.abs(z - creekZ(x));
    if (dc < 26) {
      const cw = 1 - smooth(clamp(dc / 26, 0, 1));
      h -= cw * 4.2;
    }
    // 地点整平
    const p = padWeight(x, z);
    if (p.w > 0) h = lerp(h, p.h, p.w);
    return h;
  }

  // 表面类型：0 雪 / 1 冰(河道) / 2 岩(陡坡)
  function surfaceAt(x, z) {
    const dc = Math.abs(z - creekZ(x));
    if (dc < 14 && Math.abs(x) < 470) return 1;
    const e = 1.2;
    const sx = height(x + e, z) - height(x - e, z);
    const sz = height(x, z + e) - height(x, z - e);
    if ((sx * sx + sz * sz) / (4 * e * e) > 0.85) return 2;
    return 0;
  }

  // 法线（有限差分）
  function normal(x, z) {
    const e = 1.2;
    const sx = height(x + e, z) - height(x - e, z);
    const sz = height(x, z + e) - height(x, z - e);
    const n = [-sx, 2 * e, -sz];
    const l = Math.hypot(n[0], n[1], n[2]) || 1;
    return [n[0] / l, n[1] / l, n[2] / l];
  }

  const BOUNDS = 420; // 可玩硬边界（R9 地图压缩 470→420，含核心凹盆）

  WN.Terrain = { height, normal, surfaceAt, PADS, BOUNDS, creekZ, lattice, vnoise };
})();
