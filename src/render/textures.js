// ============================================================
// WN.R.tex — 程序化 PBR 材质贴图工厂（R9.9 Vertical Slice）
// 每种材质生成 map( albedo ) + roughnessMap + bumpMap 三张
// 128-256px CanvasTexture。种子化 PRNG 保证截图可复现。
// 目标：材质历史感（面板线/锈迹/磨损/划痕/粗糙度 breakup）——
// 替代单色 + 随机暗斑的 prototype 观感。
// ============================================================
(function () {
  'use strict';
  const WN = globalThis.WN = globalThis.WN || {};

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hashStr(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }

  // spec: {
  //   base:'#7a8288', size, panel:{step,dark,light}, rust:{amt,c1,c2}, wear,
  //   stains:n, scratches:n, brushed:n, band:{y,h,c}, grain, rough:{base,var},
  //   panelRough:0.62, bumpLine:0.5
  // }
  function build(key, spec) {
    const S = spec.size ?? 256;
    const rnd = mulberry32(hashStr(key));
    const cv = document.createElement('canvas'); cv.width = cv.height = S;
    const rv = document.createElement('canvas'); rv.width = rv.height = S;
    const bv = document.createElement('canvas'); bv.width = bv.height = S;
    const c = cv.getContext('2d'), r = rv.getContext('2d'), b = bv.getContext('2d');

    // ---- albedo ----
    c.fillStyle = spec.base; c.fillRect(0, 0, S, S);
    // 大面积明度斑驳（低频）
    const blotch = spec.blotch ?? 6;
    for (let i = 0; i < blotch; i++) {
      const lx = rnd() * S, ly = rnd() * S, lr = S * (0.08 + rnd() * 0.16);
      const gd = c.createRadialGradient(lx, ly, 0, lx, ly, lr);
      const dark = rnd() > 0.45;
      gd.addColorStop(0, dark ? 'rgba(0,0,0,0.065)' : 'rgba(255,255,255,0.035)');
      gd.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = gd; c.fillRect(0, 0, S, S);
    }
    // 面板分割线（凹槽 + 高光倒角）
    if (spec.panel) {
      const step = spec.panel.step ?? 64, dw = spec.panel.dark ?? 2;
      c.strokeStyle = 'rgba(0,0,0,0.22)'; c.lineWidth = dw;
      for (let x = step; x < S; x += step) { c.beginPath(); c.moveTo(x + 0.5, 0); c.lineTo(x + 0.5, S); c.stroke(); }
      for (let y = step; y < S; y += step) { c.beginPath(); c.moveTo(0, y + 0.5); c.lineTo(S, y + 0.5); c.stroke(); }
      c.strokeStyle = 'rgba(255,255,255,0.14)'; c.lineWidth = 1;
      for (let x = step; x < S; x += step) { c.beginPath(); c.moveTo(x + dw + 0.5, 0); c.lineTo(x + dw + 0.5, S); c.stroke(); }
      for (let y = step; y < S; y += step) { c.beginPath(); c.moveTo(0, y + dw + 0.5); c.lineTo(S, y + dw + 0.5); c.stroke(); }
      // 面板角螺栓
      if (spec.panel.bolts) {
        c.fillStyle = 'rgba(0,0,0,0.45)';
        for (let x = step; x < S; x += step) for (let y = step; y < S; y += step) {
          c.beginPath(); c.arc(x + 6, y + 6, 1.6, 0, 7); c.fill();
          c.beginPath(); c.arc(x - 6, y - 6, 1.6, 0, 7); c.fill();
        }
      }
    }
    // Paint chips follow small irregular edges; gravity streaks share the same
    // locations in colour, roughness and height, rather than orange polka dots.
    const corrosion = [];
    if (spec.rust) {
      const n = spec.rust.amt ?? 14;
      for (let i = 0; i < n; i++) {
        const x=rnd()*S,y=rnd()*S,w=.6+rnd()*2.2,h=2+rnd()*8,run=8+rnd()*45;
        corrosion.push({x,y,w,h});
        const grad=c.createLinearGradient(x,y,x,y+run);
        grad.addColorStop(0,'rgba(65,40,26,.24)');grad.addColorStop(1,'rgba(65,40,26,0)');
        c.fillStyle=grad;c.fillRect(x-w,y,w*2,run);
        c.fillStyle=spec.rust.c1??'#584a3c';c.beginPath();c.moveTo(x,y);
        c.lineTo(x+w,y+h*.3);c.lineTo(x+w*.6,y+h);c.lineTo(x-w*.6,y+h*.6);c.closePath();c.fill();
      }
    }
    for(let i=0;i<(spec.stains??0);i++){
      const x=rnd()*S,y=rnd()*S,h=15+rnd()*80,w=.5+rnd()*2;
      const g=c.createLinearGradient(0,y,0,y+h);g.addColorStop(0,'rgba(25,31,32,.10)');g.addColorStop(1,'rgba(25,31,32,0)');
      c.fillStyle=g;c.fillRect(x,y,w,h);
    }
    if(spec.grainDirection){
      for(let i=0;i<180;i++){
        const x=rnd()*S,y=rnd()*S;
        c.strokeStyle=rnd()>.35?'rgba(22,28,23,.10)':'rgba(189,173,139,.07)';c.lineWidth=.4+rnd();
        c.beginPath();c.moveTo(x,y);c.bezierCurveTo(x-2,y+14,x+2,y+30,x+rnd()*2,y+45+rnd()*60);c.stroke();
      }
    }
    // 划痕
    const scr = spec.scratches ?? 0;
    for (let i = 0; i < scr; i++) {
      const sx = rnd() * S, sy = rnd() * S, len = 6 + rnd() * 26, ang = rnd() * Math.PI;
      c.strokeStyle = `rgba(200,205,210,${0.12 + rnd() * 0.22})`; c.lineWidth = 0.6 + rnd();
      c.beginPath(); c.moveTo(sx, sy); c.lineTo(sx + Math.cos(ang) * len, sy + Math.sin(ang) * len); c.stroke();
    }
    // 边缘磨损（四边提亮）
    if (spec.wear) {
      c.strokeStyle = `rgba(214,218,222,${spec.wear})`; c.lineWidth = 3;
      c.strokeRect(1.5, 1.5, S - 3, S - 3);
    }
    // 横向拉丝
    const brush = spec.brushed ?? 0;
    for (let i = 0; i < brush; i++) {
      const by = rnd() * S;
      c.strokeStyle = `rgba(${rnd() > 0.5 ? '255,255,255' : '0,0,0'},${0.03 + rnd() * 0.05})`;
      c.lineWidth = 0.6; c.beginPath(); c.moveTo(0, by); c.lineTo(S, by); c.stroke();
    }
    // 色带（警示/标识横带）
    if (spec.band) {
      c.fillStyle = spec.band.c; c.globalAlpha = spec.band.a ?? 0.85;
      c.fillRect(0, S * (spec.band.y ?? 0.82), S, S * (spec.band.h ?? 0.06));
      c.globalAlpha = 1;
    }
    // 颗粒噪声
    const grain = spec.grain ?? 500;
    for (let i = 0; i < grain; i++) {
      c.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.05)';
      c.fillRect(rnd() * S, rnd() * S, 1.4, 1.4);
    }

    // ---- roughnessMap（灰度：越亮越粗糙）----
    const rBase = (spec.rough?.base ?? 0.7) * 255, rVar = (spec.rough?.var ?? 0.25) * 255;
    r.fillStyle = `rgb(${rBase | 0},${rBase | 0},${rBase | 0})`; r.fillRect(0, 0, S, S);
    for (let i = 0; i < grain * 2; i++) {
      const v = (rBase + (rnd() - 0.5) * rVar) | 0;
      r.fillStyle = `rgb(${v},${v},${v})`;
      r.fillRect(rnd() * S, rnd() * S, 2 + rnd() * 4, 2 + rnd() * 4);
    }
    if (spec.panel) { // 面板线更光滑（漆面）
      r.strokeStyle = 'rgb(120,120,120)'; r.lineWidth = 2;
      const step = spec.panel.step ?? 64;
      for (let x = step; x < S; x += step) { r.beginPath(); r.moveTo(x, 0); r.lineTo(x, S); r.stroke(); }
      for (let y = step; y < S; y += step) { r.beginPath(); r.moveTo(0, y); r.lineTo(S, y); r.stroke(); }
    }
    for(const {x,y,w,h} of corrosion){r.fillStyle='#eeeeee';r.fillRect(x-w,y,w*2,h);}
    if (spec.wear) { // 磨损处露出金属更光滑
      r.strokeStyle = 'rgb(70,70,70)'; r.lineWidth = 3;
      r.strokeRect(1.5, 1.5, S - 3, S - 3);
    }

    // ---- bumpMap（面板线凹槽 + 颗粒）----
    b.fillStyle = '#808080'; b.fillRect(0, 0, S, S);
    for(const {x,y,w,h} of corrosion){b.fillStyle='#727272';b.fillRect(x-w,y,w*2,h);}
    if (spec.panel) {
      const step = spec.panel.step ?? 64;
      b.strokeStyle = `rgba(0,0,0,${spec.bumpLine ?? 0.55})`; b.lineWidth = 2;
      for (let x = step; x < S; x += step) { b.beginPath(); b.moveTo(x, 0); b.lineTo(x, S); b.stroke(); }
      for (let y = step; y < S; y += step) { b.beginPath(); b.moveTo(0, y); b.lineTo(S, y); b.stroke(); }
      b.strokeStyle = 'rgba(255,255,255,0.25)'; b.lineWidth = 1;
      for (let x = step + 2; x < S; x += step) { b.beginPath(); b.moveTo(x, 0); b.lineTo(x, S); b.stroke(); }
    }
    for (let i = 0; i < grain * 1.5; i++) {
      b.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.08)';
      b.fillRect(rnd() * S, rnd() * S, 1.5, 1.5);
    }

    const mk = (canvas, srgb) => {
      const tex = new THREE.CanvasTexture(canvas);
      if (srgb) tex.encoding = THREE.sRGBEncoding;
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.anisotropy = 4;
      return tex;
    };
    const map = mk(cv, true), rough = mk(rv, false), bump = mk(bv, false);
    map.repeat.set(spec.repeat ?? 1, spec.repeat ?? 1);
    rough.repeat.copy(map.repeat); bump.repeat.copy(map.repeat);
    return { map, roughnessMap: rough, bumpMap: bump, bumpScale:spec.bumpScale??.008 };
  }

  // ---- 各材质规格（K-7 Slice 可见面全覆盖）----
  const SPECS = {
    k7wall: { base: '#434f55', stains: 14, grain: 900, scratches: 4, panel:{step:128,dark:1}, rough: { base: .93, var: .06 } },
    k7steel: { base: '#4d5a60', brushed: 70, grain: 800, scratches: 9, rough: { base: .64, var: .16 } },
    k7floor: { base: '#39464a', stains: 28, grain: 1800, scratches: 40, rough: { base: .86, var: .12 }, repeat: 5 },
    metal: {  // 涂装钢板（蓝色灰）
      base: '#657579', panel: { step: 128, dark:1, bolts: true }, wear: 0.08, scratches: 12,
      brushed: 40, grain: 700, rough: { base: 0.94, var: 0.08 }, repeat: 1,
    },
    dark: {   // 深色涂装钢
      base: '#43474b', panel: { step: 54, bolts: true }, wear: 0.15, scratches: 18,
      stains: 8, grain: 600, rough: { base: 0.66, var: 0.26 }, repeat: 1,
    },
    concrete: {
      base: '#888d88', stains: 24, scratches: 4, grain: 1800,
      rough: { base: 0.97, var: 0.06 }, repeat: 1, bumpScale:.012,
    },
    floor: {
      base: '#596166', stains: 24, scratches: 28, grain: 1500,
      panel: { step: 84, dark: 2 }, rough: { base: 0.84, var: 0.18 }, repeat: 6,
    },
    rust: {
      base: '#716457', rust: { amt: 36 }, stains: 36, grain: 1200,
      rough: { base: 0.96, var: 0.06 }, repeat: 1,
    },
    console: {
      base: '#37424b', panel: { step: 42 }, brushed: 60, wear: 0.1,
      scratches: 10, grain: 400, rough: { base: 0.42, var: 0.2 }, band: { y: 0.14, h: 0.045, c: '#c8d2d8', a: 0.5 }, repeat: 1,
    },
    crate: {
      // 军需箱的暗橄榄涂装；旧黄木色在日照下读作浅色塑料积木。
      base: '#505b4c', panel: { step: 64, bolts: true }, band: { y: 0.42, h: 0.08, c: '#a37c47', a: 0.68 },
      wear: 0.16, scratches: 36, stains: 10, grain: 700, rough: { base: 0.82, var: 0.17 }, repeat: 1,
    },
    snow: {
      // R15 建筑屋顶雪被：冷白 + 微蓝阴影斑 + 细颗粒
      base: '#e8edf2', grain: 500, stains: 0, scratches: 0,
      rough: { base: 0.92, var: 0.08 }, repeat: 1,
    },
    tank: {
      base: '#9aa3a8', panel: { step: 96 }, band: { y: 0.5, h: 0.07, c: '#b04b3a', a: 0.7 },
      brushed: 50, wear: 0.18, rough: { base: 0.45, var: 0.22 }, repeat: 1,
    },
    door: {
      base: '#59503f', panel: { step: 46, bolts: true }, wear: 0.3, scratches: 24,
      rust: { amt: 6 }, grain: 600, rough: { base: 0.68, var: 0.24 }, repeat: 1,
    },
    shelf: {
      base: '#4d5a64', panel: { step: 72 }, brushed: 30, scratches: 12,
      rough: { base: 0.55, var: 0.22 }, repeat: 1,
    },
    pine:{base:'#655e4c',grainDirection:true,grain:1200,stains:12,rough:{base:.96,var:.08},bumpScale:.012},
    metalroof:{base:'#69777a',panel:{step:32,dark:1},grain:800,stains:20,rough:{base:.91,var:.06},bumpScale:.006},
  };

  const cache = {};
  function forMaterial(key) {
    if (cache[key]) return cache[key];
    const spec = SPECS[key];
    if (!spec) return null;
    cache[key] = build(key, spec);
    return cache[key];
  }
  // 自定义文字标牌（entrance/K-7 signage）
  function signTexture(opts) {
    const S = opts.size ?? 256;
    const cv = document.createElement('canvas'); cv.width = cv.height = S;
    const c = cv.getContext('2d');
    c.fillStyle = opts.bg ?? '#3a3f42'; c.fillRect(0, 0, S, S);
    // 边框
    c.strokeStyle = opts.frame ?? '#b8bfc4'; c.lineWidth = S * 0.02;
    c.strokeRect(S * 0.04, S * 0.04, S * 0.92, S * 0.92);
    // 主文字
    c.fillStyle = opts.color ?? '#d8dde2';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = `700 ${opts.big ?? S * 0.3}px Arial, sans-serif`;
    c.fillText(opts.text ?? 'K-7', S / 2, S * (opts.textY ?? 0.4));
    if (opts.sub) {
      c.font = `600 ${S * 0.09}px Arial, sans-serif`;
      c.fillStyle = opts.subColor ?? '#9fb3bd';
      c.fillText(opts.sub, S / 2, S * (opts.subY ?? 0.62));
    }
    if (opts.warn) { // 警示三角
      c.strokeStyle = '#d4a017'; c.lineWidth = S * 0.015;
      c.beginPath();
      c.moveTo(S / 2, S * 0.72); c.lineTo(S * 0.42, S * 0.86); c.lineTo(S * 0.58, S * 0.86);
      c.closePath(); c.stroke();
      c.fillStyle = '#d4a017'; c.font = `700 ${S * 0.08}px Arial`;
      c.fillText('!', S / 2, S * 0.845);
    }
    // 风化（磨损颗粒 + 暗角）
    const rnd = mulberry32(hashStr(opts.text ?? 'sign'));
    for (let i = 0; i < 240; i++) {
      c.fillStyle = rnd() > 0.5 ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.04)';
      c.fillRect(rnd() * S, rnd() * S, 1.6, 1.6);
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.encoding = THREE.sRGBEncoding;
    tex.anisotropy = 4;
    return tex;
  }
  // 警示斜纹条（黄黑）
  function hazardTexture() {
    const S = 128;
    const cv = document.createElement('canvas'); cv.width = cv.height = S;
    const c = cv.getContext('2d');
    c.fillStyle = '#caa42e'; c.fillRect(0, 0, S, S);
    c.fillStyle = '#181818';
    for (let i = -2; i < 10; i++) {
      c.save(); c.translate(i * 18, 0); c.rotate(-0.5); c.fillRect(0, -20, 9, S + 40); c.restore();
    }
    for (let i = 0; i < 300; i++) {
      c.fillStyle = 'rgba(0,0,0,0.05)';
      c.fillRect(Math.random() * S, Math.random() * S, 1.4, 1.4);
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.encoding = THREE.sRGBEncoding;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    return tex;
  }

  WN.R.tex = { build, forMaterial, signTexture, hazardTexture, SPECS };
})();
