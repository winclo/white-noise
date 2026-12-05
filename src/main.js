// ============================================================
// WN.main — 装配：权威状态 → 模拟 → 渲染/HUD/音频
// 固定步长 60Hz；事件总线驱动特效/音频/存档
// ============================================================
(function () {
  'use strict';
  const WN = globalThis.WN;

  const canvas = document.getElementById('view3d');
  window.__errs = [];
  window.addEventListener('error', e => window.__errs.push(String(e.message || e)));
  window.addEventListener('unhandledrejection', e => window.__errs.push('rej:' + String(e.reason)));

  // ---- 权威状态：读档或新建 ----
  let st = null, loadedFromSave = false;
  const SAVE_KEY = 'WN_SAVE_1';
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (raw) {
      st = WN.State.decode(raw); loadedFromSave = true;
    }
  } catch (e) { console.warn('读档失败，使用新存档', e); st = null; }
  // A full storage quota may prevent the extra backup; it must not discard an
  // otherwise valid loaded game. The original JSON also remains in its state.
  if (st?.campaign.legacySave) {
    try {
      if (!localStorage.getItem('WN_SAVE_PRE_R27')) localStorage.setItem('WN_SAVE_PRE_R27', st.campaign.legacySave);
    } catch (e) { console.warn('旧档独立备份未写入，已保留在当前存档中', e); }
  }
  if (!st) st = WN.State.create(20260916);

  // ---- 世界与模拟 ----
  const wd = WN.WorldDef.build(st.seed);
  const saves = [];
  const sim = WN.Sim.create(st, wd, {
    autosave: (reason) => {
      WN.Sim.syncToState(sim);
      try {
        localStorage.setItem(SAVE_KEY, WN.State.encode(st));
        saves.push({ t: Date.now(), reason });
        WN.R.hudInst && WN.R.hudInst.toast('已存档 · ' + reason, true);
      } catch (e) { console.warn('存档失败', e); }
    },
  });

  // ---- 输入 ----
  var input = {
    mx: 0, mz: 0, run: false, crouch: false, crouchEdge: false, jump: false, sled: false,
    ads: false, fire: false, fireEdge: false, reloadEdge: false, interactEdge: false,
    medEdge: false, flashEdge: false, switchTo: null, throwEdge: false, yaw: st.player.yaw, pitch: st.player.pitch,
  };

  // ---- 渲染层 ----
  const R = WN.R;
  const renderer = R.renderer.create(canvas);
  const postfx = R.postfx.create(renderer.renderer);
  const terrain = R.terrainView.create(renderer.scene);
  const structures = R.structuresView.create(renderer.scene, wd, st);
  const enemiesView = R.enemiesView.create(renderer.scene);
  const fx = R.fx.create(renderer.scene, wd.shelters);
  const weaponsView = R.weaponsView.create(renderer.camera, renderer);
  const hud = R.hud.create();
  const minimap = R.minimap.create(document.getElementById('map-canvas'));
  const audio = R.audio.create();
  const barks = R.barks.create(sim, audio, hud);
  const camRig = R.cameraRig.create(canvas, input);
  const cine = R.cinematics.create(renderer.camera);
  WN.R.hudInst = hud;

  // ---- 输入 ----
  const keys = {};
  // 触控板的次要点击通常只持续一帧。狙击枪使用显式锁定状态，
  // 右键或 Q 再按一次退出；左键射击只负责开火，不改变镜头状态。
  let rightMouseHeld = false;
  let sniperScopeLatched = false;
  const syncAds = () => { input.ads = rightMouseHeld || (st.player.weapon === 'sniper' && sniperScopeLatched); };
  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    if (cine.active) {
      if (e.code === 'Escape' || e.code === 'Space' || e.code === 'Enter') {
        e.preventDefault();
        cine.skip();
      }
      return;
    }
    if (!running) return;
    keys[e.code] = true;
    if (e.code === 'KeyC') input.crouchEdge = true;
    if (e.code === 'Space') input.jump = true;
    if (e.code === 'KeyR') input.reloadEdge = true;
    if (e.code === 'KeyE') input.interactEdge = true;
    if (e.code === 'KeyH') input.medEdge = true;
    if (e.code === 'KeyF') input.flashEdge = true;
    if (e.code === 'KeyG') input.throwEdge = true; // R9.4：手榴弹
    if (e.code === 'Digit1') input.switchTo = st.player.weapons[0] ?? null;
    if (e.code === 'Digit2') input.switchTo = st.player.weapons[1] ?? st.player.weapons[0] ?? null;
    if (e.code === 'Digit3') input.switchTo = st.player.weapons[2] ?? null;
    if (input.switchTo && input.switchTo !== st.player.weapon) { sniperScopeLatched = false; syncAds(); }
    if (e.code === 'KeyQ' && st.player.weapon === 'sniper') {
      e.preventDefault();
      sniperScopeLatched = !sniperScopeLatched;
      syncAds();
    }
    if (e.code === 'KeyM' || e.code === 'KeyJ') hud.toggleMap();
    if (e.code === 'F1') { hud.toggleHelp(); }
    if (e.code === 'F5') { e.preventDefault(); sim.autosave('手动存档'); }
    if (e.code === 'F3') {
      const d = document.getElementById('debug');
      d.style.display = d.style.display === 'block' ? 'none' : 'block';
    }
  });
  window.addEventListener('keyup', (e) => { keys[e.code] = false; });
  window.addEventListener('mousedown', (e) => {
    if (!running || cine.active || (e.target instanceof Element &&
        e.target.closest('button, #start, #settings, #ending-banner'))) return;
    if (e.button === 0) { input.fire = true; input.fireEdge = true; }
    if (e.button === 2) {
      rightMouseHeld = true;
      if (st.player.weapon === 'sniper') sniperScopeLatched = !sniperScopeLatched;
      syncAds();
    }
  });
  window.addEventListener('mouseup', (e) => {
    if (e.button === 0) input.fire = false;
    if (e.button === 2) { rightMouseHeld = false; syncAds(); }
  });
  window.addEventListener('contextmenu', (e) => e.preventDefault());

  function releaseHeldInput() {
    for (const key of Object.keys(keys)) keys[key] = false;
    input.fire = false;
    rightMouseHeld = false;
    // 锁定式狙击镜属于切换状态。触控板点击可能短暂丢失焦点或鼠标锁，
    // 只能释放持续按压输入；瞄准状态由右键 / Q / 换枪明确切换。
    syncAds();
    input.mx = 0;
    input.mz = 0;
    input.run = false;
    input.sled = false;
    clearEdges();
  }
  window.addEventListener('blur', releaseHeldInput);
  document.addEventListener('visibilitychange', () => { if (document.hidden) releaseHeldInput(); });
  document.addEventListener('pointerlockchange', () => {
    if (!document.pointerLockElement) releaseHeldInput();
  });

  function gatherInput() {
    input.mx = (keys['KeyD'] ? 1 : 0) - (keys['KeyA'] ? 1 : 0);
    input.mz = (keys['KeyW'] ? 1 : 0) - (keys['KeyS'] ? 1 : 0);
    input.run = !!keys['ShiftLeft'] || !!keys['ShiftRight'];
    input.sled = !!keys['ControlLeft'] || !!keys['ControlRight'];  // R10.9 雪橇
  }
  function clearEdges() {
    input.crouchEdge = false; input.jump = false; input.fireEdge = false;
    input.reloadEdge = false; input.interactEdge = false; input.medEdge = false;
    input.flashEdge = false; input.switchTo = null; input.throwEdge = false;
  }

  // ---- R9.5：手榴弹飞行体渲染（池化，fuse 末 1s 红灯闪）----
  const grenadePool = [0, 1, 2, 3, 4, 5].map(() => {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), new THREE.MeshStandardMaterial({ color: 0x2c3134, roughness: 0.55, metalness: 0.4 }));
    const fuse = new THREE.Mesh(new THREE.SphereGeometry(0.035, 6, 5), new THREE.MeshBasicMaterial({ color: 0xff4030 }));
    fuse.position.y = 0.1;
    g.add(body); g.add(fuse);
    g.visible = false;
    renderer.scene.add(g);
    return { g, fuse };
  });
  // R10.7 敌方投掷物视觉（火箭/炸弹）
  const projPool = Array.from({ length: 8 }, () => {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.44, 6),
      new THREE.MeshStandardMaterial({ color: 0x3a3f44, roughness: 0.5, metalness: 0.55 }));
    body.rotation.x = Math.PI / 2;  // 沿 +Z
    g.add(body);
    const flame = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.3),
      new THREE.MeshBasicMaterial({ color: 0xffa040, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
    flame.position.z = -0.34;
    g.add(flame);
    const bomb = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6),
      new THREE.MeshStandardMaterial({ color: 0x23262a, roughness: 0.6, metalness: 0.3 }));
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.125, 0.03, 10),
      new THREE.MeshBasicMaterial({ color: 0xff3020 }));
    bomb.add(band);
    g.add(bomb);
    g.visible = false;
    renderer.scene.add(g);
    return { g, body, flame, bomb };
  });
  function projectilesSync(sim, dt) {
    for (let i = 0; i < projPool.length; i++) {
      const slot = projPool[i], pr = sim.projectiles[i];
      if (!pr) { slot.g.visible = false; continue; }
      slot.g.visible = true;
      slot.g.position.set(pr.pos[0], pr.pos[1], pr.pos[2]);
      if (pr.vel[0] || pr.vel[1] || pr.vel[2]) {
        slot.g.lookAt(pr.pos[0] + pr.vel[0], pr.pos[1] + pr.vel[1], pr.pos[2] + pr.vel[2]);
      }
      const isRocket = pr.kind === 'rocket';
      slot.body.visible = isRocket; slot.flame.visible = isRocket;
      slot.bomb.visible = !isRocket;
      if (isRocket) slot.flame.scale.setScalar(0.8 + Math.random() * 0.5);
    }
  }

  function grenadesSync(sim, dt) {
    for (let i = 0; i < grenadePool.length; i++) {
      const slot = grenadePool[i], gr = sim.grenades[i];
      if (!gr) { slot.g.visible = false; continue; }
      slot.g.visible = true;
      slot.g.position.set(gr.pos[0], gr.pos[1], gr.pos[2]);
      slot.g.rotation.x += dt * 6; slot.g.rotation.z += dt * 4;
      slot.fuse.visible = gr.fuse < 1.0 && Math.floor(gr.fuse * 8) % 2 === 0;
    }
  }

  // ---- 事件消费（特效/音频/提示）----
  // AAA：击杀确认——玩家命中记录 + 死亡时刻比对
  const playerHitAt = new Map(), wasAlive = new Map();
  function consumeEvents() {
    audio.playEvent.inFac = Math.abs(sim.player.pos[0] - 300) < 10.2 &&
      sim.player.pos[2] > -38.3 && sim.player.pos[2] < -25.6;
    for (const ev of sim.events) {
      audio.playEvent(sim, ev);
      switch (ev.type) {
        case 'muzzle': {
          const eye = WN.Sim.eyePos(sim);
          const d = WN.Mx.dirFrom(sim.viewYaw, sim.viewPitch);
          fx.muzzleAt([eye[0] + d[0] * 0.8, eye[1] + d[1] * 0.8 - 0.05, eye[2] + d[2] * 0.8], 1.2);
          weaponsView.onFire(sim.st.player.weapon, input.ads);
          // R10.7 弹道起点放在枪口位（右下偏移）——沿视线轴的弹道第一人称看不到
          // R10.8 弹道/火光从真实枪口锚点出（viewmodel GLB muzzle 世界坐标）
          const mw = weaponsView.muzzleWorld ? weaponsView.muzzleWorld() : null;
          const rx2 = -d[2], rz2 = d[0];
          const mz = mw ?? [eye[0] + d[0] * 0.6 + rx2 * 0.13, eye[1] + d[1] * 0.6 - 0.10, eye[2] + d[2] * 0.6 + rz2 * 0.13];
          fx.spawnTracer(mz, [mz[0] + d[0] * 70, mz[1] + d[1] * 70, mz[2] + d[2] * 70], false);
          if (mw) {
            fx.muzzleAt([mw[0] + d[0] * 0.12, mw[1] + d[1] * 0.12, mw[2] + d[2] * 0.12], 1.15);
            fx.muzzleSmoke([mw[0] + d[0] * 0.2, mw[1] + d[1] * 0.2 + 0.03, mw[2] + d[2] * 0.2]);
          }
          // AAA：抛壳（右向抛出，落地首跳触发金属叮）
          const rx = -d[2], rz = d[0]; // forward × up = right
          const cp = [eye[0] + d[0] * 0.45 + rx * 0.15, eye[1] - 0.1, eye[2] + d[2] * 0.45 + rz * 0.15];
          fx.spawnCasing(cp, { x: rx, z: rz }, (p) => {
            const dx2 = p.x - sim.player.pos[0], dz2 = p.z - sim.player.pos[2];
            const dist = Math.hypot(dx2, dz2);
            const pan = Math.max(-1, Math.min(1, Math.sin(Math.atan2(-dx2, -dz2) - sim.player.yaw)));
            audio.casingPing(pan, dist);
          });
          break;
        }
        case 'enemyMuzzle': {
          const e = sim.enemies.find(e2 => e2.id === ev.id);
          if (e && e.alive) {
            const from = [e.pos[0], e.pos[1] + 1.4, e.pos[2]];
            const to = WN.Sim.eyePos(sim);
            fx.spawnTracer(from, to, true);
            fx.muzzleAt(from, 0.8);
          }
          break;
        }
        case 'impact': {
          // R9.9 VS：可破坏吊灯——命中 0.6m 内击碎：火花+永久熄灭
          const blp = WN_DEBUG.breakLampPos;
          const blAlive = WN_DEBUG.breakLampAlive;
          if (blp && blAlive && !st.flags.vslampDead) {
            const hitP = ev.point ?? null;
            if (hitP && Math.hypot(hitP[0] - blp[0], hitP[1] - blp[1], hitP[2] - blp[2]) < 0.7) {
              st.flags.vslampDead = true;
              if (R._breakLampKill) R._breakLampKill();
              fx.explosion([blp[0], blp[1], blp[2]]);
              audio.casingPing(0, 3);
            }
          }
          fx.spawnImpact(ev.point, ev.kind);
          if (ev.kind !== 'terrain') fx.bulletHole(ev.point, WN.Sim.eyePos(sim));
          break;
        }
        case 'hitEnemy': {
          const e = sim.enemies.find(e2 => e2.id === ev.id);
          if (e) e.hitFlash = 1;
          hud.hit(ev.head);
          playerHitAt.set(ev.id, sim.time);
          fx.spawnEnemyHit(ev.point);
          audio.enemyHit(sim.player, ev.point);
          break;
        }
        case 'toast': hud.toast(ev.text, ev.good); break;
        case 'zoneCleared': hud.toast(`区域肃清：${ev.name}`, true); sim.autosave('区域肃清'); break;
        case 'zoneThreat': hud.toast(`侦测到敌方活动：${ev.name}`, false); break;
        case 'directorWave': hud.toast('风雪里传来引擎声——增援正朝枪声靠拢', false); break;
        case 'poiFound': hud.toast(`发现：${ev.name}`, true); break;
        case 'missionDone': hud.toast(`任务完成：${ev.title}`, true); break;
        case 'missionUnlocked': hud.toast('新任务已解锁（J / M 查看任务地图）', true); break;
        case 'playerHurt': {
          // R7 PHASE 8：受击方向反馈（camera impulse + 方向楔形 + 闷响）
          if (ev.sector != null) {
            camRig.damageImpulse(ev.sector);
            hud.damageDirection(ev.sector);
            audio.damageThud(ev.sector);
          }
          postfx.hurt(0.85); // AAA：受击红闪 + 色差尖峰
          break;
        }
        case 'switch': hud.toast(WN.Weapons.DEFS[ev.wid].name + ' 就绪'); break;
        case 'step': audio.footstep(ev.run, WN.Terrain.surfaceAt(sim.player.pos[0], sim.player.pos[2])); break;
        case 'objectiveDone': break;
        case 'story': hud.subtitle('调查记录', ev.text); break;
        case 'chapterStarted': {
          const chapter = WN.Campaign.CHAPTERS[ev.chapter - 1];
          hud.toast(`第 ${chapter.id} 章 · ${chapter.title}`, true);
          cine.play(`campaign${chapter.id}`, WN.Sim.eyePos(sim), () => {});
          break;
        }
        case 'vsteam': fx.steamBurst([ev.x, ev.y, ev.z], 10); break;
        case 'ending6':
          hud.toast('终章 · 静默广播', true);
          sim.autosave('终章');
          if (!st.flags.cineCh6end) { st.flags.cineCh6end = true; cine.play('campaignEnd', WN.Sim.eyePos(sim), () => hud.showEnding(6)); }
          else hud.showEnding(6);
          break;
        case 'grenadeThrow':
          weaponsView.throwAnim();
          break;
        case 'sled':  // R10.9 雪橇滑行音 + 雪雾
          audio.slide();
          fx.sledSpray([sim.player.pos[0], sim.player.pos[1] + 0.15, sim.player.pos[2]]);
          break;
        case 'rocketLaunch':
          fx.muzzleAt(ev.pos, 2.4);  // 尾焰回爆光
          break;
        case 'pcBoot': {  // R11 PowerCore 分级启动：中继音+电弧瞬态+蒸汽
          const stage = ev.stage;
          audio.playEvent(sim, { type: 'machinery' });
          fx.steamBurst([300, 11, -37.4], 6);
          if (stage === 2) fx.muzzleAt([300, 12, -37.4], 2.0);
          if (stage === 3) fx.explosion([300, 11.5, -37.4]);
          hud.toast('主电机 ' + ['自检', '预充', '升压', '并网'][stage - 1] + '…', true);
          break;
        }
        case 'grenadeExplode': {
          fx.explosion(ev.point);
          break;
        }
      }
    }
  }

  // ---- 主循环（固定步长）----
  let last = performance.now(), acc = 0, fps = 60, fpsAcc = 0, fpsN = 0;
  const STEP = 1 / 60;
  let running = false;

  // R8 PHASE 2：一次性 contextual hints（存档旗标，每存档只出现一次）
  function contextualHints() {
    const hf = st.flags.hints ?? (st.flags.hints = {});
    if (!hf.move) { hf.move = true; hud.hint('WASD 移动 · 鼠标 环视'); }
    if (!hf.interact && sim.prompt) { hf.interact = true; hud.hint('E 互动'); }
    const enemyNear = sim.enemies.some(e => e.alive && e.state === 'combat' && Math.hypot(e.pos[0] - sim.player.pos[0], e.pos[2] - sim.player.pos[2]) < 60);
    if (!hf.combat && enemyNear) { hf.combat = true; hud.hint('左键 射击 · 右键 瞄准 · 1/2 切换武器'); }
    // R8+：目标指引教学（首次出现目标时一次）
    if (!hf.objective && WN.Missions.objectiveTarget(st, sim)) {
      hf.objective = true;
      hud.hint('青色菱形与屏幕边缘标记指向当前任务目标');
    }
    if (!hf.grenade && (st.player.ammo.grenade ?? 0) > 0) { hf.grenade = true; hud.hint('G 投掷手榴弹'); }
    if (!hf.sled) { hf.sled = true; hud.hint('Ctrl 雪橇滑行——比跑步更快'); }
    if (!hf.sprint && hf.move && Math.hypot(sim.player.vel[0], sim.player.vel[2]) > 3 && !keys['ShiftLeft']) {
      hf.sprint = true; hud.hint('按住 Shift 奔跑');
    }
  }

  // 性能计数（R5：rAF 原始 delta 环 + sim/render 耗时；tools/perf.mjs 采样）
  const perfC = { frames: 0, deltas: [], simMs: 0, renderMs: 0 };
  // R9 卡顿诊断：长帧记录（>24ms 的帧按相位分解）
  const longFrames = [];

  function frame(now) {
    requestAnimationFrame(frame);
    const rawDelta = now - last;
    let dt = Math.min(0.25, rawDelta / 1000);
    last = now;
    perfC.frames++;
    if (perfC.deltas.length < 20000) perfC.deltas.push(+rawDelta.toFixed(2));
    fpsAcc += dt; fpsN++;
    if (fpsAcc > 0.5) { fps = Math.round(fpsN / fpsAcc); fpsAcc = 0; fpsN = 0; }

    const tSim0 = performance.now();
    // 镜框与 FOV 共用同一瞄准状态；不再出现镜框仍在而倍率已退回的半开镜帧。
    const scoped = !cine.active && sim.player.sledding !== true && input.ads
      && st.player.weapon === 'sniper' && (WN.Weapons.DEFS.sniper.scope ?? 0) > 1;
    hud.setScope(scoped);
    weaponsView.rig.visible = !cine.active && !scoped; // 过场/开镜隐藏武器视图模型
    if (cine.active) {
      // 过场中：模拟冻结，仅运镜渲染（雪跟随过场相机）
      cine.update(dt);
      renderer.sky.position.copy(renderer.camera.position);
      fx.update(dt, renderer.camera, sim.wx.p);
      postfx.frame(dt, fps);
      const tC0 = performance.now();
      postfx.render(renderer.scene, renderer.camera);
      perfC.renderMs += performance.now() - tC0;
      return;
    }
    if (!running) {
      const tR0 = performance.now();
      postfx.frame(dt, fps);
      postfx.render(renderer.scene, renderer.camera);
      perfC.renderMs += performance.now() - tR0;
      return;
    }

    gatherInput();
    if (st.player.weapon !== 'sniper' && sniperScopeLatched) { sniperScopeLatched = false; syncAds(); }
    acc += dt;
    let steps = 0;
    const ph = { sim: 0, ev: 0, world: 0, hud: 0, render: 0 };
    let evAcc = 0;
    while (acc >= STEP && steps < 5) {
      WN.Sim.tick(sim, input, STEP);
      acc -= STEP; steps++;
      clearEdges();
      // 音频步内事件
      const tEv0 = performance.now();
      consumeEvents();
      evAcc += performance.now() - tEv0;
    }
    ph.ev = evAcc;
    const simMs = performance.now() - tSim0 - evAcc;
    ph.sim = simMs;
    perfC.simMs += simMs;

    // 渲染同步
    const pl = sim.player;
    const tW0 = performance.now();
    camRig.apply(renderer.camera, sim, pl, dt);
    camRig.tickDamage(dt);
    renderer.sky.position.copy(renderer.camera.position); // 天穹跟随相机（防远裁剪黑穹顶，见 BLACK_SUN_ROOT_CAUSE.md）
    // 武器填充光跟随相机
    if (renderer.fillLight) {
      const d = WN.Mx.dirFrom(sim.viewYaw, sim.viewPitch);
      renderer.fillLight.position.set(
        renderer.camera.position.x + d[0] * 0.4,
        renderer.camera.position.y - 0.15 + d[1] * 0.4,
        renderer.camera.position.z + d[2] * 0.4,
      );
    }
    camRig.setFov(renderer.camera, input.ads, st.player.weapon, pl.sprinting, pl.sledding);
    camRig.setScoped(scoped);
    renderer.applyWeather(sim.wx.p);
    renderer.followShadow(renderer.camera.position);
    terrain.update(dt);
    structures.update(st, dt, renderer.camera.position);
    if (WN.R._pcBootEvent) { sim.events.push({ type: 'pcBoot', stage: WN.R._pcBootEvent }); WN.R._pcBootEvent = 0; }
    enemiesView.sync(sim, dt);
    grenadesSync(sim, dt);
    projectilesSync(sim, dt);
    fx.update(dt, renderer.camera, sim.wx.p);
    weaponsView.update(sim, input, dt, sim.recoil.p);
    // 室内判定 → 音频 + 呼吸蒸汽开关
    // R9.5：陈旧坐标修复（压缩前 x≈400）——室内判定失效导致设施内音频/蒸汽开关错误
    const inFac = Math.abs(pl.pos[0] - 300) < 10.2 && pl.pos[2] > -41.9 && pl.pos[2] < -25.6;
    audio.updateWeather(sim.wx.p, inFac && !st.facilities.power, dt, st.facilities.power);
    // R10.13 自适应环境音乐：40m 内交战=战斗态；雪强>0.7=暴雪态；雪橇=滑行态
    {
      const combatNear = sim.enemies.some(e => e.alive && e.state === 'combat' &&
        Math.hypot(e.pos[0] - pl.pos[0], e.pos[2] - pl.pos[2]) < 40);
      audio.setAmbient(combatNear, sim.wx.p.snow > 0.7, !!pl.sledding);
    }
    ph.world = performance.now() - tW0;
    const tH0 = performance.now();
    // 脚步声（步频事件由 sim 发出，但音效本地合成：检测 step 事件已走 playEvent——补充玩家脚步）
    contextualHints();
    audio.enemyFootsteps(sim, dt);
    hud.tickHit(dt);
    hud.tickDmgDir(dt);
    hud.tickHint(dt);
    hud.tickKill(dt);
    hud.tickSubtitle(dt);
    barks.update(dt);

    // ===== AAA 手感层 =====
    // 击杀确认：敌人死亡且 3s 内被玩家命中过 → 琥珀标记 + 上行音
    for (const e of sim.enemies) {
      const w = wasAlive.get(e.id);
      if (w && !e.alive && sim.time - (playerHitAt.get(e.id) ?? -99) < 3) {
        hud.killConfirm();
        audio.killTone();
      }
      wasAlive.set(e.id, !!e.alive);
    }
    // 低血心跳：音频 lub-dub + 后处理边缘脉冲（<35HP 激活，血越少越急）
    const hpv = pl.hp;
    if (!pl.dead && hpv < 35 && audio.isRunning()) {
      const sev = 1 - hpv / 35;
      hbT -= dt;
      if (hbT <= 0) { audio.heartbeat(sev); postfx.pulse(); hbT = 1.15 - sev * 0.55; }
    } else hbT = Math.min(hbT, 0.3);
    postfx.setLowHp(pl.dead ? 1 : hpv < 35 ? 1 - hpv / 35 : 0);
    // 呼吸蒸汽：口鼻前方白雾，户外；疾跑/低血呼吸更急
    if (!pl.dead && !inFac) {
      breathT -= dt;
      if (breathT <= 0) {
        const ex = WN.Sim.eyePos(sim);
        const d = WN.Mx.dirFrom(sim.viewYaw, sim.viewPitch);
        fx.spawnBreath([ex[0] + d[0] * 0.35, ex[1] - 0.12, ex[2] + d[2] * 0.35], d);
        breathT = pl.sprinting ? 2.3 : hpv < 35 ? 2.7 : 3.9 + Math.random() * 0.9;
      }
    }
    postfx.frame(dt, fps);
    hud.objectiveLine(sim);
    // R8+：屏幕空间任务目标标记——大地图导航指引
    const tgt = WN.Missions.objectiveTarget(st, sim);
    if (tgt && !pl.dead) {
      renderer.camera.updateMatrixWorld(); // camRig.apply 改了变换，投影前刷新
      const ty = WN.Terrain.height(tgt.x, tgt.z) + 6;
      _projV.set(tgt.x, ty, tgt.z).project(renderer.camera);
      const csZ = _projCS.set(tgt.x, ty, tgt.z).applyMatrix4(renderer.camera.matrixWorldInverse).z;
      const W2 = window.innerWidth, H2 = window.innerHeight, M = 52;
      let sx = (_projV.x * 0.5 + 0.5) * W2;
      let sy = (-_projV.y * 0.5 + 0.5) * H2;
      const behind = csZ > 0;
      if (behind) { sx = W2 - sx; sy = H2 - 96; } // 身后：镜像翻到屏缘下侧
      const edge = behind || sx < M || sx > W2 - M || sy < M || sy > H2 - M;
      sx = Math.max(M, Math.min(W2 - M, sx));
      sy = Math.max(M, Math.min(H2 - M, sy));
      const dist = Math.hypot(tgt.x - pl.pos[0], tgt.z - pl.pos[2]);
      hud.objectiveMarker(dist < 15 ? null : { x: sx, y: sy, dist: Math.round(dist), edge });
    } else hud.objectiveMarker(null);
    hud.update(sim, input, dt, WN.Weapons.currentSpread(sim, sim.weapons[st.player.weapon] ?? { wid: 'ar', bloom: 0 }, input), {
      fps, calls: renderer.renderer.info.render.calls, tris: renderer.renderer.info.render.triangles,
    });
    if (hud.mapOpen()) minimap.draw(sim);
    ph.hud = performance.now() - tH0;
    const tR1 = performance.now();
    postfx.render(renderer.scene, renderer.camera);
    ph.render = performance.now() - tR1;
    perfC.renderMs += ph.render;
    // R9 卡顿诊断：长帧（>24ms）相位快照
    if (rawDelta > 24 && longFrames.length < 64) {
      longFrames.push({
        t: +sim.time.toFixed(1), raw: +rawDelta.toFixed(1),
        sim: +ph.sim.toFixed(1), ev: +ph.ev.toFixed(1), world: +ph.world.toFixed(1),
        hud: +ph.hud.toFixed(1), render: +ph.render.toFixed(1), steps,
        heapMB: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null,
      });
    }
  }
  requestAnimationFrame(frame);

  // AAA 层计时器（心跳/呼吸）
  let hbT = 0, breathT = 2.5;

  // R8+ 目标标记投影复用向量
  const _projV = new THREE.Vector3(), _projCS = new THREE.Vector3();

  // ---- 开始界面（继续 / 重新开始）----
  // 注意：启动逻辑只挂在按钮上——旧版"面板任意点击即开始"会误触设置滑块
  const startEl = document.getElementById('start');
  const btnContinue = document.getElementById('btn-continue');
  const btnNew = document.getElementById('btn-new');
  function beginRun() {
    audio.start(); audio.resume();
    startEl.style.display = 'none';
    const tryLock = () => {
      const p = canvas.requestPointerLock();
      if (p && p.catch) p.catch(() => {});
    };
    const enterGame = () => {
      running = true;
      tryLock(); // 过场后锁定已不持有（见下）——立即尝试重锁；无手势被拒也没关系，点击画布兜底
      if (!st.flags.intro) {
        hud.toast('七号营地 · 白噪禁区', true);
        hud.toast('目标：寻找失联调查队，恢复区域设施。M 查看地图', true);
        st.flags.intro = true;
      }
    };
    // R9：首次进入播放开场动画（存档旗标，看过不再播）。
    // 延迟一拍启动——开始按钮的本次 click 会冒泡到 window，立即 play 会被
    // 同一次点击的"点击跳过"逻辑秒跳。
    if (!st.flags.introCine) {
      st.flags.introCine = true;
      setTimeout(() => {
        // R9.3：过场期间必须退出 pointer lock——旧流程在按钮点击时锁定、
        // 动画全程挂着（浏览器常驻"按 Esc 退出"提示），用户按 Esc 跳过动画时
        // 浏览器先吃掉 Esc 退出锁定，而工程里没有任何再锁定路径 → 鼠标视角
        // 永久失灵 = "动画后页面卡死"（真实桌面实测踩坑；测试都预置 introCine
        // 跳过动画，从未覆盖此路径）
        if (document.pointerLockElement) document.exitPointerLock();
        // R9.3 修复（页面卡死真因）：play 签名是 (name, playerPos, done)——
        // 旧调用 cine.play('intro', enterGame) 把回调传进了 playerPos 形参，
        // done 恒 undefined → 动画播完 onDone 为空、enterGame 永不执行、
        // running=false 模拟冻结（真实新档 100% 触发；测试全预置 introCine
        // 跳过动画，从未覆盖）
        cine.play('intro', null, enterGame);
      }, 60);
    } else { tryLock(); enterGame(); }
  }
  if (loadedFromSave) {
    const day = Math.floor(st.tMin / 60) + 1;
    btnContinue.innerHTML = '继续调查<span class="sub">第 ' + st.campaign.chapter + ' 章 · ' + WN.Campaign.CHAPTERS[st.campaign.chapter - 1].title + '</span>';
    if (st.campaign.migrationNote) {
      const note = document.createElement('p'); note.textContent = st.campaign.migrationNote;
      note.style.cssText = 'max-width:480px;color:#c8b58d;font-size:13px;line-height:1.7';
      btnContinue.parentNode.appendChild(note);
    }
    btnNew.innerHTML = '重新开始<span class="sub">清除存档 · 从七号营地开始</span>';
    // 两步确认防误删：4s 内二次点击才清除 + 重载（重载后无存档 → 全新开局）
    let armT = null, armedUntil = 0;
    const ARMED = '确认清除存档？<span class="sub">再次点击执行 · 4 秒后自动取消</span>';
    const NORMAL = '重新开始<span class="sub">清除存档 · 从七号营地开始</span>';
    const disarm = () => {
      clearTimeout(armT); armedUntil = 0;
      btnNew.classList.remove('arm'); btnNew.innerHTML = NORMAL;
    };
    document.addEventListener('visibilitychange', () => { if (document.hidden) disarm(); });
    btnNew.addEventListener('click', () => {
      // Background tabs may throttle the timeout. The deadline, not a stale
      // CSS class, determines whether this click may clear a saved game.
      if (!btnNew.classList.contains('arm') || Date.now() >= armedUntil) {
        disarm(); armedUntil = Date.now() + 4000;
        btnNew.classList.add('arm');
        btnNew.innerHTML = ARMED;
        armT = setTimeout(disarm, 4000);
        return;
      }
      clearTimeout(armT);
      try { localStorage.removeItem(SAVE_KEY); } catch {}
      location.reload();
    });
  } else {
    btnContinue.innerHTML = '进入禁区<span class="sub">从七号营地开始调查</span>';
    btnNew.style.display = 'none';
  }
  btnContinue.addEventListener('click', beginRun);

  // ---- 调试接口（真机验收用）----
  window.WN_DEBUG = {
    get sim() { return sim; },
    get state() { return st; },
    teleport(x, z, yaw = 0, pitch = 0) {
      sim.player.pos = [x, WN.Terrain.height(x, z), z];
      sim.player.yaw = yaw; input.yaw = yaw; input.pitch = pitch;
      sim.player.pitch = pitch;
      sim.st.player.x = x; sim.st.player.z = z; sim.st.player.yaw = yaw;
    },
    skipTime(min) { st.tMin += min; },
    save() { WN.Sim.syncToState(sim); const t = WN.State.encode(st); localStorage.setItem(SAVE_KEY, t); return t.length; },
    saveReasons() { return saves; },
    audioRunning() { return audio.isRunning(); },
    audioDetailed() { return audio.detailed(); },
    postfxActive() { return postfx.active; },
    postfxState() { return { active: postfx.active, disabled: postfx.disabled }; },
    longFrames() { return longFrames.slice(); },
    adsState() { return { ads: input.ads, latched: sniperScopeLatched, scoped: document.getElementById('scope-overlay')?.style.display === 'block', fov: +renderer.camera.fov.toFixed(2), pose: JSON.stringify(weaponsView.rig.position) }; },
    renderInfo() {
      const i = renderer.renderer.info;
      return { calls: i.render.calls, tris: i.render.triangles, geoms: i.memory.geometries, tex: i.memory.textures };
    },
    get sceneRef() { return renderer.scene; },
    get fxRef() { return fx; },
    get weaponsViewRef() { return weaponsView; },
    get enemiesViewRef() { return enemiesView; },
    get rendererRef() { return renderer.renderer; },
    get cameraRef() { return renderer.camera; },
    get skyRef() { return renderer.sky; },
    fpsWindow: window.__fps ?? [],
    setRunning(v) { running = v; startEl.style.display = v ? 'none' : 'flex'; },
    // R18 FP Arms 调试可视化开关（武器轴/锚点/指尖/肘极）
    armsDebug(v) { for (const g of Object.values(weaponsView.guns)) { if (g.userData.armsDbg) g.userData.armsDbg.visible = !!v; } },
    perfReset() { perfC.frames = 0; perfC.deltas.length = 0; perfC.simMs = 0; perfC.renderMs = 0; },
    perfSample() {
      return {
        frames: perfC.frames,
        deltas: perfC.deltas.slice(),
        simMsPerFrame: +(perfC.simMs / Math.max(1, perfC.frames)).toFixed(3),
        renderMsPerFrame: +(perfC.renderMs / Math.max(1, perfC.frames)).toFixed(3),
      };
    },
    errors: window.__errs,
    get breakLampPos() { return R._breakLampPos ?? null; },
    get breakLampAlive() { return R._breakLamp ? R._breakLamp.alive : true; },
  };

  window.addEventListener('click', (e) => {
    if (cine.active) { cine.skip(); return; }
    audio.resume();
    // R9.3：指针锁定丢失后的恢复路径（Esc 退出锁定/切换窗口都会解锁；旧版
    // 只在开始按钮时锁一次，丢了就永久没有鼠标视角 = 体感卡死）。点击任意
    // 非 UI 处即重新锁定。
    if (running && !document.pointerLockElement
      && !(e.target instanceof Element && e.target.closest('button, #start, #settings, #ending-banner'))) {
      const p = canvas.requestPointerLock();
      if (p && p.catch) p.catch(() => {});
    }
  });
  document.getElementById('cine-skip')?.addEventListener('click', (e) => { e.stopPropagation(); if (cine.active) cine.skip(); });
  document.getElementById('ending-banner')?.addEventListener('click', () => {
    document.getElementById('ending-banner').classList.remove('show');
  });
})();
