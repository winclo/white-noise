// ============================================================
// WN.R.terrainView — 地形网格（与 core 解析高度场同源采样）
// R8+ AAA：320 段致密采样（山脊/河道剪影）+ 着色器注入——
// 风吹雪纹法线扰动 / 冰面光泽 / 陡坡露岩层理 / 亮闪 glint
// （core 高度场不动：视觉更贴合权威碰撞，不反向污染）
// ============================================================
(function () {
  'use strict';
  const WNR = (globalThis.WN.R = globalThis.WN.R || {});

  function create(scene) {
    const T = WN.Terrain;
    const SEG = 288, SIZE = 1000;
    const geo = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const surfArr = new Float32Array(pos.count);
    const cSnow = new THREE.Color(0xd0dbe0), cIce = new THREE.Color(0x9fb8c4),
      cTmp = new THREE.Color(), cDip = new THREE.Color(0xa8b8c8);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      pos.setY(i, T.height(x, z));
      const surf = T.surfaceAt(x, z);
      // 插值属性只编码冰面；0→2 的岩雪插值曾途经 1，被误判成冰带，
      // 在山坡上画出发亮的锯齿线。岩石由连续坡度着色。
      surfArr[i] = surf === 1 ? 1 : 0;
      // 低频非周期色差；规则正弦条带在掠射角被误读成暗影/梳状雪纹。
      const v = 0.94 + 0.045 * T.vnoise(x, z, 29, 'snow-albedo')
                     + 0.025 * T.vnoise(x, z, 10, 'snow-detail');
      const dip = Math.max(0, -T.vnoise(x, z, 36, 'snow-dip'));
      if (surf === 1) cTmp.copy(cIce);
      else {
        cTmp.copy(cSnow).multiplyScalar(v);
        cTmp.lerp(cDip, dip * 0.25);
      }
      colors[i * 3] = cTmp.r; colors[i * 3 + 1] = cTmp.g; colors[i * 3 + 2] = cTmp.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('surface', new THREE.BufferAttribute(surfArr, 1));
    geo.computeVertexNormals();

    // A mipmapped physical-scale height texture supplies close snow grains.
    // Fade its normal perturbation before the grain becomes subpixel.
    const grainCanvas=document.createElement('canvas');grainCanvas.width=grainCanvas.height=512;
    const gc=grainCanvas.getContext('2d'),pixels=gc.createImageData(512,512),rnd=WN.Rng.stream(2828,'snow-grains');
    for(let i=0;i<512*512;i++){
      const v=112+rnd()*32;pixels.data[i*4]=pixels.data[i*4+1]=pixels.data[i*4+2]=v;pixels.data[i*4+3]=255;
    }
    gc.putImageData(pixels,0,0);
    gc.strokeStyle='rgba(180,180,180,.15)';gc.lineWidth=1.2;
    for(let i=0;i<1500;i++){
      const x=rnd()*512,y=rnd()*512;gc.beginPath();gc.moveTo(x,y);gc.quadraticCurveTo(x+5,y-2,x+9+rnd()*16,y+4);gc.stroke();
    }
    const grain=new THREE.CanvasTexture(grainCanvas);grain.wrapS=grain.wrapT=THREE.RepeatWrapping;
    grain.repeat.set(SIZE/2.4,SIZE/2.4);grain.anisotropy=8;
    // Compacted lanes around settlements are painted in world coordinates;
    // they change only the surface response, never terrain/collision heights.
    const wearCanvas=document.createElement('canvas');wearCanvas.width=wearCanvas.height=1024;
    const wc=wearCanvas.getContext('2d');wc.fillStyle='#000';wc.fillRect(0,0,1024,1024);
    const toPixel=n=>(n/SIZE+.5)*1024;
    for(const site of [...WN.Campaign.SITES,{x:300,z:-35,rf:30},{x:0,z:270,rf:25}]){
      const x=toPixel(site.x),z=toPixel(site.z),span=Math.min(28,site.rf??18)*1024/SIZE;
      wc.strokeStyle='rgba(160,160,160,.55)';wc.lineWidth=3.4;wc.lineCap='round';wc.shadowColor='#aaa';wc.shadowBlur=3;
      wc.beginPath();wc.moveTo(x-2,z+span);wc.bezierCurveTo(x+4,z+span*.4,x-3,z-span*.1,x+2,z-span*.7);wc.stroke();
      wc.lineWidth=2;wc.beginPath();wc.moveTo(x,z+span*.1);wc.quadraticCurveTo(x+span*.3,z+span*.3,x+span*.7,z);wc.stroke();
    }
    const wear=new THREE.CanvasTexture(wearCanvas);
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0.0,bumpMap:grain,bumpScale:.011 });

    // ---- AAA 着色注入：风吹雪纹 / 冰面 / 露岩 / glint ----
    const sunDir = new THREE.Vector3(-0.64, 0.59, 0.49).normalize();
    let shaderRef = null;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = { value: 0 };
      shader.uniforms.uSunDir = { value: sunDir };
      shader.uniforms.uGroundWear={value:wear};
      shaderRef = shader;

      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
          attribute float surface;
          varying vec3 vWPos; varying vec3 vWNorm; varying float vSurf;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
          vWNorm = normalize(mat3(modelMatrix) * normal);
          vSurf = surface;`);

      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          uniform float uTime; uniform vec3 uSunDir; uniform sampler2D uGroundWear;
          varying vec3 vWPos; varying vec3 vWNorm; varying float vSurf;
          float wnHash(vec2 p) { // sin-free（GPU sin 昂贵）
            p = fract(p * vec2(0.1031, 0.1030));
            p += dot(p, p.yx + 33.33);
            return fract((p.x + p.y) * p.x);
          }
          float wnNoise(vec2 p) {
            vec2 i = floor(p), f = fract(p);
            vec2 u = f * f * (3.0 - 2.0 * f);
            return mix(mix(wnHash(i), wnHash(i + vec2(1.0, 0.0)), u.x),
                       mix(wnHash(i + vec2(0.0, 1.0)), wnHash(i + vec2(1.0, 1.0)), u.x), u.y);
          }
          `)
        // 冰面（冻结河道）：低粗糙度 → 天光镜面反射
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          float iceB = smoothstep(0.15, 0.85, vSurf);
          roughnessFactor = mix(roughnessFactor, 0.30, iceB);`)
        // 陡坡露岩：坡度 + 顶点分类 → 层理条带 × 斑块噪声（不整面铺满）；
        // 距离衰减：近处岩石清晰，远处雪覆主导（真实远雪山 = 亮雪 + 岩石脉络）
        .replace('#include <color_fragment>', `#include <color_fragment>
          float gDistC = length(cameraPosition - vWPos);
          float steep = 1.0 - clamp(vWNorm.y, 0.0, 1.0);
          float rockB = smoothstep(0.26, 0.66, steep);
          float terrBright = wnNoise(vWPos.xz * 0.9);
          // 高海拔背风坡露岩斑：山脊即使坡度平缓，也有被风剥去的雪层。
          // 域扭曲与双频噪声避免沿等高线画出规则条纹。
          float ridgeN = wnNoise(vWPos.xz * 0.055 + vec2(wnNoise(vWPos.xz * 0.014) * 3.0));
          float ridgeRock = smoothstep(32.0, 75.0, vWPos.y) *
            smoothstep(0.53, 0.78, ridgeN) * 0.72;
          rockB = max(rockB, ridgeRock);
          if (rockB > 0.003) {
            float ledge = wnNoise(vWPos.xz * .24 + vWPos.y * vec2(.16,.09));
            rockB *= (0.50 + 0.50 * ledge) * (0.48 + 0.52 * wnNoise(vWPos.xz * 0.09));
            rockB *= exp(-gDistC * 0.0022);
            if (rockB > 0.003) {
              float band = wnNoise(vWPos.xz * .7 + vWPos.y * .12);
              vec3 rockCol = mix(vec3(0.24, 0.27, 0.28), vec3(0.38, 0.39, 0.37),
                clamp(band * 0.75 + wnNoise(vWPos.xz * 1.3) * 0.25, 0.0, 1.0));
              diffuseColor.rgb = mix(diffuseColor.rgb, rockCol, clamp(rockB, 0.0, 1.0));
            }
          }
          // 15~40m 尺度的风蚀与旧雪色差，避免一整片同值纯白地面。
          // 仅雪面着色，冰面/裸岩仍由其自身材质决定。
          float snowIceC = smoothstep(0.15, 0.85, vSurf);
          float snowMask = (1.0 - snowIceC) * (1.0 - rockB);
          float driftTone = wnNoise(vWPos.xz * 0.042 + vec2(7.3, 19.1));
          float windPatch = wnNoise(vWPos.xz * 0.16 + driftTone * vec2(2.4, 3.1));
          float snowTone = 0.81 + 0.18 * driftTone + 0.03 * windPatch;
          diffuseColor.rgb *= mix(0.94 + 0.12 * terrBright, snowTone, snowMask);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.49, 0.59, 0.64),
            snowMask * (1.0 - driftTone) * 0.075);
          float wearB=texture2D(uGroundWear,vec2(vWPos.x*.001+.5,.5-vWPos.z*.001)).r;
          wearB*=snowMask*(.55+.45*windPatch);
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.32,.39,.40),wearB*.42);`)
        .replace('#include <normal_fragment_maps>', `
          vec3 snowBaseNormal=normal;
          #include <normal_fragment_maps>
          normal=normalize(mix(snowBaseNormal,normal,(1.0-smoothstep(8.0,38.0,length(cameraPosition-vWPos)))*(1.0-vSurf)));`)
        // 雪层保持高度场平滑法线；色差由非周期噪声提供。像素级四次
        // 噪声采样曾增加大面积雪原的 GPU 成本，旧周期法线还产生暗条纹。
        // 亮闪（雪晶 glint）：随视线/时间闪烁；距离淡出防亚像素闪烁
        .replace('#include <output_fragment>', `
          {
            float gDist2 = length(cameraPosition - vWPos);
            float gFade = exp(-gDist2 * 0.045);
            if (gFade > 0.02) {
              vec3 gV = normalize(cameraPosition - vWPos);
              vec3 gH = normalize(gV + uSunDir);
              vec2 gCell = floor(vWPos.xz * 26.0);
              float g1 = wnHash(gCell);
              float glint = step(0.9905, g1) * pow(max(dot(normalize(vWNorm), gH), 0.0), 30.0);  // R21 密度+锐度微调
              glint *= 0.55 + 0.45 * sin(uTime * 2.2 + g1 * 90.0);
              outgoingLight += vec3(0.85, 0.92, 1.0) * glint * 0.55 * gFade;
            }
          }
          #include <output_fragment>`);
    };

    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    scene.add(mesh);

    return {
      mesh,
      update(dt) { if (shaderRef) shaderRef.uniforms.uTime.value += dt; },
    };
  }

  WNR.terrainView = { create };
})();
