// ============================================================
// WN.R.structuresView — 建筑/道具（读 world-def visuals，
// InstancedMesh 合批；门为独立网格随权威状态开合）
// ============================================================
(function () {
  'use strict';
  const WNR = (globalThis.WN.R = globalThis.WN.R || {});

  // ---- 程序化纹理（canvas 128×128）----
  function makeTexture(base, opts = {}) {
    const c = document.createElement('canvas');
    c.width = 128; c.height = 128;
    const ctx = c.getContext('2d');
    ctx.fillStyle = opts.baseColor ?? '#888';
    ctx.fillRect(0, 0, 128, 128);
    if (opts.stains) for (let i = 0; i < 20; i++) {
      ctx.fillStyle = `rgba(0,0,0,${0.04 + Math.random() * 0.06})`;
      ctx.fillRect(Math.random() * 128, Math.random() * 128, 4 + Math.random() * 12, 4 + Math.random() * 12);
    }
    if (opts.edgeWear) {
      ctx.strokeStyle = `rgba(255,255,255,${opts.edgeWear})`; ctx.lineWidth = 2;
      ctx.strokeRect(1, 1, 126, 126);
    }
    if (opts.stripes) for (let i = 0; i < 8; i++) {
      ctx.fillStyle = i % 2 ? '#1a1a1a' : '#d4a017';
      ctx.save(); ctx.translate(i * 16 - 8, 0); ctx.rotate(-0.4); ctx.fillRect(0, -20, 8, 168); ctx.restore();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(2, 2);
    return tex;
  }

  const MATS = {
    k7wall: { c: 0x343f48, r: 0.83, m: 0.12 },
    k7steel: { c: 0x4d5a60, r: 0.6, m: 0.4 },
    k7floor: { c: 0x3a4448, r: 0.87, m: 0.08 },
    k7glass: { c: 0x5e8f96, r: 0.23, m: 0.1 },
    concrete: { c: 0x8d8a82, r: 0.9, tex: { baseColor: '#8d8a82', stains: true } },
    floor: { c: 0x596166, r: 0.88 },
    dark: { c: 0x5c5a55, r: 0.92, tex: { baseColor: '#5c5a55', stains: true } },
    metal: { c: 0x7a8288, r: 0.55, m: 0.55, tex: { baseColor: '#7a8288', edgeWear: 0.3 } },
    metalroof: { c: 0x646b70, r: 0.6, m: 0.5 },
    rust: { c: 0x7d5f4a, r: 0.9 },
    rustroof: { c: 0x6b5140, r: 0.9 },
    crate: { c: 0x8a744f, r: 0.85 },
    sandbag: { c: 0x6e6650, r: 0.97 },  // R21 压暗：浅黄在雪地远景读作白色方块
    console: { c: 0x3d4a52, r: 0.5, m: 0.4 },
    tower: { c: 0xb04b3a, r: 0.7, m: 0.4 },   // 锈红铁塔（远距离视觉身份）
    tank: { c: 0x9aa3a8, r: 0.5, m: 0.6 },
    gen: { c: 0x5a6e5c, r: 0.6, m: 0.5 },
    stack: { c: 0x8b8e90, r: 0.7 },
    mast: { c: 0x9c9a94, r: 0.6, m: 0.5 },
    fence: { c: 0x7c8286, r: 0.6, m: 0.5 },
    shelf: { c: 0x55606a, r: 0.7, m: 0.4 },
    rock: { c: 0x76756f, r: 0.95 },
    pine: { c: 0x4a4438, r: 0.95 },
    door: { c: 0x6f6252, r: 0.8 },
    tarp: { c: 0x6a6f66, r: 0.95 },
    lampfix: { c: 0x333a3f, r: 0.6, m: 0.3 },
  };

  function create(scene, wd, st) {
    const group = new THREE.Group();
    scene.add(group);
    const lightObjs = []; // R8：提前声明（K7 红灯在下方特殊创建）

    const boxMats = {};
    for (const [k, v] of Object.entries(MATS)) {
      const mo = { color: v.c, roughness: v.r, metalness: v.m ?? 0 };
      // R9.9 VS：PBR 贴图工厂（map+roughnessMap+bumpMap，材质历史感）
      const pbr = WN.R.tex.forMaterial(k);
      if (pbr) {
        mo.map = pbr.map; mo.roughnessMap = pbr.roughnessMap; mo.bumpMap = pbr.bumpMap;
        mo.bumpScale = pbr.bumpScale;
        mo.roughness = 1; // The map already contains the authored roughness.
        mo.color = new THREE.Color(0xffffff); // albedo 由贴图承载
      } else if (v.tex) { mo.map = makeTexture(k, v.tex); }
      boxMats[k] = new THREE.MeshStandardMaterial(mo);
    }
    boxMats.hazard = new THREE.MeshStandardMaterial({ map: WN.R.tex.hazardTexture(), roughness: 0.75, bumpMap: WN.R.tex.hazardTexture(), bumpScale: 0.02 });
    Object.assign(boxMats.k7glass, { transparent: true, opacity: .20, depthWrite: false });
    const facility = wd.visuals.find(v => v.kind === 'k7interior');
    if (facility) WNR.facilityView.create(group, facility, boxMats, st);

    const campaignView = WNR.campaignView.create(group, wd, boxMats);

    // 收集盒体/柱体按材质分桶
    const boxBuckets = {}, cylBuckets = {};
    for (const v of wd.visuals) {
      if (v.kind === 'box') (boxBuckets[v.mat] = boxBuckets[v.mat] || []).push(v);
      else if (v.kind === 'cyl') (cylBuckets[v.mat] = cylBuckets[v.mat] || []).push(v);
    }

    const dummy = new THREE.Object3D();
    function buildInstanced(list, geo, buckets) {
      for (const [mat, items] of Object.entries(buckets)) {
        let surface=boxMats[mat]??boxMats.concrete;
        if(list==='box'&&surface.map&&['k7wall','k7steel','concrete','rust','metal','pine','dark','floor'].includes(mat)){
          surface=surface.clone();
          surface.onBeforeCompile=sh=>{
            sh.vertexShader=sh.vertexShader.replace('#include <uv_vertex>',`#include <uv_vertex>
              #ifdef USE_UV
                vec4 surfaceP=vec4(position,1.0);
                #ifdef USE_INSTANCING
                  surfaceP=instanceMatrix*surfaceP;
                #endif
                surfaceP=modelMatrix*surfaceP;
                vec3 faceAxis=abs(normal);
                vUv=(faceAxis.y>.5?surfaceP.xz:faceAxis.x>.5?surfaceP.zy:surfaceP.xy)*.38;
              #endif`);
          };
          surface.customProgramCacheKey=()=> 'world-scale-building-r28';
        }
        const inst = new THREE.InstancedMesh(geo, surface, items.length);
        inst.castShadow = true; inst.receiveShadow = true;
        items.forEach((v, i) => {
          if (list === 'box') {
            const cx = (v.min[0] + v.max[0]) / 2, cy = (v.min[1] + v.max[1]) / 2, cz = (v.min[2] + v.max[2]) / 2;
            dummy.position.set(cx, cy, cz);
            dummy.scale.set(v.max[0] - v.min[0], v.max[1] - v.min[1], v.max[2] - v.min[2]);
            dummy.rotation.set(0, 0, 0);
          } else {
            dummy.position.set(v.x, (v.y0 + v.y1) / 2, v.z);
            dummy.scale.set(v.r, v.y1 - v.y0, v.r);
            dummy.rotation.set(0, 0, 0);
          }
          dummy.updateMatrix();
          inst.setMatrixAt(i, dummy.matrix);
        });
        inst.instanceMatrix.needsUpdate = true;
        group.add(inst);
      }
    }
    buildInstanced('box', new THREE.BoxGeometry(1, 1, 1), boxBuckets);
    buildInstanced('cyl', new THREE.CylinderGeometry(1, 1, 1, 10), cylBuckets);

    // 场景巨石：碰撞仍使用 world-def 中的代理盒，但不绘制那个方块。
    // 三块低多边形岩体相互咬合并埋入地面，轮廓和色调按种子变化。
    const landmarkRocks = wd.visuals.filter(v => v.kind === 'rock');
    if (landmarkRocks.length) {
      const rockGeo = new THREE.IcosahedronGeometry(1, 3);
      const rp = rockGeo.attributes.position;
      for (let i = 0; i < rp.count; i++) {
        const x = rp.getX(i), y = rp.getY(i), z = rp.getZ(i);
        const warp = 0.88 + 0.07 * Math.sin(x * 8.7 + z * 5.1) + 0.045 * Math.cos(y * 10.3 - x * 4.2);
        rp.setXYZ(i, x * warp, y * warp, z * warp);
      }
      rockGeo.computeVertexNormals();
      // IcosahedronGeometry is non-indexed. Share normals across coincident
      // corners so triangle/UV boundaries do not read as cracks in the rock.
      const rockNormals = rockGeo.attributes.normal, sharedNormals = new Map(), normalKeys = [];
      for (let i = 0; i < rp.count; i++) {
        const key = `${Math.round(rp.getX(i) * 1e6)},${Math.round(rp.getY(i) * 1e6)},${Math.round(rp.getZ(i) * 1e6)}`;
        normalKeys.push(key);
        const sum = sharedNormals.get(key) ?? new THREE.Vector3();
        sum.add(new THREE.Vector3(rockNormals.getX(i), rockNormals.getY(i), rockNormals.getZ(i)));
        sharedNormals.set(key, sum);
      }
      for (const sum of sharedNormals.values()) sum.normalize();
      for (let i = 0; i < rp.count; i++) {
        const n = sharedNormals.get(normalKeys[i]);
        rockNormals.setXYZ(i, n.x, n.y, n.z);
      }
      const rockMat = new THREE.MeshStandardMaterial({ color: 0x767e7a, roughness: 0.98 });
      rockMat.onBeforeCompile=sh=>{
        sh.vertexShader=sh.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 vRockP; varying vec3 vRockN;')
          .replace('#include <begin_vertex>',`#include <begin_vertex>
            vRockP=position;vRockN=normalize(mat3(instanceMatrix)*normal);`);
        sh.fragmentShader=sh.fragmentShader.replace('#include <common>','#include <common>\nvarying vec3 vRockP; varying vec3 vRockN;')
          .replace('#include <color_fragment>',`#include <color_fragment>
            float mineral=fract(sin(dot(floor(vRockP*210.0),vec3(13.1,97.4,37.7)))*43758.54);
            float deposit=smoothstep(.55,.89,vRockN.y+sin(vRockP.x*19.0+vRockP.z*13.0)*.09);
            diffuseColor.rgb*=.87+.18*mineral;
            diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.68,.75,.78),deposit*.92);`);
      };
      const bodies = new THREE.InstancedMesh(rockGeo, rockMat, landmarkRocks.length * 3);
      const stoneTint = new THREE.Color();
      let ri = 0;
      for (const v of landmarkRocks) {
        const rnd = WN.Rng.stream(v.seed ?? 0, 'landmark-rock');
        for (let part = 0; part < 3; part++) {
          const s = v.s * (part === 0 ? 0.72 : 0.33 + rnd() * 0.14);
          const ox = part === 0 ? 0 : (part === 1 ? -1 : 1) * v.s * (0.30 + rnd() * 0.12);
          const oz = part === 0 ? 0 : (rnd() - 0.5) * v.s * 0.42;
          const h = WN.Terrain.height(v.x + ox, v.z + oz);
          dummy.position.set(v.x + ox, h + s * (part === 0 ? 0.16 : 0.04), v.z + oz);
          dummy.scale.set(s * (0.9 + rnd() * 0.25), s * (0.46 + rnd() * 0.16), s * (0.8 + rnd() * 0.3));
          dummy.rotation.set((rnd() - 0.5) * 0.38, rnd() * Math.PI * 2, (rnd() - 0.5) * 0.32);
          dummy.updateMatrix();
          bodies.setMatrixAt(ri, dummy.matrix);
          const shade = 0.76 + rnd() * 0.24;
          stoneTint.setRGB(shade, shade * 0.99, shade * 0.96);
          bodies.setColorAt(ri, stoneTint);
          ri++;
        }
      }
      bodies.instanceMatrix.needsUpdate = true;
      if (bodies.instanceColor) bodies.instanceColor.needsUpdate = true;
      bodies.castShadow = true;
      bodies.receiveShadow = true;
      group.add(bodies);
    }

    // ---- 门（独立网格，随 st.doors 开合平移）----
    const doorMeshes = {};
    for (const d of wd.doors) {
      const w = d.max[0] - d.min[0], h = d.max[1] - d.min[1], dep = d.max[2] - d.min[2];
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, dep), d.id === 'S-2' ? WNR.facilityView.securityMesh() : boxMats.door);
      mesh.position.set((d.min[0] + d.max[0]) / 2, (d.min[1] + d.max[1]) / 2, (d.min[2] + d.max[2]) / 2);
      mesh.castShadow = true;
      mesh.userData.horizontal = (d.max[0] - d.min[0]) > (d.max[2] - d.min[2]);
      mesh.userData.len = mesh.userData.horizontal ? w : dep;
      group.add(mesh);
      doorMeshes[d.id] = mesh;
    }

    // ---- 雷达天线锅（地标）——R6 PHASE 9 真抛物面重建 ----
    // 语义：凹面反射体 + 厚雪缘 + 焦点馈源（盘面前方）+ 斜撑汇聚 + 背部桁架
    //       + 方位轴底座/俯仰铰/检修平台（静止，不随天线旋转）
    const dish = wd.visuals.find(v => v.kind === 'dish');
    if (dish) {
      const pts = [];
      for (let i = 0; i <= 12; i++) {
        const r = dish.r * (i / 12);
        pts.push(new THREE.Vector2(r, -r * r * 0.09));
      }
      const R = dish.r, DEPTH = R * R * 0.09;           // 盘缘 y = -7.29（碗口朝上）
      const FOCUS = (R * R) / (4 * DEPTH);              // 抛物面焦点 ≈ 2.78（顶点上方）
      const dishGroup = new THREE.Group();
      const backMat = new THREE.MeshStandardMaterial({ color: 0x4e5458, roughness: 0.85, metalness: 0.3, side: THREE.DoubleSide });
      const strutMat = new THREE.MeshStandardMaterial({ color: 0x8f4a3a, roughness: 0.6, metalness: 0.4 });

      // 凹面反射面（雪尘亮灰）+ 背板
      const face = new THREE.Mesh(
        new THREE.LatheGeometry(pts, 28),
        new THREE.MeshStandardMaterial({ color: 0xc9d4d8, roughness: 0.55, metalness: 0.22, side: THREE.DoubleSide, emissive: 0x30383c })
      );
      face.castShadow = true;
      dishGroup.add(face);
      const back = new THREE.Mesh(
        new THREE.LatheGeometry(pts.map(p2 => new THREE.Vector2(p2.x * 0.98, p2.y - 0.3)), 16),
        backMat
      );
      dishGroup.add(back);
      // 厚雪缘（贴合盘缘 y=-DEPTH，形成轮廓环）
      const rim = new THREE.Mesh(
        new THREE.TorusGeometry(R * 1.0, R * 0.05, 8, 40),
        new THREE.MeshStandardMaterial({ color: 0xf3f6f8, roughness: 0.85, emissive: 0x33383c })
      );
      rim.rotation.x = Math.PI / 2;
      rim.position.y = -DEPTH;
      dishGroup.add(rim);
      // 中央轮毂（背面中心）
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.2, 1.4, 10), strutMat);
      hub.position.y = -0.6;
      dishGroup.add(hub);
      // 背部三角桁架肋 ×6（轮毂 → 盘缘，沿背面）
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const rib = new THREE.Mesh(new THREE.BoxGeometry(0.16, DEPTH * 0.95, 0.3), strutMat);
        rib.position.set(Math.cos(a) * R * 0.47, -DEPTH * 0.5 - 0.35, Math.sin(a) * R * 0.47);
        rib.rotation.y = -a;
        rib.rotation.x = Math.atan2(R * 0.53, DEPTH * 0.95);
        dishGroup.add(rib);
      }
      // 背部环箍（中半径）
      const ringBack = new THREE.Mesh(new THREE.TorusGeometry(R * 0.55, 0.12, 6, 24), strutMat);
      ringBack.rotation.x = Math.PI / 2;
      ringBack.position.y = -DEPTH * 0.5 - 0.55;
      dishGroup.add(ringBack);
      // 焦点馈源组件（盘面前方焦点区，与盘面分离）
      const feed = new THREE.Group();
      const hornMat = new THREE.MeshStandardMaterial({ color: 0x3c4247, roughness: 0.7, metalness: 0.4 });
      const feedBody = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.6, 0.8), hornMat);
      const horn = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.34, 0.9, 8), hornMat);
      horn.position.y = -0.75; // 喇叭口朝盘面
      feed.add(feedBody, horn);
      feed.position.y = FOCUS + 0.4;
      dishGroup.add(feed);
      // 斜撑 ×4：盘体中段 → 焦点馈源（汇聚式）
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        const from = new THREE.Vector3(Math.cos(a) * R * 0.72, -DEPTH * 0.72, Math.sin(a) * R * 0.72);
        const to = new THREE.Vector3(0, FOCUS + 0.4, 0);
        const dir = to.clone().sub(from);
        const len = dir.length();
        const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, len, 6), strutMat);
        strut.position.copy(from.clone().add(to).multiplyScalar(0.5));
        strut.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
        dishGroup.add(strut);
      }
      // 底座组（静止）：方位轴 + 俯仰铰 + 检修平台 + 栏杆
      const azBase = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 2.3, 2.6, 12), boxMats.metal);
      azBase.position.set(dish.x, dish.y - 0.6, dish.z);
      azBase.castShadow = true;
      const hingePost = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.1, 1.5), boxMats.tower);
      hingePost.position.set(dish.x, dish.y + 0.9, dish.z);
      const platY = dish.y - 3.6;
      const plat = new THREE.Mesh(new THREE.BoxGeometry(6.5, 0.28, 6.5), boxMats.concrete);
      plat.position.set(dish.x, platY, dish.z);
      plat.castShadow = true;
      const railMat = boxMats.fence;
      for (const [ox, oz] of [[-3.1, -3.1], [3.1, -3.1], [-3.1, 3.1], [3.1, 3.1]]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.05, 0.12), railMat);
        post.position.set(dish.x + ox, platY + 0.65, dish.z + oz);
        group.add(post);
      }
      const railTop = new THREE.Mesh(new THREE.BoxGeometry(6.3, 0.09, 0.09), railMat);
      railTop.position.set(dish.x, platY + 1.12, dish.z - 3.1);
      group.add(azBase, hingePost, plat, railTop);
      const railTop2 = railTop.clone(); railTop2.position.z = dish.z + 3.1; group.add(railTop2);
      const railTop3 = railTop.clone(); railTop3.position.z = dish.z; railTop3.rotation.y = Math.PI / 2; railTop3.position.x = dish.x - 3.1; group.add(railTop3);
      const railTop4 = railTop3.clone(); railTop4.position.x = dish.x + 3.1; group.add(railTop4);

      dishGroup.position.set(dish.x, dish.y, dish.z);
      dishGroup.rotation.z = -0.5;
      group.add(dishGroup);
      WNR._dishMesh = dishGroup;
    }

    // ---- R8 PHASE 12：K-7 三态照明引用 ----
    {
      const k7red = wd.lights.find(l => l.color === 0xff3524 || (l.x === 400 && l.z === -42 && l.always));
      if (k7red) {
        const redLight = new THREE.PointLight(k7red.color, k7red.i, k7red.d, 1.6);
        redLight.position.set(k7red.x, k7red.y, k7red.z);
        group.add(redLight);
        WNR._k7RedLight = redLight;
        lightObjs.push({ light: redLight, spec: k7red, skipAuto: true });
      }
      // 顶灯灯具材质（供电后 emissive 亮起）——独立材质实例
      const k7lampMat = new THREE.MeshStandardMaterial({ color: 0x333a3f, roughness: 0.6, emissive: new THREE.Color(0, 0, 0) });
      WNR._k7LampMats = [k7lampMat];
      const lampFixtures = [];
      for (const [lx, lz] of [[295, -34], [305, -34], [300, -37.2]]) {
        const fm = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.2, 0.36), k7lampMat);
        fm.position.set(lx, 17.05, lz);
        group.add(fm);
        lampFixtures.push(fm);
      }
    }

    // ---- 帐篷（棱柱）----
    // R15 帐篷重建：旧 3 棱锥（奶油色大金字塔）→ 极地 A-frame 军绿帆布帐篷。
    // 结构：双坡帆布体 + 坡面雪被 + 前端门帘（暗口）+ 脊线 + 拉绳×4 + 底边雪掩；
    // 大帐（指挥帐篷）加长 + 炉筒 + 侧窗暖光。
    const fabricCanvas = document.createElement('canvas');
    fabricCanvas.width = fabricCanvas.height = 256;
    const fc = fabricCanvas.getContext('2d');
    fc.fillStyle = '#39483d'; fc.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 420; i++) {
      const x = (i * 97) % 256, y = (i * 59) % 256;
      fc.fillStyle = i % 4 ? 'rgba(204,220,208,0.055)' : 'rgba(8,21,16,0.10)';
      fc.fillRect(x, y, 2 + i % 9, 1 + i % 2);
    }
    fc.strokeStyle = 'rgba(13,25,21,0.45)'; fc.lineWidth = 2;
    for (const x of [12, 128, 244]) { fc.beginPath(); fc.moveTo(x, 0); fc.lineTo(x, 256); fc.stroke(); }
    const fabricTex = new THREE.CanvasTexture(fabricCanvas);
    fabricTex.encoding = THREE.sRGBEncoding;
    fabricTex.anisotropy = 8;
    const tentCanvas = new THREE.MeshStandardMaterial({ map: fabricTex, roughness: 0.97 });
    const tentSnow = new THREE.MeshStandardMaterial({ color: 0xe6ebf0, roughness: 1 });
    const tentDark = new THREE.MeshStandardMaterial({ color: 0x171a1d, roughness: 0.9 });
    const ropeMat = new THREE.MeshStandardMaterial({ color: 0x2c2f33, roughness: 0.85 });
    function buildTent(big) {
      const g = new THREE.Group();
      const W = big ? 2.3 : 1.7, H = big ? 2.15 : 1.75, L = big ? 4.6 : 3.0;
      const half = W / 2, slopeLen = Math.hypot(half, H);
      const ang = Math.atan2(H, half);
      // 双坡帆布：X=坡长、Z=棚长；右坡 rotZ=-ang（法向朝右上）、左坡 +ang（朝左上）
      const mkSlope = (sx) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(slopeLen, 0.07, L), tentCanvas);
        m.position.set(sx * half / 2, H / 2, 0);
        m.rotation.z = sx > 0 ? -ang : ang;
        m.castShadow = true;
        return m;
      };
      g.add(mkSlope(1), mkSlope(-1));
      // 覆雪主要留在底边；旧大球形雪斑穿透坡面，近景像帆布上的白洞。
      // 前后三角端面（Shape 三角 → ShapeGeometry）
      const tri = new THREE.Shape([new THREE.Vector2(-half, 0), new THREE.Vector2(half, 0), new THREE.Vector2(0, H)]);
      const endGeo = new THREE.ShapeGeometry(tri);
      const endBack = new THREE.Mesh(endGeo, tentCanvas);
      endBack.position.z = -L / 2 + 0.02;
      g.add(endBack);
      // 前端面（含门帘暗口）
      const endFront = new THREE.Mesh(endGeo, tentCanvas);
      endFront.position.z = L / 2 - 0.02;
      g.add(endFront);
      const flap = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape([
        new THREE.Vector2(-W * 0.22, 0), new THREE.Vector2(W * 0.22, 0), new THREE.Vector2(0, H * 0.62),
      ])), tentDark);
      flap.position.z = L / 2 + 0.03;
      g.add(flap);
      // 脊线
      const ridge = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, L + 0.2, 6), ropeMat);
      ridge.rotation.x = Math.PI / 2; ridge.position.set(0, H + 0.03, 0);
      g.add(ridge);
      // 拉绳 ×4（脊端斜拉到地桩）
      for (const [sz, sx] of [[L / 2, 1], [L / 2, -1], [-L / 2, 1], [-L / 2, -1]]) {
        const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1, 4), ropeMat);
        const top = new THREE.Vector3(sx * 0.1, H, sz);
        const foot = new THREE.Vector3(sx * (half + 0.9), 0.02, sz + (sz > 0 ? 0.7 : -0.7));
        const dir = foot.clone().sub(top);
        rope.scale.y = dir.length();
        rope.position.copy(top.clone().addScaledVector(dir, 0.5));
        rope.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
        g.add(rope);
      }
      // 底边雪掩（两侧扁雪丘）
      for (const sx of [-1, 1]) {
        const m = new THREE.Mesh(new THREE.SphereGeometry(0.8, 7, 5), tentSnow);
        m.scale.set(0.9, 0.24, L * 0.62);
        m.position.set(sx * half * 0.82, 0.02, 0);
        g.add(m);
      }
      if (big) {
        // 炉筒（穿脊而出）+ 侧窗暖光
        const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.9, 6), ropeMat);
        pipe.position.set(0.3, H + 0.4, -L * 0.22);
        g.add(pipe);
        const win = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.4, 0.55),
          new THREE.MeshStandardMaterial({ color: 0x1a1408, emissive: 0xffb45a, emissiveIntensity: 1.6 }));
        win.position.set(-half * 0.98, H * 0.34, L * 0.1);
        win.rotation.y = Math.PI / 2;
        g.add(win);
      }
      return g;
    }
    for (const v of wd.visuals.filter(v => v.kind === 'tent')) {
      const m = buildTent(!!v.big);
      m.position.set(v.x, WN.Terrain.height(v.x, v.z), v.z);
      m.rotation.y = v.rot;
      group.add(m);
    }

    // 营地挡风布：有厚度的框架、微起伏帆布和雪蚀边，避免大面积平面挡住营地。
    const windCanvas = document.createElement('canvas');
    windCanvas.width = 512; windCanvas.height = 192;
    const wc = windCanvas.getContext('2d');
    const clothShade = wc.createLinearGradient(0, 0, 0, 192);
    clothShade.addColorStop(0, '#526359');
    clothShade.addColorStop(0.38, '#364a40');
    clothShade.addColorStop(1, '#29392f');
    wc.fillStyle = clothShade; wc.fillRect(0, 0, 512, 192);
    for (let i = 0; i < 75; i++) {
      const x = (i * 73) % 512;
      const y = (i * 113) % 192;
      wc.fillStyle = i % 3 ? 'rgba(222,231,222,0.045)' : 'rgba(8,16,15,0.07)';
      wc.fillRect(x, y, 16 + (i % 9) * 6, 1 + (i % 3));
    }
    wc.strokeStyle = 'rgba(12,24,21,0.56)'; wc.lineWidth = 3;
    for (const x of [9, 254, 503]) {
      wc.beginPath(); wc.moveTo(x, 0); wc.lineTo(x + 3, 192); wc.stroke();
      wc.strokeStyle = 'rgba(201,218,207,0.28)'; wc.lineWidth = 1;
      wc.beginPath(); wc.moveTo(x + 6, 0); wc.lineTo(x + 8, 192); wc.stroke();
      wc.strokeStyle = 'rgba(12,24,21,0.56)'; wc.lineWidth = 3;
    }
    wc.fillStyle = 'rgba(205,120,65,0.72)'; wc.fillRect(0, 133, 512, 8);
    wc.fillStyle = 'rgba(239,244,242,0.22)';
    for (let i = 0; i < 95; i++) {
      const x = (i * 107) % 512;
      wc.fillRect(x, (i * 61) % 15, 3 + i % 8, 1 + i % 3);
    }
    const clothTex = new THREE.CanvasTexture(windCanvas);
    clothTex.encoding = THREE.sRGBEncoding;
    const windClothMat = new THREE.MeshStandardMaterial({ map: clothTex, side: THREE.DoubleSide, roughness: 1 });
    const windFrameMat = new THREE.MeshStandardMaterial({ color: 0x404747, metalness: 0.55, roughness: 0.68 });
    const windSnowMat = new THREE.MeshStandardMaterial({ color: 0xc7d5d9, roughness: 1 });
    const windPostGeo = new THREE.CylinderGeometry(0.06, 0.075, 1, 7);
    for (const v of wd.visuals.filter(v => v.kind === 'windbreak')) {
      const g = new THREE.Group();
      g.position.set(v.x, v.y, v.z);
      const clothGeo = new THREE.PlaneGeometry(v.w - 0.16, v.h - 0.16, 6, 3);
      const pos = clothGeo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), y = pos.getY(i);
        pos.setZ(i, Math.sin(x * 3.1 + y * 4.8) * 0.035 + (1 - Math.abs(x) / (v.w * 0.5)) * 0.04);
        pos.setY(i, y - (y > 0 ? 0.045 * (1 - Math.abs(x) / (v.w * 0.5)) : 0));
      }
      clothGeo.computeVertexNormals();
      const cloth = new THREE.Mesh(clothGeo, windClothMat);
      cloth.position.y = v.h * 0.52;
      cloth.castShadow = true;
      g.add(cloth);
      for (const sx of [-1, 1]) {
        const post = new THREE.Mesh(windPostGeo, windFrameMat);
        post.position.set(sx * v.w * 0.5, v.h * 0.5, 0);
        post.scale.y = v.h + 0.12;
        post.castShadow = true;
        g.add(post);
        const mound = new THREE.Mesh(new THREE.SphereGeometry(0.27, 7, 5), windSnowMat);
        mound.scale.y = 0.28;
        mound.position.set(sx * v.w * 0.5, 0.035, 0);
        g.add(mound);
        const brace = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 1, 5), windFrameMat);
        const a = new THREE.Vector3(sx * v.w * 0.5, v.h * 0.8, 0);
        const b = new THREE.Vector3(sx * (v.w * 0.5 + 0.4), 0.02, -0.78);
        const dir = b.clone().sub(a);
        brace.position.copy(a.clone().add(b).multiplyScalar(0.5));
        brace.scale.y = dir.length();
        brace.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
        g.add(brace);
      }
      const top = new THREE.Mesh(new THREE.BoxGeometry(v.w, 0.055, 0.065), windFrameMat);
      top.position.y = v.h + 0.02;
      g.add(top);
      group.add(g);
    }

    const footprintCanvas = document.createElement('canvas');
    footprintCanvas.width = 96; footprintCanvas.height = 160;
    const fp = footprintCanvas.getContext('2d');
    const fpShade = fp.createRadialGradient(48, 76, 8, 48, 76, 67);
    fpShade.addColorStop(0, 'rgba(45,56,60,0.7)');
    fpShade.addColorStop(0.65, 'rgba(65,76,79,0.3)');
    fpShade.addColorStop(1, 'rgba(65,76,79,0)');
    fp.fillStyle = fpShade;
    fp.beginPath(); fp.ellipse(48, 73, 39, 68, 0, 0, Math.PI * 2); fp.fill();
    fp.strokeStyle = 'rgba(30,40,44,0.22)'; fp.lineWidth = 5;
    for (const y of [33, 48, 63, 92, 111]) {
      fp.beginPath(); fp.moveTo(24, y); fp.lineTo(72, y + 2); fp.stroke();
    }
    const fpTex = new THREE.CanvasTexture(footprintCanvas);
    fpTex.encoding = THREE.sRGBEncoding;
    const fpMat = new THREE.MeshBasicMaterial({ map: fpTex, transparent: true, opacity: 0.44, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, side: THREE.DoubleSide });
    const footprints = wd.visuals.filter(v => v.kind === 'footprint');
    if (footprints.length) {
      const geo = new THREE.PlaneGeometry(0.4, 0.66);
      geo.rotateX(-Math.PI / 2);
      const inst = new THREE.InstancedMesh(geo, fpMat, footprints.length);
      footprints.forEach((v, i) => {
        dummy.position.set(v.x, v.y, v.z);
        dummy.rotation.set(0, v.rot ?? 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
      });
      inst.instanceMatrix.needsUpdate = true;
      group.add(inst);
    }

    // ---- 新视觉类型（R2 视觉深化）----
    const emissive = (c) => new THREE.MeshBasicMaterial({ color: c });
    const stackBodyMat = new THREE.MeshStandardMaterial({ color: 0x485458, roughness: 0.68, metalness: 0.54 });
    const stackTrimMat = new THREE.MeshStandardMaterial({ color: 0x252e32, roughness: 0.75, metalness: 0.52 });
    const stackBandMat = new THREE.MeshStandardMaterial({ color: 0x8b4b38, roughness: 0.82, metalness: 0.34 });
    const k7GlassMat = new THREE.MeshStandardMaterial({ color: 0x5b7b86, roughness: 0.28, metalness: 0.24,
      emissive: 0x10242b, emissiveIntensity: 0.22 });
    const k7BeaconMat = new THREE.MeshStandardMaterial({ color: 0xd89953, roughness: 0.55,
      emissive: 0xffa84e, emissiveIntensity: 0.35 });
    for (const v of wd.visuals) {
      if (v.kind === 'k7super') {
        const k = new THREE.Group();
        k.position.set(v.x, v.y, v.z);
        const slab = (w, h, d, x, y, z, mat) => {
          const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
          m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true;
          k.add(m);
          return m;
        };
        // 观测层主舱抬高，形成远距离能辨认的中央竖向体量。
        slab(10.2, 7.6, 5.8, 0, 3.85, 0, boxMats.dark);
        slab(8.8, 0.45, 5.1, 0, 7.87, -0.05, boxMats.metalroof);
        slab(11.2, 0.35, 6.3, 0, 0.17, 0, boxMats.metal);
        slab(7.8, 2.6, 0.10, 0, 5.5, 2.98, k7GlassMat);
        for (const x of [-4.1, -2.05, 0, 2.05, 4.1]) {
          slab(0.16, 3.05, 0.28, x, 5.5, 3.09, boxMats.metal);
        }
        slab(8.2, 0.18, 0.36, 0, 4.08, 3.16, boxMats.metal);
        slab(8.2, 0.20, 0.42, 0, 6.92, 3.16, boxMats.metalroof);
        for (const x of [-4.9, 4.9]) {
          slab(0.56, 8.12, 0.74, x, 4.06, 2.98, boxMats.concrete);
          slab(0.25, 3.10, 0.76, x, 5.5, 3.39, boxMats.metal);
          slab(0.20, 7.7, 0.28, x * 1.62, 3.85, -2.75, boxMats.metal);
        }
        for (const x of [-6.8, 6.8]) {
          const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.24, 8.6, 12), stackBodyMat);
          drum.position.set(x, 4.3, -0.8); drum.castShadow = true; k.add(drum);
          slab(2.6, 0.32, 2.5, x, 8.78, -0.8, boxMats.metalroof);
          slab(0.23, 5.8, 0.25, x * 1.33, 2.9, 2.4, boxMats.rust);
          const a = new THREE.Vector3(x * 1.5, 0.3, 3.2);
          const b = new THREE.Vector3(x * 0.72, 6.5, 3.1);
          const brace = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.21, a.distanceTo(b), 7), boxMats.metal);
          brace.position.copy(a).add(b).multiplyScalar(0.5);
          brace.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.sub(a).normalize());
          k.add(brace);
        }
        // 竖向灯标与通信杆让远景设施有稳定的辨认点。
        slab(0.13, 4.2, 0.18, -4.68, 5.0, 3.48, k7BeaconMat);
        slab(0.13, 4.2, 0.18, 4.68, 5.0, 3.48, k7BeaconMat);
        const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.10, 9.0, 8), boxMats.metal);
        mast.position.set(0, 12.2, -1.2); k.add(mast);
        const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.18, 12), k7BeaconMat);
        crown.position.set(0, 16.8, -1.2); k.add(crown);
        group.add(k);
      } else if (v.kind === 'ventstack') {
        const vg = new THREE.Group();
        vg.position.set(v.x, v.y, v.z);
        const body = new THREE.Mesh(new THREE.CylinderGeometry(v.r * 0.78, v.r, v.h, 14), stackBodyMat);
        body.position.y = v.h * 0.5;
        body.castShadow = true;
        vg.add(body);
        for (const fy of [0.22, 0.6, 0.83]) {
          const rad = v.r * (1 - fy * 0.22) + 0.018;
          const band = new THREE.Mesh(new THREE.CylinderGeometry(rad, rad, fy > 0.8 ? 0.25 : 0.13, 14, 1, true),
            fy > 0.8 ? stackBandMat : stackTrimMat);
          band.position.y = v.h * fy;
          vg.add(band);
        }
        const rim = new THREE.Mesh(new THREE.TorusGeometry(v.r * 0.78, 0.075, 6, 18), stackTrimMat);
        rim.rotation.x = Math.PI / 2;
        rim.position.y = v.h + 0.015;
        vg.add(rim);
        const opening = new THREE.Mesh(new THREE.CircleGeometry(v.r * 0.68, 14), stackTrimMat);
        opening.rotation.x = -Math.PI / 2;
        opening.position.y = v.h + 0.028;
        vg.add(opening);
        group.add(vg);
      } else if (v.kind === 'roofunit') {
        const rg = new THREE.Group();
        rg.position.set(v.x, v.y, v.z);
        rg.rotation.y = v.rot ?? 0;
        const plinth = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.14, 1.8), stackTrimMat);
        plinth.position.y = 0.07;
        const housing = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.88, 1.5), stackBodyMat);
        housing.position.y = 0.58;
        housing.castShadow = true;
        const hood = new THREE.Mesh(new THREE.BoxGeometry(2.32, 0.12, 1.62), stackTrimMat);
        hood.position.y = 1.09;
        rg.add(plinth, housing, hood);
        const ventBack = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.58, 0.035), stackTrimMat);
        ventBack.position.set(0, 0.58, 0.77);
        rg.add(ventBack);
        for (let i = 0; i < 4; i++) {
          const slat = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.055, 0.055), boxMats.metal);
          slat.position.set(0, 0.37 + i * 0.14, 0.81);
          rg.add(slat);
        }
        const snowLip = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.045, 0.13), windSnowMat);
        snowLip.position.set(0, 1.17, 0.65);
        rg.add(snowLip);
        group.add(rg);
      } else if (v.kind === 'cable') {
        const a = new THREE.Vector3(v.x1, v.y, v.z1), b = new THREE.Vector3(v.x2, v.y, v.z2);
        const mid = a.clone().add(b).multiplyScalar(0.5); mid.y -= 0.35; // 垂坠
        const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
        const wire = new THREE.Mesh(new THREE.TubeGeometry(curve, 10, 0.025, 4), new THREE.MeshStandardMaterial({ color: 0x22262a, roughness: 0.7 }));
        group.add(wire);
      } else if (v.kind === 'bulb') {
        const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 5), emissive(0xffd9a0));
        bulb.position.set(v.x, v.y, v.z);
        group.add(bulb);
      } else if (v.kind === 'signpost') {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.6, 6), boxMats.mast);
        post.position.set(v.x, v.y + 0.8, v.z);
        const mk = (c, dz, txtOffset) => {
          const b = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.16, 0.03), new THREE.MeshStandardMaterial({ color: c, roughness: 0.6 }));
          b.position.set(v.x, v.y + 1.35 - txtOffset * 0.3, v.z + dz);
          b.rotation.y = dz < 0 ? 0 : Math.PI;
          group.add(b);
        };
        group.add(post);
        mk(0x8fbf8f, -0.18, 0); mk(0xd8b25a, 0.18, 1);
      } else if (v.kind === 'decal') {
        // R21：浅灰薄板在雪地上读作"躺着的方块"——改深色磨损标线（暴露地面色），厚度压到 0.01
        const d = new THREE.Mesh(new THREE.BoxGeometry(v.w, 0.01, v.d), new THREE.MeshStandardMaterial({ color: 0x4a453e, roughness: 1 }));
        d.position.set(v.x, v.y - 0.004, v.z);
        group.add(d);
      } else if (v.kind === 'snowcap') {
        // R14.4 门楣扁平雪帽；R21 方盒→扁球（直边雪块在近距离读作方块）
        const cap = new THREE.Mesh(new THREE.SphereGeometry(0.5, 8, 6),
          new THREE.MeshStandardMaterial({ color: 0xe4eaee, roughness: 1 }));
        cap.scale.set((v.w ?? 2) * 2, (v.h ?? 0.24) * 2.2, (v.d ?? 0.5) * 2);
        cap.position.set(v.x, v.y + (v.h ?? 0.24) * 0.5, v.z);
        group.add(cap);
      } else if (v.kind === 'pipeH') {
        // R14 室内水平管线（含抱箍）：工业 interiors 细节层
        const pm = new THREE.MeshStandardMaterial({ color: 0x434a52, roughness: 0.5, metalness: 0.65 });
        const pr = v.r ?? 0.07;
        const seg = new THREE.Mesh(new THREE.CylinderGeometry(pr, pr, v.len, 8), pm);
        if (v.dir === 'z') { seg.rotation.x = Math.PI / 2; }
        else { seg.rotation.z = Math.PI / 2; }
        seg.position.set(v.x, v.y, v.z);
        group.add(seg);
        for (let i = 0; i < 3; i++) {
          const t = ((i + 0.5) / 3 - 0.5) * v.len;
          const ring = new THREE.Mesh(new THREE.TorusGeometry(pr + 0.016, 0.015, 6, 10), pm);
          ring.position.set(v.x + (v.dir === 'x' ? t : 0), v.y, v.z + (v.dir === 'z' ? t : 0));
          if (v.dir === 'x') ring.rotation.y = Math.PI / 2;  // torus 轴 +Z → 转到 +X
          group.add(ring);
        }
      } else if (v.kind === 'drift' || v.kind === 'ridge') {
        const rr = new THREE.Mesh(new THREE.SphereGeometry(v.s ?? 2, 8, 6), new THREE.MeshStandardMaterial({ color: 0xe4eaee, roughness: 1 }));
        rr.position.set(v.x, v.y - (v.s ?? 2) * 0.72, v.z);  // R14.4 深埋+压扁：球形→雪丘（"白色泡泡"观感修复）
        if (v.kind === 'ridge') { rr.scale.set(2.6, 0.32, 1); rr.rotation.y = v.rot ?? 0; }
        else rr.scale.set(1.5, 0.3, 1.15);
        group.add(rr);
      } else if (v.kind === 'monolithband') {
        const bandMat = emissive(0xff5240); bandMat.emissiveIntensity = 1.8;
        const band = new THREE.Mesh(new THREE.BoxGeometry(3.9, 0.7, 3.9), bandMat);
        band.position.set(v.x, v.y, v.z);
        group.add(band);
        WNR._monolithBands = (WNR._monolithBands || []).concat(band);
      } else if (v.kind === 'questtip') {
        const tip = new THREE.Mesh(new THREE.OctahedronGeometry(0.2), new THREE.MeshStandardMaterial({ color: 0x6b7076, roughness: 0.6, emissive: 0x000000 }));
        tip.position.set(v.x, v.y + 0.2, v.z);
        group.add(tip);
        WNR._questTips = (WNR._questTips || []).concat({ mesh: tip, flag: v.flag });
      } else if (v.kind === 'relaytower') {
        // R10.10 野山中继塔；R22a 重建：裸圆柱读作"黑柱插雪地"→ 格构塔
        // （4 腿收分 + 横撑/斜撑 ×5 层 + 顶部平台 + 碟形天线 ×2 + 航空障碍灯 + 基座设备箱）
        const h = 8;
        const steel = new THREE.MeshStandardMaterial({ color: 0x42474e, roughness: 0.55, metalness: 0.55 });
        const g3 = new THREE.Group();
        g3.position.set(v.x, v.y, v.z);
        const legR0 = 0.85, legR1 = 0.3;
        for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, h, 5), steel);
          leg.position.set(sx * (legR0 + legR1) / 2, h / 2, sz * (legR0 + legR1) / 2);
          leg.rotation.z = -sx * 0.086; leg.rotation.x = sz * 0.086;
          g3.add(leg);
        }
        const tiers = 5;
        for (let t = 0; t <= tiers; t++) {
          const fy = t / tiers, yy = fy * h, rr = legR0 + (legR1 - legR0) * fy;
          for (const ry of [Math.PI / 4, -Math.PI / 4]) {
            const brace = new THREE.Mesh(new THREE.BoxGeometry(rr * 2, 0.045, 0.045), steel);
            brace.position.set(0, yy, 0);
            brace.rotation.y = ry;
            g3.add(brace);
          }
        }
        // 斜撑（每层 X 撑，简化为面片对角）
        for (let t = 0; t < tiers; t++) {
          const y0 = (t / tiers) * h, y1 = ((t + 1) / tiers) * h;
          const r0 = legR0 + (legR1 - legR0) * (t / tiers);
          for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
            const diag = new THREE.Mesh(new THREE.BoxGeometry(0.04, Math.hypot(y1 - y0, r0 * 2) , 0.04), steel);
            diag.position.set(sx * r0, (y0 + y1) / 2, sz * r0);
            diag.rotation.x = sx * sz * Math.atan2(r0 * 2, y1 - y0);
            g3.add(diag);
          }
        }
        // 顶部平台 + 围栏
        const deck = new THREE.Mesh(new THREE.CylinderGeometry(legR1 + 0.35, legR1 + 0.35, 0.06, 8), steel);
        deck.position.y = h + 0.03;
        g3.add(deck);
        // 主碟形天线（朝向固定）+ 侧挂小碟
        const dish = new THREE.Mesh(new THREE.SphereGeometry(0.7, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2),
          new THREE.MeshStandardMaterial({ color: 0x565c64, roughness: 0.5, metalness: 0.4, side: THREE.DoubleSide }));
        // 碟形天线挂平台沿（朝东偏下）+ 反射面背架
        dish.position.set(legR1 + 0.28, h - 0.25, 0);
        dish.rotation.set(Math.PI / 2.4, 0, Math.PI / 2);
        g3.add(dish);
        const dish2 = dish.clone();
        dish2.scale.setScalar(0.55);
        dish2.position.set(0, h - 0.15, legR1 + 0.3);
        dish2.rotation.set(Math.PI / 1.8, 0.8, 0);
        g3.add(dish2);
        // 航空障碍灯（红，自发光）
        const warn = new THREE.Mesh(new THREE.SphereGeometry(0.13, 6, 5), emissive(0xff3030));
        warn.position.set(0, h + 0.35, 0);
        g3.add(warn);
        // 基座设备箱 + 电缆走线（杆身下行）
        const cab = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.6, 0.5),
          new THREE.MeshStandardMaterial({ color: 0x50565e, roughness: 0.7, metalness: 0.4 }));
        cab.position.set(legR0 + 0.5, 0.3, 0);
        cab.rotation.y = 0.4;
        cab.castShadow = true;
        g3.add(cab);
        const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, h * 0.85, 4), steel);
        cable.position.set(-legR0 * 0.55 - 0.06, h * 0.42, legR0 * 0.55 + 0.06);
        g3.add(cable);
        g3.traverse(o => { if (o.isMesh) o.castShadow = true; });
        group.add(g3);
      } else if (v.kind === 'drillrig') {
        // R10.10 钻井平台：四腿高塔 + 平台甲板 + 井架
        const legs = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 9, 5),
          new THREE.MeshStandardMaterial({ color: 0x4a4438, roughness: 0.65, metalness: 0.45 }));
        legs.position.set(v.x, v.y + 4.5, v.z);
        group.add(legs);
        const deck = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.24, 3.4),
          new THREE.MeshStandardMaterial({ color: 0x584f40, roughness: 0.7, metalness: 0.35 }));
        deck.position.set(v.x, v.y + 9.1, v.z);
        group.add(deck);
        const derrick = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.5, 5, 4),
          new THREE.MeshStandardMaterial({ color: 0x6a5f4a, roughness: 0.6, metalness: 0.5 }));
        derrick.position.set(v.x, v.y + 11.6, v.z);
        group.add(derrick);
        const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.14, 6, 5), emissive(0xffb040));
        lamp.position.set(v.x, v.y + 14.2, v.z);
        group.add(lamp);
      } else if (v.kind === 'supplybeacon') {
        // R15：光柱下加实体物资箱（双箱叠放 + 雪顶）——信标不再立在空雪地上
        const crateM = boxMats.crate;
        const c1 = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.72, 0.78), crateM);
        c1.position.set(v.x, v.y + 0.36, v.z);
        c1.rotation.y = 0.35;
        c1.castShadow = true;
        const c2 = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.6, 0.66), crateM);
        c2.position.set(v.x + 0.08, v.y + 1.02, v.z - 0.05);
        c2.rotation.y = -0.22;
        c2.castShadow = true;
        const cSnow = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.09, 0.74),
          new THREE.MeshStandardMaterial({ color: 0xe6ebf0, roughness: 1 }));
        cSnow.position.set(v.x + 0.08, v.y + 1.36, v.z - 0.05);
        cSnow.rotation.y = -0.22;
        group.add(c1, c2, cSnow);
        const pil = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.10, .45, 8, 1, true),
          new THREE.MeshBasicMaterial({ color: 0xffb84d, transparent: true, opacity: .10, depthWrite: false, side: THREE.DoubleSide }));
        pil.position.set(v.x, v.y + 1.58, v.z);
        group.add(pil);
        const cap = new THREE.Mesh(new THREE.OctahedronGeometry(0.09), emissive(0xffb84d));
        cap.position.set(v.x, v.y + 1.88, v.z);
        group.add(cap);
        // R10.12 假 bloom 光晕；R22a 无纹理平面=空中悬浮黄色方块穿帮 → 径向渐变软光斑
        if (!WNR._glowTex) {
          const cv = document.createElement('canvas'); cv.width = cv.height = 64;
          const c2 = cv.getContext('2d');
          const gd = c2.createRadialGradient(32, 32, 2, 32, 32, 31);
          gd.addColorStop(0, 'rgba(255,255,255,0.9)');
          gd.addColorStop(0.35, 'rgba(255,255,255,0.32)');
          gd.addColorStop(1, 'rgba(255,255,255,0)');
          c2.fillStyle = gd; c2.fillRect(0, 0, 64, 64);
          const tx = new THREE.CanvasTexture(cv);
          WNR._glowTex = tx;
        }
        const halo = new THREE.Mesh(new THREE.PlaneGeometry(.45, .45),
          new THREE.MeshBasicMaterial({ map: WNR._glowTex, color: 0xffb84d, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false }));
        halo.position.set(v.x, v.y + 1.88, v.z);
        group.add(halo);
        WNR._halos = (WNR._halos || []).concat(halo);
      } else if (v.kind === 'beacon') {
        const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), emissive(0xff3030));
        beacon.position.set(v.x, v.y, v.z);
        group.add(beacon);
        WNR._beacon = beacon;
      } else if (v.kind === 'vssign') {
        // VS 标识牌：canvas 文字纹理 quad
        const signTex = WN.R.tex.signTexture({ ...(v.tex ?? {}), size: 256 });
        const signM = new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.8,
          polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
        const sign = new THREE.Mesh(new THREE.PlaneGeometry(v.w, v.h), signM);
        sign.position.set(v.x, v.y, v.z);
        // 朝向：法线朝 -z 或 +z（按 z 判断在墙的哪一侧，简化：默认朝南）
        sign.rotation.y = v.ry ?? 0;
        group.add(sign);
      } else if (v.kind === 'lightcone') {
        // 体积感光锥（additive 圆锥 + 纵向渐变贴图：顶亮底透，消除硬边"光板"）
        if (!WNR._coneGrad) {
          const cv = document.createElement('canvas'); cv.width = 8; cv.height = 128;
          const c2 = cv.getContext('2d');
          const gd = c2.createLinearGradient(0, 0, 0, 128);
          gd.addColorStop(0, '#ffffff'); gd.addColorStop(0.55, '#666677'); gd.addColorStop(1, '#000000');
          c2.fillStyle = gd; c2.fillRect(0, 0, 8, 128);
          WNR._coneGrad = new THREE.CanvasTexture(cv);
        }
        const coneG = new THREE.ConeGeometry(v.r, v.h, 20, 1, true);
        const coneM = new THREE.MeshBasicMaterial({ color: v.c ?? 0xfff2d8, map: WNR._coneGrad, transparent: true,
          opacity: Math.min(0.2, (v.a ?? 0.1) * 1.5), depthWrite: false, blending: THREE.AdditiveBlending });
        const cone = new THREE.Mesh(coneG, coneM);
        cone.position.set(v.x, v.y - v.h / 2, v.z);
        group.add(cone);
        if (v.power) WNR._powerCones = (WNR._powerCones || []).concat(cone);
      } else if (v.kind === 'strobered') {
        const st = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff2518 }));
        st.position.set(v.x, v.y, v.z);
        group.add(st);
        WNR._roofStrobes = (WNR._roofStrobes || []).concat(st);
      } else if (v.kind === 'pipeV') {
        const pipeG = new THREE.CylinderGeometry(0.055, 0.055, v.horiz ? v.horiz * 2 : v.h, 8);
        const pipeM = new THREE.MeshStandardMaterial({ color: 0x4a5054, roughness: 0.6, metalness: 0.5 });
        const pipe = new THREE.Mesh(pipeG, pipeM);
        if (v.horiz) { pipe.rotation.z = Math.PI / 2; pipe.position.set(v.x, v.y, v.z); }
        else pipe.position.set(v.x, v.y + v.h / 2, v.z);
        group.add(pipe);
      } else if (v.kind === 'pccore') {
        // H4 Power Core：主机械圆柱（分段+箍环+检修面板）
        const pcG = new THREE.Group();
        const coreM = new THREE.MeshStandardMaterial({ color: 0x59616a, roughness: 0.5, metalness: 0.65 });
        const segM = new THREE.MeshStandardMaterial({ color: 0x3a4148, roughness: 0.7, metalness: 0.4 });
        const body = new THREE.Mesh(new THREE.CylinderGeometry(v.r * 0.86, v.r, v.h * 0.82, 14), coreM);
        body.position.y = v.y + v.h * 0.41 + 0.35; pcG.add(body);
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(v.r * 0.7, v.r * 0.86, v.h * 0.12, 14), segM);
        cap.position.y = v.y + v.h * 0.82 + 0.35; pcG.add(cap);
        const base = new THREE.Mesh(new THREE.CylinderGeometry(v.r * 1.12, v.r * 1.2, 0.7, 14), segM);
        base.position.y = v.y + 0.35; pcG.add(base);
        for (let bi = 0; bi < 3; bi++) {
          const hoop = new THREE.Mesh(new THREE.TorusGeometry(v.r * 0.88, 0.06, 6, 16), segM);
          hoop.rotation.x = Math.PI / 2; hoop.position.y = v.y + 0.9 + bi * 1.05; pcG.add(hoop);
        }
        // 检修面板
        const panel = new THREE.Mesh(new THREE.BoxGeometry(v.r * 0.9, v.h * 0.4, 0.08), segM);
        panel.position.set(v.r * 0.6, v.y + 1.5, 0); panel.rotation.y = Math.PI / 2; pcG.add(panel);
        group.add(pcG);
      } else if (v.kind === 'pcband') {
        // 状态灯带（红 → 供电绿，structures.update 驱动）
        const bandM = new THREE.MeshBasicMaterial({ color: 0x8a1a12 });
        const band = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.16, 0.05), bandM);
        band.position.set(v.x, v.y, v.z);
        group.add(band);
        WNR._pcBand = band;
      } else if (v.kind === 'pcvent') {
        const vent = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 0.5, 8),
          new THREE.MeshStandardMaterial({ color: 0x4a5054, roughness: 0.6, metalness: 0.5 }));
        vent.rotation.z = 0.9; vent.position.set(v.x, v.y, v.z);
        group.add(vent);
        WNR._pcVent = vent;
      } else if (v.kind === 'breaklamp') {
        // 可破坏吊灯（悬挂杆 + 灯罩 + 发光球）
        const blG = new THREE.Group();
        const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.5, 6),
          new THREE.MeshStandardMaterial({ color: 0x22262a }));
        rod.position.y = 0.25; blG.add(rod);
        const shade = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.12, 10, 1, true),
          new THREE.MeshStandardMaterial({ color: 0x333a3f, side: THREE.DoubleSide }));
        shade.position.y = -0.02; blG.add(shade);
        const bulbM = new THREE.MeshBasicMaterial({ color: 0xffe2b0 });
        const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), bulbM);
        bulb.position.y = -0.08; blG.add(bulb);
        blG.position.set(v.x, v.y, v.z);
        group.add(blG);
        WNR._breakLamp = { group: blG, bulb, mat: bulbM, alive: true };
        WNR._breakLampPos = [v.x, v.y, v.z];
        WNR._breakLampKill = () => {
          WNR._breakLamp.alive = false;
          bulb.visible = false;
          // 关联顶灯（facility:power 西顶灯）永久熄灭
          for (const lo of lightObjs) {
            if (Math.abs(lo.light.position.x - v.x) < 0.5 && Math.abs(lo.light.position.z - v.z) < 0.5) {
              lo.spec.vslampDead = true;
              lo.light.intensity = 0; lo.light.visible = false;
              if (lo.spec) lo.spec.vslampDeadLight = true;
            }
          }
        };
      } else if (v.kind === 'snowfrost') {
        const f = new THREE.Mesh(new THREE.BoxGeometry(v.max[0]-v.min[0], v.max[1]-v.min[1], v.max[2]-v.min[2]), new THREE.MeshStandardMaterial({ color: 0xdfe8ec, roughness: 0.9 }));
        f.position.set((v.min[0]+v.max[0])/2, (v.min[1]+v.max[1])/2, (v.min[2]+v.max[2])/2);
        group.add(f);
      } else if (v.kind === 'signk7') {
        const plate = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.5, 0.06), new THREE.MeshStandardMaterial({ color: 0x3a4a42, roughness: 0.6 }));
        plate.position.set(v.x, v.y, v.z);
        group.add(plate);
        WNR._k7sign = plate;
      } else if (v.kind === 'valve') {
        const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.03, 6, 12), new THREE.MeshStandardMaterial({ color: 0xa04030, roughness: 0.6 }));
        wheel.position.set(v.x, v.y, v.z);
        wheel.rotation.y = Math.PI / 2;
        group.add(wheel);
        WNR._valve = wheel;
      } else if (v.kind === 'breakerlamp') {
        const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), new THREE.MeshBasicMaterial({ color: 0x401510 }));
        lamp.position.set(v.x, v.y, v.z);
        group.add(lamp);
        WNR._breakerLamp = lamp;
      } else if (v.kind === 'sledwreck') {
        const g2 = new THREE.Group();
        const woodM = new THREE.MeshStandardMaterial({ color: 0x5c4a35, roughness: 0.95 });
        const woodD = new THREE.MeshStandardMaterial({ color: 0x3f3325, roughness: 0.97 });
        const runnerM = new THREE.MeshStandardMaterial({ color: 0x6a6f75, roughness: 0.6, metalness: 0.55 });
        const snowM2 = new THREE.MeshStandardMaterial({ color: 0xe4eaee, roughness: 1 });
        // 滑橇 ×2（前端上翘）
        for (const sz of [-0.42, 0.42]) {
          const runner = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.07, 0.1), runnerM);
          runner.position.set(0, 0.12, sz);
          g2.add(runner);
          const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.1, 6), runnerM);
          tip.position.set(1.32, 0.2, sz);
          tip.rotation.z = Math.PI / 2 - 0.7;
          g2.add(tip);
          for (const sx of [-0.9, 0.9]) {
            const strut = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.2, 0.06), woodD);
            strut.position.set(sx, 0.24, sz);
            g2.add(strut);
          }
        }
        // 横板 ×5（雪橇床板；第 3 块断裂翘起）
        for (let i2 = 0; i2 < 5; i2++) {
          const plank = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.035, 1.05), i2 === 2 ? woodD : woodM);
          plank.position.set(-1.0 + i2 * 0.5, 0.36, i2 === 2 ? 0.06 : 0);
          if (i2 === 2) plank.rotation.set(0.1, 0.25, -0.5);
          g2.add(plank);
        }
        // 翻倒货箱 + 苫布雪丘 + 断缆
        const crate = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.45, 0.5), woodM);
        crate.position.set(-0.6, 0.6, -0.25);
        crate.rotation.set(0.15, 0.5, -1.35);
        g2.add(crate);
        const tarp = new THREE.Mesh(new THREE.SphereGeometry(0.5, 7, 5), snowM2);
        tarp.scale.set(1.35, 0.42, 0.9);
        tarp.position.set(0.55, 0.42, 0.15);
        g2.add(tarp);
        const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.2, 4), woodD);
        rope.position.set(1.35, 0.1, -0.3);
        rope.rotation.z = Math.PI / 2 - 0.25;
        g2.add(rope);
        g2.rotation.set(0.03, v.rot ?? 0, -0.07);
        g2.position.set(v.x, v.y, v.z);
        g2.traverse(o => { if (o.isMesh) o.castShadow = true; });
        group.add(g2);
      } else if (v.kind === 'questbeacon') {
        // R22a 布设信标光柱：青色（区分补给琥珀），柱体+顶标+软光晕
        const pil = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 3.4, 6, 1, true),
          new THREE.MeshBasicMaterial({ color: 0x7fd8ff, transparent: true, opacity: 0.38, depthWrite: false, side: THREE.DoubleSide }));
        pil.position.set(v.x, v.y + 1.9, v.z);
        group.add(pil);
        const cap = new THREE.Mesh(new THREE.OctahedronGeometry(0.18), emissive(0x7fd8ff));
        cap.position.set(v.x, v.y + 3.7, v.z);
        group.add(cap);
        if (!WNR._glowTexC) {
          const cv = document.createElement('canvas'); cv.width = cv.height = 64;
          const c3 = cv.getContext('2d');
          const gd3 = c3.createRadialGradient(32, 32, 2, 32, 32, 31);
          gd3.addColorStop(0, 'rgba(255,255,255,0.85)');
          gd3.addColorStop(1, 'rgba(255,255,255,0)');
          c3.fillStyle = gd3; c3.fillRect(0, 0, 64, 64);
          WNR._glowTexC = new THREE.CanvasTexture(cv);
        }
        const halo = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 2.2),
          new THREE.MeshBasicMaterial({ map: WNR._glowTexC, color: 0x7fd8ff, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }));
        halo.position.set(v.x, v.y + 3.7, v.z);
        group.add(halo);
        WNR._halos = (WNR._halos || []).concat(halo);
      } else if (v.kind === 'cableRun') {
        // R22a 室内电缆走线：双线管沿墙根（无碰撞装饰）
        const cm = new THREE.MeshStandardMaterial({ color: 0x23262a, roughness: 0.8 });
        const w2 = Math.max(v.w, 0.12), d2 = Math.max(v.d, 0.12);
        const cA = new THREE.Mesh(new THREE.BoxGeometry(v.w >= v.d ? w2 : 0.07, 0.05, v.w >= v.d ? 0.07 : d2), cm);
        cA.position.set(v.x, v.y, v.z);
        group.add(cA);
        const off = 0.16;
        const cB = new THREE.Mesh(new THREE.BoxGeometry(v.w >= v.d ? w2 * 0.7 : 0.05, 0.04, v.w >= v.d ? 0.05 : d2 * 0.7), cm);
        cB.position.set(v.x + (v.w >= v.d ? 0 : off), v.y + 0.05, v.z + (v.w >= v.d ? off : 0));
        group.add(cB);
      } else if (v.kind === 'lampmast') {
        // R21 泛光灯桅：灯杆+抱箍+灯头+灯罩透镜——此前只有悬浮 PointLight，
        // 光斑在地上却找不到光源（用户：探照灯在地上的）
        const mh = v.h ?? 5.2;
        const pm3 = new THREE.MeshStandardMaterial({ color: 0x3c4148, roughness: 0.6, metalness: 0.5 });
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, mh, 6), pm3);
        pole.position.set(v.x, v.y + mh / 2, v.z);
        group.add(pole);
        for (const by of [0.12, mh - 1.4, mh - 0.16]) {
          const band = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.02, 5, 10), pm3);
          band.rotation.x = Math.PI / 2;
          band.position.set(v.x, v.y + by, v.z);
          group.add(band);
        }
        // R21 judge weakList：灯头加大+亮罩——远景与中继天线细杆区分
        const head = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.2, 0.44), boxMats.dark);
        head.position.set(v.x, v.y + mh + 0.1, v.z);
        group.add(head);
        const lens = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.05, 0.32),
          new THREE.MeshStandardMaterial({ color: 0xd8e4ee, roughness: 0.3, emissive: 0xb8d0e2, emissiveIntensity: 1.15 }));
        lens.position.set(v.x, v.y + mh - 0.03, v.z);
        group.add(lens);
      } else if (v.kind === 'fan') {
        const fanG = new THREE.Group();
        for (let i = 0; i < 3; i++) {
          const blade = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.08, 0.02), boxMats.metal);
          blade.rotation.z = i * Math.PI * 2 / 3;
          fanG.add(blade);
        }
        fanG.position.set(v.x, v.y, v.z);
        group.add(fanG);
        WNR._fans = WNR._fans || [];
        WNR._fans.push(fanG);
      }
    }
    // ---- 树木：轮生枝 + 交叉针叶片；枯树只保留一套树干和断枝 ----
    {
      const trees = wd.visuals.filter(v => v.kind === 'tree');
      const deadTrees = wd.visuals.filter(v => v.kind === 'deadtree');
      const TRUNK_H = new THREE.CylinderGeometry(0.045, 0.20, 1, 9);
      const BRANCH = new THREE.CylinderGeometry(0.03, 0.07, 1, 5, 1, true); // 锥度大枝（10 tris）
      // 旧叶簇是约两万枚垂直黑锥；近景读作塑料尖刺。两张交叉剪影卡片
      // 保留轮生枝层次，纹理画细针叶与不连续的风雪积霜，且每枝只需两实例。
      const leafCanvas = document.createElement('canvas');
      leafCanvas.width = 128; leafCanvas.height = 256;
      const lc = leafCanvas.getContext('2d');
      let leafSeed = 0x7129ab4d;
      const leafRnd = () => { leafSeed = (Math.imul(leafSeed, 1664525) + 1013904223) >>> 0; return leafSeed / 4294967296; };
      lc.lineCap = 'round';
      lc.strokeStyle = '#26352c'; lc.lineWidth = 5;
      lc.beginPath(); lc.moveTo(64, 251); lc.quadraticCurveTo(60, 127, 64, 8); lc.stroke();
      for (let j = 0; j < 112; j++) {
        const y = 15 + j * 2.05;
        const t = y / 256;
        const half = (11 + 45 * Math.pow(Math.sin(Math.PI * t), 0.78)) * (0.82 + leafRnd() * 0.32);
        for (const side of [-1, 1]) {
          const endX = 64 + side * half;
          const endY = y + 5 + leafRnd() * 15;
          lc.strokeStyle = ['#1e3027', '#2a4232', '#3a513d'][Math.floor(leafRnd() * 3)];
          lc.lineWidth = 1.8 + leafRnd() * 2.4;
          lc.beginPath(); lc.moveTo(64, y + 7); lc.quadraticCurveTo(64 + side * half * 0.47, y - 4, endX, endY); lc.stroke();
          // 雪挂在针叶上缘，留出暗部；全白叶片会在雪地背景中消失。
          if (leafRnd() < 0.13) {
            lc.strokeStyle = 'rgba(175,190,181,0.52)'; lc.lineWidth = 0.7 + leafRnd() * 0.7;
            lc.beginPath(); lc.moveTo(64 + side * half * 0.22, y + 2); lc.lineTo(64 + side * half * 0.8, endY - 2); lc.stroke();
          }
        }
      }
      const leafTex = new THREE.CanvasTexture(leafCanvas);
      leafTex.encoding = THREE.sRGBEncoding;
      leafTex.anisotropy = 8;
      const SPRIG = new THREE.BufferGeometry();
      const leafPos = [], leafUV = [], leafIdx = [];
      for (const angle of [0, Math.PI / 2]) {
        const c = Math.cos(angle), s = Math.sin(angle), off = leafPos.length / 3;
        for (const [x, y, u, v] of [[-0.5, 0, 0, 0], [0.5, 0, 1, 0], [-0.5, 1, 0, 1], [0.5, 1, 1, 1]]) {
          leafPos.push(x * c, y, x * s); leafUV.push(u, v);
        }
        leafIdx.push(off, off + 1, off + 2, off + 2, off + 1, off + 3);
      }
      SPRIG.setAttribute('position', new THREE.Float32BufferAttribute(leafPos, 3));
      SPRIG.setAttribute('uv', new THREE.Float32BufferAttribute(leafUV, 2));
      SPRIG.setIndex(leafIdx); SPRIG.computeVertexNormals();
      const bark=WN.R.tex.forMaterial('pine');
      const trunkMat = new THREE.MeshStandardMaterial({ color: 0x9b9c8b,map:bark.map,bumpMap:bark.bumpMap,bumpScale:.012, roughness: 0.97 });
      const branchMat = new THREE.MeshStandardMaterial({ color: 0x4d4638, roughness: 0.9 });
      const sprigMat = new THREE.MeshStandardMaterial({ map: leafTex, color: 0xffffff, roughness: 1,
        side: THREE.DoubleSide, alphaTest: 0.3, depthWrite: true });
      WNR.foliageStatus = 'loading';
      new THREE.TextureLoader().load('assets/textures/spruce-bough-v1.png', tex => {
        tex.encoding = THREE.sRGBEncoding; tex.anisotropy = 8;
        sprigMat.map = tex; sprigMat.alphaTest = .40; sprigMat.needsUpdate = true;
        WNR.foliageStatus = 'loaded';
        leafTex.dispose();
      }, undefined, () => { WNR.foliageStatus = 'fallback'; });
      // R10.12 树木活感：风摇（vertex，按实例世界位相位）+ 枝叶积雪（法线朝上混合）
      const windU = { value: 0 };
      WNR._windU = windU;
      const windInject = (mat, sway, snow) => {
        mat.onBeforeCompile = (sh) => {
          sh.uniforms.uTime = windU;
          sh.vertexShader = sh.vertexShader
            .replace('#include <common>', '#include <common>\nvarying float vSnow;\nuniform float uTime;')
            .replace('#include <begin_vertex>', `#include <begin_vertex>
              #ifdef USE_INSTANCING
                float wPh = instanceMatrix[3][0] * 0.43 + instanceMatrix[3][2] * 0.31;
                float hN = clamp(position.y + 0.5, 0.0, 1.0);
                transformed.x += sin(uTime * 1.15 + wPh) * hN * ${sway.toFixed(3)};
                transformed.z += cos(uTime * 0.93 + wPh * 1.31) * hN * ${(sway * 0.85).toFixed(3)};
              #endif
              vSnow = clamp(normal.y * 0.85 + hN * 0.5 - 0.28, 0.0, 1.0);`);
          sh.fragmentShader = sh.fragmentShader
            .replace('#include <common>', '#include <common>\nvarying float vSnow;')
            .replace('#include <color_fragment>', `#include <color_fragment>
              ${snow ? 'diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.82, 0.86, 0.87), vSnow * 0.43);' : 'diffuseColor.rgb *= (1.0 - vSnow * 0.15);'}`);
        };
      };
      windInject(trunkMat, 0.004, false);
      windInject(branchMat, 0.02, true);
      windInject(sprigMat, 0.035, false);

      // 三种轮廓：窄冠高山云杉、宽冠成熟松、缺枝风损树；再按种子调整枝层。
      const plan2 = trees.map(v => {
        const sd = v.seed ?? 0;
        const type = sd % 3;
        const whorls = (type === 0 ? 11 : type === 1 ? 9 : 8) + ((sd >> 4) % 4);
        const per = (type === 0 ? 7 : type === 1 ? 8 : 7) + ((sd >> 7) % 2);
        return { type, whorls, per, branches: whorls * per,bare:.14+((sd>>>5)%9)*.016,width:.78+((sd>>>3)%13)*.035 };
      });
      const branchTotal = plan2.reduce((a, p) => a + p.branches, 0);
      const sprigTotal = branchTotal * 3 + trees.length;

      const trunks = new THREE.InstancedMesh(TRUNK_H, trunkMat, trees.length + deadTrees.length);
      const branches = new THREE.InstancedMesh(BRANCH, branchMat, branchTotal + deadTrees.length * 3);
      const sprigs = new THREE.InstancedMesh(SPRIG, sprigMat, sprigTotal);
      // R15 树顶雪帽 + 根部雪丘（独立白色实例网格）
      const capMat = new THREE.MeshStandardMaterial({ color: 0xe6ebf0, roughness: 1 });
      const moundMat = new THREE.MeshStandardMaterial({ color: 0xe4eaee, roughness: 1 });
      const tipCaps = new THREE.InstancedMesh(new THREE.ConeGeometry(0.42, 1.05, 5), capMat, trees.length);
      const treeMounds = new THREE.InstancedMesh(new THREE.SphereGeometry(0.8, 16, 10), moundMat, trees.length);
      const up = new THREE.Vector3(0, 1, 0);
      const tint = new THREE.Color();
      let bi = 0, si = 0, ti = 0;
      trees.forEach((v, i) => {
        const sd = v.seed ?? 0;
        const h = v.h;
        const tilt = v.tilt ?? 0;
        const p = plan2[i];
        const bend = tilt * h * (p.type === 2 ? 0.55 : 0.3); // 主干底部整体风偏
        // 枝层必须跟随倾斜主干的中心线；原来的正向偏移与主干旋转相反，
        // 树梢针叶因此悬在主干旁边，近景尤其明显。
        const trunkAt = (fy) => ({
          x: v.x + bend * 0.3 - Math.sin(tilt) * h * (fy - 0.48),
          z: v.z + bend * 0.12 + Math.sin(tilt * 0.4) * h * (fy - 0.48),
        });
        // 主干（微倾）
        dummy.position.set(v.x + bend * 0.3, v.y + h * 0.48, v.z + bend * 0.12);
        dummy.scale.set(1, h * 0.96, 1);
        dummy.rotation.set(tilt * 0.4, 0, tilt);
        dummy.updateMatrix();
        trunks.setMatrixAt(ti, dummy.matrix);
        const baseTint = 0.69 + (sd % 100) / 250;
        // 轮生枝层：自下而上，半径与枝长渐收
        for (let w = 0; w < p.whorls; w++) {
          const level = w / Math.max(1, p.whorls - 1);
          const fy = p.bare + level * (.91-p.bare) + Math.sin(sd*1.17+w*4.19)*.013;
          const width = (p.type === 0 ? 0.24 : p.type === 1 ? 0.34 : 0.29)*p.width;
          const wLen = h * width * Math.pow(1 - level * 0.82, p.type === 0 ? 0.65 : 0.9);
          const wY = v.y + h * fy;
          const spine = trunkAt(fy);
          const wX = spine.x;
          const wZ = spine.z;
          for (let b = 0; b < p.per; b++) {
            const branchSeed = (Math.imul(sd ^ (w * 313 + b * 977), 2654435761) >>> 0) / 4294967296;
            if (p.type === 2 && branchSeed < 0.22) continue;
            const a = ((b + w * 0.5) / p.per) * Math.PI * 2 + (sd % 19) * 0.17 + (branchSeed - 0.5) * 0.48;
            const droop = -(p.type === 1 ? 0.25 : 0.13) - branchSeed * 0.11;
            const dir = new THREE.Vector3(Math.cos(a) * 0.92, droop, Math.sin(a) * 0.92).normalize();
            const len = wLen * (0.65 + branchSeed * .55) * (1+.12*Math.cos(a+sd));
            // 大枝：起点在主干上，沿 dir
            dummy.position.set(wX + dir.x * len / 2, wY + dir.y * len / 2, wZ + dir.z * len / 2);
            const branchWidth = .62 * (1 - level * .65);
            dummy.scale.set(branchWidth, len, branchWidth);
            dummy.quaternion.setFromUnitVectors(up, dir);
            dummy.updateMatrix();
            branches.setMatrixAt(bi, dummy.matrix);
            tint.setRGB(0.52 * baseTint, 0.5 * baseTint, 0.4 * baseTint);  // R10.12 提亮：黑剪影→ readable 深绿
            branches.setColorAt(bi, tint);
            bi++;
            // 三段短针叶沿枝重叠，避免两片巨大悬浮羽毛。
            const tips = [[0.20, 0.74], [0.48, 0.69], [0.73, 0.58]];
            for (const [tf, ts] of tips) {
              dummy.position.set(
                wX + dir.x * len * tf,
                wY + dir.y * len * tf,
                wZ + dir.z * len * tf);
              dummy.scale.set(ts * len * 0.57, ts * len * 0.62, ts * len * 0.57);
              dummy.quaternion.setFromUnitVectors(up, dir);
              dummy.rotateY(a * 0.37 + tf);
              dummy.updateMatrix();
              sprigs.setMatrixAt(si, dummy.matrix);
              const hueJ = (sd >> (si % 9)) % 5;
              const tv = 0.77 + hueJ * 0.055 + (p.type === 1 ? 0.08 : p.type === 2 ? -0.04 : 0);
              tint.setRGB(tv * 0.94, tv, tv * (p.type === 0 ? 1.06 : 1.0));
              sprigs.setColorAt(si, tint);
              si++;
            }
          }
        }
        // 顶梢
        const crown = trunkAt(0.91);
        dummy.position.set(crown.x, v.y + h * 0.91, crown.z);
        dummy.scale.set(h * 0.045, h * 0.065, h * 0.045);
        dummy.rotation.set(0, sd, tilt * 0.4);
        dummy.updateMatrix();
        sprigs.setMatrixAt(si, dummy.matrix);
        tint.setRGB(0.9, 0.95, 1);
        sprigs.setColorAt(si, tint);
        si++;
        // R15 顶端雪帽（白色小锥）+ 根部雪丘：近景松树可读性
        const peak = trunkAt(0.968);
        dummy.position.set(peak.x, v.y + h * 0.968, peak.z);
        const capScale = 0; // Snow is carried by individual needles in the alpha texture.
        dummy.scale.set(h * capScale, h * capScale, h * capScale);
        dummy.rotation.set(0, sd, tilt * 0.8);
        dummy.updateMatrix();
        tipCaps.setMatrixAt(ti, dummy.matrix);
        const moundS = 0.7 + h / 28;
        dummy.position.set(v.x + bend * 0.3, v.y - 0.035, v.z + bend * 0.12);
        dummy.scale.set(1.15 * moundS, 0.16, .86 * moundS);
        dummy.rotation.set(0, sd, 0);
        dummy.updateMatrix();
        treeMounds.setMatrixAt(ti, dummy.matrix);
        ti++;
      });
      // 枯树有短小折断枝，避免一排直立的重复木杆。
      deadTrees.forEach((v, i) => {
        dummy.position.set(v.x, v.y + v.h * 0.5, v.z);
        dummy.scale.set(0.6, v.h, 0.6);
        dummy.rotation.set((v.tilt ?? 0) * 0.8, 0, (v.tilt ?? 0) * 0.5);
        dummy.updateMatrix();
        trunks.setMatrixAt(ti, dummy.matrix);
        for (let j = 0; j < 3; j++) {
          const angle = (v.seed ?? i * 7) * 0.17 + j * 2.3;
          const dir = new THREE.Vector3(Math.cos(angle), -0.28 - j * 0.08, Math.sin(angle)).normalize();
          const len = v.h * (0.13 + j * 0.025);
          dummy.position.set(v.x + dir.x * len * 0.5, v.y + v.h * (0.38 + j * 0.19) + dir.y * len * 0.5, v.z + dir.z * len * 0.5);
          dummy.scale.set(0.8, len, 0.8);
          dummy.quaternion.setFromUnitVectors(up, dir);
          dummy.updateMatrix();
          branches.setMatrixAt(bi, dummy.matrix);
          tint.setRGB(0.58, 0.57, 0.54); branches.setColorAt(bi, tint);
          bi++;
        }
        ti++;
      });
      branches.count = bi;
      sprigs.count = si;
      if (branches.instanceColor) branches.instanceColor.needsUpdate = true;
      if (sprigs.instanceColor) sprigs.instanceColor.needsUpdate = true;
      trunks.castShadow = true;
      branches.castShadow = true;
      sprigs.castShadow = false; // alpha 卡片只作树冠，枝干保留稳定阴影
      group.add(trunks, branches, sprigs, treeMounds);
      tipCaps.geometry.dispose(); capMat.dispose();

      // R16 碎石/露岩散布：打破雪原空旷（确定性 PRNG，避开八站点中心）
      {
        const rng = WN.Rng.stream(20260916, 'rocks');
        const ZC = [[0,270,71],[-248,-195,86],[300,-32,82],[-270,112,75],[30,-322,60],[0,-409,98],[-260,96,30],[200,60,40]];
        const rockGeo = new THREE.DodecahedronGeometry(0.5, 0);
        const rockMat = new THREE.MeshStandardMaterial({ color: 0x5a5d60, roughness: 0.85, flatShading: true });
        const NR = 400;
        const rocks = new THREE.InstancedMesh(rockGeo, rockMat, NR);
        const d2 = new THREE.Object3D();
        let placed = 0, guard = 0;
        while (placed < NR && guard++ < NR * 30) {
          const x = (rng() - 0.5) * 400, z = (rng() - 0.5) * 400;
          if (ZC.some(([cx, cz, cr]) => (x - cx) ** 2 + (z - cz) ** 2 < cr * cr)) continue;
          // R16.2 坡度拒绝：解析高度与网格在曲率处有偏差，陡处石头会悬浮
          const h0 = WN.Terrain.height(x, z);
          const hMax = Math.max(WN.Terrain.height(x + 1.2, z), WN.Terrain.height(x - 1.2, z), WN.Terrain.height(x, z + 1.2), WN.Terrain.height(x, z - 1.2));
          if (hMax - h0 > 0.2) continue;
          const sc = 0.25 + rng() * 0.85;
          d2.position.set(x, h0 - sc * 0.45, z);
          d2.scale.set(sc * (0.7 + rng() * 0.8), sc * (0.45 + rng() * 0.5), sc * (0.7 + rng() * 0.8));
          d2.rotation.set(rng() * 0.6, rng() * Math.PI * 2, rng() * 0.6);
          d2.updateMatrix();
          rocks.setMatrixAt(placed, d2.matrix);
          placed++;
        }
        rocks.count = placed;
        rocks.castShadow = false;
        rocks.receiveShadow = true;
        group.add(rocks);
      }
      // 站点外缘细碎露岩：远处读出雪原尺度，近处保留通道净空。
      {
        const rnd = WN.Rng.stream(20260925, 'site-gravel');
        const geo2 = new THREE.DodecahedronGeometry(0.5, 0);
        const mat2 = new THREE.MeshStandardMaterial({ color: 0x777b78, roughness: 0.98, flatShading: true });
        const sites = [[0, 270, 170], [300, -32, 150]];
        const gravel = new THREE.InstancedMesh(geo2, mat2, 320);
        const shades = new THREE.Color();
        const gravelDummy = new THREE.Object3D();
        let n = 0;
        for (const [cx, cz, count] of sites) {
          for (let i = 0; i < count; i++) {
            const angle = rnd() * Math.PI * 2;
            const radius = 18 + Math.sqrt(rnd()) * 44;
            const x = cx + Math.cos(angle) * radius;
            const z = cz + Math.sin(angle) * radius;
            if (cx === 0 && Math.abs(x) < 2.2 && z > 278) continue;
            if (cx === 300 && Math.abs(x - cx) < 3.2 && z > -26) continue;
            const scale = 0.16 + rnd() * 0.44;
            gravelDummy.position.set(x, WN.Terrain.height(x, z) - scale * 0.27, z);
            gravelDummy.scale.set(scale * (0.75 + rnd() * 0.75), scale * 0.6, scale * (0.75 + rnd() * 0.75));
            gravelDummy.rotation.set(0, rnd() * Math.PI * 2, 0);
            gravelDummy.updateMatrix();
            gravel.setMatrixAt(n, gravelDummy.matrix);
            const shade = 0.7 + rnd() * 0.3;
            shades.setRGB(shade, shade * 0.99, shade * 0.95);
            gravel.setColorAt(n, shades);
            n++;
          }
        }
        gravel.count = n;
        gravel.instanceMatrix.needsUpdate = true;
        if (gravel.instanceColor) gravel.instanceColor.needsUpdate = true;
        gravel.receiveShadow = true;
        group.add(gravel);
      }
    }


    // ---- 雪地车残骸（R21 重建：两方块 → 履带雪地车残骸）----
    // 结构：车架 + 两侧履带行走机构（裙板+负重轮）+ 后货舱腰身 + 塌陷驾驶室框架
    //       + 掀开的引擎盖 + 车顶/履带积雪 + 半埋雪丘；整体侧倾，首尾各一基桩
    const wrecks = wd.visuals.filter(v => v.kind === 'wreck');
    if (wrecks.length) {
      const g = new THREE.Group();
      const rustM = new THREE.MeshStandardMaterial({ color: 0x39332f, roughness: 0.88, metalness: 0.55 });
      const rustD = new THREE.MeshStandardMaterial({ color: 0x26221f, roughness: 0.92, metalness: 0.4 });
      const tireM = new THREE.MeshStandardMaterial({ color: 0x1d1f23, roughness: 0.98 });
      const snowM = new THREE.MeshStandardMaterial({ color: 0xe4eaee, roughness: 1 });
      // 车架
      const chassis = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.2, 1.1), rustD);
      chassis.position.y = 0.34;
      g.add(chassis);
      // 两侧履带行走机构：裙板 + 负重轮×3（一侧履带脱落斜插雪里）
      for (const sx of [-1, 1]) {
        const skirt = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.44, 0.3), rustM);
        skirt.position.set(0.05, 0.34, sx * 0.66);
        g.add(skirt);
        for (let w = 0; w < 3; w++) {
          const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.24, 7), tireM);
          wheel.rotation.x = Math.PI / 2;
          wheel.position.set(0.82 - w * 0.76, 0.2, sx * 0.66);
          g.add(wheel);
        }
      }
      const detached = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.09, 6, 12), tireM);
      detached.position.set(1.7, 0.14, 1.15);
      detached.rotation.set(Math.PI / 2, 0, 0.5);
      g.add(detached);
      // R22 连续履带环带 ×2（judge weakList：仅负重轮读不出履带车）：椭圆环带包住轮组
      for (const sx of [-1, 1]) {
        const track = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.075, 6, 16), tireM);
        track.scale.set(1.9, 1, 1);
        track.position.set(0.05, 0.28, sx * 0.66);
        g.add(track);
      }
      // 后货舱腰身（前低后高+侧倾）+ 舱内烧黑
      const hull = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.6, 1.04), rustM);
      hull.position.set(-0.42, 0.76, 0);
      hull.rotation.z = 0.05;
      g.add(hull);
      const hatch = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.05, 0.7), rustD);
      hatch.position.set(-0.55, 1.09, 0);
      hatch.rotation.z = -0.22;
      g.add(hatch);
      // 塌陷驾驶室：前倾 A 柱 ×2 + 塌陷顶板
      for (const sz of [-0.4, 0.4]) {
        const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.66, 0.06), rustD);
        pillar.position.set(0.42, 0.98, sz);
        pillar.rotation.z = -0.3;
        g.add(pillar);
      }
      const roof = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.05, 0.94), rustM);
      roof.position.set(0.24, 1.24, 0);
      roof.rotation.z = 0.24;
      g.add(roof);
      // 掀开的引擎盖（斜支）+ 前格栅
      const hood = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.04, 0.86), rustM);
      hood.position.set(1.02, 0.82, -0.14);
      hood.rotation.z = -1.05;
      g.add(hood);
      const grille = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.34, 0.8), rustD);
      grille.position.set(1.32, 0.6, 0);
      g.add(grille);
      // 积雪负载：车顶/货舱/履带沟三处圆化雪
      const load1 = new THREE.Mesh(new THREE.SphereGeometry(0.5, 7, 5), snowM);
      load1.scale.set(1.35, 0.2, 1.05); load1.position.set(0.2, 1.28, 0);
      g.add(load1);
      const load2 = new THREE.Mesh(new THREE.SphereGeometry(0.5, 7, 5), snowM);
      load2.scale.set(1.5, 0.18, 1.1); load2.position.set(-0.42, 1.1, 0);
      g.add(load2);
      // 散落碎片场 + 拖拽痕 + 灼痕（R22a judge：周围无散落零件/拖拽痕迹）
      const deb1 = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.06, 0.4), rustM);
      deb1.position.set(2.1, 0.02, 0.7); deb1.rotation.set(0.05, 0.7, 0.08);
      g.add(deb1);
      const deb2 = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.7, 6), rustD);
      deb2.position.set(-1.1, 0.05, 1.25); deb2.rotation.set(Math.PI / 2, 0, 0.4);
      g.add(deb2);
      const deb3 = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.055, 6, 10), tireM);
      deb3.position.set(1.3, 0.05, -1.25); deb3.rotation.set(Math.PI / 2, 0, 0.2);
      g.add(deb3);
      const scorch = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.7, 0.012, 10),
        new THREE.MeshStandardMaterial({ color: 0x35322e, roughness: 1 }));
      scorch.position.set(-0.4, 0.005, 0.3);
      g.add(scorch);
      const drag = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.01, 0.5),
        new THREE.MeshStandardMaterial({ color: 0x4a453e, roughness: 1 }));
      drag.position.set(2.6, 0.004, -0.5);
      drag.rotation.y = 0.18;
      g.add(drag);
      // 半埋：整体侧倾+首尾翘曲
      // One instance per regional wreck, sharing the same authored geometry.
      // The former .find() silently discarded every additional convoy vehicle.
      const root = new THREE.Object3D(), matrix = new THREE.Matrix4();
      g.updateMatrixWorld(true);
      g.traverse(o => {
        if (!o.isMesh) return;
        const inst = new THREE.InstancedMesh(o.geometry, o.material, wrecks.length);
        wrecks.forEach((v, i) => {
          root.position.set(v.x, WN.Terrain.height(v.x, v.z) + .06, v.z);
          root.rotation.set(.055, v.rot ?? 0, .1); root.updateMatrix();
          matrix.multiplyMatrices(root.matrix, o.matrixWorld); inst.setMatrixAt(i, matrix);
        });
        inst.instanceMatrix.needsUpdate = true; inst.castShadow = true; inst.receiveShadow = true; group.add(inst);
      });
    }

    // ---- 营火（橙光点）----
    const fire = wd.visuals.find(v => v.kind === 'campfire');
    if (fire) {
      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.4, 1.0, 8), new THREE.MeshBasicMaterial({ color: 0xff8830 }));
      flame.position.set(fire.x, fire.y + 0.5, fire.z);
      group.add(flame);
      WNR._flame = flame;
    }

    // ---- 事故核心区异常光柱（远观地标）----
    const anomaly = wd.visuals.find(v => v.kind === 'anomaly');
    if (anomaly) {
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(3, 7, 90, 12, 1, true),
        new THREE.MeshBasicMaterial({ color: 0x8fe0d0, transparent: true, opacity: 0.16, side: THREE.DoubleSide, fog: false, depthWrite: false })
      );
      beam.position.set(anomaly.x, anomaly.y + 45, anomaly.z);
      group.add(beam);
      WNR._anomalyBeam = beam;
      WNR._anomalyPos = [anomaly.x, anomaly.z];
    }

    // ---- 灯光（常亮 / 条件灯）----
    for (const L of wd.lights) {
      if (L.manual) continue; // R8：K7 红灯由专用块创建
      const light = new THREE.PointLight(L.color, L.i, L.d, 1.6);
      light.position.set(L.x, L.y, L.z);
      group.add(light);
      lightObjs.push({ light, spec: L });
    }
    // 交互点微光标记（拾取/线索/控制台）
    for (const it of wd.inters) {
      if (it.consumed) continue;
      const mark = new THREE.Mesh(
        new THREE.SphereGeometry(0.07, 8, 6),
        new THREE.MeshBasicMaterial({ color: it.type === 'clue' ? 0xffd27a : it.type === 'supply' ? 0x9fd8a8 : 0x8fb8ff })
      );
      mark.position.set(it.x, WN.Terrain.height(it.x, it.z) + 0.9, it.z);
      group.add(mark);
    }

    // 每帧同步：门开合 / 条件灯 / 雷达旋转
    let broadcastEnergy = st.flags.silenceBroadcast ? 0 : 1;
    function update(st, dt, camPos) {
      broadcastEnergy += ((st.flags.silenceBroadcast ? 0 : 1) - broadcastEnergy) * Math.min(1, dt * 1.4);
      campaignView.update(st);
      WNR.facilityView.update(st, dt);
      if (WNR._windU) WNR._windU.value += dt;
      // R11 PowerCore 三态序列：断电→off；合闸瞬间→boot（3s 分级启动）→online
      const powered = !!st.facilities.power;
      if (powered && pcState.mode === 'off') { pcState.mode = 'boot'; pcState.t = 0; }
      if (!powered) pcState.mode = 'off';
      if (pcState.mode === 'boot') {
        pcState.t += dt;
        // 分级启动事件（main 消费：relay 音 + 电弧瞬态 + steam）
        if (pcState.t > 0.4 && !pcState.s1) { pcState.s1 = true; WNR._pcBootEvent = 1; }
        if (pcState.t > 1.5 && !pcState.s2) { pcState.s2 = true; WNR._pcBootEvent = 2; }
        if (pcState.t > 2.6 && !pcState.s3) { pcState.s3 = true; WNR._pcBootEvent = 3; }
        if (pcState.t > 3.2) { pcState.mode = 'online'; WNR._pcBootEvent = 4; }
      }
      if (WNR._halos && camPos) {
        const pulse = 0.24 + Math.sin(performance.now() / 500) * 0.06;
        for (const h of WNR._halos) {
          h.lookAt(camPos);
          h.material.opacity = pulse;
        }
      }
      // R22a 异常光柱近距淡出：远观是地标，站到核心区内则是一面悬浮灰墙（穿帮）
      if (WNR._anomalyBeam && WNR._anomalyPos && camPos) {
        const dp = Math.hypot(camPos.x - WNR._anomalyPos[0], camPos.z - WNR._anomalyPos[1]);
        const t = Math.min(1, Math.max(0, (dp - 70) / 60));
        WNR._anomalyBeam.material.opacity = (0.04 + t * 0.12) * broadcastEnergy;
        WNR._anomalyBeam.visible = broadcastEnergy > 0.005;
      }
      // R21 K-7 大门升降：跟随 S-1 开合（工业提升门）
      if (WNR._k7blast) {
        const s1open = WN.State.Q.doorOpen(st, 'S-1');
        const kb = WNR._k7blast;
        kb.lift += ((s1open ? 1 : 0) - kb.lift) * Math.min(1, dt * 2.2);
        kb.obj.position.y = kb.baseY + kb.lift * 4.35;
      }
      for (const d of wd.doors) {
        const mesh = doorMeshes[d.id];
        if (!mesh) continue;
        const open = WN.State.Q.doorOpen(st, d.id);
        const slide = mesh.userData.len * 0.92;
        if (mesh.userData.horizontal) {
          mesh.position.x += ((d.min[0] + d.max[0]) / 2 + (open ? slide : 0) - mesh.position.x) * Math.min(1, dt * 8);
        } else {
          mesh.position.z += ((d.min[2] + d.max[2]) / 2 + (open ? slide : 0) - mesh.position.z) * Math.min(1, dt * 8);
        }
      }
      for (const { light, spec } of lightObjs) {
        const want = spec.always ? (spec.i > 0 ? spec.i : 0)
          : spec.facility === 'radar' ? (st.facilities.radar ? 2.0 : 0)
          : spec.facility === 'power' ? (st.facilities.power ? 1.15 : 0)
          : spec.facility === 'core' ? (st.flags.coreLinked ? 0.3 + 1.7 * broadcastEnergy : 0) : spec.i;
        light.intensity += (want - light.intensity) * Math.min(1, dt * 5);
        // 距离剔除：强度 0 或远超作用半径的光不进前向光照列表
        //（光数变化只在跨阈值时发生一次，program 缓存后无反复重编译）
        if (spec.skipAuto) continue;
        if (camPos) {
          const dd = Math.hypot(light.position.x - camPos.x, light.position.y - camPos.y, light.position.z - camPos.z);
          light.visible = light.intensity > 0.02 && dd < spec.d + 15;
        }
      }
      if (WNR._dishMesh) WNR._dishMesh.rotation.y += dt * (st.facilities.radar ? 0.6 : 0.015);
      if (WNR._flame) WNR._flame.scale.setScalar(0.8 + 0.3 * Math.sin(performance.now() * 0.01));
      if (WNR._anomalyBeam) WNR._anomalyBeam.rotation.y += dt * 0.1 * broadcastEnergy;
      // 雷达信标：恢复后红光闪烁（远距离状态可读）
      if (WNR._monolithBands) {
        const pulse = 0.55 + 0.45 * Math.sin(performance.now() * 0.0022);
        for (const b of WNR._monolithBands) b.material.color.setHex(broadcastEnergy < 0.05 ? 0x30404a : pulse > 0.5 ? 0xff3524 : 0x571510);
      }
      if (WNR._questTips) {
        for (const q of WNR._questTips) {
          const on = !!st.flags[q.flag];
          q.mesh.material.color.setHex(on ? 0xffb84d : 0x6b7076);
          q.mesh.material.emissive.setHex(on ? 0x9a5a10 : 0x000000);
        }
      }
      // R9.9 VS：供电状态驱动（灯带红→绿 / 光锥淡入 / 顶部红闪 / 可破坏吊灯熄灭态）
      try {
      if (WNR._pcBand) WNR._pcBand.material.color.setHex(st.facilities.power ? 0x2ecf6a : 0x8a1a12);
      if (WNR._powerCones) for (const pc of WNR._powerCones) {
        const tgt = st.facilities.power ? 0.12 : 0.0;
        pc.material.opacity += (tgt - pc.material.opacity) * Math.min(1, dt * 2.5);
        pc.visible = pc.material.opacity > 0.01;
      }
      if (WNR._roofStrobes) {
        const on = Math.floor(performance.now() / 900) % 2 === 0;
        for (const rs of WNR._roofStrobes) rs.material.color.setHex(on ? 0xff2518 : 0x3a0d0a);
      }
      if (WNR._breakLamp && !WNR._breakLamp.alive) {
        WNR._breakLamp.bulb.visible = false;
      }
      } catch(e) { /* VS 状态驱动容错 */ }
      if (WNR._beacon) {
        const on = st.facilities.radar && (Math.floor(performance.now() / 700) % 2 === 0);
        WNR._beacon.material.color.setHex(on ? 0xff5040 : 0x401510);
      }
      // 通风扇：供电后旋转
      if (WNR._fans) for (const f of WNR._fans) f.rotation.z += dt * (st.facilities.power ? 6 : 0.3);
      // R8 PHASE 12：K-7 三态照明
      //   unpowered：红灯 1.1 主导，灯具 emissive 0.04，断路器暗红
      //   powered：红灯压暗 0.15，灯具 emissive 0.85，断路器绿灯
      if (WNR._k7RedLight) {
        const wantRed = st.facilities.power ? 0.15 : 1.1;
        WNR._k7RedLight.intensity += (wantRed - WNR._k7RedLight.intensity) * Math.min(1, dt * 5);
      }
      if (WNR._k7LampMats) {
        const em = st.facilities.power ? 0.55 : 0.04;
        for (const mm of WNR._k7LampMats) mm.emissive.setScalar(em);
      }
      if (WNR._breakerLamp) {
        WNR._breakerLamp.material.color.setHex(st.facilities.power ? 0x39d98a : 0x401510);
      }
      // K-7 标识：供电后亮
      if (WNR._k7sign) WNR._k7sign.material.emissive.setScalar(st.facilities.power ? 0.35 : 0);
    }

    // R11 Hero Asset placement（大厂级资产，来自外部制作管线）
    // Power Core 三态启动序列：OFF（暗+停机）→ BOOT（分级点亮+中继音+蒸汽+电弧瞬态）→ ONLINE（常亮+运转）
    const pcState = { mode: 'off', t: 0 };
    WNR._pcState = pcState;
    if (WN.R.assets) {
      WN.R.assets.loadAll().then(() => {
        const entrance = WN.R.assets.get('entrance');
        if (entrance) {
          entrance.scale.setScalar(5.2);   // 0.87m → ~4.5m 门高
          entrance.position.set(300, 10.5, -24.8);
          entrance.rotation.y = Math.PI;
          group.add(entrance);
          // R21：大门=英雄资产 blast door。此前它只是贴在真门(S-1 黄门)前面的装饰，
          // 按 E 开的是后面黄门、大门纹丝不动。现在 S-1 开→大门整体上升 4.4m
          // （工业垂直提升门），S-1 黄门在后面滑移承担启闭——所见即所开。
          WNR._k7blast = { obj: entrance, lift: 0, baseY: 10.5 };
        }
        const pc = WN.R.assets.get('powercore');
        if (pc) {
          pc.scale.setScalar(5.3);
          pc.position.set(300, 10.54, -39.0);
          group.add(pc);
          pcState.ready = true;
        }
        // R11：冷却机组 ×2（大厅东墙）+ 控制台（大厅北墙，主机旁）
        const cu = WN.R.assets.get('coolingUnit');
        if (cu) {
          for (const [cx, cz, rot] of [[308.3, -39.4, -Math.PI / 2], [308.3, -36.1, -Math.PI / 2]]) {
            const unit = cu.clone();
            unit.scale.setScalar(2.7);     // 0.94m → ~2.5m
            unit.position.set(cx, 10.54, cz);
            unit.rotation.y = rot;
            group.add(unit);
          }
        }
        const cc = WN.R.assets.get('controlConsole');
        if (cc) {
          cc.scale.setScalar(1.7);         // 0.94m → ~1.6m 控制台
          cc.position.set(293.9, 10.54, -37.1);
          cc.rotation.y = Math.PI / 2;
          group.add(cc);
        }
      });
    }
    return { group, doorMeshes, update };
  }

  WNR.structuresView = { create };
})();
