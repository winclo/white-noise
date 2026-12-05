// ============================================================
// WN.R.cameraRig — 指针锁定视角/后坐应用/克制的镜头运动
// 视角权威在 sim（viewYaw/viewPitch = 输入 + 后坐），相机只读
// ============================================================
(function () {
  'use strict';
  const WNR = (globalThis.WN.R = globalThis.WN.R || {});

  function create(canvas, input) {
    const state = {
      locked: false, bobPhase: 0, bobAmt: 0, landDip: 0, prevVy: 0,
      shake: 0,
    };

    canvas.addEventListener('click', () => {
      if (!state.locked) {
        // Chrome 111+ 返回 Promise；无用户激活/退出后冷却期会拒绝——不能泄漏 unhandled rejection
        const p = canvas.requestPointerLock();
        if (p && p.catch) p.catch(() => {});
      }
    });
    document.addEventListener('pointerlockchange', () => {
      state.locked = document.pointerLockElement === canvas;
    });
    // R8 PHASE 15：设置（localStorage，设备级）
    state.settings = (() => {
      try { return { sens: 1, vol: 0.5, fov: 75, bob: 1, ...JSON.parse(localStorage.getItem('WN_SETTINGS') || '{}') }; }
      catch { return { sens: 1, vol: 0.5, fov: 75, bob: 1 }; }
    })();
    document.addEventListener('mousemove', (e) => {
      if (!state.locked) return;
      const sens = (state.settings?.sens ?? 1) * (state.scoped ? 0.3 : 1);  // R10.9 开镜灵敏度×0.3
      input.yaw -= e.movementX * 0.0022 * sens;
      input.pitch -= e.movementY * 0.0022 * sens;
      input.pitch = Math.max(-1.51, Math.min(1.51, input.pitch));
    });

    // 视角更新：sim.tick 之后调用 viewInfo
    function apply(camera, sim, pl, dt) {
      const v = WN.Sim.viewInfo(sim);
      // 落地下沉（克制的反馈）
      if (!pl.onGround && state.prevOnGround) state.landDip = Math.min(0.14, Math.abs(state.prevVy) * 0.012);
      if (pl.onGround) state.landDip = Math.max(0, state.landDip - dt * 0.6);
      state.prevOnGround = pl.onGround;
      state.prevVy = pl.vel[1];
      // 步频镜头起伏（振幅上限 0.05，不制造"晕"）；疾跑振幅/频率明显抬升（P1-C 感知层）
      const hs = Math.hypot(pl.vel[0], pl.vel[2]);
      const runF = Math.min(1, hs / 6.2);
      state.sprintAmt = (state.sprintAmt ?? 0) + ((pl.sprinting ? 1 : 0) - (state.sprintAmt ?? 0)) * Math.min(1, dt * 6);
      const sprintF = state.sprintAmt;
      if (pl.onGround && hs > 0.5) {
        state.bobPhase += dt * (5 + runF * 6 + sprintF * 3);
        state.bobAmt += (1 - state.bobAmt) * Math.min(1, dt * 4);
      } else {
        state.bobAmt = Math.max(0, state.bobAmt - dt * 6);
      }
      const bobMul = (state.settings?.bob ?? 1);
      const bobY = Math.abs(Math.sin(state.bobPhase)) * 0.032 * (0.7 + sprintF * 0.55) * state.bobAmt * runF * bobMul;  // R12 减振幅
      const bobX = Math.sin(state.bobPhase) * 0.014 * (0.7 + sprintF * 0.55) * state.bobAmt * runF * bobMul;
      const eye = WN.Sim.eyePos(sim);
      camera.position.set(eye[0] + bobX, eye[1] - state.landDip + bobY, eye[2]);
      camera.rotation.order = 'YXZ';
      camera.rotation.y = v.yaw + bobX * 0.3;
      camera.rotation.x = v.pitch;
      camera.rotation.z = Math.sin(state.bobPhase) * 0.004 * (1 + sprintF) * state.bobAmt;
      if (state.dmgKick) {
        const k = state.dmgKick, w = k.t / 0.35;
        camera.rotation.z += k.roll * w;
        camera.rotation.x -= k.pitch * w * (sim.time * 40 % 2 < 1 ? 1 : 0.5);
      }
    }

    // FOV：ADS 收窄 / 疾跑展宽 +6.5°（0.15~0.3s 平滑过渡）
    // R9 卡顿修复：设置缓存 + 1s 节流刷新——旧实现每帧 localStorage.getItem +
    // JSON.parse（每帧分配 + 同步存储访问，是 GC 卡顿节拍的放大器）
    let settingsAge = -1e9;
    let cachedFov = 75;
    function setFov(camera, ads, wid, sprinting, sledding) {
      const now = performance.now();
      if (now - settingsAge > 1000) {
        settingsAge = now;
        try { cachedFov = JSON.parse(localStorage.getItem('WN_SETTINGS') || '{}').fov ?? 75; } catch { cachedFov = 75; }
      }
      // R10.9 狙击镜：scope 倍率（4×→fov≈18.75）优先于普通 ADS 变焦
      const scopeF = ads && WN.Weapons?.DEFS?.[wid]?.scope;
      const mul = ads ? (scopeF ? WN.Weapons.DEFS[wid].scope : (wid === 'ar' ? 1.28 : wid === 'smg' ? 1.18 : 1.1)) : 1;
      const target = cachedFov / mul + (!ads && sledding ? 14 : (!ads && sprinting ? 6.5 : 0));
      camera.fov += (target - camera.fov) * (scopeF ? 0.3 : 0.18);
      camera.updateProjectionMatrix();
      state.scoped = !!scopeF;
    }
    // R10.9 开镜灵敏度缩放（4× 镜下鼠标 ×0.3，否则无法微调）
    function setScoped(on) { state.scoped = !!on; }

    // R7 PHASE 8：受击方向 camera impulse（roll + pitch 抖动，0.35s 衰减）
    function damageImpulse(sector) {
      const rad = ((sector ?? 0) * 45 + 180) * Math.PI / 180;
      state.dmgKick = { t: 0.35, roll: Math.sin(rad) * 0.06, pitch: Math.abs(Math.cos(rad)) * 0.03 + 0.01 };
    }
    function tickDamage(dt) {
      const k = state.dmgKick;
      if (!k) return;
      k.t -= dt;
      if (k.t <= 0) { state.dmgKick = null; }
    }
    return { state, apply, setFov, setScoped, damageImpulse, tickDamage };
  }

  WNR.cameraRig = { create };
})();
