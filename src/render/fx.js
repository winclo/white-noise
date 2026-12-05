// ============================================================
// WN.R.fx — 特效：弹道曳光/弹着/枪口焰/弹壳/降雪
// 雪为相机包裹的 Points 群，密度由天气驱动
// ============================================================
(function () {
  'use strict';
  const WNR = (globalThis.WN.R = globalThis.WN.R || {});

  function create(scene, shelters = []) {
    const group = new THREE.Group();
    scene.add(group);

    // ---- 降雪 ----
    const SNOW_N = 4200;
    const snowGeo = new THREE.BufferGeometry();
    const snowPos = new Float32Array(SNOW_N * 3);
    for (let i = 0; i < SNOW_N; i++) {
      snowPos[i * 3] = (Math.random() - 0.5) * 120;
      snowPos[i * 3 + 1] = Math.random() * 46;
      snowPos[i * 3 + 2] = (Math.random() - 0.5) * 120;
    }
    snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
    // R16 雪粒软圆精灵（旧=无贴图方形点，评审 5.5 分"廉价感来源"）
    const flakeCv = document.createElement('canvas'); flakeCv.width = flakeCv.height = 32;
    const fc = flakeCv.getContext('2d');
    const fg = fc.createRadialGradient(16, 16, 0, 16, 16, 16);
    fg.addColorStop(0, 'rgba(255,255,255,1)');
    fg.addColorStop(0.55, 'rgba(240,246,252,0.65)');
    fg.addColorStop(1, 'rgba(240,246,252,0)');
    fc.fillStyle = fg; fc.fillRect(0, 0, 32, 32);
    const flakeTex = new THREE.CanvasTexture(flakeCv);
    const snowMat = new THREE.PointsMaterial({ color: 0xe8f0f4, size: 0.17, map: flakeTex, transparent: true, opacity: 0, depthWrite: false, sizeAttenuation: true, alphaTest: 0.008 });
    // Mask particles under actual roofs; outdoor snowfall remains visible
    // through open doors, including when the camera is inside the building.
    snowMat.onBeforeCompile = sh => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vSnowWorld;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSnowWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      const roofMask = shelters.map(s => `if (vSnowWorld.x > ${s.min[0].toFixed(3)} && vSnowWorld.x < ${s.max[0].toFixed(3)} && vSnowWorld.z > ${s.min[2].toFixed(3)} && vSnowWorld.z < ${s.max[2].toFixed(3)} && vSnowWorld.y < ${s.max[1].toFixed(3)}) discard;`).join('\n');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vSnowWorld;')
        .replace('void main() {', 'void main() {\n' + roofMask);
    };
    const snow = new THREE.Points(snowGeo, snowMat);
    snow.frustumCulled = false;
    group.add(snow);

    // 全局风向（缓慢旋转，暴风雪时成分一致 → 方向性吹雪）
    const windDir = () => {
      const a = 0.7 + Math.sin(performance.now() / 47000) * 0.5;
      return [Math.cos(a), Math.sin(a)];
    };
    function updateSnow(camPos, p, dt, time) {
      snowMat.opacity = Math.max(0.06, p.snow * 0.85); // 晴天微雪底量（风感）
      if (p.snow < 0.02) { snow.visible = false; return; }
      snow.visible = true;
      snow.position.set(camPos.x, 0, camPos.z);
      const arr = snowGeo.attributes.position.array;
      const fall = (14 + p.wind * 16) * dt;
      const wv = windDir();
      const drift = p.wind * 13 * dt;
      for (let i = 0; i < SNOW_N; i++) {
        const j = i * 3;
        arr[j + 1] -= fall * (0.7 + 0.3 * Math.sin(i));
        arr[j] += drift * wv[0] + Math.sin(time * 2 + i) * 0.02;
        arr[j + 2] += drift * wv[1];
        // 相机包裹
        if (arr[j + 1] < -4) { arr[j + 1] += 46; arr[j] = (Math.random() - 0.5) * 120; arr[j + 2] = (Math.random() - 0.5) * 120; }
        if (arr[j] > 60) arr[j] -= 120; else if (arr[j] < -60) arr[j] += 120;
        if (arr[j + 2] > 60) arr[j + 2] -= 120; else if (arr[j + 2] < -60) arr[j + 2] += 120;
      }
      snowGeo.attributes.position.needsUpdate = true;
    }

    // ---- 曳光弹（R9 卡顿修复：预建单位圆柱池，scale.y=长度——旧实现每发
    // 新建 CylinderGeometry + dispose，是开火时的分配/GPU 上传毛刺源）----
    const TRACER_N = 24;
    const tracerGeo = new THREE.CylinderGeometry(0.015, 0.015, 1, 4);
    tracerGeo.translate(0, -0.5, 0); // 原点=起点，朝 -Y
    const tracerPool = [];
    for (let i = 0; i < TRACER_N; i++) {
      const mesh = new THREE.Mesh(tracerGeo, new THREE.MeshBasicMaterial({ color: 0xffe8a8, transparent: true, opacity: 0 }));
      mesh.visible = false; mesh.frustumCulled = false;
      group.add(mesh);
      tracerPool.push({ mesh, life: 0 });
    }
    const _tDir = new THREE.Vector3(), _tUp = new THREE.Vector3(0, -1, 0);
    // R10.7 关键修复：Vector3.copy/subVectors 不接受 [x,y,z] 数组（读 .x 得 undefined=NaN）
    // ——枪口焰与弹道因此自 R8 起全程隐形（用户实测抓出）。所有入口先转 Vector3。
    const toV3 = (p) => Array.isArray(p) ? new THREE.Vector3(p[0], p[1], p[2]) : p;
    const TRACER_SPEED = 240;   // m/s 视觉弹速（真实 800+ 人眼不可辨）
    const TRACER_SEG = 9;       // 亮段长度
    // R10.7 飞行弹道：短亮段从枪口行进到弹着点（原全长瞬时限线没有"子弹在飞"的读感）
    function spawnTracer(from, to, enemy) {
      from = toV3(from); to = toV3(to);
      _tDir.subVectors(to, from);
      const L = _tDir.length();
      // R8 RC-G18：NaN/退化 tracer 会污染 computeBoundingSphere（console error 源）
      if (!isFinite(L) || L < 0.5 || !isFinite(_tDir.x + _tDir.y + _tDir.z)) return;
      const t = tracerPool.find(t2 => t2.life <= 0) ?? tracerPool[0];
      t.from = from.slice ? from.slice() : [from.x, from.y, from.z];
      t.dir = _tDir.clone().normalize();
      t.total = L;
      t.seg = Math.min(TRACER_SEG, L);
      t.traveled = 0;
      t.speed = TRACER_SPEED * (enemy ? 0.85 : 1);  // 敌方弹稍慢可辨
      t.mesh.scale.set(1, t.seg, 1);
      t.mesh.position.set(t.from[0], t.from[1], t.from[2]);
      t.mesh.quaternion.setFromUnitVectors(_tUp, t.dir);
      t.mesh.material.color.setHex(enemy ? 0xffb090 : 0xffdda0);  // R12 统一暖色温
      t.mesh.material.opacity = 0.85;
      t.mesh.visible = true;
      t.life = (L + t.seg) / t.speed;
    }

    // ---- 弹着（雪尘/火花）----
    const impacts = [];
    const impactGeo = new THREE.SphereGeometry(0.09, 6, 5);
    // R7 PHASE 9：命中敌人的微型红色反馈（布料/肉体，非夸张 hitmarker）
    const hitGeo = new THREE.SphereGeometry(0.09, 6, 5); // 共享几何（R9：不再每次命中新建）
    function spawnEnemyHit(point) {
      // 材质按命中独立（透明度独立衰减）；几何共享即可消除大头分配
      const mat = new THREE.MeshBasicMaterial({ color: 0x8a2420, transparent: true, opacity: 0.85 });
      const m = new THREE.Mesh(hitGeo, mat);
      m.position.copy(toV3(point));
      group.add(m);
      impacts.push({ mesh: m, t: 0, life: 0.18 });
    }

    function spawnImpact(point, kind) {
      const mat = new THREE.MeshBasicMaterial({ color: kind === 'terrain' ? 0xe8f0f4 : 0xffcf7a, transparent: true, opacity: 0.9 });
      const mesh = new THREE.Mesh(impactGeo, mat);
      mesh.position.copy(toV3(point));
      group.add(mesh);
      impacts.push({ mesh, life: 0.4 });
      // R12 雪地命中：identity feature——大碎雪喷出 + 细粉飘散 + 残留薄雾
      if (kind === 'terrain') {
        for (let n = 0; n < 3; n++) {
          const sm = smokes.find(s2 => s2.life <= 0);
          if (!sm) break;
          sm.mesh.position.set(point[0] ?? point.x, (point[1] ?? point.y) + 0.05, point[2] ?? point.z);
          sm.v.set((Math.random() - 0.5) * 1.2, 0.8 + Math.random() * 1, (Math.random() - 0.5) * 1.2);
          sm.mesh.scale.setScalar(0.3 + Math.random() * 0.5);
          sm.mesh.material.color.setHex(0xe8f0f4);
          sm.mesh.material.opacity = 0.7;
          sm.mesh.visible = true;
          sm.life = 0.4 + Math.random() * 0.2;
        }
      }
    }

    // ---- 枪口焰（光 + 广告牌面片；每发随机强度/尺度/滚转）----
    const muzzleLight = new THREE.PointLight(0xffc46a, 0, 14, 2);
    scene.add(muzzleLight);
    let muzzleT = 0;
    const flashTex = (() => {
      const c = document.createElement('canvas'); c.width = c.height = 64;
      const g = c.getContext('2d');
      const rg = g.createRadialGradient(32, 32, 2, 32, 32, 32);
      rg.addColorStop(0, 'rgba(255,250,220,1)'); rg.addColorStop(0.25, 'rgba(255,200,110,0.9)');
      rg.addColorStop(0.6, 'rgba(255,140,50,0.35)'); rg.addColorStop(1, 'rgba(255,120,40,0)');
      g.fillStyle = rg; g.fillRect(0, 0, 64, 64);
      const t = new THREE.CanvasTexture(c); return t;
    })();
    const flashes = [];
    for (let i = 0; i < 5; i++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1),
        new THREE.MeshBasicMaterial({ map: flashTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }));
      m.visible = false; scene.add(m); flashes.push({ mesh: m, life: 0 });
    }
    // R10.12 枪口余烟（开火后短暂上飘的灰烟，池化）
    const smokeGeo = new THREE.SphereGeometry(0.05, 5, 4);
    const smokes = [];
    for (let i = 0; i < 12; i++) {
      const m = new THREE.Mesh(smokeGeo, new THREE.MeshBasicMaterial({ color: 0x9aa2a8, transparent: true, opacity: 0 }));
      m.visible = false; scene.add(m); smokes.push({ mesh: m, life: 0, v: new THREE.Vector3() });
    }
    function muzzleSmoke(pos) {
      for (let n = 0; n < 2; n++) {
        const sm = smokes.find(s2 => s2.life <= 0) ?? smokes[0];
        sm.mesh.position.set(pos[0] + (Math.random() - 0.5) * 0.05, pos[1], pos[2] + (Math.random() - 0.5) * 0.05);
        sm.v.set((Math.random() - 0.5) * 0.4, 0.7 + Math.random() * 0.5, (Math.random() - 0.5) * 0.4);
        sm.mesh.scale.setScalar(0.6 + Math.random() * 0.5);
        sm.mesh.material.opacity = 0.5;
        sm.mesh.visible = true;
        sm.life = 0.55 + Math.random() * 0.25;
      }
    }
    // R10.9 雪橇雪雾（池化 sprite，尾部喷射）
    const sprays = [];
    const sprayGeo = new THREE.SphereGeometry(0.14, 5, 4);
    for (let i = 0; i < 14; i++) {
      const m = new THREE.Mesh(sprayGeo, new THREE.MeshBasicMaterial({ color: 0xf2f7fb, transparent: true, opacity: 0 }));
      m.visible = false; scene.add(m); sprays.push({ mesh: m, life: 0, v: new THREE.Vector3() });
    }
    function sledSpray(pos) {
      const sp = sprays.find(s2 => s2.life <= 0) ?? sprays[0];
      sp.mesh.position.set(pos[0] + (Math.random() - 0.5) * 0.5, pos[1], pos[2] + (Math.random() - 0.5) * 0.5);
      sp.v.set((Math.random() - 0.5) * 2, 1.2 + Math.random() * 1.5, (Math.random() - 0.5) * 2);
      sp.mesh.scale.setScalar(0.7 + Math.random() * 0.9);
      sp.mesh.material.opacity = 0.75;
      sp.mesh.visible = true;
      sp.life = 0.5;
    }
    function muzzleAt(pos, scale = 1) {
      pos = toV3(pos);
      const v = scale * (0.75 + Math.random() * 0.55); // 每发强度变化
      muzzleLight.position.copy(pos);
      muzzleLight.intensity = 22 * v;
      muzzleLight.color.setHSL(0.09 + Math.random() * 0.02, 0.9, 0.62);
      muzzleT = 0.08;
      const f = flashes.find(f2 => f2.life <= 0) ?? flashes[0];
      f.mesh.position.copy(pos);
      f.mesh.rotation.z = Math.random() * Math.PI * 2;
      f.mesh.scale.setScalar(0.42 * v * (0.85 + Math.random() * 0.3));
      f.mesh.material.opacity = 0.95;
      f.mesh.visible = true;
      f.life = 0.08;
    }

    // ---- 弹壳（抛壳 → 重力 → 落地弹跳 + 首跳金属声回调）----
    const casings = [];
    const casingGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.04, 5);
    const casingMat = new THREE.MeshStandardMaterial({ color: 0xc9a44a, metalness: 0.8, roughness: 0.3 });
    function spawnCasing(pos, right, onBounce) {
      const mesh = new THREE.Mesh(casingGeo, casingMat);
      mesh.position.copy(toV3(pos));
      group.add(mesh);
      const v = new THREE.Vector3(
        right.x * (1.6 + Math.random() * 0.9) + (Math.random() - 0.5) * 0.7,
        1.9 + Math.random() * 0.9,
        right.z * (1.6 + Math.random() * 0.9) + (Math.random() - 0.5) * 0.7);
      casings.push({ mesh, v, life: 2.2, bounced: 0, spin: 10 + Math.random() * 8, onBounce });
    }

    // ---- 弹孔（硬表面 FIFO 池，雪地不留孔）----
    const holeTex = (() => {
      const c = document.createElement('canvas'); c.width = c.height = 32;
      const g = c.getContext('2d');
      const rg = g.createRadialGradient(16, 16, 1, 16, 16, 16);
      rg.addColorStop(0, 'rgba(12,10,8,0.95)'); rg.addColorStop(0.35, 'rgba(20,17,14,0.75)');
      rg.addColorStop(0.7, 'rgba(30,27,24,0.28)'); rg.addColorStop(1, 'rgba(30,27,24,0)');
      g.fillStyle = rg; g.fillRect(0, 0, 32, 32);
      return new THREE.CanvasTexture(c);
    })();
    const holes = [];
    const HOLE_MAX = 48;
    let holeCursor = 0;
    const holeGeo = new THREE.PlaneGeometry(1, 1);
    function bulletHole(point, from) {
      let mesh;
      if (holes.length < HOLE_MAX) {
        mesh = new THREE.Mesh(holeGeo, new THREE.MeshBasicMaterial({ map: holeTex, transparent: true, depthWrite: false, opacity: 0.9 }));
        scene.add(mesh);
        holes.push(mesh);
      } else {
        mesh = holes[holeCursor];
        holeCursor = (holeCursor + 1) % HOLE_MAX;
      }
      // 法线近似 = 指向射手的入射反向；贴片略浮出表面避免埋入墙体
      const n = new THREE.Vector3(from[0] - point[0], from[1] - point[1], from[2] - point[2]);
      if (!isFinite(n.x + n.y + n.z) || n.lengthSq() < 1e-6) return;
      n.normalize();
      mesh.position.set(point[0] + n.x * 0.016, point[1] + n.y * 0.016, point[2] + n.z * 0.016);
      mesh.lookAt(mesh.position.x + n.x, mesh.position.y + n.y, mesh.position.z + n.z);
      mesh.rotation.z += Math.random() * Math.PI * 2;
      mesh.scale.setScalar(0.06 + Math.random() * 0.035);
      mesh.visible = true;
    }

    // ---- 呼吸蒸汽（-30°C 低温世界感；口鼻前方白雾短生命周期）----
    const breathTex = (() => {
      const c = document.createElement('canvas'); c.width = c.height = 64;
      const g = c.getContext('2d');
      const rg = g.createRadialGradient(32, 32, 3, 32, 32, 32);
      rg.addColorStop(0, 'rgba(235,242,246,0.55)'); rg.addColorStop(0.5, 'rgba(230,238,244,0.22)');
      rg.addColorStop(1, 'rgba(230,238,244,0)');
      g.fillStyle = rg; g.fillRect(0, 0, 64, 64);
      return new THREE.CanvasTexture(c);
    })();
    const breaths = [];
    for (let i = 0; i < 8; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: breathTex, transparent: true, opacity: 0, depthWrite: false }));
      s.visible = false; scene.add(s);
      breaths.push({ s, life: 0, v: new THREE.Vector3() });
    }
    function spawnBreath(pos, fwd) {
      const b = breaths.find(b2 => b2.life <= 0);
      if (!b) return;
      b.s.position.set(pos[0], pos[1], pos[2]);
      b.v.set(fwd[0] * 0.32 + (Math.random() - 0.5) * 0.1, 0.2 + Math.random() * 0.1, fwd[2] * 0.32 + (Math.random() - 0.5) * 0.1);
      b.s.scale.setScalar(0.16);
      b.s.visible = true;
      b.s.material.opacity = 0;
      b.life = 1.4;
    }

    function update(dt, camera, weatherP) {
      updateSnow(camera.position, weatherP ?? { snow: 0, wind: 0.2 }, dt, performance.now() / 1000);
      for (const tr of tracerPool) {
        if (tr.life <= 0) continue;
        tr.life -= dt;
        tr.traveled += tr.speed * dt;
        const tail = Math.min(tr.traveled, tr.total);
        const head = Math.min(tr.traveled + tr.seg, tr.total + tr.seg * 0.4);
        if (tail >= tr.total) { tr.life = 0; tr.mesh.visible = false; continue; }
        const segLen = Math.max(0.5, head - tail);
        tr.mesh.scale.set(1, segLen, 1);
        tr.mesh.position.set(
          tr.from[0] + tr.dir.x * tail,
          tr.from[1] + tr.dir.y * tail,
          tr.from[2] + tr.dir.z * tail);
      }
      for (let i = impacts.length - 1; i >= 0; i--) {
        const im = impacts[i];
        im.life -= dt;
        im.mesh.material.opacity = Math.max(0, im.life * 2.2);
        im.mesh.scale.setScalar(1 + (0.4 - im.life) * 2);
        if (im.life <= 0) {
          group.remove(im.mesh);
          im.mesh.material.dispose();
          impacts.splice(i, 1);
        }
      }
      for (let i = casings.length - 1; i >= 0; i--) {
        const c = casings[i];
        c.life -= dt;
        c.v.y -= 9.8 * dt;
        c.mesh.position.addScaledVector(c.v, dt);
        c.mesh.rotation.x += c.spin * dt;
        c.mesh.rotation.z += c.spin * 0.6 * dt;
        // 落地弹跳：首跳触发金属声回调，之后指数衰减
        const gy = WN.Terrain.height(c.mesh.position.x, c.mesh.position.z);
        if (c.mesh.position.y < gy + 0.02 && c.v.y < 0) {
          c.mesh.position.y = gy + 0.02;
          if (c.onBounce && c.bounced === 0) c.onBounce(c.mesh.position);
          c.bounced++;
          c.v.y = Math.abs(c.v.y) * 0.34;
          c.v.x *= 0.55; c.v.z *= 0.55;
          c.spin *= 0.6;
          if (c.bounced > 3) c.v.set(0, 0, 0);
        }
        if (c.life <= 0) { group.remove(c.mesh); casings.splice(i, 1); }
      }
      for (let i = debris.length - 1; i >= 0; i--) {
        const d = debris[i];
        d.life -= dt;
        d.v.y -= 14 * dt;
        d.mesh.position.addScaledVector(d.v, dt);
        d.mesh.material.opacity = Math.max(0, Math.min(1, d.life * 2.5)) * 0.95;
        if (d.life <= 0) {
          group.remove(d.mesh);
          d.mesh.material.dispose();
          debris.splice(i, 1);
        }
      }
      for (let i = steams.length - 1; i >= 0; i--) {
        const st = steams[i];
        st.t += dt; st.life -= dt;
        st.m.position.addScaledVector(st.v, dt);
        st.m.quaternion.copy(camera.quaternion);
        const tt = st.t / (st.t + st.life || 1);
        st.m.scale.setScalar(0.5 + tt * 1.8);
        st.m.material.opacity = Math.max(0, 0.5 * (1 - tt));
        if (st.life <= 0) {
          group.remove(st.m);
          st.m.geometry.dispose();
          st.m.material.dispose();
          steams.splice(i, 1);
        }
      }
      for (const sm of smokes) {
        if (sm.life <= 0) continue;
        sm.life -= dt;
        sm.mesh.position.addScaledVector(sm.v, dt);
        sm.mesh.scale.multiplyScalar(1 + dt * 2.2);
        sm.mesh.material.opacity = Math.max(0, sm.life * 0.8);
        if (sm.life <= 0) sm.mesh.visible = false;
      }
      for (const sp of sprays) {
        if (sp.life <= 0) continue;
        sp.life -= dt;
        sp.v.y += 2.5 * dt;
        sp.mesh.position.addScaledVector(sp.v, dt);
        sp.mesh.material.opacity = Math.max(0, sp.life * 1.5);
        sp.mesh.scale.multiplyScalar(1 + dt * 1.6);
        if (sp.life <= 0) sp.mesh.visible = false;
      }
      for (const f of flashes) {
        if (f.life <= 0) continue;
        f.life -= dt;
        f.mesh.material.opacity = Math.max(0, f.life / 0.08) * 0.95;
        // R10.8 面片始终面向相机——固定朝向时侧面看被压扁（用户反馈"朝向不同火光大小不同"）
        if (camera) f.mesh.quaternion.copy(camera.quaternion);
        if (f.life <= 0) f.mesh.visible = false;
      }
      for (const b of breaths) {
        if (b.life <= 0) continue;
        b.life -= dt;
        const t = 1 - b.life / 1.4;
        b.s.position.addScaledVector(b.v, dt);
        b.v.multiplyScalar(1 - dt * 0.9);
        b.s.scale.setScalar(0.16 + t * 0.4);
        b.s.material.opacity = Math.min(1, t * 6) * Math.max(0, 1 - t) * 0.5;
        if (b.life <= 0) b.s.visible = false;
      }
      muzzleLight.intensity *= Math.max(0, 1 - dt * 22);
    }

    // ---- R9.4：手榴弹爆炸（muzzle 广告牌池大尺度闪光 + 重力碎屑）----
    const debris = [];
    function explosion(point) {
      muzzleAt(point, 5.0); // 光 + 闪光面片（复用枪口焰池，大尺度）
      for (let i = 0; i < 12; i++) {
        const mat = new THREE.MeshBasicMaterial({ color: i % 3 === 0 ? 0x2e2620 : 0xe8f0f4, transparent: true, opacity: 0.95 });
        const m = new THREE.Mesh(impactGeo, mat);
        m.position.set(point[0], point[1] + 0.2, point[2]);
        m.scale.setScalar(0.5 + Math.random() * 1.4);
        group.add(m);
        const a = Math.random() * Math.PI * 2, up = 3 + Math.random() * 5, sp = 2 + Math.random() * 6;
        debris.push({ mesh: m, life: 0.7 + Math.random() * 0.5, v: new THREE.Vector3(Math.cos(a) * sp, up, Math.sin(a) * sp) });
      }
    }
    // ---- R9.9 VS：蒸汽喷发（供电事件/管道）——柔白 sprite 群上升消散 ----
    const steams = [];
    const steamTexC = (() => {
      const c = document.createElement('canvas'); c.width = c.height = 64;
      const g = c.getContext('2d');
      const rg = g.createRadialGradient(32, 32, 2, 32, 32, 30);
      rg.addColorStop(0, 'rgba(240,246,250,0.55)'); rg.addColorStop(1, 'rgba(240,246,250,0)');
      g.fillStyle = rg; g.fillRect(0, 0, 64, 64);
      return new THREE.CanvasTexture(c);
    })();
    function steamBurst(pos, n = 8) {
      for (let i = 0; i < n; i++) {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.5),
          new THREE.MeshBasicMaterial({ map: steamTexC, transparent: true, depthWrite: false, opacity: 0.5 }));
        m.position.set(pos[0] + (Math.random() - 0.5) * 0.3, pos[1], pos[2] + (Math.random() - 0.5) * 0.3);
        group.add(m);
        steams.push({ m, life: 1.6 + Math.random() * 0.9, t: 0,
          v: new THREE.Vector3((Math.random() - 0.5) * 0.5, 0.9 + Math.random() * 0.7, (Math.random() - 0.5) * 0.5) });
      }
    }
    return { group, update, spawnTracer, spawnImpact, spawnEnemyHit, muzzleAt, spawnCasing, bulletHole, spawnBreath, snow, explosion, steamBurst, sledSpray, muzzleSmoke };
  }

  WNR.fx = { create };
})();
