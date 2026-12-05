// ============================================================
// WN.R.cinematics — 过场动画（开场 / 章节完成）
// 复用 3D 世界的关键帧运镜 + 打字机叙事字幕 + 遮幅。
// 激活期间主循环暂停模拟，仅渲染运镜画面。
// 任意点击 / Esc / Space / Enter 可跳过。
// ============================================================
(function () {
  'use strict';
  const WNR = (globalThis.WN.R = globalThis.WN.R || {});

  const INTRO = { shots: [
    { pos: [30, 32, 310], look: [0, 8, 270], dur: 4, text: '2027 年 11 月 · 七号营地 · 第九小队失联第十九天' },
    { pos: [-48, 21, 260], look: [-78, 8, 228], dur: 4, text: '最后一辆补给车消失在南线。先找它，再沿冰河向西。' },
    { pos: [-2, 9, 280], look: [-5, 8, 270], dur: 3, text: '第一章 · 失联的补给线' },
  ] };

  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (t) => t * t * (3 - 2 * t);

  function create(camera) {
    let active = false, shots = null, idx = 0, t = 0, total = 0, onDone = null;
    let typeTimer = null;

    const $ = (id) => document.getElementById(id);

    function setText(text) {
      const el = $('cine-text');
      if (!el) return;
      if (typeTimer) { clearInterval(typeTimer); typeTimer = null; }
      el.classList.add('show');
      el.textContent = '';
      let i = 0;
      typeTimer = setInterval(() => {
        el.textContent = text.slice(0, ++i);
        if (i >= text.length && typeTimer) { clearInterval(typeTimer); typeTimer = null; }
      }, 38);
    }

    function clearText() {
      if (typeTimer) { clearInterval(typeTimer); typeTimer = null; }
      const el = $('cine-text');
      if (el) { el.textContent = ''; el.classList.remove('show'); }
    }

    function finish() {
      active = false;
      clearText();
      document.body.classList.remove('cine');
      const cb = onDone;
      onDone = null;
      if (cb) cb();
    }

    function play(name, playerPos, done) {
      // R9.3 防呆：允许 play(name, onDone) 简写——第二参传函数即视为回调
      // （intro 无需 playerPos；ending 需要。签名误用曾让开场回调丢失 →
      //   动画结束后模拟永不恢复）
      if (typeof playerPos === 'function') { done = playerPos; playerPos = null; }
      if (name === 'campaignEnd') {
        const p = playerPos;
        shots = [
          { pos: p.slice(), look: [0, 29, -405], dur: 4, text: '频道里第一次只有风声。' },
          { pos: [p[0] - 8, p[1] + 10, p[2] + 12], look: [0, 26, -405], dur: 5, text: '你带回了记录，也带回了那些被机器借用的名字。' },
          { pos: [p[0], p[1] + 1, p[2]], look: [-120, 24, -290], dur: 3, text: '第六章 · 最后的静默 / 完' },
        ];
      } else if (/^campaign[2-6]$/.test(name)) {
        const chapter = WN.Campaign.CHAPTERS[Number(name.slice(-1)) - 1], p = playerPos;
        shots = [
          { pos: p.slice(), look: [p[0], p[1] + 1, p[2] - 25], dur: 4.5, text: chapter.intro },
          { pos: [p[0] + 3, p[1] + 2, p[2] + 2], look: [p[0], p[1] + 1, p[2] - 25], dur: 2.5, text: `第 ${chapter.id} 章 · ${chapter.title}` },
        ];
      } else shots = INTRO.shots;
      idx = 0; t = 0; total = shots.reduce((n, shot) => n + shot.dur, 0); onDone = done ?? null;
      active = true;
      document.body.classList.add('cine');
      setText(shots[0].text);
      // 起始淡入
      const fade = $('cine-fade');
      if (fade) { fade.style.transition = 'none'; fade.style.opacity = '1'; requestAnimationFrame(() => { fade.style.transition = 'opacity 1.4s'; fade.style.opacity = '0'; }); }
    }

    function update(dt) {
      if (!active) return;
      t += dt;
      let acc = 0, k = 0;
      for (; k < shots.length - 1; k++) {
        if (t < acc + shots[k].dur) break;
        acc += shots[k].dur;
      }
      const local = Math.min(1, Math.max(0, (t - acc) / shots[k].dur));
      const e = smooth(local);
      const a = shots[k], b = shots[Math.min(k + 1, shots.length - 1)];
      camera.position.set(lerp(a.pos[0], b.pos[0], e), lerp(a.pos[1], b.pos[1], e), lerp(a.pos[2], b.pos[2], e));
      camera.lookAt(lerp(a.look[0], b.look[0], e), lerp(a.look[1], b.look[1], e), lerp(a.look[2], b.look[2], e));
      if (k !== idx) { idx = k; setText(shots[k].text); }
      if (t >= total) finish();
    }

    function skip() {
      if (!active) return;
      t = total;
      // 应用末镜头姿态后收尾（避免跳变回旧相机）
      const last = shots[shots.length - 1];
      camera.position.set(last.pos[0], last.pos[1], last.pos[2]);
      camera.lookAt(last.look[0], last.look[1], last.look[2]);
      finish();
    }

    return { play, update, skip, get active() { return active; } };
  }

  WNR.cinematics = { create };
})();
