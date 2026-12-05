// ============================================================
// WN.PP — Player Perception API（玩家侧有限感知）
// bot 的唯一合法信息源。禁止 bot 直接读取 sim.enemies 真值。
// 所有输出 = 普通玩家理论上可获得的信息 + 确定性误差（seed 流）。
//   vision(): 视锥+雾距+光照+遮挡 → 方位角/粗距/可见比例/时间戳
//   listen(): 真实声音事件 → 带方位误差的距离分档
//   damage(): 仅"受击+大致来向扇区"
// 记忆（last seen/heard/confidence）由调用方（bot）自持。
// ============================================================
(function () {
  'use strict';
  const WN = globalThis.WN;

  const FOV_DEG = 100;        // 有效视锥（含余光）
  const NEAR_TOUCH = 3;       // 3m 内近似全向感知

  function eyeOf(pl) {
    return [pl.pos[0], pl.pos[1] + 1.62 + (0.98 - 1.62) * pl.crouchAmt, pl.pos[2]];
  }

  // 玩家所在环境光照（黑暗设施内视觉骤减）
  function playerLight(sim) {
    return WN.Perception.lightFactor(sim, sim.player.pos);
  }

  // 视觉：返回玩家当前能看到的目标列表（无真实坐标）
  // memory: bot 自持对象，用于返回 lastSeenAge
  function vision(sim, memory, opts = {}) {
    const pl = sim.player;
    const wx = sim.wx.p;
    const rng = sim.rng('pper');
    const dark = playerLight(sim) < 0.6;
    const flash = sim.st.player.flashlight;
    // 可视距离：雾距 × 光照；手电在黑暗中沿视锥增益
    // 0.5×fogFar ≈ 渲染雾中轮廓可辨认的距离（暴风雪 ≈42m，晴天封顶 140m）
    let viewDist = Math.min(140, wx.fogFar * 0.5) * (0.45 + 0.55 * (dark && !flash ? 0.25 : 1));
    const fov = (opts.fovDeg ?? FOV_DEG) * Math.PI / 180;
    const out = [];
    for (const e of sim.enemies) {
      if (!e.alive) continue;
      const dx = e.pos[0] - pl.pos[0], dz = e.pos[2] - pl.pos[2];
      const d = Math.hypot(dx, dz);
      // 手电照亮前方锥体（黑暗+手电：视锥内可视距离 ×1.6）
      const inBeam = dark && flash;
      const cap = viewDist * (inBeam ? 1.6 : 1);
      if (d > cap || d < 0.5) continue;
      const bearing = Math.atan2(-dx, -dz);                 // 绝对方位
      const rel = WN.Mx.angDiff(bearing, pl.yaw);           // 相对朝向
      if (Math.abs(rel) > fov / 2 && d > NEAR_TOUCH) continue;
      if (inBeam && Math.abs(rel) > 0.35 && d > 6) continue; // 手电锥外黑暗不可见
      // 目标侧光照（黑暗中的敌人更难看见）
      const eLight = WN.Perception.lightFactor(sim, e.pos);
      if (dark && d > 14 * eLight * (inBeam ? 1.8 : 1)) continue;
      // 遮挡：胸口射线全挡 + 头部射线也挡 → 不可见；仅头部可见 → partial
      const eye = eyeOf(pl);
      const alt = e.alt || 0;  // R10.7 飞行单位（无人机）瞄准点随高度——高度是可观察信息
      const chest = [e.pos[0], e.pos[1] + alt + 1.15, e.pos[2]];
      const head = [e.pos[0], e.pos[1] + alt + 1.58, e.pos[2]];
      const chestBlocked = WN.Collision.losBlocked(sim.world, eye, chest);
      const headBlocked = WN.Collision.losBlocked(sim.world, eye, head);
      if (chestBlocked && headBlocked) continue;
      const frac = chestBlocked ? 'partial' : 'full';
      // 距离读数带 ±8% 确定性误差（测距困难）
      const err = 1 + (rng() - 0.5) * 0.16;
      const distM = Math.max(1, Math.round(d * err));
      // 方位：可见目标 = 精确瞄准（真人看到屏幕上的敌人可以精确瞄准）
      const bearingErr = rel;
      // 垂直瞄准角（眼→胸口）：目标可见时垂直位置同样可直接看到——
      // 这是瞄准信息而非坐标泄露（真人瞄准天然获得，跨地形必须提供）
      const pitchTo = Math.atan2(chest[1] - eye[1], d);
      // 记忆更新（世界 bearing = player.yaw + relative bearing）
      const worldBearing = pl.yaw + bearingErr;
      const mem = memory.targets.get(e.id) ?? { id: e.id };
      mem.lastBearing = worldBearing;          // 世界系方位（供转向）
      mem.lastEstimatedDistance = distM;       // 含 ±8% 误差的估计距离（已含误差，不二次乘）
      mem.frac = frac;
      mem.confidence = Math.min(1, (mem.confidence ?? 0) + 0.5);
      mem.lastSeenTime = sim.time;
      // 估计世界坐标（从世界方位 + 估计距离推算；不含真实坐标）
      mem.lastApproxPos = [
        pl.pos[0] - Math.sin(worldBearing) * distM,
        pl.pos[2] - Math.cos(worldBearing) * distM,
      ];
      memory.targets.set(e.id, mem);
      // 输出对象：禁止 x/y/z/pos/真实距离 float（pitch 为瞄准角，允许）
      out.push({ id: e.id, bearing: bearingErr, pitch: pitchTo, distM, frac, ts: sim.time });
    }
    return out;
  }

  // 听觉：消费 sim.events 中的声音事件 → 带方位误差/距离分档。
  // 输出是"玩家系相对角"（rel，含误差）——不含世界系方位；
  // absoluteBearing 由 bot 在听到瞬间用当时的 yaw 固化（记忆语义在 PerceptionBot）。
  function listen(sim, memory) {
    const pl = sim.player;
    const rng = sim.rng('pper');
    const out = [];
    for (const ev of sim.events) {
      // 只暴露敌方声源（byPlayer === false：eshot/estep/敌换弹/敌开门/呼喊）
      if (ev.byPlayer !== false) continue;
      if (!['eshot', 'estep', 'shout', 'reload', 'door', 'machinery'].includes(ev.type)) continue;
      const dx = ev.pos[0] - pl.pos[0], dz = ev.pos[2] - pl.pos[2];
      const d = Math.hypot(dx, dz);
      if (d < 0.5) continue;
      const mask = sim.wx.p.mask;
      // 掩蔽下可辨距离收缩
      const audible = ev.r * (1 - mask * 0.55);
      if (d > audible) continue;
      let rel = WN.Mx.angDiff(Math.atan2(-dx, -dz), pl.yaw);
      rel += (rng() - 0.5) * (0.14 + mask * 0.5); // 风暴中方位更糊
      const bucket = d < 10 ? '<10' : d < 30 ? '10-30' : d < 60 ? '30-60' : '60+';
      out.push({ rel, bucket, type: ev.sndType ?? ev.type, ts: sim.time });
    }
    return out;
  }

  // 伤害：只返回 8 扇区（rear / rear-left / …）。扇区中心方位即全部精度——
  // 不返回源的精确世界方位，更不返回源坐标。bot 转向后仍需 vision() 才能精确瞄准。
  function damageFrom(ev, pl) {
    if (!ev.from) return null;
    const dx = ev.from[0] - pl.pos[0], dz = ev.from[2] - pl.pos[2];
    if (Math.hypot(dx, dz) < 0.5) return null;
    const sector = Math.round(((WN.Mx.angDiff(Math.atan2(-dx, -dz), pl.yaw) + Math.PI) / (Math.PI / 4))) % 8;
    // 扇区中心方位（sector 0 = 正后方，每档 45°）；bearing 已是世界系，由调用方固化
    const relCenter = -Math.PI + sector * (Math.PI / 4);
    return { bearing: pl.yaw + relCenter, sector, rel: relCenter };
  }

  WN.PP = { vision, listen, damageFrom, FOV_DEG, eyeOf, playerLight };
})();
