// ============================================================
// WN.R.renderer — 场景/灯光/雾/天空（render 层只读权威状态）
// ============================================================
(function () {
  'use strict';
  const WNR = (globalThis.WN.R = globalThis.WN.R || {});

  function create(canvas) {
    THREE.ColorManagement.legacyMode = false;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0xa0b4c8, 0.0022); // R11 大气透视加强：更蓝偏冷

    const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.08, 1700);
    scene.add(camera); // 相机必须入场景，其子物体（视图模型）才渲染

    // 天光
    const hemi = new THREE.HemisphereLight(0xa0bede, 0x7a6a52, 0.88); // R11 天空更冷+地面更暖=色温分离
    scene.add(hemi);

    // 太阳（低角度，随天气衰减）
    const sun = new THREE.DirectionalLight(0xfff0dd, 1.6);
    sun.position.set(-0.75, 0.28, 0.42).multiplyScalar(300); // 更低角度 → 长影
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.left = -130; sc.right = 130; sc.top = 130; sc.bottom = -130; sc.near = 10; sc.far = 800;
    sun.shadow.bias = -0.0006;
    scene.add(sun);
    scene.add(sun.target);

    // 武器填充光（跟随相机的极微弱点光，只照亮第一人称武器——FPS 标准技术）
    const fillLight = new THREE.PointLight(0xfff8f0, 0.35, 3.5, 2);
    scene.add(fillLight);

    // 天空穹顶（顶点色渐变，BackSide）
    const skyGeo = new THREE.SphereGeometry(1200, 24, 12);
    const pos = skyGeo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const top = new THREE.Color(0x7c929f), horizon = new THREE.Color(0xd6dddc);
    for (let i = 0; i < pos.count; i++) {
      const t = Math.max(0, pos.getY(i) / 1200);
      const c = horizon.clone().lerp(top, Math.pow(t, 0.6));
      colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
    }
    skyGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const sky = new THREE.Mesh(skyGeo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
    // A low-frequency cloud field is baked once. No extra full-screen passes
    // or expensive per-pixel procedural noise during gameplay.
    const cc=document.createElement('canvas');cc.width=512;cc.height=256;
    const ctx=cc.getContext('2d'),cloud=ctx.createImageData(512,256);
    const hash=(x,y)=>{let n=Math.imul(x,374761393)^Math.imul(y,668265263);n=Math.imul(n^(n>>>13),1274126177);return (n>>>0)/4294967296;};
    const noise=(x,y,period)=>{const ix=Math.floor(x),iy=Math.floor(y),fx=x-ix,fy=y-iy,u=fx*fx*(3-2*fx),v=fy*fy*(3-2*fy);
      return THREE.MathUtils.lerp(THREE.MathUtils.lerp(hash(ix%period,iy),hash((ix+1)%period,iy),u),THREE.MathUtils.lerp(hash(ix%period,iy+1),hash((ix+1)%period,iy+1),u),v);};
    for(let y=0;y<256;y++)for(let x=0;x<512;x++){
      const t=Math.max(0,1-y/128),u=x/512,n=noise(u*11,y*.038,11)*.58+noise(u*23,y*.071,23)*.28+noise(u*49,y*.13,49)*.14;
      const amount=THREE.MathUtils.smoothstep(n,.40,.72)*.65*THREE.MathUtils.smoothstep(t,0,.12);
      const fade=Math.pow(t,.48),p=(y*512+x)*4;
      for(let k=0;k<3;k++){const base=THREE.MathUtils.lerp([202,214,218][k],[91,125,148][k],fade);cloud.data[p+k]=THREE.MathUtils.lerp(base,[213,222,222][k],amount);}
      cloud.data[p+3]=255;
    }
    ctx.putImageData(cloud,0,0);const cloudTex=new THREE.CanvasTexture(cc);cloudTex.encoding=THREE.sRGBEncoding;
    cloudTex.wrapS=THREE.RepeatWrapping;sky.material.vertexColors=false;sky.material.map=cloudTex;
    scene.add(sky);

    window.addEventListener('resize', () => {
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight);
    });

    // AAA：阳光色温随天气漂移（晴 = 低角度暖阳 / 暴风雪 = 冷蓝散射）
    const SUN_WARM = new THREE.Color(0xfff2e0), SUN_COLD = new THREE.Color(0xc7d6e8);

    // 天气参数 → 场景
    function applyWeather(p) {
      scene.fog.density = 1.7 / Math.max(60, p.fogFar);
      const dim = 0.35 + 0.65 * p.sky;
      sun.intensity = 1.5 * dim;
      hemi.intensity = 0.40 + 0.39 * p.sky;
      sun.color.copy(SUN_WARM).lerp(SUN_COLD, 1 - p.sky);
      const f = scene.fog.color;
      f.setHex(0xb8c4cc).multiplyScalar(0.55 + 0.45 * p.sky);
      sky.material.color.setRGB(1,1,1).multiplyScalar(.55+.45*p.sky);
      renderer.toneMappingExposure = 0.76 + 0.18 * p.sky;
    }

    // 阴影相机跟随玩家
    function followShadow(target) {
      sun.position.set(target.x - 165, target.y + 150, target.z + 126);
      sun.target.position.copy(target);
      sun.target.updateMatrixWorld();
    }

    return { renderer, scene, camera, applyWeather, followShadow, sun, sky, fillLight };
  }

  WNR.renderer = { create };
})();
