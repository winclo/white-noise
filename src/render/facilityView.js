// K-7: a tall service hall, clear central axis and a glazed machinery bay.
(function () {
  'use strict';
  const R = globalThis.WN.R;
  let active, grille;
  function securityMesh() {
    if (grille) return grille;
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const x = c.getContext('2d'); x.fillStyle = '#75858a';
    for (let n = 0; n <= 128; n += 16) { x.fillRect(n, 0, 3, 128); x.fillRect(0, n, 128, 3); }
    x.lineWidth = 12; x.strokeStyle = '#75858a'; x.strokeRect(0, 0, 128, 128);
    const map = new THREE.CanvasTexture(c); map.encoding = THREE.sRGBEncoding;
    grille = new THREE.MeshStandardMaterial({ map, color: 0x899ba0, metalness: .45,
      roughness: .63, alphaTest: .5, side: THREE.DoubleSide });
    return grille;
  }

  function create(host, v, M) {
    const g = new THREE.Group(); g.position.set(v.x, v.y, v.z); host.add(g);
    g.name = 'K7-service-hall';
    const trim = new THREE.MeshStandardMaterial({ color: 0x202b32, roughness: .64, metalness: .45 });
    const edge = new THREE.MeshStandardMaterial({ color: 0x889496, roughness: .57, metalness: .45 });
    const mark = new THREE.MeshStandardMaterial({ color: 0xb09a62, roughness: .94 });
    const white = new THREE.MeshStandardMaterial({ color: 0xaaaFA7, roughness: .96 });
    const glow = new THREE.MeshStandardMaterial({ color: 0xb5d4d5, emissive: 0x8db4ba, emissiveIntensity: .06, roughness: .5 });
    const amber = new THREE.MeshStandardMaterial({ color: 0xcc9c58, emissive: 0xc98b35, emissiveIntensity: .3, roughness: .6 });
    const buckets = new Map();
    function box(w, h, d, x, y, z, mat = trim, rz = 0) {
      if (!buckets.has(mat)) buckets.set(mat, []);
      buckets.get(mat).push({ w, h, d, x, y, z, rz });
    }
    const H = v.h - .04;
    // Side piers and structural portals give a scale reference at each bay.
    for (const z of [-8.6, -4.1, .25, 4.65]) {
      for (const s of [-1, 1]) {
        box(.22, H, .44, s * 9.66, H / 2, z, M.k7steel);
        box(.08, H, .57, s * 9.48, H / 2, z, trim);
        box(.30, .18, .67, s * 9.55, .17, z, edge);
        box(.085, 1.15, .05, s * 9.34, 2.35, z + .31, glow);
        box(1.12, .22, .4, s * 9.10, H - .7, z, M.k7steel, s * -.44);
      }
      box(19.2, .28, .35, 0, H - .18, z, trim);
      box(18.2, .07, .42, 0, H - .37, z, M.k7steel);
    }
    // The main service lines follow the sides, leaving the core silhouette clear.
    for (const s of [-1, 1]) {
      box(.65, .22, 15.4, s * 7.7, H - .67, -1.6, M.k7steel);
      box(.48, .055, 14.6, s * 7.7, H - .81, -1.6, trim);
      for (const z of [-7, -2.4, 2.6]) {
        box(.045, .55, .07, s * 7.7, H - .3, z, edge);
        box(.15, .04, 2.1, s * 6.85, H - .73, z, glow);
      }
      // Recessed upper gallery windows, mullions and concrete sill.
      box(.10, 1.65, 7.7, s * 9.85, 4.65, -4.6, M.k7glass);
      box(.32, .15, 8.1, s * 9.7, 3.78, -4.6, M.k7steel);
      for (const z of [-8.35, -6.45, -4.55, -2.65, -.8])
        box(.17, 1.85, .085, s * 9.65, 4.65, z, trim);
      // Lower wall curb and amber service band.
      box(.20, .28, 15.8, s * 9.85, .14, -1.65, trim);
      box(.025, .055, 12.8, s * 9.74, 1.08, -2.65, mark);
    }
    // Rear machinery wall: vertical panelling, gantry and a clear station ID.
    for (let x = -8.8; x <= 8.8; x += 2.2) {
      box(2.08, H - .6, .08, x, H / 2, -9.91, x % 4.4 ? M.k7wall : M.k7steel);
      box(.045, H - .2, .12, x - 1.08, H / 2, -9.82, trim);
    }
    box(8.2, .32, .58, 0, 5.85, -8.85, trim);
    box(7.6, .045, .08, 0, 5.64, -8.49, amber);
    for (const s of [-1, 1]) {
      box(.32, 5.65, .34, s * 4.05, 2.85, -8.85, M.k7steel);
      box(.07, 3.9, .04, s * 3.84, 3.1, -8.66, glow);
    }
    // Frames match the collision panels and the security door.
    for (const x of [-4.03, -.94, .94, 4.03]) box(.085, 3.2, .40, x, 1.6, -4.35, edge);
    box(8.15, .085, .40, 0, 3.16, -4.35, edge);
    box(8.05, .045, .40, 0, 1.02, -4.35, trim);
    for (const x of [-2.6, 2.6]) box(2.75, .045, .025, x, 1.52, -4.195, mark);
    // Floor markings describe circulation, rather than a repeating tiled floor.
    for (const x of [-.95, .95]) box(.045, .006, 7.9, x, .012, .12, white);
    for (const s of [-1, 1]) {
      for (let z = -7.7; z < 4; z += 1.25) box(.07, .006, .64, s * 4.45, .013, z, mark);
      box(3.6, .006, .075, s * 6.65, .013, 2.85, mark);
      // Low plinths and kick rails ground the equipment without blocking routes.
      box(1.5, .08, 6.6, s * 8.55, .04, -5.6, trim);
    }
    box(5.0, .006, .07, 0, .014, -3.7, mark);
    for (let x = -2.3; x < 2.4; x += .45) box(.20, .007, .20, x, .016, -3.45, mark, 0);
    // Main facade piers and inset cladding continue the hall's structural bays.
    for (const s of [-1, 1]) {
      box(.70, H, .8, s * 9.15, H / 2, 6.85, M.k7steel);
      box(.10, 5.5, .06, s * 8.73, 3.4, 7.30, trim);
      box(.045, 2.9, .04, s * 8.68, 4.5, 7.34, amber);
      for (let i = 0; i < 3; i++) {
        const x = s * (4.0 + i * 1.65);
        box(1.5, 3.6, .13, x, 4.85, 7.04, M.k7steel);
        box(1.37, .055, .06, x, 3.11, 7.13, trim);
        for (let j = 0; j < 7; j++) box(1.24, .065, .10, x, 4.9 + j * .16, 7.15, trim);
      }
      box(.20, 4.15, .30, s * 2.9, 2.07, 7.95, trim);
      box(.075, 2.6, .05, s * 2.78, 2.65, 8.12, glow);
    }
    box(6.7, .25, 2.0, 0, 4.82, 7.6, M.k7steel);
    box(6.3, .06, .09, 0, 4.68, 8.54, amber);
    // Bevelled mechanical enclosures occupy exactly the authored cover proxies.
    function enclosure(w, h, depth, x, z) {
      const r = .055, s = new THREE.Shape();
      s.moveTo(-w / 2 + r, -h / 2 + r);
      s.lineTo(w / 2 - r, -h / 2 + r); s.lineTo(w / 2 - r, h / 2 - r);
      s.lineTo(-w / 2 + r, h / 2 - r); s.closePath();
      const geo = new THREE.ExtrudeGeometry(s, { depth: depth - r * 2, bevelEnabled: true,
        bevelSegments: 3, steps: 1, bevelSize: r, bevelThickness: r });
      geo.translate(0, 0, -depth / 2 + r);
      const m = new THREE.Mesh(geo, M.k7steel); m.position.set(x, h / 2, z);
      m.castShadow = true; m.receiveShadow = true; g.add(m);
      box(w - .2, h - .28, .045, x, h / 2, z + depth / 2 + .012, M.k7wall);
      // Slats must sit in front of the panel, never coplanar with its face.
      // The previous shared depth produced a black diagonal from z-fighting.
      for (let j = 0; j < 7; j++) box(w - .42, .025, .04, x, .20 * h + j * h * .070, z + depth / 2 + .063, M.k7steel);
      box(.32, .18, .04, x + w * .29, h - .21, z + depth / 2 + .075, mark);
      for (const side of [-1, 1]) {
        box(.055, h - .20, .055, x + side * (w / 2 - .085), h / 2, z + depth / 2 + .05, edge);
        for (const y of [h * .28, h * .74]) box(.075, .09, .045, x + side * (w / 2 - .17), y, z + depth / 2 + .06, edge);
      }
      box(.23, .035, .06, x - w * .24, h - .20, z + depth / 2 + .072, edge);
      box(w - .1, .045, depth - .1, x, h + .015, z, trim);
    }
    enclosure(2.4, 1.7, 2, 3.4, -1.2);
    enclosure(2.4, 1.7, 2, 6.8, 0);
    enclosure(1.1, .70, .70, -1.55, -.25);
    // Batched geometry keeps decorative details to one draw call per material.
    const geo = new THREE.BoxGeometry(1, 1, 1), d = new THREE.Object3D();
    for (const [mat, list] of buckets) {
      const im = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((b, i) => {
        d.position.set(b.x, b.y, b.z); d.scale.set(b.w, b.h, b.d); d.rotation.set(0, 0, b.rz);
        d.updateMatrix(); im.setMatrixAt(i, d.matrix);
      });
      im.castShadow = true; im.receiveShadow = true; im.instanceMatrix.needsUpdate = true; g.add(im);
    }

    function label(text, sub, w, h, x, y, z, color = '#aebfc2') {
      const c = document.createElement('canvas'); c.width = 1024; c.height = 256;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#17252c'; ctx.fillRect(0, 0, 1024, 256);
      ctx.fillStyle = '#b99b63'; ctx.fillRect(0, 0, 12, 256);
      ctx.textBaseline = 'middle'; ctx.fillStyle = color;
      ctx.font = '600 120px Arial'; ctx.fillText(text, 45, 99);
      ctx.fillStyle = '#84999f'; ctx.font = '24px monospace'; ctx.fillText(sub, 50, 202);
      const map = new THREE.CanvasTexture(c); map.encoding = THREE.sRGBEncoding; map.anisotropy = 4;
      const mat = new THREE.MeshStandardMaterial({ map, roughness: .82, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: .2 });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
      m.position.set(x, y, z); g.add(m); return m;
    }
    label('K—7 / POWER', 'GEOPHYSICAL RESEARCH  /  PRIMARY COOLANT ARRAY', 7.2, 1.05, 0, 6.42, -9.74);
    label('01   CONTROL', 'SWITCHGEAR / MANUAL RESTART', 3.0, .75, -6.5, 3.55, -7.0);
    label('02   SERVICE', 'THERMAL SYSTEMS / AUTHORIZED PERSONNEL', 3.0, .75, 6.65, 3.6, -8.9);
    const status = label('STANDBY', 'MAIN BUS ISOLATED', 1.3, .325, -2.5, 2.15, -4.17, '#c6a065');
    const coreLight = new THREE.PointLight(0xa5d8e2, .1, 10, 2);
    coreLight.position.set(0, 4.65, -5.7); g.add(coreLight);
    active = { glow, amber, coreLight, status, power: false };
  }
  function update(st, dt) {
    if (!active) return;
    const a = active, powered = !!st.facilities.power;
    const target = powered ? 1.6 : .06;
    a.glow.emissiveIntensity += (target - a.glow.emissiveIntensity) * Math.min(1, dt * 2);
    a.coreLight.intensity += ((powered ? 4 : .08) - a.coreLight.intensity) * Math.min(1, dt * 2);
    if (a.power !== powered) {
      a.power = powered;
      a.status.material.color.setHex(powered ? 0x9ee6db : 0xffffff);
      const ctx = a.status.material.map.image.getContext('2d');
      ctx.fillStyle = '#17252c'; ctx.fillRect(20, 0, 1004, 256);
      ctx.fillStyle = powered ? '#a0d7c8' : '#c6a065'; ctx.font = '600 120px Arial';
      ctx.fillText(powered ? 'ONLINE' : 'STANDBY', 45, 99);
      ctx.fillStyle = '#84999f'; ctx.font = '24px monospace';
      ctx.fillText(powered ? 'MAIN BUS / NOMINAL' : 'MAIN BUS ISOLATED', 50, 202);
      a.status.material.map.needsUpdate = true;
    }
  }
  R.facilityView = { create, update, securityMesh };
})();
