// ============================================================
// WN.mathx — core 层向量/角度工具（纯 JS，不依赖 THREE）
// 向量一律 [x,y,z] 普通数组，便于序列化与 vm 无头运行
// ============================================================
(function () {
  'use strict';
  const WN = (globalThis.WN = globalThis.WN || {});

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (t) => t * t * (3 - 2 * t);
  const TAU = Math.PI * 2;

  // 角度差 → [-PI, PI]
  function angDiff(a, b) {
    let d = (a - b) % TAU;
    if (d > Math.PI) d -= TAU;
    if (d < -Math.PI) d += TAU;
    return d;
  }
  function angLerp(a, b, t) { return a + angDiff(b, a) * t; }

  const v3 = (x = 0, y = 0, z = 0) => [x, y, z];
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const len = (a) => Math.hypot(a[0], a[1], a[2]);
  const len2d = (a) => Math.hypot(a[0], a[2]);
  const dist = (a, b) => len(sub(a, b));
  const dist2d = (a, b) => len2d(sub(a, b));
  function norm(a) {
    const l = len(a) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
  }
  // 由 yaw/pitch 生成朝向向量（yaw=0 朝 -Z 北，右手系）
  function dirFrom(yaw, pitch = 0) {
    const cp = Math.cos(pitch);
    return [-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp];
  }
  function yawFrom(dir) { return Math.atan2(-dir[0], -dir[2]); }
  function pitchFrom(dir) { return Math.asin(clamp(dir[1], -1, 1)); }

  // 2D 数值积分阻尼（临界近似）：向 target 收敛，tau 秒常数
  function damp(cur, target, tau, dt) {
    return lerp(cur, target, 1 - Math.exp(-dt / Math.max(tau, 1e-4)));
  }

  WN.Mx = {
    clamp, lerp, smooth, TAU, angDiff, angLerp,
    v3, add, sub, scale, dot, len, len2d, dist, dist2d, norm,
    dirFrom, yawFrom, pitchFrom, damp,
  };
})();
