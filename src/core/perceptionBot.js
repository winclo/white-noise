// ============================================================
// PerceptionBot — 有限感知自主 bot（R5）
// 唯一合法信息源：WN.PP.vision / WN.PP.listen / WN.PP.damageFrom
//   + 自身状态（位置/朝向/HP/弹药/手电）+ 碰撞停滞（触觉）
// 禁止：敌人真值坐标 / 存活状态 / 内部状态 / 伤害源世界坐标
//
// 声音记忆语义（R5 Phase 0，固化语义）：
//   听到声音的那一刻立即保存
//     absoluteBearing = listenerYawAtHear + relativeSoundAngle
//   之后玩家怎么转身，该记忆的世界方向都不再改变。
//   禁止用"当前 yaw"重新解释过去的任何声音。
//
// 认知循环：OBSERVE → UPDATE MEMORY → SELECT INTENT → EXECUTE → REOBSERVE
// P-BOT TRACE：bot.trace 为数组时逐 tick 记录（仅感知输出/记忆/意图/自身输入）。
// ============================================================
(function () {
  'use strict';
  const WN = globalThis.WN;

  const BUCKET_MID = { '<10': 7, '10-30': 20, '30-60': 45, '60+': 70 };
  const SOUND_TTL = 25;          // 声音记忆寿命（s）
  const STIM_ARRIVE = 3.5;       // 判定"已到达调查点"的距离
  const STALL_SIDE = 0.7;        // 停滞多久后开始侧移（s）
  const SIDE_STEP_T = 0.8;       // 一次侧移持续时间（s）

  function createMemory() {
    return { targets: new Map(), sounds: [], _keys: new Set() };
  }

  // ---- 记忆查询：最新可用刺激（声音 或 高置信视觉记忆）----
  function latestStimulus(sim, bot, followingObjective = false) {
    let best = null;
    for (const s of bot.memory.sounds) {
      if (bot._done && bot._done.has(s.key)) continue;
      // 有明确任务目标时，持续重复的敌人脚步只提示警戒，不中断导航。
      if (followingObjective && s.type === 'estep') continue;
      if (!best || s.ts > best.ts) best = s;
    }
    if (best) return { point: best.point, src: 'sound', ts: best.ts };
    for (const [, m] of bot.memory.targets) {
      if ((m.confidence ?? 0) > 0.5 && sim.time - (m.lastSeenTime ?? -99) < 8 && m.lastApproxPos) {
        return { point: m.lastApproxPos, src: 'memory', ts: m.lastSeenTime };
      }
    }
    return null;
  }

  // ---- 认知循环：每个世界 tick 调用一次，返回与真人同管道的输入 ----
  function tick(sim, bot, plan) {
    const pl = sim.player;
    bot.tickCount = (bot.tickCount ?? 0) + 1;

    // ===== 1. OBSERVE =====
    bot.visible = WN.PP.vision(sim, bot.memory);
    bot.heard = WN.PP.listen(sim, bot.memory);
    let damageDir = null;
    for (const ev of sim.events) {
      if (ev.type === 'playerHurt') damageDir = WN.PP.damageFrom(ev, sim.player);
    }

    // ===== 2. UPDATE MEMORY =====
    // 视觉记忆（世界系方位 = 当时的 yaw + 相对方位；PP 已算好世界方位写入 memory.targets）
    for (const v of bot.visible) {
      const m = bot.memory.targets.get(v.id) ?? { id: v.id };
      m.lastBearing = v.bearing + pl.yaw;
      m.lastEstimatedDistance = v.distM;
      m.lastSeenTime = sim.time;
      m.confidence = Math.min(1, (m.confidence ?? 0) + 0.4);
      if (v.frac === 'full') m.confidence = Math.min(1, m.confidence + 0.2);
      m.lastApproxPos = [
        pl.pos[0] - Math.sin(m.lastBearing) * v.distM,
        pl.pos[2] - Math.cos(m.lastBearing) * v.distM,
      ];
      bot.memory.targets.set(v.id, m);
    }
    for (const [id, m] of bot.memory.targets) {
      if (!bot.visible.find(v => v.id === id)) {
        // 线性衰减：满置信记忆 ~11s 后归零（与 8s 决策视野同量级）
        m.confidence = Math.max(0, m.confidence - 0.0015);
        if (m.confidence <= 0) bot.memory.targets.delete(id);
      }
    }
    // 声音记忆：固化世界方位（本 tick 的 yaw 即 listenerYawAtHear）
    for (const h of bot.heard) {
      const abs = pl.yaw + h.rel;
      const key = `${h.ts.toFixed(2)}|${h.type}|${h.bucket}`;
      if (bot.memory._keys.has(key)) continue;      // 同一声音事件只记一次
      bot.memory._keys.add(key);
      const d = BUCKET_MID[h.bucket] ?? 20;
      bot.memory.sounds.push({
        key, abs, bucket: h.bucket, ts: h.ts, type: h.type, conf: 0.5,
        point: [pl.pos[0] - Math.sin(abs) * d, pl.pos[2] - Math.cos(abs) * d],
      });
    }
    bot.memory.sounds = bot.memory.sounds
      .filter(s => sim.time - s.ts < SOUND_TTL)
      .slice(-12);
    // 伤害记忆：只有 8 扇区中心方位（damageFrom 已扇区化），同样固化、不存源坐标
    if (damageDir) bot.lastDamage = { abs: damageDir.bearing, sector: damageDir.sector, ts: sim.time };

    // ===== 3. SELECT INTENT =====
    const nearest = nearestThreat(bot, sim.time);
    const curWid = sim.st.player.weapon;
    const curDef = WN.Weapons.DEFS[curWid];
    const needsReload = sim.st.player.mag[curWid] === 0;
    const lowMagLull = curDef ? sim.st.player.mag[curWid] < curDef.mag * 0.8 : false;
    const lowMagCombat = curDef ? sim.st.player.mag[curWid] < curDef.mag * 0.35 : false;
    // 备弹检查（R9 修复：备弹 0 时 startReload 永不完成 → intent 永久卡死在
    // 'reload'——K5 trace 实测卡 133s 不再导航）。干膛先换副武器；全干也要继续行动。
    const reserveCur = curDef ? (sim.st.player.ammo[curDef.ammo] ?? 0) : 0;
    const canReloadCur = reserveCur > 0;
    const otherWid = (sim.st.player.weapons ?? []).find(w2 => w2 !== curWid);
    const otherHasAmmo = otherWid
      ? ((sim.st.player.mag[otherWid] ?? 0) + (sim.st.player.ammo[WN.Weapons.DEFS[otherWid]?.ammo] ?? 0)) > 0
      : false;
    bot._drySwitch = needsReload && !canReloadCur && otherHasAmmo ? otherWid : null;
    const wsCur = sim.weapons[curWid];
    const nearOwnCover = (b, pl2) => b._cover && Math.hypot(b._cover.x - pl2.pos[0], b._cover.z - pl2.pos[2]) < 2.4;
    let threatMemory = [...bot.memory.targets.values()].find(m => (m.confidence ?? 0) > 0.4 && sim.time - (m.lastSeenTime ?? -99) < 6);
    if (!threatMemory && bot.memory.sounds.length) {
      const sLatest = bot.memory.sounds[bot.memory.sounds.length - 1]; // 声源方位（听到瞬间固化的世界点）
      threatMemory = { lastApproxPos: sLatest.point };
    }
    let intent = 'navigate';
    if (pl.hp < 65 && sim.st.player.meds > 0) intent = 'heal';  // R10.9 交战密集化（新增巡逻）→ 更早主动回血
    // R10.8 2v1 被夹击时优先找掩体（真实战术；跑速×2 后攻防节奏变化下 bot 不再无脑对枪）
    else if (nearest && nearest.visible && (bot.visible ?? []).length >= 2 && !nearOwnCover(bot, pl)) intent = 'seekCover';  // 被夹击→掩体；到位后转交战（掩护中还击）
    else if (nearest && nearest.visible) intent = 'engageVisible';
    else if (bot.lastDamage && sim.time - bot.lastDamage.ts < 1.2 && (bot._faceAcc ?? 0) < 1.2) intent = 'faceThreat';
    else if (bot.lastDamage && sim.time - bot.lastDamage.ts > 3 && bot._faceAcc) bot._faceAcc = 0;
    else if (threatMemory && ((needsReload && canReloadCur) || (lowMagCombat && canReloadCur) || pl.hp < 45 || (wsCur && wsCur.reloading > 0))) intent = 'seekCover';
    else if ((needsReload || lowMagLull) && canReloadCur) intent = 'reload';
    else if (latestStimulus(sim, bot, !!plan?.waypoints?.[plan.currentWaypoint])) intent = 'investigate';
    bot.intent = intent;

    // ===== 4. EXECUTE =====
    const inp = idleInputFor(sim, bot);
    // R10.8 跑速×2 后 bot 冲刺会失控（K1 曾甩到 412,411）——bot 恒走（walk 6.8≈旧 run 6.2）
    inp.run = false;
    switch (intent) {
      case 'heal': {
        inp.medEdge = true;
        break;
      }
      case 'engageVisible': {
        // 精确瞄准/开火只可能进入此分支——结构性保证：没有 vision 就没有 fire
        const v = nearest;
        inp.yaw = pl.yaw + v.bearing;
        inp.pitch = (v.pitch ?? Math.atan2(1.15 - 1.55, Math.max(2, v.distM))) - sim.recoil.p;
        inp.ads = true;
        // 人类反应延迟（R7）：LOS 获得后 0.35~0.55s 才首发（瞄准跟踪仍进行）——
        // 零反应 bot 会把 2v1 变成处决（敌 0 次开火机会）
        const rk = 'react:' + v.id;
        if (bot._reactUntil === undefined || bot._reactUntil[rk] === undefined) {
          bot._reactUntil = bot._reactUntil ?? {};
          bot._reactUntil[rk] = sim.time + 0.5 + ((v.id * 7) % 30) / 100; // 0.5~0.79s 人类典型反应+瞄准就位
        }
        if (sim.time < bot._reactUntil[rk]) {
          // 就位阶段：瞄准但不开火
          if (v.distM > 60) { inp.mz = 1; inp.run = false; }  // R10.8 可见即可射；>60m 才推进（15m 追击循环会被飞行单位拖死）
          break;
        }
        inp.fire = true;
        inp.fireEdge = (bot.tickCount % 75 === 0) || sim.st.player.weapon !== 'sg';
        if (!pl.crouch) { inp.crouchEdge = true; bot.crouched = true; }
        const curW = sim.st.player.weapon;
        // 干膛优先换仍有弹药的副武器（R9：备弹 0 曾致 reload 意图永久卡死）；
        // 禁止在副武器可用时切回"弹匣+备弹全干"的主武器
        const reserveOf = (w2) => sim.st.player.ammo[WN.Weapons.DEFS[w2]?.ammo] ?? 0;
        const curDry = sim.st.player.mag[curW] === 0 && reserveOf(curW) === 0;
        if (curDry && bot._drySwitch) {
          inp.switchTo = bot._drySwitch;
        } else if (v.distM < 10 && curW !== 'sg' && sim.st.player.weapons.includes('sg')) inp.switchTo = 'sg';
        else if (v.distM >= 10 && curW !== 'ar' && !(sim.st.player.mag.ar === 0 && reserveOf('ar') === 0)) inp.switchTo = 'ar';
        const ws = sim.weapons[curW];
        if (ws && ws.reloading > 0) { inp.fire = false; inp.mz = -1; }
        else if (sim.st.player.mag[curW] === 0) {
          if (reserveOf(curW) > 0) { inp.reloadEdge = true; inp.fire = false; inp.mz = -1; inp.run = true; }
          else { inp.fire = false; inp.mz = -1; inp.run = true; } // 全干：脱离而非原地空枪
        }
        else if (v.distM > 60) { inp.mz = 1; inp.run = false; }  // R10.8 同上
        else if (!inp.mz) inp.mx = Math.sin(bot.tickCount / 42) * 0.2; // 站桩横向摆动（R10.8 速度×2 → 振幅减半保持绝对横移）
        break;
      }
      case 'faceThreat': {
        bot._faceAcc = (bot._faceAcc ?? 0) + 1 / 60;
        // 受击：转向扇区中心方位；受击脉冲瞬间短促后撤，其余原地扫描
        // （R6 6.2 修复：持续盲退曾把 bot 退进死角——后撤只在 0.8s 受击窗口内发生）
        inp.yaw = pl.yaw + WN.Mx.angDiff(bot.lastDamage.abs, pl.yaw) * 0.45;
        inp.ads = true;
        if (pl.hp < 55 && sim.time - bot.lastDamage.ts < 0.8) { inp.mz = -1; inp.run = true; }
        break;
      }
      case 'reload': {
        // 战术换弹：走向 6-14m 内的静态掩体再换（reposition+cover+reload 一条链）
        // R9 修复（K5 实测）：掩体不可达时旧逻辑只走不换 → intent 永久卡死。
        // 守护：换弹已开始=站定；8s 未走近掩体=放弃掩体原地换。
        const widR = sim.st.player.weapon;
        const defR = WN.Weapons.DEFS[widR];
        const magFull = sim.st.player.mag[widR] >= (defR ? defR.mag : 1);
        bot._rlT = (bot._rlT ?? 0) + 1 / 60;
        if (magFull) { bot._rlCover = null; bot._rlT = 0; break; }
        if (sim.weapons[widR] && sim.weapons[widR].reloading > 0) { bot._rlT = 0; break; } // 换弹中：站定
        if (bot._rlT > 8) {
          // 先前此处清空掩体后马上又选回同一处，导致永久不换弹。
          bot._rlCover = null;
          bot._rlT = 0;
          inp.reloadEdge = true;
          break;
        }
        if (!bot._rlCover) {
          let best = null, bd = 14;
          for (const c of sim.wd.covers) {
            const d = Math.hypot(c.x - pl.pos[0], c.z - pl.pos[2]);
            if (d > 14 || d < 6) continue;
            if (d < bd) { bd = d; best = c; }
          }
          bot._rlCover = best;
          bot._rlT = 0;
        }
        const rc = bot._rlCover;
        if (rc) {
          const d = Math.hypot(rc.x - pl.pos[0], rc.z - pl.pos[2]);
          if (d > 1.5) {
            inp.yaw = pl.yaw + WN.Mx.angDiff(Math.atan2(-(rc.x - pl.pos[0]), -(rc.z - pl.pos[2])), pl.yaw) * 0.4;
            inp.mz = 1; inp.run = true;
          } else {
            inp.reloadEdge = true;
            if (!pl.crouch) { inp.crouchEdge = true; bot.crouched = true; }
            bot.coverEver = true;
          }
        } else {
          inp.reloadEdge = true;
          bot._rlCover = null;
        }
        break;
      }
      case 'seekCover': {
        // K4：利用静态掩体（合法：真人可见的建筑/墙 + 记忆方位，非敌人真值）
        // 撤退途中即补弹（真人边退边换弹，不等到位）——备弹 0 时不空按换弹
        const defC = WN.Weapons.DEFS[sim.st.player.weapon];
        const canRl = (sim.st.player.ammo[defC?.ammo] ?? 0) > 0;
        if (canRl && (needsReload || (defC && sim.st.player.mag[sim.st.player.weapon] < defC.mag * 0.8))) inp.reloadEdge = true;
        else if (!canRl && bot._drySwitch) inp.switchTo = bot._drySwitch;
        const threat = threatMemory;
        const tp = threat ? [threat.lastApproxPos?.[0], threat.lastApproxPos?.[1]] : (bot.lastDamage ? pointFromBearing(pl, bot.lastDamage.abs, 15) : null);
        if (!tp || (tp[0] == null)) { // 无威胁方位 → 原地蹲伏换弹
          if (needsReload && canRl) inp.reloadEdge = true;
          if (!pl.crouch) { inp.crouchEdge = true; bot.crouched = true; }
          break;
        }
        // 选掩体：WN.Cover.pick（R7 PHASE 2 形式化——静态几何 + 真实 LOS 验证 + 可导航）
        if (!bot._cover || sim.time - (bot._coverT ?? 0) > 8) {
          const picked = WN.Cover.pick(sim, pl.pos, tp, { minD: 2, maxD: 16 });  // R10.8 放宽窗口（高速节奏下贴近掩体时机更短）
          bot._cover = picked;
          bot._coverT = sim.time;
          if (picked) {
            bot.lastCoverPoint = [picked.x, picked.z];
            bot.coverEver = true;
            bot.coverHeightClass = picked.cls.heightClass;
          }
        }
        const c = bot._cover;
        if (c) {
          const dx = c.x - pl.pos[0], dz = c.z - pl.pos[2];
          const d = Math.hypot(dx, dz);
          if (d > 1.4) {
            // 面向威胁方向，沿自身前后/左右轴滑向掩体点（视线不离开威胁方向）
            inp.yaw = pl.yaw + WN.Mx.angDiff(Math.atan2(-(tp[0] - pl.pos[0]), -(tp[1] - pl.pos[2])), pl.yaw) * 0.4;
            const fwdX = -Math.sin(pl.yaw), fwdZ = -Math.cos(pl.yaw);
            const rgtX = -fwdZ, rgtZ = fwdX;
            inp.mx = WN.Mx.clamp((dx * rgtX + dz * rgtZ) / d, -1, 1);
            inp.mz = WN.Mx.clamp((dx * fwdX + dz * fwdZ) / d, -1, 1);
            inp.run = true; // 冲刺进掩体（暴露窗口最小化）
          } else {
            // 到达掩体：蹲伏 + 战术换弹（弹匣 <60% 即换——战斗间隙的真人习惯）
            const wid = sim.st.player.weapon;
            const def = WN.Weapons.DEFS[wid];
            const canRl2 = (sim.st.player.ammo[def?.ammo] ?? 0) > 0;
            if (canRl2 && (needsReload || (def && sim.st.player.mag[wid] < def.mag * 0.6))) inp.reloadEdge = true;
            if (!pl.crouch) { inp.crouchEdge = true; bot.crouched = true; }
            bot.coverReached = true;
            bot.coverEver = true;
          }
        } else if (needsReload && (sim.st.player.ammo[WN.Weapons.DEFS[sim.st.player.weapon]?.ammo] ?? 0) > 0) inp.reloadEdge = true;
        break;
      }
      case 'investigate': {
        const stim = latestStimulus(sim, bot, !!plan?.waypoints?.[plan.currentWaypoint]);
        if (stim) {
          const dx = stim.point[0] - pl.pos[0], dz = stim.point[1] - pl.pos[2];
          const d = Math.hypot(dx, dz);
          if (d < STIM_ARRIVE) {
            if (stim.src === 'sound') bot._done = (bot._done ?? new Set()).add(
              bot.memory.sounds.find(s => s.point === stim.point)?.key ?? `${stim.ts}`);
            else for (const [, m] of bot.memory.targets) m.confidence = Math.min(m.confidence, 0.35);
          } else {
            inp.yaw = pl.yaw + WN.Mx.angDiff(Math.atan2(-dx, -dz), pl.yaw) * 0.3;
            inp.ads = true;
            const underFire = bot.lastDamage && sim.time - bot.lastDamage.ts < 3;
            if (underFire && pl.crouch) { inp.crouchEdge = true; bot.crouched = false; } // 受击状态起立突进
            else if (!underFire && !pl.crouch) { inp.crouchEdge = true; bot.crouched = true; }
            inp.mz = 1; inp.run = !!underFire;
          }
        }
        break;
      }
      case 'navigate':
      default: {
        if (pl.crouch) { inp.crouchEdge = true; bot.crouched = false; } // 赶路自动起立
        const wp = plan && plan.waypoints ? plan.waypoints[plan.currentWaypoint] : null;
        if (wp) {
          // R9/K5 修复：交互航点收紧推进半径到 1.3m——交互 prompt 需要 ~2.2m
          // 才出现，旧 2.5m 推进半径让 bot 在 prompt 出现前就跳过目标点
          // （C3 线索因此从未被交互获取，K5 卡 wp=3）
          const advanceR = wp.interact ? 1.3 : 2.5;
          const dW = Math.hypot(wp.x - pl.pos[0], wp.z - pl.pos[2]);
          if (dW < advanceR && plan.currentWaypoint < plan.waypoints.length - 1) {
            plan.currentWaypoint++;
            bot._path = null; bot._navMode = false; bot._wpBest = 1e9; bot._wpStall = 0; bot._wpAgeT = 0;
          }
          const w2 = plan.waypoints[plan.currentWaypoint];
          const isLastWp = plan.currentWaypoint >= plan.waypoints.length - 1;
          const dWp = Math.hypot(w2.x - pl.pos[0], w2.z - pl.pos[2]);
          // 年龄计时器（R6）：航点 25s 未推进且 bot 在 10m 内 = 已尽力抵达 →
          // 无条件推进/到达（绕点检测的窗口会被振荡重置，此计时器不会）。
          // R9/K5：交互航点（任务目标）不适用 25s 跳过——脱困侧移可能耗 15s+，
          // 提前跳过会让 C3 这类线索从未被交互获取（实测踩坑）→ 90s。
          bot._wpAgeT = (bot._wpAgeT ?? 0) + 1 / 60;
          if (dWp < 10 && bot._wpAgeT > (w2.interact ? 90 : 25)) {
            if (isLastWp) bot._wpArrived = true;
            else {
              plan.currentWaypoint++;
              bot._path = null; bot._navMode = false; bot._wpBest = 1e9; bot._wpStall = 0;
            }
            bot._wpAgeT = 0;
          }
          // 位移看门狗（R9/K5）：6s 窗口**净位移** <0.4m = 贴墙磨蹭（此前曾在设施
          // 外墙磨 140s——旧守护只覆盖 dWp<10）。注意必须用净位移而非路径长度
          // （贴墙抖动 ±0.02 会累积出假"移动量"骗过检测——实测踩坑）。
          // 处理：清路径重寻路 + 垂直侧移踢；连续 3 周期仍停滞 → 非交互航点
          // 强制推进（卡死比绕过更糟）；交互航点只侧移不跳过（跳过 = 目标不可达）。
          bot._sdT = (bot._sdT ?? 0) + 1 / 60;
          if (bot._sdPX == null) { bot._sdPX = pl.pos[0]; bot._sdPZ = pl.pos[2]; }
          if (bot._sdT >= 6) {
            const net = Math.hypot(pl.pos[0] - bot._sdPX, pl.pos[2] - bot._sdPZ);
            const stalled = net < 0.4;
            bot._sdPX = pl.pos[0]; bot._sdPZ = pl.pos[2]; bot._sdT = 0;
            if (stalled) {
              bot._stallCycles = (bot._stallCycles ?? 0) + 1;
              bot._path = null; bot._navMode = false; bot._repathT = 0;
              bot._wpStall = 0; bot._navStall = 0; bot._navBest = 1e9;
              bot._kickT = 1.0;
              bot._kickSign = (bot._stallCycles % 2 === 0) ? 1 : -1;
              if (bot._stallCycles >= 3 && !w2.interact && !isLastWp) {
                plan.currentWaypoint++;
                bot._stallCycles = 0; bot._wpAgeT = 0; bot._wpBest = 1e9;
              }
            } else bot._stallCycles = 0;
          }
          // 进度看门狗（R9.2）：6s 净位移会被"侧移踢制造的极限环"骗过——bot 贴墙角
          // 公转（K4/K5 trace 实锤 80s+：每个 6s 窗口都有位移，到航点距离却不再改善）。
          // 以 10s 窗口"到航点距离改善 ≥0.5m"判进退：未改善且不在再入锚点行走中
          // → 清路径 + 强制 nav 网格接管 + 小幅侧移踢。交互航点同样适用（只绕路不跳过）。
          bot._pgT = (bot._pgT ?? 0) + 1 / 60;
          if (bot._pgT >= 10) {
            const improved = dWp < ((bot._pgBest ?? 1e9) - 0.5);
            if (!improved && dWp < 40 && dWp > (w2.interact ? 1.3 : 2.5) && !bot._reanchor) {
              bot._forceNav = true;
              bot._path = null; bot._navMode = false; bot._repathT = 0;
              bot._kickT = 0.8;
              bot._kickSign = ((bot._pgCycles = (bot._pgCycles ?? 0) + 1) % 2 === 0) ? 1 : -1;
            }
            bot._pgBest = Math.min(bot._pgBest ?? 1e9, dWp);
            bot._pgT = 0;
          } else if (dWp < (bot._pgBest ?? 1e9) - 0.5) bot._pgBest = dWp;
          // 绕点检测（R6）：5m 内连续 2 个 1s 窗口未接近 = 已尽力抵达
          bot._wpWinT = (bot._wpWinT ?? 0) + 1 / 60;
          if (bot._wpWinT >= 1.0) {
            const improved = dWp < ((bot._wpBest ?? 1e9) - 0.2);
            bot._wpStall = (dWp < 5 && !improved) ? (bot._wpStall ?? 0) + 1 : 0;
            bot._wpBest = Math.min(bot._wpBest ?? 1e9, dWp);
            bot._wpWinT = 0;
          } else if (dWp < (bot._wpBest ?? 1e9) - 0.2) bot._wpBest = dWp;
          // 最终航点：抵达（<1.6m 或绕点判定）→ 停走 + 交互。
          // R9/K5：交互航点在 prompt 可及（<4m，Interact.find 已验证距离+朝向）
          // 时即停走按 E——S-2 走廊膨胀后仅 1m 宽，1.6m 对齐在实践中常做不到
          if (isLastWp && (dWp < 1.6 || (bot._wpStall >= 2 && dWp < 5) || (w2.interact && sim.prompt && dWp < 4))) {
            if (w2.interact && sim.prompt) inp.interactEdge = true;
            inp.mz = 0; inp.mx = 0;
            applyReflexes(sim, bot, inp, intent);
            return inp;
          }
          // 静态寻路（6.1 合法：nav 网格只含静态几何 = 玩家可见的墙）。
          // 模式：直行可见 → 直走；直走停滞 → nav 路径接管（关闭 avoid）；
          //       路径跟完且直视恢复且已近 → 回直走。（IntegrationBot walkTo 同款）
          const knee = [pl.pos[0], pl.pos[1] + 1.4, pl.pos[2]];
          const directClear = !WN.Collision.losBlocked(sim.world, knee, [w2.x, pl.pos[1] + 1.4, w2.z]);
          bot._repathT = (bot._repathT ?? 0) - 1 / 60;
          // nav 接管仅用于近距精走（dWp<25m）：远途直走+避障（R5 已验证），
          // 远距 2 格平凡路径的贪心步进净速过低
          if ((!directClear && dWp < 25) || (bot._navMode && dWp < 30) || (bot._forceNav && dWp < 25)) {
            if (!bot._path || bot._repathT <= 0) {
              bot._path = WN.Nav.findPath(sim.nav, pl.pos, [w2.x, 0, w2.z]);
              bot._pathI = bot._forceSkip ? Math.min(1, (bot._path?.length ?? 1) - 1) : 0;
              bot._forceSkip = false;
              bot._repathT = 4.0;
            }
          } else { bot._path = null; bot._navMode = false; }
          let tx = w2.x, tz = w2.z;
          if (bot._path && bot._path.length) {
            // 视线被挡 → 沿路径回退到最后一个可达格（R6：漂离路径线后反残迹卡死根源）
            while (bot._pathI > 0 && WN.Collision.losBlocked(sim.world, knee, [bot._path[bot._pathI][0], pl.pos[1] + 1.4, bot._path[bot._pathI][2]])) bot._pathI--;
            // 跳格：接近当前格 且 下一格视线可达 才推进（两个条件缺一不可——
            // R6 教训：无验证跳格切墙角 / nearCur 单条件会跳回阻塞格形成振荡）
            while (bot._pathI < bot._path.length - 1) {
              const cur = bot._path[bot._pathI], nxt = bot._path[bot._pathI + 1];
              const nearCur = Math.hypot(cur[0] - pl.pos[0], cur[2] - pl.pos[2]) < 1.2;
              const lineClear = !WN.Collision.losBlocked(sim.world, knee, [nxt[0], pl.pos[1] + 1.4, nxt[2]]);
              if (lineClear) { bot._pathI++; continue; }
              // 平凡路径（region-target 2 格）：无条件走向替代格——
              // 否则原地绕 own-cell 公转（树挡线时）；滑墙+定期重寻路=贪心步进
              if (nearCur && bot._path.length <= 2) { bot._pathI++; continue; }
              break;
            }
            const pn = bot._path[Math.min(bot._pathI, bot._path.length - 1)];
            tx = pn[0]; tz = pn[2];
            bot._navMode = true;
            if (directClear && dWp < 4) { bot._navMode = false; bot._path = null; }
            // nav 卡死恢复（R6）：仅在接近目标（dWp<8m）时启用——
            // 远途沿折线走时 dWp 改善天然缓慢，误踢会重置路径导致爬行
            bot._navWinT = (bot._navWinT ?? 0) + 1 / 60;
            if (bot._navWinT >= 1.5 && dWp < 12) {
              const improved = dWp < ((bot._navBest ?? 1e9) - 0.5);
              bot._navStall = improved ? 0 : (bot._navStall ?? 0) + 1;
              bot._navBest = Math.min(bot._navBest ?? 1e9, dWp);
              bot._navWinT = 0;
              if (bot._navStall >= 2) {
                // kick 方向 = path[1] 方向（沿路径脱困，而非背向目标顶进口袋深处）
                const p1 = (bot._path && bot._path.length > 1) ? bot._path[1] : null;
                if (p1) {
                  const kx = p1[0] - pl.pos[0], kz = p1[2] - pl.pos[2];
                  const kl = Math.hypot(kx, kz) || 1;
                  bot._kickDir = [kx / kl, kz / kl];
                } else bot._kickDir = null;
                bot._navMode = false; bot._path = null; bot._navStall = 0; bot._navBest = 1e9;
                bot._avoid = null;
                bot._escape = 0.7; // 沿路径方向脱困推进
                bot._repathT = 0.8;
                bot._forceSkip = true; // 重寻路后跳过 path[0]（起点格可能被 reachableWalkable 迁移）
              }
            }
          }
          // 再入锚点（R9/K5）：绕行/侧移可能把 bot 带到设施外——目标在设施内而
          // bot 在外且停滞持续 ≥2 周期时，先回 S-1 门中心（门已开即可穿行）
          // 再继续寻路。锚点必须是门中心：偏外的点会被门框 AABB 卡住（实测踩坑）。
          // 再入锚点（R9/K5）：绕行/侧移可能把 bot 带到设施外——目标在设施内而
          // bot 在外且停滞持续 ≥2 周期时，先回 S-1 门中心（门已开即可穿行）
          // 再继续寻路。锚点必须是门中心：偏外的点会被门框 AABB 卡住（实测踩坑）。
          // R9.2：坐标随地图压缩更新——设施主楼 (300,-32)，S-1 门中心 (300,-25.25)
          const inFac = Math.abs(pl.pos[0] - 300) < 11.3 && pl.pos[2] > -39.5 && pl.pos[2] < -24.0;
          const tgtInFac = Math.abs(w2.x - 300) < 11.3 && w2.z > -39.5 && w2.z < -24.0;
          if ((bot._stallCycles ?? 0) >= 2 && tgtInFac && !inFac) bot._reanchor = { x: 300, z: -25.25 };
          if (bot._reanchor) {
            if (inFac) bot._reanchor = null;
            else { tx = bot._reanchor.x; tz = bot._reanchor.z; }
          }
          // 侧移踢（R9 看门狗）：目标方向垂直侧移 2.5m 脱离贴墙磨蹭
          if (bot._kickT > 0) {
            bot._kickT -= 1 / 60;
            const dxT = tx - pl.pos[0], dzT = tz - pl.pos[2];
            const dl = Math.hypot(dxT, dzT) || 1;
            tx = pl.pos[0] + (-dzT / dl) * bot._kickSign * 2.5;
            tz = pl.pos[2] + (dxT / dl) * bot._kickSign * 2.5;
          }
          inp.yaw = pl.yaw + WN.Mx.angDiff(Math.atan2(-(tx - pl.pos[0]), -(tz - pl.pos[2])), pl.yaw) * 0.4;
          inp.mz = 1;
          inp.run = plan.run !== false;
          // 目标点交互（K5）：计划点带 interact 标志且 prompt 出现 → 走输入管道
          if (w2.interact && sim.prompt) inp.interactEdge = true;
        }
        break;
      }
    }
    applyReflexes(sim, bot, inp, intent);
    advanceAlong(sim, bot, inp);

    // ===== 5. P-BOT TRACE（可选；仅感知输出/记忆/意图/自身输入，无 ground truth）=====
    if (bot.trace) {
      bot.trace.push({
        t: +sim.time.toFixed(2),
        self: [+pl.pos[0].toFixed(2), +pl.pos[2].toFixed(2)], // 自身位置（非 ground truth；H5 白名单外改名避免误伤）
        vision: bot.visible.map(v => ({ id: v.id, bearing: +v.bearing.toFixed(3), pitch: +v.pitch.toFixed(3), distM: v.distM, frac: v.frac })),
        heard: bot.memory.sounds.slice(-3).map(s => ({ abs: +s.abs.toFixed(3), bucket: s.bucket, type: s.type, ts: +s.ts.toFixed(2) })),
        mem: [...bot.memory.targets.values()].map(m => ({ id: m.id, conf: +(m.confidence ?? 0).toFixed(2), bearing: +(m.lastBearing ?? 0).toFixed(3), distM: m.lastEstimatedDistance ?? null })),
        intent,
        input: { yaw: +inp.yaw.toFixed(3), pitch: +inp.pitch.toFixed(3), mx: inp.mx, mz: inp.mz, fire: !!inp.fire },
      });
      if (bot.trace.length > 8000) bot.trace.splice(0, bot.trace.length - 8000);
    }
    return inp;
  }

  // ---- 反射行为（全意图通用，等同真人肌肉记忆）----
  function applyReflexes(sim, bot, inp, intent) {
    const st = sim.st.player;
    // 黑暗自动开手电（自身装备状态，合法）
    if (WN.PP.playerLight(sim) < 0.55 && !st.flashlight) {
      inp.flashEdge = true;
      bot._flashT = (bot._flashT ?? 0) + 1;
      if (bot._flashT > 10) { bot._flashT = 0; } // 防抖：连续多 tick 无效才重试
      else inp.flashEdge = false;
    } else bot._flashT = 0;
    // 门反射：prompt 出现且是可开的门 → interactEdge（走输入管道，不直调 Interact）
    if (sim.prompt && sim.prompt.type === 'door') {
      const dr = sim.prompt.doorRef;
      const open = WN.State.Q.doorOpen(sim.st, dr.id);
      const lockedNoPower = dr.locked === 'power' && !sim.st.facilities.power;
      if (!open && !dr.jammed && !lockedNoPower) inp.interactEdge = true;
    }
  }

  // ---- 停滞检测 + 侧移绕障（用自身位移 = 触觉，合法）----
  // R6 修复：单 tick 位移会被顶墙物理抖动（~0.02-0.03m/tick）淹没，
  // 改用 1s 窗口净位移判定——窗口内净移 <0.25m 而仍在驱动移动 = 真停滞。
  function advanceAlong(sim, bot, inp) {
    const pl = sim.player;
    if (bot._navMode && bot._path) { bot._avoid = null; bot._stallT = 0; return; } // 路径模式下 avoid 让位
    const wantsMove = Math.abs(inp.mx) + Math.abs(inp.mz) > 0.1;
    if (bot._escape > 0) { // 脱困推进：沿 kickDir（世界系→视角系）或默认倒退
      bot._escape -= 1 / 60;
      if (bot._kickDir) {
        const fwd = [-Math.sin(pl.yaw), -Math.cos(pl.yaw)];
        const rgt = [Math.cos(pl.yaw), -Math.sin(pl.yaw)];
        inp.mx = WN.Mx.clamp(bot._kickDir[0] * rgt[0] + bot._kickDir[1] * rgt[1], -1, 1);
        inp.mz = WN.Mx.clamp(bot._kickDir[0] * fwd[0] + bot._kickDir[1] * fwd[1], -1, 1);
        inp.run = true;
      } else { inp.mz = -1; inp.mx = bot._avoidDir ?? 1; inp.run = true; }
      if (bot._escape <= 0) { bot._avoid = null; bot._stallT = 0; bot._winPos = null; bot._kickDir = null; }
      return;
    }
    bot._winT = (bot._winT ?? 0) + 1 / 60;
    if (bot._winT >= 1.0) {
      const win = Math.hypot(pl.pos[0] - (bot._winPos?.[0] ?? pl.pos[0]), pl.pos[2] - (bot._winPos?.[1] ?? pl.pos[2]));
      if (bot._avoid) {
        if (win > 0.5) { bot._avoid = null; bot._stallT = 0; } // 侧移恢复了前进 → 解除
        else if (win < 0.2) { // 绕障中仍停滞 = 墙角 → 换向
          bot._avoid.dir = -bot._avoid.dir;
          bot._avoidDir = bot._avoid.dir;
        }
      } else if (wantsMove && win < 0.25) {
        bot._stallT = (bot._stallT ?? 0) + bot._winT;
        if (bot._stallT > 2.5) { bot._escape = 0.9; bot._stallT = 0; }
        else if (bot._stallT > STALL_SIDE) { bot._avoid = { dir: bot._avoidDir ?? 1 }; }
      } else bot._stallT = 0;
      bot._winPos = [pl.pos[0], pl.pos[2]];
      bot._winT = 0;
    }
    if (bot._avoid) { inp.mx = bot._avoid.dir; inp.mz = 0.25; }
  }

  function nearestThreat(bot, time) {
    let best = null;
    for (const v of bot.visible) {
      if (!best || v.distM < best.distM) best = { ...v, visible: true, confidence: 1 };
    }
    if (best) return best;
    for (const [, m] of bot.memory.targets) {
      if (m.confidence > 0.4 && time - (m.lastSeenTime ?? 0) < 8) {
        if (!best || m.confidence > best.confidence) {
          best = { bearing: m.lastBearing - 0, distM: m.lastEstimatedDistance, confidence: m.confidence, visible: false };
        }
      }
    }
    return best;
  }

  function pointFromBearing(pl, absBearing, dist) {
    return [pl.pos[0] - Math.sin(absBearing) * dist, pl.pos[2] - Math.cos(absBearing) * dist];
  }

  function idleInputFor(sim, bot) {
    return {
      mx: 0, mz: 0, run: false, crouch: false, crouchEdge: false, jump: false,
      ads: false, fire: false, fireEdge: false, reloadEdge: false, interactEdge: false,
      medEdge: false, flashEdge: false, switchTo: null,
      yaw: sim.player.yaw, pitch: sim.player.pitch,
    };
  }

  WN.PerceptionBot = { createMemory, tick, nearestThreat, latestStimulus };
})();
