// ============================================================
// WN.rng — 确定性随机（mulberry32）。逻辑与视觉随机分流（历史教训：
// 混流会破坏重放）。所有模拟层随机必须来自带名字的流。
// ============================================================
(function () {
  'use strict';
  const WN = (globalThis.WN = globalThis.WN || {});

  function mulberry32(a) {
    a = a | 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // 字符串 → 32位种子（流命名：'combat'/'weather'/'ai'/...）
  function hashStr(s) {
    let h = 2166136261 | 0;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h | 0;
  }

  // 命名流：同 (seed, tag) 永远同序列；save 只存游标。
  // 返回可调用函数（= next()），并挂 float/int/pick/angle 方法。
  function stream(seed, tag) {
    const next = mulberry32((seed ^ hashStr(tag)) | 0);
    const f = () => next();
    f.tag = tag;
    f.next = next;
    f.float = (a = 0, b = 1) => a + next() * (b - a);
    f.int = (a, b) => a + Math.floor(next() * (b - a + 1));
    f.pick = (arr) => arr[Math.floor(next() * arr.length) % arr.length];
    f.angle = () => next() * Math.PI * 2;
    return f;
  }

  WN.Rng = { mulberry32, hashStr, stream };
})();
