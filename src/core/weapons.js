// ============================================================
// WN.Weapons — 三种差异明确的武器（数据 + 开火状态机）
//   AR-7「风暴」步枪：全自动，中后坐，中远距有效
//   VX-9 冲锋枪：射速极高，近距泼水，远距衰减严重
//   M-破冰 12 霰弹：泵动，8 弹丸，近距离毁灭性
// 散布 = 基础(腰/肩) + 连射扩散 bloom + 移动惩罚；蹲姿收益。
// 后坐 = 垂直踢 + 水平漂移(确定性流)，相机自动回稳。
// ============================================================
(function () {
  'use strict';
  const WN = (globalThis.WN = globalThis.WN || {});
  const D2R = Math.PI / 180;

  const DEFS = {
    ar: {
      id: 'ar', name: 'AR-7 风暴', ammo: 'ammo556',
      rpm: 700, dmg: 24, falloff: [45, 90, 0.6],   // [全伤距离, 衰减尽距离, 最低倍率]
      mag: 30, reload: 2.3, auto: true,
      // R14 腰射收紧（用户「敌人打不死」主因之一：2.2° 在 25m = ±1m 散布，
      // 大半子弹落空还看不见落点）——1.35° 在 25m ≈ ±0.6m，压枪可稳定命中
      spreadHip: 1.35, spreadAds: 0.32, bloom: 0.07, bloomMax: 0.9, bloomDecay: 3.6,
      moveSpread: 1.0, crouchMul: 0.8,
      recoilV: 0.52, recoilH: 0.20, recoilRec: 3.4,
      adsMove: 0.55, adsFov: 1.28, pellets: 1, equip: 0.45, sprintExit: 0.35, sound: { r: 130, indoor: 38 },
    },
    smg: {
      id: 'smg', name: 'VX-9 短刃', ammo: 'ammo9',
      rpm: 900, dmg: 15, falloff: [25, 55, 0.45],
      mag: 36, reload: 1.9, auto: true,
      spreadHip: 1.25, spreadAds: 0.55, bloom: 0.06, bloomMax: 1.5, bloomDecay: 4.2,
      moveSpread: 0.8, crouchMul: 0.85,
      recoilV: 0.30, recoilH: 0.24, recoilRec: 4.2,
      adsMove: 0.7, adsFov: 1.18, pellets: 1, equip: 0.35, sprintExit: 0.3, sound: { r: 110, indoor: 34 },
    },
    sniper: {
      id: 'sniper', name: 'LR-9 长夜', ammo: 'ammo762',   // R14 独立 7.62 弹池（此前吸干 5.56 备弹）
      rpm: 42, dmg: 130, falloff: [120, 220, 0.9],   // R14 130：220m 全程躯干一击致死（100hp 敌） margin
      scope: 4,                                       // R10.9 右键 4× 放大瞄准镜
      mag: 5, reload: 3.2, auto: false,                // R14 回归标准狙击弹仓 5 发（用户定论）
      spreadHip: 1.8, spreadAds: 0.05, bloom: 0.3, bloomMax: 1.0, bloomDecay: 2.0,  // R14 腰射 3.6°→1.8°（60m 腰射曾 ±3.8m）
      moveSpread: 2.4, crouchMul: 0.55,
      recoilV: 3.9, recoilH: 0.45, recoilRec: 2.4,
      adsMove: 0.38, adsFov: 1.6, pellets: 1, equip: 0.6, sprintExit: 0.5, sound: { r: 175, indoor: 52 },
    },
    sg: {
      id: 'sg', name: 'M-破冰 12', ammo: 'ammo12',
      rpm: 52, dmg: 12, falloff: [8, 24, 0.25],     // 单弹丸伤害；8 弹丸
      mag: 6, reload: 0.75, auto: false, perShell: true,
      spreadHip: 4.4, spreadAds: 3.2, bloom: 0.2, bloomMax: 1.0, bloomDecay: 5,
      moveSpread: 0.8, crouchMul: 0.85,
      recoilV: 3.4, recoilH: 0.5, recoilRec: 5,
      adsMove: 0.5, adsFov: 1.1, pellets: 8, pump: 1.15, equip: 0.25, sprintExit: 0.25, sound: { r: 150, indoor: 45 },
    },
  };

  function liveState(st) {
    // 从权威 state 建立武器运行态（bloom/冷却不进存档）
    const out = {};
    for (const wid of st.player.weapons) {
      out[wid] = {
        wid, cooldown: 0, bloom: 0, equip: 0,
        reloading: 0, pump: 0, pendingReload: false,
      };
    }
    return out;
  }

  // 每帧武器逻辑（开火决策由 sim 处理；这里只走计时器）
  function tick(sim, ws, inp, dt) {
    ws.cooldown = Math.max(0, ws.cooldown - dt);
    ws.equip = Math.max(0, (ws.equip ?? 0) - dt);
    ws.bloom = Math.max(0, ws.bloom - DEFS[ws.wid].bloomDecay * dt);
    if (ws.pump > 0) {
      ws.pump -= dt;
      if (ws.pump <= 0 && ws.pendingReload) startReload(sim, ws);
    }
    if (ws.reloading > 0) {
      ws.reloading -= dt;
      if (ws.reloading <= 0) { ws.reloading = 0; finishReload(sim, ws); }
    }
  }

  function startReload(sim, ws) {
    const d = DEFS[ws.wid];
    if (ws.reloading > 0) return false;
    if (ws.pump > 0) { ws.pendingReload = true; return true; } // 泵动完成后自动续装填
    const magNow = sim.st.player.mag[d.id] ?? 0;
    const reserve = sim.st.player.ammo[d.ammo] ?? 0;
    if (magNow >= d.mag || reserve <= 0) return false;
    ws.pendingReload = false;
    sim.events.push({ type: 'reloadStart', wid: d.id }); // R7 遥测/音频用
    if (d.perShell) { ws.reloading = d.reload; ws.shelling = true; }
    else ws.reloading = d.reload;
    sim.emitSound(sim.player.pos, 'reload', 12);
    return true;
  }

  function finishReload(sim, ws) {
    const d = DEFS[ws.wid];
    const pl = sim.st.player;
    if (d.perShell) {
      pl.mag[d.id] = (pl.mag[d.id] ?? 0) + 1;
      pl.ammo[d.ammo] -= 1;
      const reserve = pl.ammo[d.ammo] ?? 0;
      if (pl.mag[d.id] < d.mag && reserve > 0) { ws.reloading = d.reload; return; } // 继续装填
    } else {
      const need = d.mag - (pl.mag[d.id] ?? 0);
      const take = Math.min(need, pl.ammo[d.ammo] ?? 0);
      pl.mag[d.id] = (pl.mag[d.id] ?? 0) + take;
      pl.ammo[d.ammo] -= take;
    }
    sim.events.push({ type: 'reloadDone', wid: ws.wid });
  }

  // 开火检查 + 消耗；成功返回 true（射线生成在 ballistics）
  function tryFire(sim, ws, inp) {
    if (sim.player.sledding) return false;  // R10.9 雪橇滑行中不得开火
    if ((ws.equip ?? 0) > 0) return false; // 切枪/举枪就位时间（R7 PHASE 6）
    const d = DEFS[ws.wid];
    if (ws.cooldown > 0 || ws.reloading > 0 || ws.pump > 0) return false;
    if (!d.auto && !inp.fireEdge) return false;     // 半自动需要扳机边沿（持续按住不重复击发）
    const magNow = sim.st.player.mag[d.id] ?? 0;
    if (magNow <= 0) {
      if (inp.fireEdge) startReload(sim, ws);
      return false;
    }
    sim.st.player.mag[d.id] = magNow - 1;
    sim.st.stats.shots++;
    ws.cooldown = 60 / d.rpm;
    if (d.pump) ws.pump = d.pump;
    ws.bloom = Math.min(d.bloomMax, ws.bloom + d.bloom);
    // 后坐（相机层面恢复由 cameraRig/sim 处理）
    const rng = sim.rng('combat');
    const ads = inp.ads ? 0.78 : 1;
    sim.recoil.p += d.recoilV * ads * (0.85 + rng() * 0.3) * D2R;
    sim.recoil.y += (rng() - 0.5) * 2 * d.recoilH * ads * D2R;
    // 声音事件（AI 与玩家音频同源）
    const snd = d.sound;
    sim.emitSound(sim.player.pos, 'shot', snd.r, { indoorMul: snd.indoor / snd.r, wid: d.id });
    sim.events.push({ type: 'muzzle', wid: d.id });
    sim.events.push({ type: 'casing', wid: d.id });
    return true;
  }

  // 当前散布角（度）——用于准星与射线采样，单一事实源
  function currentSpread(sim, ws, inp) {
    const d = DEFS[ws.wid];
    const pl = sim.player;
    const hs = Math.hypot(pl.vel[0], pl.vel[2]);
    let s = inp.ads ? d.spreadAds : d.spreadHip;
    s += ws.bloom;
    s += (hs / 6.2) * d.moveSpread * (inp.ads ? 0.5 : 1);
    if (pl.crouch) s *= d.crouchMul;
    if (!pl.onGround) s += 1.5;
    // 疾跑退出精度恢复窗口（R7 PHASE 6）：sprintExitT 0.3s 内散布惩罚递减
    if (pl.sprintExitT > 0) s += (pl.sprintExitT / 0.3) * 2.4;
    return s;
  }

  WN.Weapons = { DEFS, liveState, tick, tryFire, startReload, currentSpread };
})();
