// ============================================================
// WN.AI — 敌人行为状态机（round 1：武装巡逻兵）
// patrol → suspect → investigate → combat(掩体/走位/点射) → search → patrol
// · 只能通过 Perception 获得信息（无透视）
// · 交战：保持射程带、横向走位、受压找掩体、探身射击、弹尽换弹
// · 友军反应：友军死亡/开火 → 附近单位前往调查；受腹背威胁换位
// · LOD：<160m 全速；160-420m 半秒一次简化；>420m 休眠（状态保留）
// ============================================================
(function () {
  'use strict';
  const WN = (globalThis.WN = globalThis.WN || {});
  const { angDiff, angLerp, dist2d, dist, clamp, lerp, norm, sub } = WN.Mx;

  // ===== 难度档（影响所有玩家；区别在 AI 反应/精度/搜索/协作，不堆 HP）=====
  const DIFF = {
    easy:     { vision: 0.85, acc: 1.3,  burst: 1.35, search: 0.7, react: 1.6, allyDown: 22 },
    standard: { vision: 1.0,  acc: 1.0,  burst: 1.0,  search: 1.0, react: 1.0, allyDown: 30 },
    hard:     { vision: 1.12, acc: 0.82, burst: 0.8,  search: 1.35, react: 0.6, allyDown: 40 },
  };
  WN.Difficulty = {
    DIFF,
    apply(sim, tier) { sim.diffTier = DIFF[tier] ?? DIFF.standard; },
    of(sim) { return sim.diffTier ?? DIFF.standard; },
  };

  const SPD = { walk: 3.4, run: 7.0, combat: 6.4, search: 5.1 };  // R10.9 敌移速×1.6：玩家 12.4 仍占优，但 bot(6.8) 不再被追杀（K1 实测 8.0 会追杀致死）
  const MOVE_R = 0.36, MOVE_H = 1.75;
  const DETECT_ON = 1.0, DETECT_SUS = 0.4;

  function makeEnemy(sp) {
    return {
      // Patrol timing is part of encounter authoring. Keep the existing
      // schedule unless a spawn explicitly supplies a different phase.
      pauseSeed: sp.pauseSeed ?? 0,
      id: sp.id, zone: sp.zone,
      pos: [sp.x, WN.Terrain.height(sp.x, sp.z), sp.z],
      yaw: sp.yaw ?? 0, hp: sp.hp ?? 100, alive: true,
      state: 'patrol', detect: 0, alert: 0,
      patrol: sp.patrol ? sp.patrol.map(p => p.slice()) : null, patrolI: 0,
      home: [sp.x, sp.z],
      lastKnown: null, lastSeenT: -999, lostT: 0,
      path: null, pathI: 0, goal: null, repathT: 0,
      lookYaw: sp.yaw ?? 0, waitT: 0, investigateT: 0,
      burstLeft: 0, fireT: 0, mag: 14, reloadT: 0, suppressed: 0, role: null, moverT: 0,
      cover: null, coverT: 0, peekT: 0, peekPos: null, exposedT: 0,
      strafeDir: 1, strafeT: 0, stimuli: [],
      lodT: 0, lod: 'full', searchT: 0, probes: 0, responseDelay: sp.responseDelay ?? 0, delayT: 0,
      muzzleT: 0, hitFlash: 0, deathT: 0, pose: 'stand',
      kx: 0, kz: 0, staggerT: 0,   // R14 击退冲量/踉跄（运行态，不进存档）
      pauseT: 0,
      moveVelocity: [0, 0],
      alt: 0, bombsLeft: 0, bombCd: 0, rocketCd: 0,  // R10.7 飞行高度/特殊武器
    };
  }

  function setGoal(e, x, z) {
    if (e.goal && Math.hypot(e.goal[0] - x, e.goal[1] - z) < 2 && e.path) return;
    e.goal = [x, z];
    e.path = WN.Nav.findPath(sim_(e).nav, e.pos, [x, 0, z]);
    e.pathI = 0;
  }
  // sim 反查（闭包注册）
  let _sim = null;
  function sim_(e) { return _sim; }
  function bindSim(sim) { _sim = sim; }

  // 敌人开门：走到未锁门前 2.8m 内自动打开（锁死/无电门除外）
  function tryOpenDoorsFor(sim, e) {
    for (const dr of sim.wd.doors) {
      if (dr.jammed || dr.locked) continue;
      if (WN.State.Q.doorOpen(sim.st, dr.id)) continue;
      const dcx = (dr.min[0] + dr.max[0]) / 2, dcz = (dr.min[2] + dr.max[2]) / 2;
      if (Math.hypot(dcx - e.pos[0], dcz - e.pos[2]) < 2.8) {
        sim.st.doors[dr.id] = true;
        sim.events.push({ type: 'door', id: dr.id, open: true });
        sim.emitSound([dcx, 0, dcz], 'door', 22, { byPlayer: false });
        return true;
      }
    }
    return false;
  }

  // ---- 移动执行：沿路径（带卡死检测 → 自动重寻路）----
  function moveAlong(sim, e, speed, dt) {
    while (e.path && e.pathI < e.path.length && Math.hypot(e.path[e.pathI][0] - e.pos[0], e.path[e.pathI][2] - e.pos[2]) < .6) e.pathI++;
    if (!e.path || e.pathI >= e.path.length) {
      e.moving = 0; e.moveVelocity = [0, 0]; return true;
    }
    const wp = e.path[e.pathI];
    const dx = wp[0] - e.pos[0], dz = wp[2] - e.pos[2];
    const d = Math.hypot(dx, dz);
    const px0 = e.pos[0], pz0 = e.pos[2];
    // Limit acceleration and cornering; a direction change no longer teleports
    // a full-speed character sideways between two navigation cells.
    const velocity = e.moveVelocity ?? (e.moveVelocity = [0, 0]);
    const terminal = e.pathI === e.path.length - 1;
    const desiredSpeed = terminal ? Math.min(speed, Math.sqrt(Math.max(0, d - .35) * 24)) : speed;
    const dvx = dx / d * desiredSpeed - velocity[0], dvz = dz / d * desiredSpeed - velocity[1];
    const change = Math.hypot(dvx, dvz), limit = 12 * dt;
    // Flight follows its own path velocity. Applying biped acceleration to
    // drones changes their interception/bomb timing and regional difficulty.
    const blend = e.id.startsWith('e_t') ? 1 : change > limit ? limit / change : 1;
    const vx = velocity[0] += dvx * blend, vz = velocity[1] += dvz * blend;
    const mv = WN.Collision.moveEntity(sim.world, e.pos, vx * dt, vz * dt, MOVE_R, MOVE_H);
    e.pos[0] = mv.pos[0]; e.pos[2] = mv.pos[2];
    e.pos[1] = WN.Terrain.height(e.pos[0], e.pos[2]);
    e.lookYaw = angLerp(e.lookYaw, Math.atan2(-vx, -vz), Math.min(1, dt * 8));
    e.yaw = e.lookYaw;
    const moved = Math.hypot(e.pos[0] - px0, e.pos[2] - pz0);
    velocity[0] = (e.pos[0] - px0) / Math.max(dt, 1e-4);
    velocity[1] = (e.pos[2] - pz0) / Math.max(dt, 1e-4);
    // 动画与脚步用实际位移；撞墙或寻路卡住时不再原地跑步/滑步。
    e.moving = moved / Math.max(dt, 1e-4);
    // 敌人脚步声（走/跑不同半径；玩家与 bot 的听觉信息源）
    e.stepAcc = (e.stepAcc ?? 0) + moved;
    if (e.stepAcc >= 2.2) {
      e.stepAcc = 0;
      sim.emitSound(e.pos, 'estep', speed > 3 ? 11 : 6, { byPlayer: false });
    }
    // 卡死：有路径但 1.2s 无位移 → 丢弃路径重寻
    if (moved < 0.02) {
      e.stuckT = (e.stuckT ?? 0) + dt;
      if (e.stuckT > 1.2) { e.path = null; e.stuckT = 0; }
    } else e.stuckT = 0;
    return false;
  }

  function faceTowards(e, x, z, dt, rate = 4) {
    const ty = Math.atan2(-(x - e.pos[0]), -(z - e.pos[2]));
    e.lookYaw = angLerp(e.lookYaw, ty, Math.min(1, dt * rate));
    e.yaw = e.lookYaw;
  }

  // ---- 掩体搜索：能挡住对方视线、离自己近 ----
  function findCover(sim, e, threat) {
    let best = null, bs = 1e9;
    for (const c of sim.wd.covers) {
      const dme = Math.hypot(c.x - e.pos[0], c.z - e.pos[2]);
      if (dme > 22) continue;
      const dmt = Math.hypot(c.x - threat[0], c.z - threat[2]);
      if (dmt < 6) continue;
      // 从掩体点(半蹲眼高1.1)看不到威胁 → 合格
      const blocked = WN.Collision.losBlocked(sim.world, [c.x, c.y + 1.1, c.z], [threat[0], threat[1] + 1.2, threat[2]]);
      if (!blocked) continue;
      const s = dme + (c.nx * (c.x - threat[0]) + c.nz * (c.z - threat[2])) * 0.5;
      if (s < bs) { bs = s; best = c; }
    }
    return best;
  }

  // ---- 开火 ----
  function tryFire(sim, e, dt) {
    if (e.reloadT > 0) { e.reloadT -= dt; if (e.reloadT <= 0) e.mag = 14; return false; }
    if (e.fireT > 0) { e.fireT -= dt; return false; }
    if (e.burstLeft > 0) {
      e.burstLeft--;
      if (e.burstLeft === 0) {
        // 点射间歇：长点射后停顿，给对方脱离/反打窗口
        e.fireT = (1.2 + sim.rng('ai')() * 1.2) * WN.Difficulty.of(sim).burst;
      } else {
        e.fireT = 0.14;
      }
      fireShot(sim, e);
      return true;
    }
    return false;
  }

  function fireShot(sim, e) {
    const pl = sim.player;
    const eye = [e.pos[0], e.pos[1] + 1.42 + (e.alt || 0), e.pos[2]];
    const aim = [pl.pos[0], pl.pos[1] + 1.0 - pl.crouchAmt * 0.3, pl.pos[2]];
    const base = norm(sub(aim, eye));
    const d = dist(eye, aim);
    const plSpeed = Math.hypot(pl.vel[0], pl.vel[2]);
    let err = (1.55 + d * 0.03 + plSpeed * 0.4 + (pl.crouchAmt > 0.5 ? -0.1 : 0)) * WN.Difficulty.of(sim).acc;
    err += (1 - sim.wx.p.aiVis) * 1.4; // 风雪/黑暗影响敌人准头（断电设施守方显著失准）
    if (e.suppressed > 0) err *= 1.35; // R7：被压制时失准（可感知的压制反馈）
    const rng = sim.rng('ai');
    const g1 = rng() + rng() - 1, g2 = rng() + rng() - 1;
    const yawE = Math.atan2(-base[0], -base[2]);
    const pitch0 = Math.asin(clamp(base[1], -1, 1));
    const yaw = yawE + g1 * err * Math.PI / 180;
    const pitch = pitch0 + g2 * err * Math.PI / 180;
    const dir = WN.Mx.dirFrom(yaw, pitch);
    // 火力线规避：友军贴近射线 15° 内时不开火（防误伤+自然降低 2v1 集火密度）
    for (const ally of sim.enemies) {
      if (ally === e || !ally.alive) continue;
      const toA = [ally.pos[0] - eye[0], 0, ally.pos[2] - eye[2]];
      const dA = Math.hypot(toA[0], toA[2]);
      if (dA < 2 || dA > 40) continue;
      const along = (toA[0] * dir[0] + toA[2] * dir[2]) / (dA || 1);
      if (along > 0.966) { // ~15°
        e.mag++;
        return false;
      }
    }
    e.mag--;
    e.muzzleT = 0.06;
    sim.events.push({ type: 'enemyMuzzle', id: e.id, pos: eye.slice() });
    sim.emitSound(e.pos, 'eshot', 80, { byPlayer: false });  // R10.9 130→80：全图磁化会导致任意交战演变为全区围攻
    WN.Ballistics.resolveShot(sim, { team: 'hostile', id: e.id }, eye, dir, { dmg: 11, falloff: [25, 70, 0.5] });
    if (e.mag <= 0) {
      e.reloadT = 2.6;
      sim.emitSound(e.pos, 'reload', 14, { byPlayer: false });
    }
  }

  function startBurst(sim, e) {
    if (e.staggerT > 0) return;   // R14 踉跄中不开新点射（受击打断射击节奏）
    e.burstLeft = 2 + Math.floor(sim.rng('ai')() * 3); // 2-4
    e.fireT = 0.12;
  }

  // ---- 完整 tick（<160m）----
  function tickFull(sim, e, dt) {
    const pl = sim.player;
    const now = sim.st.tMin * 60;
    e.moving = 0;
    e.hitFlash = Math.max(0, e.hitFlash - dt * 4);
    e.muzzleT = Math.max(0, e.muzzleT - dt);

    // 感知
    const vis = WN.Perception.vision(sim, e);
    if (vis.visible) {
      // 交战中重新目视（丢失>2s）→ 需要重新瞄准
      if (e.state === 'combat' && e.lostT > 2 && e.aimResetT !== sim.time) {
        e.fireT = Math.max(e.fireT, 0.45 + sim.rng('ai')() * 0.35);
        e.aimResetT = sim.time;
      }
      e.detect = Math.min(1.2, e.detect + vis.rate * dt);
      e.lastKnown = [pl.pos[0], pl.pos[1], pl.pos[2]];
      e.lastSeenT = now;
      e.lostT = 0;
    } else {
      e.detect = Math.max(0, e.detect - 0.2 * dt);
      if (now - e.lastSeenT < 9998) e.lostT += dt;
    }

    // 纵深守卫：首次听到刺激后武装计时，responseDelay 秒内忽略 loud 刺激（无条件走表）
    if (e.responseDelay > 0) {
      if (e.stimuli.some(st => st.loud)) e.delayArmed = true;
      e.stimuli = e.stimuli.filter(st => !st.loud);
    }
    if (e.delayArmed) {
      e.delayT = (e.delayT ?? 0) + dt;
      if (e.delayT >= (e.responseDelay || 0)) { e.responseDelay = 0; e.delayArmed = false; }
    }
    while (e.stimuli.length) {
      const st = e.stimuli.shift();
      if (e.state === 'combat') {
        // R9.8：新证据必须更新 lastKnown——旧写法 || 保留首个已知点，AI 对后续
        // 声源视而不见（G4 评审基准实测：证据更新判定失败）
        if (st.loud && st.pos) e.lastKnown = st.pos.slice();
        continue;
      }
      if (st.loud) { // 枪声/警报/呼喊 → 直接前往调查
        e.state = 'investigate';
        e.detect = Math.max(e.detect, 0.5);
        e.lastKnown = st.pos.slice();
        e.investigateT = 0;
        setGoal(e, st.pos[0] + (sim.rng('ai')() - 0.5) * 5, st.pos[2] + (sim.rng('ai')() - 0.5) * 5);
      } else if (st.type === 'step' || st.type === 'door' || st.type === 'land') {
        if (e.state === 'patrol' || e.state === 'hold') {
          e.state = 'suspect'; e.waitT = 1.4;
          e.lookAt = st.pos.slice();
        } else if (e.state === 'suspect') {
          e.lookAt = st.pos.slice(); e.waitT = Math.max(e.waitT, 1.0);
        }
      }
    }

    // ---- 状态机 ----
    if (e.state !== 'combat') tryOpenDoorsFor(sim, e);
    switch (e.state) {
      case 'patrol': {
        e.pose = 'stand';
        if (e.detect >= DETECT_ON) { enterCombat(sim, e); break; }
        if (e.detect >= DETECT_SUS) { e.state = 'suspect'; e.waitT = 1.2; break; }
        if (e.patrol) {
          // R17.2 巡逻驻留：到点停步环视 1.6~4.4s（用户：敌人不停移动没有停下时刻）
          // R17.4 环视改正弦摆动（单向匀速旋转=每 12.5s 扫一圈的探照灯，
          // 潜行反复被打断且 e2e 战斗预算爆掉）
          if (e.pauseT > 0) {
            e.pauseT -= dt;
            e.moving = 0;
            const ph = (e.pauseSeed + e.patrolI * 61) % 628 / 100;
            e.lookYaw = e.pauseBaseYaw + Math.sin(ph + (1 - e.pauseT) * 1.9) * 0.85;
            e.yaw = e.lookYaw;
            break;
          }
          const wp = e.patrol[e.patrolI % e.patrol.length];
          setGoal(e, wp[0], wp[1]);
          if (moveAlong(sim, e, SPD.walk, dt)) {
            e.patrolI++;
            e.pauseT = 1.6 + ((e.pauseSeed + e.patrolI * 37) % 29) / 29 * 2.8;
            e.pauseBaseYaw = e.lookYaw;
          }
        } else {
          // 静态哨：缓慢环视
          e.lookYaw += dt * 0.4;
          e.yaw = e.lookYaw;
        }
        break;
      }
      case 'hold': {
        if (e.detect >= DETECT_ON) { enterCombat(sim, e); break; }
        e.lookYaw += dt * 0.5; e.yaw = e.lookYaw;
        break;
      }
      case 'suspect': {
        if (e.detect >= DETECT_ON) { enterCombat(sim, e); break; }
        if (e.lookAt) faceTowards(e, e.lookAt[0], e.lookAt[2], dt, 5);
        e.waitT -= dt;
        if (e.waitT <= 0) {
          if (e.detect > 0.15 || e.lastKnown) {
            e.state = 'investigate'; e.investigateT = 0;
            const lk = e.lastKnown || e.lookAt;
            setGoal(e, lk[0], lk[2]);
          } else e.state = e.patrol ? 'patrol' : 'hold';
        }
        break;
      }
      case 'investigate': {
        if (e.detect >= DETECT_ON) { enterCombat(sim, e); break; }
        const done = moveAlong(sim, e, SPD.run * 0.8, dt);
        if (done) {
          e.investigateT += dt;
          e.lookYaw += dt * 1.1; e.yaw = e.lookYaw; // 环视
          if (e.investigateT > 3.5) {
            e.state = 'search'; e.searchT = 0; e.probes = 0;
          }
        }
        break;
      }
      case 'search': {
        if (e.detect >= DETECT_ON) { enterCombat(sim, e); break; }
        e.searchT += dt;
        if (e.pauseT > 0) {
          // R17.2 探查点驻留环视
          e.pauseT -= dt;
          e.moving = 0;
          e.lookYaw += dt * 0.8;
          e.yaw = e.lookYaw;
          break;
        }
        const lk = e.lastKnown;
        if (lk && dist2d(e.pos, lk) > 4 && e.probes === 0) {
          setGoal(e, lk[0], lk[2]);
          moveAlong(sim, e, SPD.search, dt);
        } else {
          // 就近随机探查 2 点后放弃
          if (!e.path || e.pathI >= e.path.length) {
            if (e.probes >= 2 || e.searchT > 26) { e.state = e.patrol ? 'patrol' : 'hold'; e.detect = 0; break; }
            e.probes++;
          e.pauseT = 1 + ((e.pauseSeed + e.probes * 53) % 17) / 17 * 1.4;
            const a = sim.rng('ai')() * Math.PI * 2;
            const rr = 8 + sim.rng('ai')() * 10;
            const base = lk || e.pos;
            setGoal(e, base[0] + Math.cos(a) * rr, base[2] + Math.sin(a) * rr);
          }
          moveAlong(sim, e, SPD.search, dt);
        }
        break;
      }
      case 'combat': tickCombat(sim, e, dt, vis); break;
      case 'flee': {
        const done = moveAlong(sim, e, SPD.run, dt);
        if (e.detect >= DETECT_ON && vis.d < 25) enterCombat(sim, e);
        else if (done) { e.state = 'hold'; }
        break;
      }
    }
    e.alert = Math.max(0, e.alert - dt / 120);
    // 角度规整（防数值漂移；功能上 angDiff 已兼容，但快照可读性更好）
    if (e.yaw > Math.PI || e.yaw < -Math.PI) {
      e.yaw = ((e.yaw + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
      e.lookYaw = e.yaw;
    }
  }

  function enterCombat(sim, e) {
    if (e.state === 'combat') return;
    e.state = 'combat';
    e.exposedT = 0; e.coverT = 0; e.peekT = 0; e.cover = null;
    // R10.7 特殊武器弹药：无人机每场交战 2 颗炸弹；重装火箭冷却就绪
    if (e.id.startsWith('e_t')) { e.bombsLeft = 2; e.bombCd = 1.4; }
    if (e.id.startsWith('e_c') || e.id.startsWith('e_x')) e.rocketCd = Math.max(e.rocketCd ?? 0, 3.5);
    // 反应时间：发现→首发延迟，杜绝"瞬狙"
    e.fireT = Math.max(e.fireT, 0.4 + sim.rng('ai')() * 0.4);
    // 呼喊：友军得知玩家位置（声音传播，情报=呼喊者的lastKnown）
    sim.emitSound(e.pos, 'shout', 60, { byPlayer: false, share: e.lastKnown ?? null });
    sim.onEnemyAlert(e);
  }

  // ---- R7 PHASE 4：最小 squad 协同（ANCHOR/MOVER）----
  // 共享状态仅限：lastKnownPlayerArea（锚手看见时更新）+ 角色分配。零透视。
  function squadOf(sim, e) {
    sim.squads = sim.squads ?? {};
    const sq = sim.squads[e.zone] ?? (sim.squads[e.zone] = { anchorId: null, swapT: -99, lastKnown: null, lastKnownT: -99 });
    return sq;
  }

  function squadSync(sim, e, vis) {
    const sq = squadOf(sim, e);
    const members = sim.enemies.filter(x => x.alive && x.zone === e.zone && x.state === 'combat');
    if (members.length >= 2) {
      // 锚手 = 最低 id（确定性）；每 14s 换防
      const ids = members.map(m => m.id).sort();
      if (!sq.anchorId || !ids.includes(sq.anchorId) || sim.time - sq.swapT > 14) {
        sq.anchorId = ids[0];
        sq.swapT = sim.time;
      }
      e.role = e.id === sq.anchorId ? 'ANCHOR' : 'MOVER';
      // 有限共享：锚手当前可见时，其 lastKnown 作为 squad 区域情报
      const anchor = members.find(m => m.id === sq.anchorId);
      if (anchor && anchor.lastKnown && WN.Perception.vision(sim, anchor).visible) {
        sq.lastKnown = anchor.lastKnown.slice();
        sq.lastKnownT = sim.time;
      }
    } else {
      e.role = e.role ?? null;
    }
    return sq;
  }

  // MOVER 换位：绕玩家取 ±55~75° 侧位（nav 可达验证），周期性执行
  function moverFlank(sim, e, sq, dt) {
    e.moverT = (e.moverT ?? 0) - dt;
    if (e.moverT > 0 || !sq.lastKnown) return;
    const pl = sim.player;
    // 以玩家→锚手方位为基准，取 ±60° 侧向、9-12m 半径的包抄点
    const anchor = sim.enemies.find(x => x.alive && x.id === sq.anchorId);
    if (!anchor) return;
    const ax = anchor.pos[0] - pl.pos[0], az = anchor.pos[2] - pl.pos[2];
    const base = Math.atan2(az, ax);
    const side = (e.id.charCodeAt(e.id.length - 1) % 2) ? 1 : -1;
    const a = base + side * (55 + (sim.rng('ai')() * 20)) * Math.PI / 180;
    const r = 9 + sim.rng('ai')() * 3;
    const fx = pl.pos[0] + Math.cos(a) * r, fz = pl.pos[2] + Math.sin(a) * r;
    // 拐点须 nav 可走
    if (WN.Nav.walkable(sim.nav, WN.Nav.idx(fx, fz))) {
      setGoal(e, fx, fz);
      e.moverT = 4 + sim.rng('ai')() * 3;
      sim.events.push({ type: 'squadEvent', kind: 'push', id: e.id, detail: 'flank-move' });
    } else e.moverT = 1.5;
  }

  function tickCombat(sim, e, dt, vis) {
    const pl = sim.player;
    const now = sim.st.tMin * 60;
    const d = vis.d ?? dist2d(e.pos, pl.pos);
    // squad 角色同步 + MOVER 包抄 + 压制衰减（R7 PHASE 4）
    const sq = squadSync(sim, e, vis);
    if (e.suppressed > 0) {
      e.suppressed -= dt;
      e.fireT = Math.max(e.fireT, 0.35); // 被压制：点射延迟
    }
    if (e.role === 'MOVER' && vis.visible && squadOf(sim, e).lastKnown) moverFlank(sim, e, sq, dt);

    // 长时间失去目标 → 搜索
    if (!vis.visible && e.lostT > 6) {
      e.state = 'search'; e.searchT = 0; e.probes = 0;
      return;
    }

    // 撤退判定
    const squadAlive = sim.enemies.filter(x => x.alive && x.zone === e.zone).length;
    if (e.hp < 35 && squadAlive === 1 && !e.fledTried) {
      e.fledTried = true;
      const z = sim.zones.find(z => z.id === e.zone);
      if (z) {
        const ax = e.pos[0] - pl.pos[0], az = e.pos[2] - pl.pos[2];
        const L = Math.hypot(ax, az) || 1;
        setGoal(e, e.pos[0] + ax / L * 40, e.pos[2] + az / L * 40);
        e.state = 'flee';
        sim.events.push({ type: 'squadEvent', kind: 'retreat', id: e.id });
        return;
      }
    }

    // 掩体逻辑：受伤/换弹/暴露过久 → 找掩体（搜索节流 1s，防止无掩野区每 tick 全扫 216 射线）
    if (e.reloadT > 0 || e.hp < 60 || e.exposedT > 3.2) {
      if (!e.cover) {
        e.coverSearchT = (e.coverSearchT ?? 0) - dt;
        if (e.coverSearchT <= 0) {
          e.coverSearchT = 1.0;
          const c = findCover(sim, e, pl.pos);
          if (c) { e.cover = c; setGoal(e, c.x, c.z); e.coverT = 0; }
        }
      }
    }
    if (e.cover) {
      e.coverT += dt;
      const atCover = dist2d(e.pos, e.cover) < 1.2;
      if (atCover) {
        e.exposedT = 0;
        faceTowards(e, pl.pos[0], pl.pos[2], dt, 6);
        // 探身射击窗口
        if (e.reloadT <= 0 && e.peekT <= 0 && vis.visible !== undefined) {
          e.peekT = 1.1 + sim.rng('ai')() * 1.4;
          // 探身点：垂直于掩体朝向玩家侧
          const px = e.cover.x + (e.cover.nx === 0 ? (sim.rng('ai')() < 0.5 ? 1.4 : -1.4) : e.cover.nx * 1.4);
          const pz = e.cover.z + (e.cover.nz === 0 ? (sim.rng('ai')() < 0.5 ? 1.4 : -1.4) : e.cover.nz * 1.4);
          e.peekPos = [px, pz];
        }
        if (e.peekT > 0) {
          e.peekT -= dt;
          if (e.peekPos) {
            const mv = WN.Collision.moveEntity(sim.world, e.pos,
              (e.peekPos[0] - e.pos[0]) * 3 * dt, (e.peekPos[1] - e.pos[2]) * 3 * dt, MOVE_R, MOVE_H);
            e.pos[0] = mv.pos[0]; e.pos[2] = mv.pos[2];
            if (vis.visible && e.reloadT <= 0 && e.burstLeft === 0 && e.fireT <= 0) startBurst(sim, e);
            tryFire(sim, e, dt);
          }
          if (e.peekT <= 0) { e.peekPos = null; e.coverT = 0; if (sim.rng('ai')() < 0.4) e.cover = null; } // 换位
        }
        tryFire(sim, e, dt); // 空隙也可能探射
        return;
      } else {
        moveAlong(sim, e, SPD.combat, dt);
        if (e.reloadT <= 0 && vis.visible && e.burstLeft === 0 && e.fireT <= 0 && sim.rng('ai')() < dt * 1.5) startBurst(sim, e);
        tryFire(sim, e, dt);
        return;
      }
    }

    // 无掩体：射程带控制 + 横向走位
    e.exposedT = vis.visible ? e.exposedT + dt : Math.max(0, e.exposedT - dt * 0.5);
    // R17.2 停-打节奏：点射进行中站定射击（打完的间歇才走位）——
    // 旧版边走位边开火 = 永不停步（用户：敌人不停移动）
    if (e.burstLeft > 0) {
      faceTowards(e, pl.pos[0], pl.pos[2], dt, 7);
      tryFire(sim, e, dt);
      return;
    }
    e.strafeT -= dt;
    if (e.strafeT <= 0) { e.strafeDir = sim.rng('ai')() < 0.5 ? -1 : 1; e.strafeT = 1.2 + sim.rng('ai')() * 1.6; }
    let mx = 0, mz = 0;
    const toP = norm([pl.pos[0] - e.pos[0], 0, pl.pos[2] - e.pos[2]]);
    if (d > 55) { mx = toP[0]; mz = toP[2]; }
    else if (d < 12) { mx = -toP[0]; mz = -toP[2]; }
    // 横向
    mx += -toP[2] * e.strafeDir * 0.8; mz += toP[0] * e.strafeDir * 0.8;
    const L = Math.hypot(mx, mz) || 1;
    const sp = SPD.combat;
    const mv = WN.Collision.moveEntity(sim.world, e.pos, mx / L * sp * dt, mz / L * sp * dt, MOVE_R, MOVE_H);
    if (mv.hitX && mv.hitZ) { e.strafeDir *= -1; }
    e.pos[0] = mv.pos[0]; e.pos[2] = mv.pos[2];
    e.pos[1] = WN.Terrain.height(e.pos[0], e.pos[2]);
    faceTowards(e, pl.pos[0], pl.pos[2], dt, 7);
    if (vis.visible && e.reloadT <= 0) {
      if (e.burstLeft === 0 && e.fireT <= 0) startBurst(sim, e);
    }
    tryFire(sim, e, dt);
  }

  // R10.7 特殊武器（战斗中）：无人机投弹 / 重装火箭
  function specialWeapons(sim, e, dt, d) {
    if (e.id.startsWith('e_t')) {
      e.bombCd = (e.bombCd ?? 0) - dt;
      if (e.bombsLeft > 0 && e.bombCd <= 0 && d < 16 && (e.alt || 0) > 5) {
        e.bombsLeft--;
        e.bombCd = 2.8;
        WN.Projectiles.spawnBomb(sim, e);
      }
    } else if (e.id.startsWith('e_c') || e.id.startsWith('e_x')) {
      e.rocketCd = (e.rocketCd ?? 0) - dt;
      if (e.rocketCd <= 0 && d > 5 && d < 70) {
        e.rocketCd = 6.5 + sim.rng('ai')() * 3;
        WN.Projectiles.spawnRocket(sim, e);
      }
    }
  }

  // ---- 简化 tick（160-420m，0.5s 一次）----
  function tickFar(sim, e, dt2) {
    if (e.state === 'combat') { e.state = e.lastKnown ? 'search' : 'patrol'; e.cover = null; }
    if (e.patrol && (e.state === 'patrol')) {
      e.patrolI++;
      const wp = e.patrol[e.patrolI % e.patrol.length];
      // 直接位移（远处不做精细碰撞；世界仍在运转）
      const dx = wp[0] - e.pos[0], dz = wp[1] - e.pos[2];
      const L = Math.hypot(dx, dz);
      if (L > 2) {
        const step = Math.min(L, SPD.walk * dt2);
        const nx = e.pos[0] + dx / L * step, nz = e.pos[2] + dz / L * step;
        if (!WN.Collision.horizBlocked(sim.world, nx, nz, e.pos[1], e.pos[1] + 1.7, MOVE_R)) {
          e.pos[0] = nx; e.pos[2] = nz; e.pos[1] = WN.Terrain.height(nx, nz);
        } else e.patrolI++;
      }
    }
    e.detect = Math.max(0, e.detect - 0.1);
  }

  function tick(sim, e, dt) {
    if (!e.alive) {
      e.deathT += dt;
      if (e.alt > 0) e.alt = Math.max(0, e.alt - dt * 10);  // 击落坠落
      return;
    }
    // R10.7 无人机飞行高度（e_t*）：爬升到 8.6±0.8m 悬停；地面单位恒 0
    if (e.id.startsWith('e_t')) {
      const target = 8.6 + Math.sin(sim.time * 0.6 + e.pos[0] * 0.13 + e.pos[2] * 0.07) * 0.8;
      e.alt += (target - e.alt) * Math.min(1, dt * 0.9);
    } else if (e.alt) e.alt = 0;
    const dp = dist2d(e.pos, sim.player.pos);
    if (dp > 420) { e.lod = 'dormant'; return; }
    if (dp > 160) {
      e.lod = 'far';
      e.lodT += dt;
      if (e.lodT >= 0.5) { tickFar(sim, e, e.lodT); e.lodT = 0; }
      return;
    }
    e.lod = 'full';
    // R14 击退冲量积分（带碰撞；指数衰减 ~8/s）+ 踉跄计时
    if (e.kx || e.kz) {
      const mv = WN.Collision.moveEntity(sim.world, e.pos, e.kx * dt, e.kz * dt, MOVE_R, MOVE_H);
      e.pos[0] = mv.pos[0]; e.pos[2] = mv.pos[2];
      const decay = Math.max(0, 1 - dt * 8);
      e.kx *= decay; e.kz *= decay;
      if (Math.abs(e.kx) < 0.01 && Math.abs(e.kz) < 0.01) { e.kx = 0; e.kz = 0; }
    }
    if (e.staggerT > 0) e.staggerT = Math.max(0, e.staggerT - dt);
    if (e.state === 'combat') specialWeapons(sim, e, dt, dist2d(e.pos, sim.player.pos));
    tickFull(sim, e, dt);
  }

  // ---- 序列化（存档快照）----
  function toSave(e) {
    return {
      id: e.id, zone: e.zone, x: e.pos[0], y: e.pos[1], z: e.pos[2],
      yaw: e.yaw, hp: e.hp, alive: e.alive, state: e.state,
      patrol: e.patrol, patrolI: e.patrolI, mag: e.mag,
    };
  }
  function fromSave(s) {
    const sp = { id: s.id, zone: s.zone, x: s.x, z: s.z, yaw: s.yaw, patrol: s.patrol };
    const e = makeEnemy(sp);
    e.pos = [s.x, s.y, s.z];
    e.yaw = s.yaw; e.lookYaw = s.yaw;
    e.hp = s.hp; e.alive = s.alive; e.state = s.alive ? (s.state === 'combat' ? 'search' : s.state) : 'patrol';
    e.patrolI = s.patrolI ?? 0; e.mag = s.mag ?? 14;
    return e;
  }

  WN.AI = { makeEnemy, tick, bindSim, toSave, fromSave, enterCombat, SPD, MOVE_R };
})();
