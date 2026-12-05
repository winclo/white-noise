// ============================================================
// WN.R.postfx — 全屏后处理：色分级 / 暗角 / 胶片颗粒 /
// 受伤色差与红闪 / 低血去饱和 / 心跳脉冲。
// 场景 → RT → 全屏三角。fps 过低自动旁路（保护性能门）。
// ============================================================
(function () {
  'use strict';
  const WNR = (globalThis.WN.R = globalThis.WN.R || {});

  const VERT = `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
  `;
  const FRAG = `
    varying vec2 vUv;
    uniform sampler2D tDiffuse;
    uniform float uTime, uHurt, uLowHp, uPulse, uGrain, uVig;
    uniform vec2 uRes;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
    void main() {
      vec2 uv = vUv;
      // 色差：边缘天然更强，受伤/心跳脉冲时全局抬升
      float r0 = length(uv - 0.5) * 2.0;
      float aber = (uHurt * 0.0042 + uPulse * 0.0020) * (0.35 + 0.65 * r0);
      vec2 dir = (uv - 0.5) / max(r0, 1e-4);
      vec3 col;
      col.r = texture2D(tDiffuse, uv + dir * aber).r;
      col.g = texture2D(tDiffuse, uv).g;
      col.b = texture2D(tDiffuse, uv - dir * aber).b;

      // 色分级：阴影偏冷 / 高光偏暖（split-tone），再叠一层轻 S 曲线
      float luma = dot(col, vec3(0.299, 0.587, 0.114));
      col *= mix(vec3(0.94, 0.995, 1.08), vec3(1.045, 1.0, 0.93), smoothstep(0.12, 0.78, luma));
      col = clamp(mix(col, col * col * (3.0 - 2.0 * col), 0.20), 0.0, 1.0);

      float d2 = length(uv - 0.5) * 1.4142;
      // 低血：去饱和 + 压暗 + 血红渗色（心跳峰值时更强）
      if (uLowHp > 0.001) {
        float gray = dot(col, vec3(0.299, 0.587, 0.114));
        col = mix(col, vec3(gray), uLowHp * 0.5);
        col *= 1.0 - uLowHp * 0.16;
        col = mix(col, gray * vec3(1.28, 0.5, 0.45), uLowHp * (0.16 + 0.22 * uPulse) * smoothstep(0.25, 0.95, d2));
      }
      // 受击红闪
      col = mix(col, dot(col, vec3(0.299, 0.587, 0.114)) * vec3(1.35, 0.42, 0.36), uHurt * 0.38);
      // 心跳脉冲：边缘涌动的暗红
      col *= 1.0 - uPulse * 0.10 * smoothstep(0.4, 1.25, d2);

      // 暗角
      col *= mix(1.0, smoothstep(1.4, 0.5, d2), uVig);

      // 胶片颗粒：暗部更明显
      float g = hash(uv * uRes + fract(uTime * 0.731) * 137.0) - 0.5;
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
      #include <encodings_fragment>
      // Grain belongs in display space. Adding it before sRGB conversion
      // amplified tiny linear values into bright speckles in black materials.
      gl_FragColor.rgb = clamp(gl_FragColor.rgb + g * uGrain * (1.0 - luma * .55), 0.0, 1.0);
    }
  `;

  function create(renderer) {
    let active = true, lowFpsT = 0, disabled = false;
    const size = new THREE.Vector2();
    renderer.getDrawingBufferSize(size);
    const params = {
      // DPR≥2（retina）下像素密度已足够，MSAA resolve 的 GPU 成本远大于收益；
      // 低 DPR 屏保留 2x
      samples: Math.min(2, (window.devicePixelRatio || 1) >= 2 ? 0 : (renderer.capabilities.maxSamples || 0)),
    };
    let rt = makeRT(size.x, size.y);

    function makeRT(w, h) {
      const t = new THREE.WebGLRenderTarget(Math.max(2, w), Math.max(2, h), {
        minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
        depthBuffer: true, samples: params.samples,
      });
      t.texture.generateMipmaps = false;
      return t;
    }

    const uniforms = {
      tDiffuse: { value: rt.texture },
      uTime: { value: 0 },
      uRes: { value: new THREE.Vector2(size.x, size.y) },
      uHurt: { value: 0 },
      uLowHp: { value: 0 },
      uPulse: { value: 0 },
      uGrain: { value: 0.008 },
      uVig: { value: 0.23 },
    };
    const quadGeo = new THREE.BufferGeometry();
    quadGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    quadGeo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2));
    const quad = new THREE.Mesh(quadGeo, new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, uniforms, depthTest: false, depthWrite: false,
    }));
    quad.frustumCulled = false;
    const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const quadScene = new THREE.Scene();
    quadScene.add(quad);

    // RT 随 drawing buffer 尺寸重建（dispose 旧资源防泄漏）
    window.addEventListener('resize', () => {
      renderer.getDrawingBufferSize(size);
      if (size.x === rt.width && size.y === rt.height) return;
      const old = rt;
      rt = makeRT(size.x, size.y);
      uniforms.tDiffuse.value = rt.texture;
      uniforms.uRes.value.set(size.x, size.y);
      old.dispose();
    });

    // 信息统计改为手动复位：F3/perf 看到的是 场景+后处理 总量
    renderer.info.autoReset = false;

    function setLowHp(v) { uniforms.uLowHp.value = v; }
    function hurt(amount) { uniforms.uHurt.value = Math.min(1, uniforms.uHurt.value + amount); }
    function pulse() { uniforms.uPulse.value = 1; }

    function frame(dt, fps) {
      uniforms.uTime.value += dt;
      uniforms.uHurt.value = Math.max(0, uniforms.uHurt.value - dt * 2.6);
      uniforms.uPulse.value = Math.max(0, uniforms.uPulse.value - dt * 3.2);
      // fps 长期过低 → 永久旁路（避免抖动振荡），不再恢复
      if (!disabled && fps > 0 && fps < 42) {
        lowFpsT += dt;
        if (lowFpsT > 3) disabled = true;
      } else lowFpsT = 0;
      active = !disabled;
    }

    function render(scene, camera) {
      renderer.info.reset();
      if (!active) { renderer.setRenderTarget(null); renderer.render(scene, camera); return; }
      renderer.setRenderTarget(rt);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      renderer.render(quadScene, quadCam);
    }

    return { render, frame, hurt, setLowHp, pulse, get active() { return active; }, get disabled() { return disabled; } };
  }

  WNR.postfx = { create };
})();
