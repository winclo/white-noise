// ============================================================
// WN.R.enemiesView — 敌方单元视觉（R9 重构）
// · 三种轮廓原型（替代单一"圆桶"）：
//   sentinel 哨兵（柱身+装甲+天线）/ drone 旋翼无人机（球体+旋翼环，
//   悬停）/ hound 猎犬（低宽底盘，增援专用）/ heavy 重装（宽体双传感条，
//   第二章核心区）
// · 预建 24 池：运行时零 Mesh/灯光增删 —— 增援生成不再触发着色器重编译
//   （旧实现每个新敌人带一个 SpotLight，加入/移除都会全材质重编译，
//   是"跑步/战斗中卡一下"的实锤根因之一）
// · 手电预算：全场仅 2 盏常驻 SpotLight，动态指派给最近的 2 名存活敌人
// ============================================================
(function () {
  'use strict';
  const WNR = (globalThis.WN.R = globalThis.WN.R || {});

  // 真实池大小=下方 KINDS 表长度（42，R14.4 口径）；POOL_N 是历史死代码已删

  function archetypeFor(id) {
    if (id.startsWith('sq')) return 'hound';    // 区域压力增援
    if (id.startsWith('e_t')) return 'drone';   // 冻原游猎
    if (id.startsWith('e_c')) return 'heavy';   // 第二章核心区
    if (id.startsWith('e_x')) return 'heavy';   // 第三章黑日区（重装驻守）
    if (id.startsWith('dfh')) return 'heavy';   // R20 M8 守御波重装
    if (id.startsWith('df')) return 'sentinel'; // R20 M8 守御波哨兵（旧 sq 前缀全渲染成猎犬）
    return 'sentinel';                          // 站点哨兵（默认）
  }

  function create(scene) {
    const group = new THREE.Group();
    scene.add(group);

    // ---- 共享几何 ----
    const G = {
      capsule: new THREE.CapsuleGeometry(0.34, 0.9, 4, 10),
      sphere: new THREE.SphereGeometry(0.2, 10, 8),
      lamp: new THREE.SphereGeometry(0.06, 6, 5),
      ball: new THREE.SphereGeometry(0.42, 12, 10),
      rotor: new THREE.TorusGeometry(0.55, 0.05, 6, 18),
      blade: new THREE.BoxGeometry(0.09, 0.02, 0.5),
      chassis: new THREE.BoxGeometry(0.9, 0.34, 1.2),
      skirt: new THREE.BoxGeometry(0.7, 0.18, 1.0),
      leg: new THREE.BoxGeometry(0.09, 0.42, 0.12),
      bar: new THREE.BoxGeometry(0.5, 0.07, 0.07),
      plate: new THREE.BoxGeometry(0.5, 0.4, 0.06),
      antenna: new THREE.CylinderGeometry(0.015, 0.015, 0.55, 5),
      eye: new THREE.SphereGeometry(0.07, 8, 6),
      // R9.5 细节件（AA 可读性：轮廓+发光传感+装甲分层）
      visor: new THREE.BoxGeometry(0.2, 0.055, 0.06),
      pack: new THREE.BoxGeometry(0.34, 0.42, 0.18),
      pauldron: new THREE.BoxGeometry(0.2, 0.12, 0.3),
      jaw: new THREE.BoxGeometry(0.24, 0.06, 0.18),
      fin: new THREE.BoxGeometry(0.05, 0.16, 0.22),
      stack: new THREE.CylinderGeometry(0.05, 0.06, 0.42, 6),
      pod: new THREE.BoxGeometry(0.16, 0.16, 0.34),
      gimbal: new THREE.CylinderGeometry(0.07, 0.09, 0.1, 8),
      strobe: new THREE.SphereGeometry(0.045, 6, 5),
      skid: new THREE.BoxGeometry(0.05, 0.05, 0.6),
    };

    // 按原型构建视觉体（无灯光——手电是全局 2 盏常驻 SpotLight）
    function buildVisual(kind) {
      const root = new THREE.Group();
      const parts = { root, kind };
      const bodyMat = new THREE.MeshStandardMaterial({
        color: kind === 'heavy' ? 0x3d3a34 : kind === 'drone' ? 0x4a4d52 : kind === 'hound' ? 0x50483e : 0x4e4a42,
        roughness: 0.85,
      });
      const trimMat = new THREE.MeshStandardMaterial({ color: 0x8f8377, roughness: 0.8 });
      parts.mat = bodyMat;

      if (kind === 'drone') {
        const body = new THREE.Mesh(G.ball, bodyMat);
        root.add(body);
        const ring = new THREE.Mesh(G.rotor, trimMat);
        ring.rotation.x = Math.PI / 2; ring.position.y = 0.18;
        root.add(ring);
        for (let i = 0; i < 3; i++) {
          const blade = new THREE.Mesh(G.blade, trimMat);
          blade.rotation.y = (i / 3) * Math.PI * 2;
          blade.position.set(Math.cos(blade.rotation.y) * 0.5, 0.18, Math.sin(blade.rotation.y) * 0.5);
          blade.rotation.z = 0.5;
          root.add(blade);
          parts.rotorRing = ring;
        }
        const eye = new THREE.Mesh(G.eye, new THREE.MeshBasicMaterial({ color: 0xfff2c8 }));
        eye.position.set(0, -0.08, -0.36);
        root.add(eye);
        parts.lamp = eye;
        const det2 = new THREE.Group(); root.add(det2); parts.det = det2;
        const gim = new THREE.Mesh(G.gimbal, trimMat);
        gim.position.set(0, -0.3, -0.1);
        det2.add(gim);
        const strobe = new THREE.Mesh(G.strobe, new THREE.MeshBasicMaterial({ color: 0xff4030 }));
        strobe.position.set(0, 0.42, 0);
        det2.add(strobe);
        parts.strobe = strobe;
        for (const [sx, sz] of [[-0.3, -0.3], [0.3, -0.3], [-0.3, 0.3], [0.3, 0.3]]) {
          const skid = new THREE.Mesh(G.skid, trimMat);
          skid.position.set(sx, -0.38, sz);
          det2.add(skid);
        }
        root.position.y = 0.25; // 悬停高度
      } else if (kind === 'hound') {
        const chassis = new THREE.Mesh(G.chassis, bodyMat);
        chassis.position.y = 0.55;
        root.add(chassis);
        const skirt = new THREE.Mesh(G.skirt, trimMat);
        skirt.position.y = 0.32;
        root.add(skirt);
        parts.legs = [];
        for (const [lx, lz] of [[-0.32, -0.42], [0.32, -0.42], [-0.32, 0.42], [0.32, 0.42]]) {
          const leg = new THREE.Mesh(G.leg, bodyMat);
          leg.position.set(lx, 0.16, lz);
          root.add(leg);
          parts.legs.push(leg);
        }
        const eye = new THREE.Mesh(G.eye, new THREE.MeshBasicMaterial({ color: 0xfff2c8 }));
        eye.position.set(0, 0.66, -0.62);
        root.add(eye);
        parts.lamp = eye;
        const barrel = new THREE.Mesh(G.bar, bodyMat);
        barrel.position.set(0.14, 0.62, -0.5);
        root.add(barrel);
        const det3 = new THREE.Group(); root.add(det3); parts.det = det3;
        const headW = new THREE.Mesh(G.pauldron, bodyMat);
        headW.position.set(0, 0.6, -0.62);
        det3.add(headW);
        for (const jx of [-0.08, 0.08]) {
          const jaw = new THREE.Mesh(G.jaw, trimMat);
          jaw.position.set(jx, 0.5, -0.66);
          det3.add(jaw);
        }
        for (let fi = 0; fi < 3; fi++) {
          const fin = new THREE.Mesh(G.fin, trimMat);
          fin.position.set(0, 0.76 - fi * 0.02, -0.1 + fi * 0.28);
          det3.add(fin);
        }
        const tail = new THREE.Mesh(G.antenna, trimMat);
        tail.scale.set(1.4, 1.6, 1.4);
        tail.position.set(0, 0.85, 0.6); tail.rotation.x = 0.5;
        det3.add(tail);
      } else if (kind === 'heavy') {
        const chassis = new THREE.Mesh(G.chassis, bodyMat);
        chassis.scale.set(1.25, 1.9, 1.1);
        chassis.position.y = 0.85;
        root.add(chassis);
        for (const sx of [-1, 1]) {
          const bar = new THREE.Mesh(G.bar, new THREE.MeshBasicMaterial({ color: 0xd8dde2 }));
          bar.position.set(sx * 0.3, 1.45, -0.42);
          root.add(bar);
        }
        const lamp = new THREE.Mesh(G.lamp, new THREE.MeshBasicMaterial({ color: 0xfff2c8 }));
        lamp.position.set(0, 1.68, -0.3);
        root.add(lamp);
        parts.lamp = lamp;
        const det4 = new THREE.Group(); root.add(det4); parts.det = det4;
        for (const ex of [-0.16, 0, 0.16]) {
          const e3 = new THREE.Mesh(G.eye, new THREE.MeshBasicMaterial({ color: 0xd8dde2 }));
          e3.position.set(ex, 1.52, -0.52);
          det4.add(e3);
        }
        for (const sx of [-1, 1]) {
          const pod = new THREE.Mesh(G.pod, trimMat);
          pod.position.set(sx * 0.62, 1.35, 0.1);
          det4.add(pod);
          const st2 = new THREE.Mesh(G.stack, trimMat);
          st2.position.set(sx * 0.28, 1.85, 0.42);
          det4.add(st2);
          const hip = new THREE.Mesh(G.pauldron, trimMat);
          hip.scale.set(1.1, 0.9, 1.4);
          hip.position.set(sx * 0.55, 0.62, 0);
          det4.add(hip);
        }
      } else { // sentinel
        const body = new THREE.Mesh(G.capsule, bodyMat);
        root.add(body);
        const head = new THREE.Mesh(G.sphere, trimMat);
        head.position.y = 0.78;
        root.add(head);
        const det = new THREE.Group(); root.add(det); parts.det = det;
        const visor = new THREE.Mesh(G.visor, new THREE.MeshBasicMaterial({ color: 0x9fe8ff }));
        visor.position.set(0, 0.8, -0.24);
        det.add(visor);
        parts.visor = visor;
        const pack = new THREE.Mesh(G.pack, trimMat);
        pack.position.set(0, 0.55, 0.32);
        det.add(pack);
        for (const ax of [-0.1, 0.12]) {
          const a2 = new THREE.Mesh(G.antenna, trimMat);
          a2.position.set(ax, 0.95, 0.34); a2.rotation.x = -0.2;
          det.add(a2);
        }
        for (const sx of [-1, 1]) {
          const pd = new THREE.Mesh(G.pauldron, trimMat);
          pd.position.set(sx * 0.38, 0.55, 0);
          det.add(pd);
        }
        const plate = new THREE.Mesh(G.plate, trimMat);
        plate.position.set(0, 0.15, 0.3);
        plate.rotation.x = -0.15;
        root.add(plate);
        const antenna = new THREE.Mesh(G.antenna, trimMat);
        antenna.position.set(0.22, 1.05, 0.1);
        antenna.rotation.z = 0.18;
        root.add(antenna);
        const lamp = new THREE.Mesh(G.lamp, new THREE.MeshBasicMaterial({ color: 0xfff2c8 }));
        lamp.position.set(0, 0.62, -0.3);
        root.add(lamp);
        parts.lamp = lamp;
      }
      root.visible = false;
      group.add(root);
      return parts;
    }

    // R10.3： rigged GLB 集成（原 R10 块已删——旧实现把同一 GLB 实例 add 进
    // 8 个池根，Object3D 单父级约束下只有最后一个生效 = 其余哨兵隐形）
    // 原型 → 模型资产键（AssetManager MANIFEST）
    const KIND_ASSET = { sentinel: 'enemy', hound: 'enemyHound', drone: 'enemyDrone', heavy: 'enemyMech' };
    // 带独立骨架的深克隆（r147 SkinnedMesh.clone 共享 skeleton——共享骨架会让
    // 所有实例跟着同一个 mixer 动，必须逐实例重建 Skeleton 再 bind）
    function cloneSkinned(src) {
      const dst = src.clone(true);
      const map = new Map();
      const srcSk = [], dstSk = [];
      (function walk(a, b) {
        map.set(a, b);
        if (a.isSkinnedMesh) { srcSk.push(a); dstSk.push(b); }
        const ca = a.children, cb = b.children;
        for (let i = 0; i < ca.length; i++) walk(ca[i], cb[i]);
      })(src, dst);
      for (let i = 0; i < srcSk.length; i++) {
        const sk = srcSk[i].skeleton;
        const bones = sk.bones.map(b => map.get(b));
        const ns = new THREE.Skeleton(bones, sk.boneInverses.slice());
        dstSk[i].bind(ns, dstSk[i].bindMatrix);
      }
      return dst;
    }

    function attachGLBVisuals() {
      if (!WN.R.assets) return;
      WN.R.assets.loadAll().then(() => {
        for (const p of pool) {
          const key = KIND_ASSET[p.kind];
          const glb = WN.R.assets.get(key);
          if (!glb) continue;
          const clone = cloneSkinned(glb);
          clone.rotation.y = Math.PI;  // 混元模型面向 +Z，游戏 forward 约定 -Z（实测背对玩家）→ 转 180°
          // R11 P1 可读性重构：非全模提亮——
          // ① albedo 微提亮（保持材质差异）
          // ② 金属度降低（雪地反光中不融合）
          // ③ 局部反射条（胸/肩 emissive strip——hero 品质识别标记）
          clone.traverse(o => {
            if (o.isMesh && o.material) {
              // Object3D 深克隆仍共享材质；先复制，再调色，避免 64 个池位
              // 连续改写原始 GLB 材质，造成后创建的敌人颜色过曝。
              o.material = o.material.clone();
              // R16 可读性：×1.32 提亮 + 基础微自发光（逆光下不再纯黑剪影）
              o.material.color.multiplyScalar(1.24);
              o.material.color.offsetHSL(0, 0.03, 0.03);
              o.material.metalness = Math.min(0.4, o.material.metalness ?? 0.3);
              o.material.roughness = Math.max(0.5, o.material.roughness ?? 0.7);
              if (o.material.emissive) o.material.emissive.setHex(0x141517);
            }
          });
          // ② 局部反射条：胸/肩 emissive 条（薄 box，敌我可辨）
          const stripY = { sentinel: 1.25, heavy: 1.45, hound: 0.6, drone: 0.4 }[p.kind] ?? 1.2;
          const strip = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.03, 0.2),
            new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xff6633, emissiveIntensity: 0.8 }));
          strip.position.set(0, stripY, -0.05);
          clone.add(strip);
          const stripL = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.15, 0.06),
            new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0x2288ff, emissiveIntensity: 0.6 }));
          stripL.position.set(-0.12, stripY + 0.08, 0);
          clone.add(stripL);
          const stripR = stripL.clone();
          stripR.position.x = 0.12;
          clone.add(stripR);
          // 材质已逐池实例化（受击闪白按敌独立）
          const mats = [];
          clone.traverse(o => {
            if (o.isMesh) mats.push(o.material);
          });
          p.root.children.forEach(c => { if (c && c.isObject3D) c.visible = false; });
          p.root.add(clone);
          // 头顶识别灯（全角度可读）：巡逻青 → 交战红
          const LIGHT_Y = { sentinel: 1.62, heavy: 1.9, hound: 0.78, drone: 0.55 }[p.kind] ?? 1.4;
          const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 5),
            new THREE.MeshBasicMaterial({ color: 0x40c8ff }));
          beacon.position.set(0, LIGHT_Y, 0);
          clone.add(beacon);
          const mixer = new THREE.AnimationMixer(clone);
          const actions = {};
          for (const clip of (glb.userData.clips ?? [])) actions[clip.name] = mixer.clipAction(clip);
          p.glb = { clone, mixer, actions, mats, cur: null, hover: p.kind === 'drone', beacon,
            feet: WNR.footPlacement.create(clone) };
        }
      });
    }
    // R14.4 池 24→42：刷兵点超卖 → 尸体槽被共享活敌抢走=站尸/瞬移。
    // R20 42→64：五六章叠加后真实并发可达 50+（巡逻+中继守卫 9+守御波 4+压力小队
    // +增援波+巢穴守卫），42 槽实测（30 敌压测并发 59）再次进入抢占区间。
    const KINDS = ['sentinel', 'sentinel', 'sentinel', 'sentinel', 'sentinel', 'sentinel', 'sentinel', 'sentinel',
      'sentinel', 'sentinel', 'sentinel', 'sentinel', 'sentinel', 'sentinel', 'sentinel', 'sentinel',
      'sentinel', 'sentinel', 'sentinel', 'sentinel', 'sentinel', 'sentinel', 'sentinel', 'sentinel',
      'sentinel', 'sentinel', 'sentinel', 'sentinel',
      'hound', 'hound', 'hound', 'hound', 'hound', 'hound', 'hound', 'hound', 'hound', 'hound',
      'hound', 'hound', 'hound', 'hound',
      'drone', 'drone', 'drone', 'drone', 'drone', 'drone', 'drone', 'drone', 'drone', 'drone',
      'drone', 'drone',
      'heavy', 'heavy', 'heavy', 'heavy', 'heavy', 'heavy', 'heavy', 'heavy', 'heavy', 'heavy'];
    const pool = KINDS.map(k => buildVisual(k));
    const free = pool.slice();
    const byId = new Map();

    // 全场常驻 2 盏手电（预算固定 → 运行时零灯光增删）
    const torches = [0, 1].map(() => {
      const s = new THREE.SpotLight(0xffe8b8, 0, 26, 0.42, 0.5, 1.2);
      const t = new THREE.Object3D();
      scene.add(t);
      s.target = t;
      scene.add(s);
      return { s, t };
    });

    function acquire(id) {
      let v = byId.get(id);
      if (v) return v;
      // 原型匹配优先（同类复用），否则取任意空闲
      const want = archetypeFor(id);
      let idx = free.findIndex(p => p.kind === want);
      if (idx < 0) idx = free.findIndex(p => p.kind === 'sentinel');
      if (idx >= 0) {
        v = free.splice(idx, 1)[0];
      } else {
        // R20 池耗尽：旧代码 `?? pool[0]` 不解除旧映射 → 双 id 共槽，尸体被活敌
        // 下一帧带跑（站尸/瞬移真凶）。现在优先抢「已回收」槽（deadDone=尸体已
        // 隐形，视觉零损失）；仍不足才抢活敌槽并解除其映射（下帧它再走正常获取）
        for (const [oid, slot] of byId) {
          if (slot.deadDone) { byId.delete(oid); v = slot; break; }
        }
        if (!v) {
          for (const [oid, slot] of byId) {
            if (oid !== id) { byId.delete(oid); v = slot; break; }
          }
        }
        if (!v) v = pool[0];
      }
      byId.set(id, v);
      // GLB 复位：清动画状态（death clamp 不能带到下一个敌人）
      v.deadDone = false;
      v.visualSpeed = 0;
      v.bank = 0;
      v.prevYaw = null;
      v.root.rotation.set(0, 0, 0);
      if (v.glb) {
        v.glb.cur = null;
        WNR.footPlacement.reset(v.glb.feet);
        for (const a of Object.values(v.glb.actions)) a.stop();
      }
      return v;
    }
    attachGLBVisuals();

    function sync(sim, dt) {
      const seen = new Set();
      // 手电预算：距玩家最近的 2 名存活敌人
      const near = sim.enemies.filter(e => e.alive)
        .map(e => ({ id: e.id, d: (e.pos[0] - sim.player.pos[0]) ** 2 + (e.pos[2] - sim.player.pos[2]) ** 2 }))
        .sort((a, c) => a.d - c.d).slice(0, 2).map(e => e.id);
      for (const e of sim.enemies) {
        seen.add(e.id);
        const b = acquire(e.id);
        const torchOn = e.alive && near.includes(e.id) && e.state !== 'patrol';
        b.torchOn = torchOn; // 手电指派在池外统一处理
        if (!e.alive) {
          if (b.glb) {
            // R10.3 GLB：死亡由骨骼动画呈现（death clip 一次性 + clamp）
            const g = b.glb;
            if (b.deadDone) continue;
            // R14.4 钉位：尸体位置/朝向每帧回写（槽位若被复用不再被活敌带跑）
            b.root.position.set(e.pos[0], e.pos[1], e.pos[2]);
            b.root.rotation.y = e.yaw;  // 已回收：保持隐形（sim 里尸体还在会反复 acquire）
            if (g.cur !== 'death' && g.actions.death) {
              g.cur = 'death';
              // R14.4：停掉 idle/walk 等其余动作——否则与死亡 clip 各 50% 权重
              // 混合，倒地角度被折半（实测 84°→42°，尸体"不倒地"元凶之二）
              for (const [nm2, a2] of Object.entries(g.actions)) {
                if (nm2 !== 'death' && nm2 !== 'hitReaction') a2.stop();
              }
              // R12 死亡表演：先 0.2s hit flinch 再切入 death clip
              if (g.actions.hitReaction) {
                const hr = g.actions.hitReaction;
                hr.reset(); hr.setLoop(THREE.LoopOnce, 1); hr.clampWhenFinished = true;
                hr.play(); g.mixer.update(dt / 3);
                setTimeout(() => { try { hr.stop(); } catch {} }, 200);
              }
              const a = g.actions.death;
              a.reset(); a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; a.play();
              g.mixer.update(dt);
              // R10.8 死亡瞬间清受击白闪（带闪死亡会永久泛白——用户反馈"变白"元凶之一）
              for (const m of g.mats) { m.emissive.setScalar(0); m.userData.baseColor = m.color.clone(); }
            }
            // 无人机坠落：core 侧 e.alt 以 10m/s 衰减（击落坠地）——绝对高度防累加翻倍
            if (g.hover) b.root.position.y = e.pos[1] + (e.alt || 0);
            b.deadT = (b.deadT ?? 0) + dt;
            const D2 = (e.pos[0] - sim.player.pos[0]) ** 2 + (e.pos[2] - sim.player.pos[2]) ** 2;
            // R10.8 尸体雪覆：室外（非设施内）45s 渐白；室内不变
            if (b.deadT > 2.2) {
              const indoor = Math.abs(e.pos[0] - 300) < 10.2 && e.pos[2] > -50 && e.pos[2] < -24;
              if (!indoor && g.baseColors) {
                const t = Math.min(1, Math.max(0, (b.deadT - 6) / 40));
                for (let i = 0; i < g.mats.length; i++) {
                  g.mats[i].color.setRGB(
                    g.baseColors[i].r + (1.5 - g.baseColors[i].r) * t,
                    g.baseColors[i].g + (1.55 - g.baseColors[i].g) * t,
                    g.baseColors[i].b + (1.65 - g.baseColors[i].b) * t);
                  g.mats[i].roughness = Math.min(1, 0.6 + t * 0.4);
                }
              }
              // 死亡动画 1.5s 已 clamp：>2.2s 停步 mixer（姿态保持，也修"尸体还在动"）
            } else {
              if (D2 < 3600) g.mixer.update(dt);
            }
            // 尸体停留 60s 再回收（用户反馈：消失太快）；>15s 且 70m 外提前回收（池预算）
            if (!g.baseColors && g.mats.length) g.baseColors = g.mats.map(m => m.color.clone());
            if (b.deadT > 60 || (b.deadT > 15 && D2 > 4900)) {
              b.root.visible = false; b.deadT = 0; b.deadDone = true;
              byId.delete(e.id); free.push(b);
            }
            continue;
          }
          // 倒地
          b.root.rotation.z = Math.min(Math.PI / 2, (b.root.rotation.z || 0) + dt * 3);
          b.root.position.y = Math.max(-0.6, (b.root.position.y || 0) - dt * 0.3);
          // R9.5：尸体动画完成后归还原型——掉落必掉化后击杀率高，24 池不回收
          // 会耗尽（sim.enemies 保留尸体），后续敌人拿错轮廓（实测踩坑）
          b.deadT = (b.deadT ?? 0) + dt;
          if (b.deadT > 60) {  // 尸体停留 60s（用户反馈：消失太快）
            b.root.visible = false;
            b.deadT = 0; b.deadDone = true;
            byId.delete(e.id);
            free.push(b);
          }
          continue;
        }
        const tx = e.pos[0], ty = e.pos[1] + (b.glb?.hover ? (e.alt || 0) : 0), tz = e.pos[2];
        const snap = !b.root.visible || (b.root.position.x - tx) ** 2 + (b.root.position.z - tz) ** 2 > 9;
        if (snap) {
          b.root.position.set(tx, ty, tz); b.root.rotation.y = e.yaw;
          if (b.glb) WNR.footPlacement.reset(b.glb.feet);
        }
        else {
          const alpha = Math.min(1, dt * 18);
          b.root.position.x += (tx - b.root.position.x) * alpha;
          b.root.position.y += (ty - b.root.position.y) * alpha;
          b.root.position.z += (tz - b.root.position.z) * alpha;
        }
        if (!snap) {
          const turn = Math.atan2(Math.sin(e.yaw - b.root.rotation.y), Math.cos(e.yaw - b.root.rotation.y));
          b.root.rotation.y += turn * Math.min(1, dt * 12);
        }
        // R9.5 LOD：细节件仅 32m 内渲染（camp 场景 20 敌全量细节曾把 draw call 推高 114）
        if (b.det) b.det.visible = (e.pos[0] - sim.player.pos[0]) ** 2 + (e.pos[2] - sim.player.pos[2]) ** 2 < 1024;
        // ---- 行走/悬停动画（按原型）----
        const actualSpeed = Math.max(0, e.moving ?? 0);
        b.visualSpeed = (b.visualSpeed ?? 0) + (actualSpeed - (b.visualSpeed ?? 0)) * Math.min(1, dt * 8);
        const speed = b.visualSpeed;
        e._walkPhase = (e._walkPhase ?? 0) + dt * (2 + speed * 2.2);
        if (b.glb) {
          // R10.3 GLB：骨骼动画驱动，root 只保留权威位置/朝向
          const g = b.glb;
          let want = 'idle';
          if (speed > 0.35) want = e.state === 'combat' && speed > 2.3 && g.actions.combatWalk ? 'combatWalk' : 'walk';
          else if (e.state === 'combat' && (e.muzzleT ?? 0) > 0 && g.actions.attack) want = 'attack';
          // R12 动画混合：crossfade 0.18s（禁止瞬间切——commercial FPS 标准）
          if (g.cur !== want) {
            const next = g.actions[want] ?? g.actions.idle;
            if (next) {
              const prev = g.cur != null ? g.actions[g.cur] : null;
              const movingTransition = ['walk', 'combatWalk'].includes(want) && ['walk', 'combatWalk'].includes(g.cur);
              const phase = movingTransition && prev ? (prev.time / prev.getClip().duration) % 1 : 0;
              next.reset(); next.time = phase * next.getClip().duration;
              next.setEffectiveWeight(0); next.play();
              next.setEffectiveWeight(1);
              if (prev && prev !== next) next.crossFadeFrom(prev, 0.18, false);
              g.cur = want;
            }
          }
          // R14 步频按步幅线性映射（旧 0.65+speed*0.38 在 >2.4m/s 即钉死 1.6
          // 上限 = 所有跑动都滑步）：walk clip 步幅 ≈1.6m/s@ts1
          if (want === 'walk' && g.actions.walk) {
            g.actions.walk.timeScale = Math.max(0.65, Math.min(2.8, speed / 1.6));
          } else if (want === 'combatWalk' && g.actions.combatWalk) {
            g.actions.combatWalk.timeScale = Math.max(0.7, Math.min(2.4, speed / 2.7));
          }
          // 无人机悬停高度：core 权威 e.alt（8.6±0.8m 爬升/击落坠落）+ 动画内浮动
          if (g.hover) g.clone.position.y = Math.sin(e._walkPhase * 0.8) * 0.07;
          // 受击闪白（实例材质）
          const flash = e.hitFlash > 0 ? 0.85 : 0;
          for (const m of g.mats) m.emissive.setScalar(flash);
          // 识别灯：交战红 / 其余青（威胁状态远距离可读）
          if (g.beacon) g.beacon.material.color.setHex(e.state === 'combat' ? 0xff3020 : 0x40c8ff);
          // ---- R14 命中物理反馈（用户：白闪+数字没有"打中了"）----
          // ① 非致命命中播 0.2s flinch（此前 hitReaction 只在死亡链路用）；
          // 触发=踉跄计时的上升沿（新命中叠加时必然上升）
          const stagRise = (e.staggerT ?? 0) - (b.prevStagger ?? 0);
          if ((stagRise > 0.02 || ((e.staggerT ?? 0) > 0.45 && stagRise >= 0))
            && g.actions.hitReaction && g.cur !== 'death') {
            const hr = g.actions.hitReaction;
            hr.stop(); hr.reset(); hr.setLoop(THREE.LoopOnce, 1); hr.clampWhenFinished = true;
            hr.play();
          }
          b.prevStagger = e.staggerT ?? 0;
          // ② 踉跄摇摆（staggerT 0→0.5 收敛；sin 抖 = 重心不稳）
          const stag = Math.min(1, (e.staggerT ?? 0) / 0.5);
          // ③ 前倾（加速感）+ 转身侧倾（转向感）——去"平移滑行"体感
          const yawDelta = b.prevYaw == null ? 0 : Math.atan2(Math.sin(e.yaw - b.prevYaw), Math.cos(e.yaw - b.prevYaw));
          const yawVel = yawDelta / Math.max(dt, 1e-4);
          b.prevYaw = e.yaw;
          const targetBank = Math.max(-0.11, Math.min(0.11, -yawVel * 0.08));
          b.bank += (targetBank - b.bank) * Math.min(1, dt * 8);
          b.root.rotation.x = b.root.rotation.x * 0.82 + Math.min(0.14, speed * 0.022) * 0.18;
          b.root.rotation.z = b.bank + Math.sin(sim.time * 34) * 0.09 * stag;
          // flinch clip 是一次性的：结束后立即让位回步态（0.22s）
          if (g.actions.hitReaction && g.actions.hitReaction.time > 0.22) g.actions.hitReaction.stop();
          // 60m 外暂停 mixer（CPU 预算：24 实例同时步进不必要）
          const d2 = (e.pos[0] - sim.player.pos[0]) ** 2 + (e.pos[2] - sim.player.pos[2]) ** 2;
          if (d2 < 3600) g.mixer.update(dt);
          if (d2 < 900 && !g.hover && stag < .1) WNR.footPlacement.update(g.feet, dt, speed);
          else WNR.footPlacement.reset(g.feet);
          b.root.visible = true;
          continue;
        }
        if (b.strobe) b.strobe.visible = Math.floor(sim.time * 2.5) % 2 === 0;
        if (b.visor) b.visor.material.color.setHex(e.state === 'combat' ? 0x5ff0c8 : 0x9fe8ff);
        if (b.kind === 'drone') {
          // 悬停：慢频浮动 + 移动前倾
          b.root.position.y += (e.alt || 0.25) + Math.sin(e._walkPhase * 0.8) * 0.06;
          b.root.rotation.x = speed > 0.3 ? Math.min(0.2, speed * 0.04) : Math.sin(e._walkPhase * 0.5) * 0.03;
        } else if (b.kind === 'hound') {
          const bob = speed > 0.3 ? Math.abs(Math.sin(e._walkPhase * 1.6)) * 0.05 : 0;
          b.root.position.y += bob;
          b.root.rotation.x = speed > 0.3 ? Math.min(0.1, speed * 0.025) : 0;
          if (b.legs) for (let i = 0; i < b.legs.length; i++) {
            b.legs[i].rotation.x = speed > 0.3 ? Math.sin(e._walkPhase * 2 + i * Math.PI / 2) * 0.5 : 0;
          }
        } else if (b.kind === 'heavy') {
          const sway = speed > 0.3 ? Math.sin(e._walkPhase) * 0.04 : 0;
          b.root.rotation.z = sway;
          b.root.rotation.x = speed > 0.3 ? Math.min(0.06, speed * 0.015) : 0;
        } else {
          const bob = speed > 0.3 ? Math.abs(Math.sin(e._walkPhase)) * 0.06 : 0;
          b.root.position.y += bob;
          b.root.rotation.x = speed > 0.3 ? Math.min(0.12, speed * 0.03) : 0;
        }
        // 开火后坐：muzzleT 期身体后仰一小格
        if (e.muzzleT > 0) b.root.rotation.x -= 0.09;
        // 换弹：低头转身（与 AI reloadT 一致——换弹中不再射击姿态）
        if ((e.reloadT ?? 0) > 0) { b.root.rotation.x = 0.35; b.root.rotation.y = e.yaw + 0.7; }
        // 压制低头（R7 PHASE 4 视觉反馈）
        if ((e.suppressed ?? 0) > 0) b.root.rotation.x = Math.max(b.root.rotation.x, 0.25);
        // 受击畏缩（hitFlash 后半段的小幅畏缩，与闪白叠加）
        if (e.hitFlash > 0.4) b.root.rotation.x -= 0.12;
        // 受击闪白
        const flash = e.hitFlash > 0 ? 0.85 : 0;
        b.mat.emissive.setScalar(flash);
        // 状态色：交战头灯变红（远距离可读的威胁信号）
        if (b.lamp) b.lamp.material.color.setHex(e.state === 'combat' ? 0xff4030 : 0xfff2c8);
        b.root.visible = e.alive;
      }
      // 回收：本帧未见的 id → 池（visible=false，绝不 remove —— 灯光/程序缓存稳定）
      for (const [id, b] of byId) {
        if (!seen.has(id)) {
          b.root.visible = false;
          b.root.rotation.z = 0;
          b.torchOn = false;
          free.push(b);
          byId.delete(id);
        }
      }
      // 手电指派（2 盏常驻）：跟随最近 2 名存活敌人
      const nearAlive = sim.enemies.filter(e => e.alive && near.includes(e.id));
      for (let i = 0; i < torches.length; i++) {
        const { s, t } = torches[i];
        const e = nearAlive[i];
        if (e) {
          s.intensity += (2.4 - s.intensity) * Math.min(1, dt * 4);
          s.position.set(e.pos[0], e.pos[1] + 1.5, e.pos[2]);
          const fx = -Math.sin(e.yaw), fz = -Math.cos(e.yaw);
          t.position.set(e.pos[0] + fx * 8, e.pos[1] + 0.4, e.pos[2] + fz * 8);
          t.updateMatrixWorld();
        } else {
          s.intensity += (0 - s.intensity) * Math.min(1, dt * 4);
        }
      }
    }

    return { group, sync, inspect(id) {
      const g = byId.get(id)?.glb;
      if (!g) return null;
      return { action: g.cur, contacts: g.feet?.contacts ?? 0, correction: g.feet?.maxCorrection ?? 0,
        feet: (g.feet?.legs ?? []).map(l => { const p = new THREE.Vector3(); l.foot.getWorldPosition(p); return { x: p.x, y: p.y, z: p.z, locked: l.locked }; }) };
    } };
  }

  WNR.enemiesView = { create };
})();
