// ============================================================
// WN.R.weaponsView — 第一人称武器视图
// Authored weapon assemblies, a transparent reflex optic and independently moving
// magazines/pump. Skinned hands stay attached through ADS, recoil and reload.
// Weapon state remains authoritative; this module only composes view poses.
// ============================================================
(function () {
  'use strict';
  const WNR = (globalThis.WN.R = globalThis.WN.R || {});

  // ---- 材质桶（按表面语义分：缎面机匣钢 / 聚合物 / 亮钢 / 内衬暗件 / 手套）----
  function mats() {
    return {
      recv: new THREE.MeshStandardMaterial({ color: 0x2e3238, roughness: 0.42, metalness: 0.6 }),  // 机匣（缎面哑光）
      poly: new THREE.MeshStandardMaterial({ color: 0x232629, roughness: 0.85, metalness: 0.08 }), // 聚合物护木/托
      steel: new THREE.MeshStandardMaterial({ color: 0x59636d, roughness: 0.3, metalness: 0.7 }),  // 枪管/钢件
      dark: new THREE.MeshStandardMaterial({ color: 0x191b1f, roughness: 0.6, metalness: 0.3 }),   // 开槽/内衬对比件
      glove: new THREE.MeshStandardMaterial({ color: 0x131a1d, roughness: 0.96, metalness: 0.0 }),
      sleeve: new THREE.MeshStandardMaterial({ color: 0x12191c, roughness: 1.0, metalness: 0.0 }),
      wood: new THREE.MeshStandardMaterial({ color: 0x6b4a2e, roughness: 0.7, metalness: 0.05 }),  // 木托
      brass: new THREE.MeshStandardMaterial({ color: 0xb08d57, roughness: 0.35, metalness: 0.8 }), // 珠状准星
    };
  }

  // R14 第一人称手套手：掌 + 四指（两节微曲包握）+ 拇指 + 袖口/小臂。
  // 旧 R11 手套 GLB 以 0.18 缩放怼在握把上 = 一团黑爪（用户截图实锤），
  // 且与程序手重叠。此实现按 FPS 视图模型惯例：手包握 + 小臂向画面外下侧收。
  function makeGloveHand(M, fw, sleeveDir) {
    const g = new THREE.Group();
    const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
    const palm = new THREE.Mesh(box(0.05, 0.06, 0.056), M.glove);
    g.add(palm);
    for (let i = 0; i < 4; i++) {
      const fx = -fw / 2 + (i + 0.5) * (fw / 4);
      const a1 = new THREE.Mesh(box(fw / 4 + 0.002, 0.028, 0.032), M.glove);
      a1.position.set(fx, 0.02, -0.044); a1.rotation.x = -0.55;
      const a2 = new THREE.Mesh(box(fw / 4 + 0.002, 0.024, 0.028), M.glove);
      a2.position.set(fx, 0.008, -0.062); a2.rotation.x = -1.1;
      g.add(a1, a2);
    }
    const th = new THREE.Mesh(box(0.014, 0.024, 0.04), M.glove);
    th.position.set(0.03, 0.014, -0.016); th.rotation.set(0.15, -0.4, 0.3);
    g.add(th);
    if (sleeveDir) {
      const dir = sleeveDir.clone().normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
      const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.037, 0.034, 0.05, 10), M.sleeve);
      cuff.position.set(0.006, -0.018, 0.05); cuff.quaternion.copy(q);
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.033, 0.04, 0.42, 10), M.sleeve);
      arm.position.copy(dir.clone().multiplyScalar(0.25)).add(new THREE.Vector3(0.01, -0.03, 0.06));
      arm.quaternion.copy(q);
      g.add(cuff, arm);
    }
    g.traverse(o => { o.frustumCulled = false; });
    return g;
  }
  // 在枪组空间放一只手套手（rx/ry/rz 可选）
  function addHand(host, M, px, py, pz, fw, sleeveDir, rot) {
    const h = makeGloveHand(M, fw, sleeveDir);
    h.position.set(px, py, pz);
    if (rot) h.rotation.set(rot[0], rot[1], rot[2]);
    host.add(h);
    return h;
  }

  function buildGun(kind) {
    const g = new THREE.Group();
    const M = mats();
    const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
      g.add(m); return m;
    };
    const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
    const cyl = (r, len, seg = 10) => new THREE.CylinderGeometry(r, r, len, seg);
    // 手部已由模块级 makeGloveHand/addHand 接管（R14：掌+包握手指+小臂）
    const parts = {};
    const Z = Math.PI / 2;

    if (kind === 'ar') {
      // 机匣组
      add(box(0.062, 0.092, 0.3), M.recv, 0, 0, -0.16);                          // 下机匣+上机匣体
      add(box(0.05, 0.016, 0.46), M.recv, 0, 0.056, -0.24);                      // 顶部导轨
      add(box(0.052, 0.006, 0.2), M.dark, 0, 0.065, -0.3);                       // 导轨刻槽段
      add(box(0.006, 0.026, 0.062), M.dark, 0.033, 0.008, -0.12);                // 抛壳窗
      add(box(0.012, 0.026, 0.012), M.recv, 0.035, 0.008, -0.075);               // 抛壳限位凸台
      add(box(0.012, 0.008, 0.075), M.recv, 0, -0.052, -0.135);                  // 扳机护圈
      // 弹匣组（双段+底板 = 弧形弹匣示意；整体随换弹动画插拔）
      const magG = new THREE.Group(); magG.position.set(0, -0.06, -0.28); g.add(magG);
      const m1 = new THREE.Mesh(box(0.05, 0.095, 0.085), M.poly); m1.rotation.x = 0.1; m1.position.y = -0.05; magG.add(m1);
      const m2 = new THREE.Mesh(box(0.048, 0.07, 0.078), M.poly); m2.rotation.x = 0.24; m2.position.set(0, -0.125, 0.008); magG.add(m2);
      const m3 = new THREE.Mesh(box(0.054, 0.018, 0.088), M.dark); m3.rotation.x = 0.24; m3.position.set(0, -0.163, 0.014); magG.add(m3);
      parts.mag = magG; magG.userData.baseY = magG.position.y;
      // 握把 + 枪托
      const grip = add(box(0.036, 0.11, 0.055), M.poly, 0, -0.095, -0.075, 0.4); // 手枪握把（后倾）
      add(box(0.04, 0.014, 0.058), M.dark, 0, -0.146, -0.048, 0.4);              // 握把底帽
      add(cyl(0.021, 0.14, 8), M.recv, 0, 0.012, 0.05, Z);                       // 缓冲管
      add(box(0.048, 0.075, 0.13), M.poly, 0, -0.005, 0.16);                     // 托体
      add(box(0.052, 0.105, 0.022), M.dark, 0, -0.008, 0.235);                   // 托底垫
      // 护木（八棱柱）+ M-LOK 开槽 + 枪管组
      add(cyl(0.034, 0.26, 8), M.poly, 0, 0.004, -0.45, Z);                      // 护木
      add(box(0.006, 0.014, 0.11), M.dark, 0.0345, 0.004, -0.44);                // 侧槽 L
      add(box(0.006, 0.014, 0.11), M.dark, -0.0345, 0.004, -0.44);               // 侧槽 R
      add(box(0.02, 0.03, 0.03), M.steel, 0, 0.02, -0.6);                        // 导气箍
      add(cyl(0.013, 0.3, 8), M.steel, 0, 0.008, -0.72, Z);                      // 枪管
      add(cyl(0.016, 0.06, 8), M.steel, 0, 0.008, -0.885, Z);                    // 消焰器
      add(cyl(0.017, 0.012, 8), M.dark, 0, 0.008, -0.912, Z);                    // 消焰器端环
      // 表尺（机械瞄具：护圈座+柱+照门块）
      add(box(0.018, 0.012, 0.02), M.recv, 0, 0.046, -0.78);                     // 准星座
      parts.frontSight = add(box(0.007, 0.03, 0.01), M.recv, 0, 0.068, -0.78);   // 准星柱
      parts.rearSight = add(box(0.036, 0.022, 0.014), M.recv, 0, 0.058, -0.03);  // 照门
      add(box(0.016, 0.014, 0.004), M.dark, 0, 0.06, -0.038);                    // 觇孔暗示
      // 充电柄（T 形）
      add(box(0.044, 0.01, 0.014), M.steel, 0, 0.052, -0.005);                   // 充电柄
      add(box(0.012, 0.008, 0.02), M.recv, 0.02, 0.052, -0.005);                 // 拉柄 latch
      // 手：扳机手 + 护木手（R14 手套手 + 出画小臂）
      addHand(g, M, 0.005, -0.108, -0.058, 0.05, new THREE.Vector3(0.3, -0.62, 0.8));
      addHand(g, M, -0.008, -0.052, -0.42, 0.056, new THREE.Vector3(-0.24, -0.62, 0.78));
    } else if (kind === 'smg') {
      add(box(0.055, 0.1, 0.4), M.recv, 0, 0, -0.2);
      add(box(0.05, 0.014, 0.3), M.recv, 0, 0.058, -0.22);                       // 导轨
      add(box(0.006, 0.024, 0.055), M.dark, 0.03, 0.006, -0.1);                  // 抛壳窗
      const magG = new THREE.Group(); magG.position.set(0, -0.05, -0.16); g.add(magG);
      const m1 = new THREE.Mesh(box(0.045, 0.2, 0.07), M.poly); m1.position.y = -0.1; magG.add(m1);
      const m2 = new THREE.Mesh(box(0.05, 0.016, 0.075), M.dark); m2.position.y = -0.2; magG.add(m2);
      parts.mag = magG; magG.userData.baseY = magG.position.y;
      add(box(0.034, 0.1, 0.05), M.poly, 0, -0.09, -0.04, 0.35);                 // 握把
      add(box(0.044, 0.05, 0.16), M.poly, 0, 0.005, 0.1);                        // 折托收拢体
      add(cyl(0.012, 0.18, 8), M.steel, 0, 0.01, -0.47, Z);
      add(cyl(0.016, 0.045, 8), M.steel, 0, 0.01, -0.55, Z);                     // 消音示意
      parts.frontSight = add(box(0.008, 0.026, 0.01), M.recv, 0, 0.062, -0.42);
      parts.rearSight = add(box(0.032, 0.02, 0.012), M.recv, 0, 0.058, -0.02);
      addHand(g, M, 0.005, -0.1, -0.028, 0.05, new THREE.Vector3(0.3, -0.62, 0.8));
      addHand(g, M, -0.008, -0.05, -0.3, 0.052, new THREE.Vector3(-0.24, -0.62, 0.78));
    } else {
      // ---- 泵动霰弹枪（木托 + 钢机匣 + 下置管状弹仓）----
      add(box(0.058, 0.085, 0.24), M.recv, 0, 0, -0.18);                         // 机匣
      add(box(0.006, 0.022, 0.05), M.dark, 0.031, 0.006, -0.13);                 // 抛壳窗
      add(cyl(0.015, 0.52, 10), M.steel, 0, 0.012, -0.62, Z);                    // 枪管
      add(cyl(0.011, 0.4, 8), M.dark, 0, -0.028, -0.56, Z);                      // 管状弹仓
      add(box(0.008, 0.01, 0.42), M.dark, 0, 0.034, -0.6);                       // 肋条（vent rib）
      add(box(0.012, 0.008, 0.07), M.recv, 0, -0.05, -0.1);                      // 护圈
      // 泵动护木（含骑手的手——手随泵动滑动）anim 契约：position.z 在 -0.5 基线
      const pumpG = new THREE.Group(); pumpG.position.set(0, 0, -0.5); g.add(pumpG);
      const p1 = new THREE.Mesh(cyl(0.026, 0.16, 10), M.wood); p1.rotation.x = Z; p1.position.set(0, -0.028, 0); pumpG.add(p1);
      const p2 = new THREE.Mesh(cyl(0.0275, 0.012, 10), M.dark); p2.rotation.x = Z; p2.position.set(0, -0.028, -0.05); pumpG.add(p2);
      const p3 = new THREE.Mesh(cyl(0.0275, 0.012, 10), M.dark); p3.rotation.x = Z; p3.position.set(0, -0.028, 0.05); pumpG.add(p3);
      addHand(pumpG, M, -0.006, -0.062, 0.005, 0.056, null);                     // 前手随泵动（泵动手不连长袖）
      parts.pump = pumpG;
      // 枪托（木，带握合斜面 + 贴腮 + 底垫）
      add(box(0.05, 0.1, 0.22), M.wood, 0, -0.02, 0.16, -0.08);                  // 托体
      add(box(0.046, 0.07, 0.06), M.wood, 0, -0.06, 0.05, 0.5);                  // 握把斜面
      add(box(0.052, 0.115, 0.02), M.dark, 0, -0.035, 0.27, -0.08);              // 橡胶底垫
      add(box(0.008, 0.012, 0.008), M.brass, 0, 0.045, -0.86);                   // 珠状准星
      parts.frontSight = add(box(0.008, 0.014, 0.008), M.brass, 0, 0.043, -0.86);
      addHand(g, M, 0.005, -0.095, -0.055, 0.05, new THREE.Vector3(0.3, -0.62, 0.8));
    }
    g.traverse(m => { m.castShadow = false; m.frustumCulled = false; });
    g.userData.parts = parts;
    return g;
  }

  function create(camera, rdr) {
    const rig = new THREE.Group();
    camera.add(rig);
    const guns = {};
    for (const wid of ['ar', 'smg', 'sg', 'sniper']) {
      const gun = wid==='smg' ? buildGun(wid) : new THREE.Group();
      gun.visible = false;
      rig.add(gun);
      guns[wid] = gun;
    }
    // 基础持枪位（腰际/肩位）
    // Move the assembly, including grip contacts, into anatomical reach. The
    // previous distance forced the support shoulder forward by 17–21 cm.
    const HIP = new THREE.Vector3(0.085, -0.025, -0.20);
    const ADS = new THREE.Vector3(0, 0.1, -0.20);
    const sightTarget = new THREE.Vector3();
    const poseTarget = new THREE.Vector3(), basePosition=new THREE.Vector3(), posePivot=new THREE.Vector3(), rotatedPivot=new THREE.Vector3(), upAxis = new THREE.Vector3(0,1,0);
    let kick = 0, swayX = 0, swayY = 0, reloadAnim = 0, sprintAmt = 0;
    // R12 分层武器 feel：weapon mesh 动画与 camera/aim 完全独立
    let inertiaX = 0, inertiaY = 0;    // 转向惯性（枪 lag behind 相机转动）
    let lastYaw = 0, lastPitch = 0;    // 帧间差分
    let landDip = 0;                    // 落地下沉
    let breathT = 0;                    // 呼吸相位
    let adsE = 0;                       // ADS 过渡 easing 0→1
    // AAA 手感：开火冲量分离——上跳(pitch)/侧偏(yaw)/滚转(roll)/后移(z)
    // 四个分量各自独立衰减速率，枪口动作不再是单一"缩放抖动"
    let kP = 0, kY = 0, kR = 0, kZ = 0;

    function update(sim, inp, dt, recoilP) {
      const wid = sim.st.player.weapon;
      curWid = wid;
      for (const [k, gun] of Object.entries(guns)) {
        gun.visible = (k === wid) && !sim.player.dead;
      }
      const gun = guns[wid];
      if (!gun) return;
      const ads = inp.ads;
      // R12 ADS transition：smoothstep easing（非线性 lerp——瞬间 teleport 或太慢）
      adsE += ((ads ? 1 : 0) - adsE) * Math.min(1, dt * 10);
      const adsEased = adsE * adsE * (3 - 2 * adsE); // smoothstep
      if(gun.userData.parts?.stock)gun.userData.parts.stock.visible=adsEased<.5;
      gun.rotation.y = -(gun.userData.cant ?? 0) * adsEased;
      sightTarget.copy(gun.userData.sight ?? {x:.03,y:-.14,z:-.30}).applyAxisAngle(upAxis,gun.rotation.y);
      ADS.x = -sightTarget.x; ADS.y = -sightTarget.y;
      poseTarget.copy(HIP).lerp(ADS,adsEased);
      // 开火后坐（分离冲量：pitch 快回正 / z 慢复位 / yaw+roll 每发随机侧向）
      // R12 分层后坐：kick 快攻（<50ms 达峰）慢收（>200ms）；aim displacement 由 sim.recoil 独立管理
      kP = Math.max(0, kP - kP * Math.min(1, dt * 7) - dt * 0.3);
      kY -= kY * Math.min(1, dt * 5);
      kR -= kR * Math.min(1, dt * 4.5);
      kZ -= kZ * Math.min(1, dt * 6);
      poseTarget.z += kZ * 0.06;
      // R12 转向惯性：武器 rotation 滞后于相机 rotation delta（gun has weight）
      {
        const dYaw = sim.player.yaw - lastYaw, dPitch = sim.player.pitch - lastPitch;
        lastYaw = sim.player.yaw; lastPitch = sim.player.pitch;
        inertiaX += (THREE.MathUtils.clamp(-dYaw * 2.2,-.055,.055) - inertiaX) * Math.min(1, dt * 6);
        inertiaY += (THREE.MathUtils.clamp(dPitch * 1.6,-.045,.045) - inertiaY) * Math.min(1, dt * 6);
      }
      rig.rotation.x = kP * 0.12 + inertiaY;
      rig.rotation.y = kY * 0.055 + inertiaX;
      // R12 呼吸：极微幅 idle 浮动（brahtT 独立累计——不跟 performance.now 同步跳）
      breathT += dt;
      const brX = Math.sin(breathT * 1.4) * 0.0025;
      const brY = Math.sin(breathT * 0.9) * 0.0018;
      const aimSteady = 1-adsEased*.94;
      poseTarget.x += brX*aimSteady;
      poseTarget.y += brY*aimSteady;
      // R12 落地反应：onGround 从 false→true 瞬间 dip
      {
        const grounded = sim.player.onGround !== false;
        if (grounded && landDip < -0.001) { /* 触发一次 dip */ }
        landDip += ((grounded ? 0 : -0.04) - landDip) * Math.min(1, dt * (grounded ? 12 : 4));
        poseTarget.y += landDip;
      }
      const pl = sim.player;
      const hs = Math.hypot(pl.vel[0], pl.vel[2]);
      const t = performance.now() / 1000;
      swayX += ((Math.sin(t * 2.1) * 0.006 * (0.4 + hs / 6)) - swayX) * Math.min(1, dt * 5);
      swayY += ((Math.sin(t * 4.2) * 0.004 * (0.4 + hs / 6)) - swayY) * Math.min(1, dt * 5);
      poseTarget.x += swayX*aimSteady;
      poseTarget.y += swayY*aimSteady + (pl.crouchAmt * 0.02)*(1-adsEased);
      // 换弹动画（下沉翻转 + 弹匣抽插）——滚转与后坐 roll 叠加
      const ws = sim.weapons[wid];
      reloadAnim = ws && ws.reloading > 0 ? Math.min(1, reloadAnim + dt * 5) : Math.max(0, reloadAnim - dt * 5);
      rig.rotation.z = kR * 0.07 - reloadAnim * 0.12;
      poseTarget.y -= reloadAnim * 0.03;
      // 疾跑姿态（P1-C 感知层）：压枪口 + 下沉后拉 + 跑动摆动——不看 HUD 也知道在疾跑
      sprintAmt += ((pl.sprinting ? 1 : 0) - sprintAmt) * Math.min(1, dt * 6);
      poseTarget.y -= sprintAmt * 0.045;
      poseTarget.z += sprintAmt * 0.03;
      rig.rotation.x -= sprintAmt * 0.14;
      rig.rotation.z += Math.sin(t * 9.5) * 0.045 * sprintAmt + sprintAmt * 0.06;
      // Compose offsets once, then smooth. Adding them to the previous frame
      // accumulated breathing/reload offsets and dragged hands off screen.
      basePosition.lerp(poseTarget,Math.min(1,dt*(ads?12:9)));
      // Recoil and tilt rotate around the firing grip. Rotating around the top
      // of the receiver also pushed the wrists forward, stretching the support
      // arm as soon as the muzzle rose, even with a correctly fitted idle pose.
      posePivot.fromArray(gun.userData.armRig?.arms[1].p.wrist??[.09,-.32,-.04]).applyQuaternion(gun.quaternion);
      rotatedPivot.copy(posePivot).applyQuaternion(rig.quaternion);
      rig.position.copy(basePosition).add(posePivot).sub(rotatedPivot);
      WNR.firstPersonArms.update(gun, {dt, aim:adsEased, reloading:ws?.reloading??0, reloadDuration:WN.Weapons.DEFS[wid]?.reload??1, pump:ws?.pump??0, fire:!!inp.fire});
    }

    // R9.5：投掷反馈（出手瞬间视模型下沉回弹——G 键有触觉回应）
    function throwAnim() {
      kZ = Math.min(2.5, kZ + 1.1);
      kP = Math.min(2.4, kP + 0.8);
      kR = Math.max(-2, Math.min(2, kR + 0.5));
    }
    // 每发随机冲量：sg 重 / ar 中 / smg 轻；ADS 抵肩冲量收敛
    function onFire(wid, ads) {
      const pow = (wid === 'sg' ? 1.55 : wid === 'sniper' ? 1.7 : wid === 'ar' ? 1.0 : 0.7) * (ads ? 0.82 : 1);
      kick = 1;
      kP = Math.min(2.4, kP + pow * (0.85 + Math.random() * 0.3));
      kY = Math.max(-2, Math.min(2, kY + (Math.random() - 0.5) * 2 * pow * 0.6));
      kR = Math.max(-2, Math.min(2, kR + (Math.random() - 0.5) * 2 * pow * 0.55));
      kZ = Math.min(2.5, kZ + pow * (0.9 + Math.random() * 0.25));
    }

    // R10.2 武器金属质感：武器专用 PMREM 环境贴图（不污染全局 scene.environment）
    // ——金属度没有 envMap 时只能吃灯光 diffuse，读作塑料；有 envMap 才有金属反射
    let ENV = null;
    if (rdr && THREE.PMREMGenerator) {
      try {
        const pmrem = new THREE.PMREMGenerator(rdr.renderer);
        const es = new THREE.Scene();
        es.add(new THREE.Mesh(new THREE.SphereGeometry(10, 16, 8),
          new THREE.MeshBasicMaterial({ color: 0x9db8d4, side: THREE.BackSide })));
        const gnd = new THREE.Mesh(new THREE.CircleGeometry(10, 24),
          new THREE.MeshBasicMaterial({ color: 0xd4dade }));
        gnd.rotation.x = -Math.PI / 2; gnd.position.y = -2; es.add(gnd);
        const sunBall = new THREE.Mesh(new THREE.SphereGeometry(1.3, 12, 8),
          new THREE.MeshBasicMaterial({ color: 0xfff2dd }));
        sunBall.position.set(-6, 5, 3); es.add(sunBall);
        ENV = pmrem.fromScene(es, 0.04).texture;
        pmrem.dispose();
      } catch (e) { ENV = null; }
    }

    let curWid = 'ar';
    function muzzleWorld() {
      const anchor=guns[curWid]?.userData.muzzle;if(!anchor)return null;
      const point=new THREE.Vector3();anchor.getWorldPosition(point);
      return Number.isFinite(point.x+point.y+point.z)?point.toArray():null;
    }
    // Viewmodels use the original component assemblies. World assets retain
    // their independent loading path and never supply a welded first-person gun.
    const active=['ar','sg','sniper'].map(kind=>WNR.authoredWeapons.create(kind,guns[kind],ENV));
    Promise.all(active.map((gun,i)=>WNR.firstPersonArms.attach(gun,['ar','sg','sniper'][i])))
      .catch(error=>{window.__armsErr=String(error?.stack??error).slice(0,500);});
    return { rig, guns, update, onFire, throwAnim, muzzleWorld: () => muzzleWorld(), hipPose:HIP.clone() };
  }

  WNR.weaponsView = { create };
})();
