// ============================================================
// WN.Cover — 掩体形式化（R7 PHASE 2）
// Cover candidate 只来自静态碰撞几何（world.covers，worldDef 构建期生成）。
// 允许：墙 / 设备块 / 柱 / 门框 / 大型机柜 / 掩体。
// 禁止：敌人真实弹道预测 / 敌人隐藏坐标（本模块只接触静态世界 + 调用方给的 threatPoint）。
//
// candidate 结构：
//   position [x,z] / normal [nx,nz] / heightClass 'full'|'partial' /
//   exposure（normal 反方向 = 被箱体遮挡的方向；切向暴露）/ reachable
//
// 语义：cover 点在箱体法线正方向一侧 0.9m 处。威胁在法线负方向（箱体另一侧）
// 时 LOS 被箱体遮挡——classify() 用真实射线验证，不用几何近似。
// ============================================================
(function () {
  'use strict';
  const WN = (globalThis.WN = globalThis.WN || {});
  const T = WN.Terrain;

  const FULL_H = 1.6;  // 遮挡站姿胸+头 → full cover
  const PARTIAL_H = 0.7;

  // 找到 cover 点对应的源箱体（点 = 面中心 + normal×0.9）
  function sourceBox(nav, c) {
    for (const b of nav.world.boxes) {
      if (c.nx === 1 && Math.abs(b.max[0] - (c.x - 0.9)) < 0.05 && c.z >= b.min[2] - 0.05 && c.z <= b.max[2] + 0.05) return b;
      if (c.nx === -1 && Math.abs(b.min[0] - (c.x + 0.9)) < 0.05 && c.z >= b.min[2] - 0.05 && c.z <= b.max[2] + 0.05) return b;
      if (c.nz === 1 && Math.abs(b.max[2] - (c.z - 0.9)) < 0.05 && c.x >= b.min[0] - 0.05 && c.x <= b.max[0] + 0.05) return b;
      if (c.nz === -1 && Math.abs(b.min[2] - (c.z + 0.9)) < 0.05 && c.x >= b.min[0] - 0.05 && c.x <= b.max[0] + 0.05) return b;
    }
    return null;
  }

  // 分类：高度档 + 对 threatPoint 的真实 LOS 遮挡 + 可导航性
  function classify(nav, c, threatPoint) {
    const src = sourceBox(nav, c);
    const g = T.height(c.x, c.z);
    let heightClass = 'partial';
    if (src) {
      const h = src.max[1] - g;
      heightClass = h >= FULL_H ? 'full' : h >= PARTIAL_H ? 'partial' : 'none';
    }
    // 真实 LOS：站姿眼高从 cover 点到威胁胸口（蹲姿更保守——用站姿判遮挡更严格通过）
    const eye = [c.x, g + 1.55, c.z];
    const blocksLOS = threatPoint
      ? WN.Collision.losBlocked(nav.world, eye, [threatPoint[0], threatPoint[1] + 1.15, threatPoint[2]])
      : false;
    const reachable = WN.Nav.walkable(nav, WN.Nav.idx(c.x, c.z));
    return {
      position: [c.x, c.z],
      normal: [c.nx, c.nz],
      heightClass: src ? heightClass : 'partial',
      blocksLOS,
      reachable,
      exposure: { front: !blocksLOS, sides: true, back: true }, // normal 朝向威胁暴露；其余被箱体遮蔽
    };
  }

  // 为 bot 选掩体：威胁在箱体遮挡侧（几何）+ LOS 真实验证 + 可导航 + 距离带
  // opts: { minD=4, maxD=18, threatPoint, botPos }
  function pick(sim, botPos, threatPoint, opts = {}) {
    const minD = opts.minD ?? 4, maxD = opts.maxD ?? 18;
    let best = null, bs = 1e9;
    const inDark = WN.Perception.lightFactor(sim, botPos) < 0.55;
    for (const c of sim.wd.covers) {
      const dd = Math.hypot(c.x - botPos[0], c.z - botPos[2]);
      if (dd > maxD || dd < minD) continue;
      // 不跨明暗区（楼内遭遇战不退到室外）
      const cDark = WN.Perception.lightFactor(sim, [c.x, 0, c.z]) < 0.55;
      if (cDark !== inDark) continue;
      // 威胁必须被箱体遮挡：威胁在 cover 点的反法线方向（几何初筛）
      const geo = ((c.x - threatPoint[0]) * c.nx + (c.z - threatPoint[2]) * c.nz);
      if (geo <= 0) continue;
      const cls = classify(sim.nav, c, threatPoint);
      if (!cls.reachable || !cls.blocksLOS) continue; // 真实 LOS 终审
      const s = dd - Math.min(geo, 8) * 0.4;
      if (s < bs) { bs = s; best = { ...c, cls, d: dd }; }
    }
    return best;
  }

  WN.Cover = { classify, pick, FULL_H, PARTIAL_H };
})();
