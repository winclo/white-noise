// ============================================================
// WN.Weather — 天气导演（纯函数：schedule = f(seed, tMin)）
// 三态：CLEAR 晴冷 / LIGHT 轻雪 / BLIZZARD 暴风雪
// 规则：状态切换连续过渡（段末 70s 混合窗口）；暴风雪后至少
// 8 分钟非暴风雪间隔；时长有界。全部参数可机器验证。
// ============================================================
(function () {
  'use strict';
  const WN = (globalThis.WN = globalThis.WN || {});
  const { lerp } = WN.Mx;

  const P = {  // 参数表（fogFar m / snow 0-1 / wind 0-1 / aiVis 视觉倍率 / mask 声音掩蔽 / sky 天光）
    CLEAR:    { fogFar: 780, snow: 0.0, wind: 0.22, aiVis: 1.00, mask: 0.00, sky: 1.00 },
    LIGHT:    { fogFar: 320, snow: 0.5, wind: 0.50, aiVis: 0.55, mask: 0.20, sky: 0.78 },
    BLIZZARD: { fogFar: 58,  snow: 1.0, wind: 1.00, aiVis: 0.24, mask: 0.75, sky: 0.42 },  // R22a 风暴压感：能见度 85→58m
  };
  const DUR = { CLEAR: [6, 11], LIGHT: [4, 7], BLIZZARD: [2.5, 5] }; // 分钟
  const BLEND_S = 70;   // 过渡窗口（秒）
  const STORM_GAP = 8;  // 暴风雪后最小间隔（分钟，LIGHT 保底）

  // 生成第 i 段（确定性）
  function segAt(seed, i) {
    const rng = WN.Rng.stream(seed, 'weather-seg');
    // 前进 rng 到第 i 段（流式但确定性；段数有限，成本可忽略）
    let type = 'CLEAR';
    let sinceStorm = 99;
    for (let k = 0; k <= i; k++) {
      if (k > 0) {
        const r = rng.next();
        if (type === 'BLIZZARD') {
          type = 'LIGHT';                        // 风雪必经轻雪衰减
        } else {
          if (sinceStorm >= 2 && r < 0.30) type = 'BLIZZARD';
          else type = (type === 'CLEAR') ? (rng.next() < 0.5 ? 'LIGHT' : 'CLEAR') : (rng.next() < 0.6 ? 'CLEAR' : 'LIGHT');
        }
      }
      if (type === 'BLIZZARD') sinceStorm = 0;
      else if (type === 'LIGHT') sinceStorm += 0.5;
      else sinceStorm += 1;
      if (k === i) {
        const [a, b] = DUR[type];
        // 第一段固定晴冷（教学开局）
        const dur = (i === 0) ? 9 : a + rng.next() * (b - a);
        return { type, durMin: dur };
      }
    }
  }

  // 主采样：tMin 世界分钟 → {cur, next, etaMin, p(混合参数), segIdx}
  function at(seed, tMin) {
    // 找到当前段
    let i = 0, t0 = 8 * 60; // 起始 08:00
    if (tMin < t0) tMin = t0;
    let acc = t0;
    let seg = segAt(seed, 0);
    while (acc + seg.durMin <= tMin) {
      acc += seg.durMin;
      i++;
      seg = segAt(seed, i);
    }
    const nxt = segAt(seed, i + 1);
    const intoMin = tMin - acc;
    const etaMin = seg.durMin - intoMin;
    // 过渡窗口：段末 BLEND_S 秒
    const blend = Math.max(0, 1 - (etaMin * 60) / BLEND_S);
    const a = P[seg.type], b = P[nxt.type];
    const t = lerp(0, 1, blend); // 线性即可（再叠加平滑）
    const s = t * t * (3 - 2 * t);
    const p = {
      fogFar: lerp(a.fogFar, b.fogFar, s),
      snow: lerp(a.snow, b.snow, s),
      wind: lerp(a.wind, b.wind, s),
      aiVis: lerp(a.aiVis, b.aiVis, s),
      mask: lerp(a.mask, b.mask, s),
      sky: lerp(a.sky, b.sky, s),
    };
    return { cur: seg.type, next: nxt.type, etaMin, p, segIdx: i, blend: s };
  }

  // 预报：雷达恢复后可用；返回文本 + 数据
  function forecast(seed, tMin) {
    const w = at(seed, tMin);
    const NAMES = { CLEAR: '晴冷', LIGHT: '轻雪', BLIZZARD: '暴风雪' };
    const mm = Math.max(0, Math.round(w.etaMin * 60 / 60));
    return {
      text: `${NAMES[w.cur]} → ${NAMES[w.next]}（约 ${mm} 分钟后）`,
      cur: w.cur, next: w.next, etaMin: w.etaMin, p: w.p,
    };
  }

  // 威胁压力天气倍率
  function pressureMul(seed, tMin) {
    const p = at(seed, tMin).p;
    return 1 + p.snow * 0.75; // 暴风雪 ×1.75
  }

  WN.Weather = { at, forecast, pressureMul, P, DUR, BLEND_S, STORM_GAP };
})();
