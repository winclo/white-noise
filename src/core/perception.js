// ============================================================
// WN.Perception — 敌人感知（无全知：距离/朝向/遮挡/光照/天气/动静）
// 视觉：FOV + 距离×天气×光照 + LOS 射线 → 发现速率累积
// 听觉：声音事件半径（墙衰减 ×0.35，暴风雪掩蔽玩家声源）
// ============================================================
(function () {
  'use strict';
  const WN = (globalThis.WN = globalThis.WN || {});
  const { angDiff, dist2d, dist, clamp } = WN.Mx;

  const BASE_RANGE = 58;           // 晴天基础视距
  const FOV = { patrol: 118, combat: 150, search: 150, investigate: 140 };
  const EYE_H = 1.5;

  // 设施黑暗系数（断电且在大厅内）
  function lightFactor(sim, pos) {
    const f = sim.st.facilities;
    if (f.power) return 1;
    // K-7 大厅包围盒
    // R9.5：陈旧坐标修复（压缩前 x≈400）——断电大厅黑暗系数自压缩起从未生效
    if (Math.abs(pos[0] - 300) < 10.2 && pos[2] > -38.3 && pos[2] < -25.6) return 0.65; // R9.5 校准：大厅常亮应急红灯（i1.1）非全黑——0.35 全黑口径曾使敌人侦测压到 ~5m、门斗决斗崩塌（K4/K5 回归实测）
    return 1;
  }

  // 单敌人对玩家的视觉检查
  function vision(sim, e) {
    const pl = sim.player;
    if (pl.dead) return { visible: false, rate: 0 };
    const eye = [e.pos[0], e.pos[1] + EYE_H, e.pos[2]];
    const chest = [pl.pos[0], pl.pos[1] + 1.1, pl.pos[2]];
    const d = dist(eye, chest);
    const wx = sim.wx.p;
    const dark = lightFactor(sim, pl.pos);
    let R = BASE_RANGE * WN.Difficulty.of(sim).vision * wx.aiVis * dark;
    if (sim.st.player.flashlight) R = BASE_RANGE * wx.aiVis * Math.max(dark, 0.95); // 手电暴露位置
    if (d > R) return { visible: false, rate: 0, d };
    // FOV
    const fovDeg = FOV[e.state] ?? FOV.patrol;
    const toP = Math.atan2(-(pl.pos[0] - e.pos[0]), -(pl.pos[2] - e.pos[2]));
    if (Math.abs(angDiff(toP, e.yaw)) > (fovDeg / 2) * Math.PI / 180) return { visible: false, rate: 0, d };
    // 遮挡
    if (WN.Collision.losBlocked(sim.world, eye, chest)) return { visible: false, rate: 0, d };
    // 速率：近快远慢；蹲/静减；高速移动增
    const hs = Math.hypot(pl.vel[0], pl.vel[2]);
    let rate = clamp(Math.pow(1 - d / R, 1.4) * 2.4, 0.04, 2.4);
    if (pl.crouchAmt > 0.5) rate *= 0.6;
    if (hs < 0.3) rate *= 0.55;
    else if (hs > 5) rate *= 1.5;
    if (d < 8) rate = 4; // 贴脸即视
    return { visible: true, rate, d };
  }

  // 声音事件 → 敌人听觉刺激（sim.emitSound 调用）
  function hear(sim, snd) {
    const pl = sim.player;
    let r = snd.r;
    if (snd.byPlayer) r *= (1 - sim.wx.p.mask * 0.95);   // 暴风雪掩蔽（R10.9：跑速×2 后枪声更密集，峰值雪暴听闻×0.29≈R9.8 口径 29→8.5 量级）
    for (const e of sim.enemies) {
      if (!e.alive || e.lod === 'dormant') continue;
      const d = dist2d(snd.pos, e.pos);
      if (d > r) continue;
      let rEff = r;
      if (WN.Collision.losBlocked(sim.world, [snd.pos[0], snd.pos[1] + 1.2, snd.pos[2]], [e.pos[0], e.pos[1] + 1.2, e.pos[2]])) rEff *= 0.35;
      if (d > rEff) continue;
      const loudTypes = ['shot', 'eshot', 'alarm', 'shout', 'allyDown', 'machinery'];
      deliver(sim, e, { pos: (snd.share ?? snd.pos).slice(), type: snd.type, d, loud: loudTypes.includes(snd.type) });
    }
  }

  function deliver(sim, e, st) {
    e.stimuli.push(st);
  }

  WN.Perception = { vision, hear, lightFactor, BASE_RANGE, FOV, EYE_H };
})();
