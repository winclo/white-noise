// ============================================================
// WN.PlayerSim — 第一人称移动模拟（重量感来自加速度/摩擦/落地，
// 不靠镜头乱晃）。固定步长运行；footstep 产生可被 AI 听到的声音事件。
// ============================================================
(function () {
  'use strict';
  const WN = (globalThis.WN = globalThis.WN || {});
  const { clamp, dirFrom } = WN.Mx;

  const SPEED = { walk: 6.8, run: 12.4, crouch: 3.4 };  // R10.8 用户要求：跑速 ×2
  const SLED = { speed: 24.8, acc: 16 };  // R10.9 雪橇：比跑步再快 1 倍；低加速=漂移感
  const INDOOR = { x: 300, z: -37, hw: 12, hz: 16 };  // K-7 站体矩形（室内禁雪橇）
  const ACC_G = 42, ACC_A = 9, FRICTION = 10;
  const JUMP_V = 5.1, GRAV = 15.5;
  const EYE = { stand: 1.62, crouch: 0.98 };
  const CAP = { stand: 1.78, crouch: 1.08 };
  const RADIUS = 0.38;
  const STEP = { walk: 2.0, run: 2.4, crouch: 2.6 };

  function create(st) {
    const p = st.player;
    return {
      pos: [p.x, p.y, p.z], vel: [0, 0, 0],
      yaw: p.yaw, pitch: p.pitch,
      hp: p.hp, crouch: !!p.crouch, crouchAmt: p.crouch ? 1 : 0,
      onGround: true, stepAcc: 0,
      landVel: 0, dead: false,
    };
  }

  // input: {mx,mz, run, jump, ads, crouch, fire} + sim（碰撞/事件）
  function tick(sim, pl, inp, dt) {
    const w = sim.world;
    // 蹲姿切换
    if (inp.crouchEdge) pl.crouch = !pl.crouch;
    const capH = pl.crouch ? CAP.crouch : CAP.stand;
    pl.crouchAmt = pl.crouch
      ? Math.min(1, pl.crouchAmt + dt * 5)
      : Math.max(0, pl.crouchAmt - dt * 5);
    // 起立时头顶检查
    if (!pl.crouch && pl.crouchAmt < 0.5) {
      const ceil = WN.Collision.ceilingAt(w, pl.pos[0], pl.pos[2], pl.pos[1]);
      if (ceil - pl.pos[1] < CAP.stand + 0.05) pl.crouch = true;
    }

    // 期望水平速度（世界系）
    // Sprint 语义（R6 P1-C 统一）：前进输入 && Shift && !蹲 && !ADS && !开火
    const sprinting = !!(inp.run && inp.mz > 0.1 && !pl.crouch && !inp.ads && !inp.fire) && !pl.sledding;
    if (pl.sprinting && !sprinting) pl.sprintExitT = 0.3; // 疾跑退出：精度恢复窗口（R7 PHASE 6）
    pl.sprinting = sprinting;
    if (pl.sprintExitT > 0) pl.sprintExitT = Math.max(0, pl.sprintExitT - dt);
    // R10.9 雪橇：Ctrl+前+地面+室外——比跑步再快 1 倍（24.8 m/s）
    const indoorBox = sim.wd.shelters.some(s => pl.pos[0] > s.min[0] && pl.pos[0] < s.max[0] && pl.pos[2] > s.min[2] && pl.pos[2] < s.max[2]);
    // 高速滑行过坡/陡下坡会持续离地——0.6s 滞空宽限（真摔落 >0.6s 才断雪橇）
    if (pl.onGround) pl.sledAirT = 0;
    else if (pl.sledding) pl.sledAirT = Math.min(0.6, (pl.sledAirT ?? 0) + dt);
    const groundOK = pl.onGround || (pl.sledding && (pl.sledAirT ?? 0) < 0.6);
    // 开火输入在雪橇中被忽略（tryFire 有禁射门）——滑行继续，不因开火反复脱离
    const sledding = !!(inp.sled && inp.mz > 0.1 && !pl.crouch && !inp.ads
      && groundOK && !indoorBox);
    pl.sledding = sledding;
    const speedBase = pl.crouch ? SPEED.crouch : (sledding ? SLED.speed : (sprinting ? SPEED.run : SPEED.walk));
    const wpn = sim.weaponDef();
    const adsMul = inp.ads ? (wpn?.adsMove ?? 0.6) : 1;
    const speed = speedBase * adsMul * (pl.hp < 30 ? 0.85 : 1);
    const fwd = dirFrom(pl.yaw, 0);
    const right = [-fwd[2], 0, fwd[0]];
    let tx = (fwd[0] * inp.mz + right[0] * inp.mx);
    let tz = (fwd[2] * inp.mz + right[2] * inp.mx);
    const tl = Math.hypot(tx, tz) || 1;
    tx = tx / tl * speed * Math.min(1, Math.hypot(inp.mx, inp.mz));
    tz = tz / tl * speed * Math.min(1, Math.hypot(inp.mx, inp.mz));

    // 加速度 / 摩擦（雪橇低加速=滑行漂移感）
    const acc = sledding ? SLED.acc : (pl.onGround ? ACC_G : ACC_A);
    pl.vel[0] += clamp(tx - pl.vel[0], -acc * dt, acc * dt);
    pl.vel[2] += clamp(tz - pl.vel[2], -acc * dt, acc * dt);
    if (pl.onGround && !inp.mx && !inp.mz) {
      const f = Math.max(0, 1 - FRICTION * dt);
      pl.vel[0] *= f; pl.vel[2] *= f;
    }

    // 跳跃
    if (inp.jump && pl.onGround && !pl.crouch) {
      pl.vel[1] = JUMP_V; pl.onGround = false;
      sim.emitSound(pl.pos, 'jump', 6);
    }

    // 水平移动（碰撞解算）
    const mv = WN.Collision.moveEntity(w, pl.pos, pl.vel[0] * dt, pl.vel[2] * dt, RADIUS, capH);
    if (mv.hitX) pl.vel[0] = 0;
    if (mv.hitZ) pl.vel[2] = 0;
    pl.pos[0] = mv.pos[0]; pl.pos[2] = mv.pos[2];

    // 垂直
    pl.vel[1] -= GRAV * dt;
    let ny = pl.pos[1] + pl.vel[1] * dt;
    const gy = WN.Terrain.height(pl.pos[0], pl.pos[2]);
    if (ny <= gy) {
      if (!pl.onGround) {
        const impact = -pl.vel[1];
        if (impact > 4) sim.emitSound(pl.pos, 'land', impact > 8 ? 18 : 10);
        if (impact > 12) applyDamage(sim, (impact - 12) * 12, null);
        sim.events.push({ type: 'land', v: impact });
      }
      ny = gy; pl.vel[1] = 0; pl.onGround = true;
    } else {
      const ceil = WN.Collision.ceilingAt(w, pl.pos[0], pl.pos[2], pl.pos[1]);
      if (ceil !== Infinity && ny + capH > ceil) { ny = Math.min(ny, ceil - capH); pl.vel[1] = Math.min(0, pl.vel[1]); }
      pl.onGround = false;
    }
    pl.pos[1] = ny;

    // 硬边界
    const B = WN.Terrain.BOUNDS;
    pl.pos[0] = clamp(pl.pos[0], -B, B); pl.pos[2] = clamp(pl.pos[2], -B, B);

    // 脚步（声音事件；AI 与玩家音频同源）
    const hs = Math.hypot(pl.vel[0], pl.vel[2]);
    if (pl.onGround && hs > 0.5) {
      pl.stepAcc += hs * dt;
      const runLoud = hs > 8;  // R10.8 跑速×2 后声学阈值重标定（walk 6.8 不得再按"跑声"传播）
      const stride = sledding ? 6 : (pl.crouch ? STEP.crouch : (runLoud ? STEP.run : STEP.walk));
      if (pl.stepAcc >= stride) {
        pl.stepAcc = 0;
        const surf = WN.Terrain.surfaceAt(pl.pos[0], pl.pos[2]);
        const r = sledding ? 22 : (pl.crouch ? 2.5 : (runLoud ? 15 : 7));
        sim.emitSound(pl.pos, sledding ? 'sled' : 'step', r, { surf, run: runLoud });
        sim.events.push({ type: sledding ? 'sled' : 'step', run: runLoud }); // 本地脚步/滑行音
      }
    }
  }

  function applyDamage(sim, dmg, fromPos) {
    const pl = sim.player;
    if (pl.dead) return;
    pl.hp -= dmg;
    // 8 扇区来向（R7 PHASE 8 受击反馈的数据源；与 PP.damageFrom 同口径）
    let sector = null;
    if (fromPos) {
      const dx = fromPos[0] - pl.pos[0], dz = fromPos[2] - pl.pos[2];
      if (Math.hypot(dx, dz) >= 0.5) {
        sector = Math.round(((WN.Mx.angDiff(Math.atan2(-dx, -dz), pl.yaw) + Math.PI) / (Math.PI / 4))) % 8;
      }
    }
    sim.events.push({ type: 'playerHurt', dmg, from: fromPos, sector });
    if (pl.hp <= 0) { pl.hp = 0; pl.dead = true; sim.onPlayerDeath(); }
  }

  function eyeY(pl) {
    return pl.pos[1] + (EYE.stand + (EYE.crouch - EYE.stand) * pl.crouchAmt);
  }

  WN.PlayerSim = { create, tick, applyDamage, eyeY, SPEED, EYE, CAP, RADIUS, GRAV, JUMP_V };
})();
