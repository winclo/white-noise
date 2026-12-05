// ============================================================
// WN.R.audio — WebAudio 合成音景（零采样文件）
// 风（滤波噪声）/枪械（噪声脉冲+低频体）/脚步/门/命中/UI
// 声音事件与 AI 听觉同源；暴风雪掩蔽 = 低通+增益
// ============================================================
(function () {
  'use strict';
  const WNR = (globalThis.WN.R = globalThis.WN.R || {});

  function create() {
    let ctx = null, master = null, comp = null, wind = null, windGain = null, windFilter = null, indoor = null;
    let started = false;

    function start() {
      if (started) return;
      started = true;
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      master = ctx.createGain();
      let vol = 0.5;
      try { vol = (JSON.parse(localStorage.getItem('WN_SETTINGS') || '{}').vol) ?? 0.5; } catch {}
      master.gain.value = vol;
      // R10.13 主链压缩器：多声源叠加时防削波，混音更"胶"
      comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -18; comp.knee.value = 24; comp.ratio.value = 4;
      comp.attack.value = 0.003; comp.release.value = 0.25;
      // 室内低通
      indoor = ctx.createBiquadFilter();
      indoor.type = 'lowpass';
      indoor.frequency.value = 20000;
      master.connect(comp);
      comp.connect(indoor);
      indoor.connect(ctx.destination);
      // 风：循环噪声 + 带通
      const len = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      const noise = ctx.createBufferSource();
      noise.buffer = buf; noise.loop = true;
      windFilter = ctx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.value = 400;
      windFilter.Q.value = 0.6;
      windGain = ctx.createGain();
      windGain.gain.value = 0.1;
      noise.connect(windFilter); windFilter.connect(windGain); windGain.connect(indoor);
      noise.start();
      wind = noise;
    }

    function resume() { if (ctx && ctx.state === 'suspended') ctx.resume(); }

    // 基础合成件
    // R9 卡顿修复：噪声缓冲池——旧实现每个脚步/枪声/弹着都新建 AudioBuffer 并
    // 逐样本填充（跑步时 ~3 缓冲/秒的分配节拍）。现预生成 6 条原始白噪声，
    // 播放时随机取段 + playbackRate 变化，衰减包络走 GainNode 自动化。
    let noiseBank = null;
    // R10.13 距离声学：远声高频衰减（空气吸收）——muffled 远处的枪声/爆炸
    function distLP(freq, dist) {
      return Math.max(320, Math.min(freq, freq * Math.exp(-dist / 110)));
    }
    function noiseBurst(dur, freq, gain, type = 'lowpass', pan = 0, delay = 0) {
      if (!ctx) return;
      if (!noiseBank) {
        noiseBank = [];
        const len = ctx.sampleRate; // 1s 原始白噪声 ×6
        for (let i = 0; i < 6; i++) {
          const buf = ctx.createBuffer(1, len, ctx.sampleRate);
          const d = buf.getChannelData(0);
          for (let j = 0; j < len; j++) d[j] = Math.random() * 2 - 1;
          noiseBank.push(buf);
        }
      }
      const t0 = ctx.currentTime + delay;
      const durS = Math.max(0.02, Math.min(dur, 1));
      const buf = noiseBank[(Math.random() * noiseBank.length) | 0];
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = 0.85 + Math.random() * 0.3;
      const f = ctx.createBiquadFilter();
      f.type = type; f.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.setValueAtTime(gain, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + durS);
      const p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan));
      src.connect(f); f.connect(g); g.connect(p); p.connect(indoor);
      src.start(t0, Math.random() * (1 - durS), durS);
    }
    function thump(freq, gain, dur, delay = 0, pan = 0) {
      if (!ctx) return;
      const t0 = ctx.currentTime + delay;
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(freq, t0);
      o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * 0.4), t0 + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(gain, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
      const p = ctx.createStereoPanner(); p.pan.value = pan;
      o.connect(g); g.connect(p); p.connect(indoor);
      o.start(t0); o.stop(t0 + dur + 0.05);
    }

    // 声音事件 → 播放（事件总线驱动；AI 与玩家同源）
    function playEvent(sim, ev) {
      if (!ctx) return;
      const pl = sim.player;
      const wx = sim.wx.p;
      const mask = 0.45 + wx.snow * 0.4; // 暴风雪掩蔽：远声更糊
      const relPos = (pos) => {
        const dx = pos[0] - pl.pos[0], dz = pos[2] - pl.pos[2];
        const dist = Math.hypot(dx, dz);
        const ang = Math.atan2(-(dx), -(dz)) - sim.player.yaw;
        return { dist, pan: Math.sin(ang) };
      };
      const indoorFlagNow = playEvent.inFac;
      switch (ev.type) {
        case 'muzzle': {
          // R8：每发随机 pitch/gain ±10%（防止"机关枪"重复感）
          const vr = 0.9 + Math.random() * 0.2;
          const wid = sim.st.player.weapon;
          if (wid === 'sniper') {
            // R12 狙击独立 sonic identity：极强瞬态 + 低频体 + 远距长尾
            noiseBurst(0.06, 4500 * vr, 0.85 * vr, 'highpass');
            noiseBurst(0.22, 600 * vr, 0.6 * vr, 'lowpass');
            thump(55 * vr, 0.7 * vr, 0.35);
            noiseBurst(0.8, 180, 0.25 * vr, 'lowpass', 0, 0.12);
          } else if (wid === 'sg') {
            noiseBurst(0.28, 900 * vr, 0.9 * vr);
            thump(90 * vr, 0.7 * vr, 0.24);
            // 弥散低频尾（大口径特征）
            noiseBurst(0.45, 200, 0.3 * vr, 'lowpass', 0, 0.06);
          } else if (wid === 'smg') {
            noiseBurst(0.12, 1600 * vr, 0.5 * vr);
            thump(140 * vr, 0.35 * vr, 0.1);
          } else {
            noiseBurst(0.18, 1300 * vr, 0.7 * vr);
            thump(110 * vr, 0.5 * vr, 0.16);
            // R10.13 低频冲击层：胸腔感的 sub punch（55Hz 短衰减）
            thump(55 * vr, 0.3 * vr, 0.22);
            // 弹壳落地音（延迟）
            noiseBurst(0.04, 3200, 0.06, 'highpass', (Math.random() - 0.5) * 0.6, 0.35);
          }
          if (!indoorFlagNow) gunTailOutdoor();
          break;
        }
        case 'enemyMuzzle': {
          const { dist, pan } = relPos(ev.pos);
          const g = Math.max(0.02, 0.5 * Math.pow(0.5, dist / 60));
          noiseBurst(0.2, distLP(700 + 300 * Math.random(), dist), g * mask * 0.9, 'lowpass', pan, dist / 340);
          thump(80, g * 0.5 * mask, 0.2, dist / 340, pan);
          break;
        }
        case 'impact': {
          const { dist, pan } = relPos(ev.point);
          const g = Math.max(0.01, 0.3 * Math.pow(0.5, dist / 30));
          if (ev.kind === 'terrain') {
            // 雪地闷响（低频 + 中频搓雪）
            noiseBurst(0.12, 500, g * 0.7, 'lowpass', pan);
            thump(130, g * 0.25, 0.08, 0, pan);
          } else {
            // 硬表面清脆（高频弹片声）
            noiseBurst(0.06, 2800 + Math.random() * 800, g, 'highpass', pan);
            thump(380, g * 0.2, 0.04, 0, pan);
          }
          break;
        }
        case 'grenadeExplode': {
          // R9.4：爆炸 = 低频冲击 + 主爆 + 碎屑尾（距离衰减 + 暴雪掩蔽）
          const { dist, pan } = relPos(ev.point);
          const g = Math.max(0.12, 1.0 * Math.pow(0.5, dist / 90)) * mask;
          noiseBurst(0.7, 300, g, 'lowpass', pan, dist / 340);
          noiseBurst(0.4, 90, g * 0.8, 'lowpass', pan, dist / 340 + 0.02);
          thump(46, g * 0.9, 0.5, dist / 340, pan);
          noiseBurst(0.9, 1200, g * 0.25, 'highpass', pan, dist / 340 + 0.05);
          break;
        }
        case 'grenadeThrow': {
          noiseBurst(0.05, 2400, 0.12, 'highpass'); // 拉栓/引信咔哒
          break;
        }
        case 'playerHurt': {
          thump(60, 0.5, 0.3);
          noiseBurst(0.15, 500, 0.35);
          break;
        }
        case 'hitEnemy': {
          noiseBurst(0.05, 3000, 0.25, 'highpass');
          thump(200, 0.15, 0.05);
          break;
        }
        case 'reloadStart': {
        // R8：换弹开始（弹匣退出声）
        const vr = 0.9 + Math.random() * 0.2;
        noiseBurst(0.08, 1000 * vr, 0.22, 'bandpass', 0);
        thump(280 * vr, 0.12, 0.06);
        break;
      }
      case 'reloadDone': {
        // R8：换弹完成（弹匣插入 + 拉栓）
        const vr2 = 0.9 + Math.random() * 0.2;
        noiseBurst(0.05, 1600 * vr2, 0.25, 'bandpass');
        thump(320 * vr2, 0.15, 0.05);
        noiseBurst(0.04, 2800, 0.18, 'highpass', 0, 0.08); // 拉栓
        break;
      }
        case 'door': {
          const { dist, pan } = relPos(ev.pos ?? [300, 0, -31]);
          const g = 0.3 * Math.pow(0.5, dist / 20);
          // 铰链吱呀（频率缓升）+ 关门闷响
          noiseBurst(0.35, 250 + Math.random() * 100, g * 0.8, 'bandpass', pan);
          thump(55, g * 0.5, 0.25, 0, pan);
          noiseBurst(0.06, 800, g * 0.3, 'bandpass', pan, 0.25); // 门闩
          break;
        }
        case 'med': noiseBurst(0.2, 800, 0.2); break;
        case 'pickup': thump(500, 0.12, 0.1); noiseBurst(0.08, 2500, 0.15, 'highpass'); break;
        case 'radarOn': thump(220, 0.2, 0.5); noiseBurst(0.4, 1200, 0.15); break;
        case 'powerOn': thump(60, 0.4, 0.8); noiseBurst(0.5, 400, 0.25); break;
        case 'casing': noiseBurst(0.03, 4000, 0.08, 'highpass'); break;
        case 'missionDone': {
          // 任务完成：上行双音
          thump(440, 0.15, 0.15); thump(660, 0.12, 0.2, 0.12);
          noiseBurst(0.1, 2000, 0.08, 'highpass', 0, 0.12);
          break;
        }
        case 'missionUnlocked': {
          // 新任务：中频提示
          thump(330, 0.1, 0.12); noiseBurst(0.06, 1500, 0.06, 'highpass');
          break;
        }
        case 'poiFound': {
          // 发现 POI：柔和单音
          thump(520, 0.08, 0.1);
          break;
        }
        case 'zoneCleared': {
          // 区域肃清：低频释放
          thump(110, 0.25, 0.4);
          noiseBurst(0.2, 800, 0.12, 'lowpass');
          break;
        }
        case 'zoneThreat': {
          // 威胁警报：低频脉冲 ×2
          thump(85, 0.2, 0.15); thump(85, 0.2, 0.15, 0.2);
          break;
        }
        case 'directorWave': {
          // R14 增援逼近：远距低频引擎感（两级下滑脉冲）
          thump(62, 0.35, 0.22); thump(50, 0.45, 0.18, 0.35);
          break;
        }
        case 'alarm': {
          // R22：alarm 事件此前无音频消费（M8 守御/中继守卫来援只弹 toast 无声）。
          // 距离衰减+声像按 emitSound 位置；脉冲 ×3 递进
          const { dist, pan } = relPos(ev.pos);
          const g = Math.max(0, 1 - dist / (ev.r ?? 120)) * 0.4 * (1 - mask * 0.5);
          if (g > 0.01) {
            for (let i = 0; i < 3; i++) {
              thump(96, g, 0.22, 0.28 * i, pan);  // (freq, gain, dur, delay, pan)
            }
            noiseBurst(0.3, 500, g * 0.4, 'lowpass', pan);
          }
          break;
        }
      }
    }

    // ===== R8 音效升级 =====

    // 脚步面分类（snow = 柔雪搓响 / metal = 硬金属 / rock = 碎石）
    function footstep(run, surf) {
      const vr = 0.85 + Math.random() * 0.3; // 每步随机变化
      if (surf === 1) {
        // 冰面：更脆更高频
        noiseBurst(run ? 0.07 : 0.09, (900 + Math.random() * 400) * vr, (run ? 0.14 : 0.08) * vr, 'highpass');
        thump(320 * vr, 0.06, 0.04);
      } else if (surf === 2) {
        // 岩石：碎石感
        noiseBurst(run ? 0.08 : 0.1, (700 + Math.random() * 350) * vr, (run ? 0.14 : 0.08) * vr, 'bandpass');
      } else {
        // 雪：柔和搓响（默认）
        noiseBurst(run ? 0.09 : 0.13, (450 + Math.random() * 250) * vr, (run ? 0.15 : 0.09) * vr, 'lowpass');
      }
    }

    // 敌方脚步（近距离探测式——每帧由主循环调用）
    let enemyStepAcc = 0;
    function enemyFootsteps(sim, dt) {
      if (!ctx) return;
      enemyStepAcc += dt;
      if (enemyStepAcc < 0.25) return; // 4/s 探测频率
      enemyStepAcc = 0;
      const pl = sim.player;
      for (const e of sim.enemies) {
        if (!e.alive || e.state === 'patrol' || e.state === 'dormant') continue;
        if (!(e.moving > 0.5)) continue;
        const d = Math.hypot(e.pos[0] - pl.pos[0], e.pos[2] - pl.pos[2]);
        if (d > 18) continue;
        // 方位
        const dx = e.pos[0] - pl.pos[0], dz = e.pos[2] - pl.pos[2];
        const pan = Math.max(-1, Math.min(1, Math.sin(Math.atan2(-dx, -dz) - pl.yaw)));
        const g = Math.max(0.02, 0.12 * Math.pow(0.5, d / 8));
        // 敌人在 K-7 内（金属地板）vs 室外（雪地）
        const isIndoors = Math.abs(e.pos[0] - 300) < 10.2 && e.pos[2] > -38.3 && e.pos[2] < -25.6; // R9.5 坐标修正
        if (isIndoors) {
          noiseBurst(0.06, (1200 + Math.random() * 400), g, 'highpass', pan);
          thump(280, g * 0.4, 0.04, 0, pan);
        } else {
          noiseBurst(0.1, (400 + Math.random() * 200), g, 'lowpass', pan);
        }
        break; // 每次只播一个最近的
      }
    }

    // 室内混响（简单延迟反馈）
    let reverbDelay = null, reverbGain = null, reverbWet = null;
    function setReverb(enabled) {
      if (!ctx) return;
      if (enabled && !reverbDelay) {
        reverbDelay = ctx.createDelay(0.15);
        reverbDelay.delayTime.value = 0.09;
        reverbGain = ctx.createGain();
        reverbGain.gain.value = 0.18;
        reverbWet = ctx.createGain();
        reverbWet.gain.value = 0;
        indoor.connect(reverbDelay);
        reverbDelay.connect(reverbGain);
        reverbGain.connect(reverbDelay); // 反馈
        reverbGain.connect(reverbWet);
        reverbWet.connect(ctx.destination);
      }
      if (reverbWet) {
        reverbWet.gain.value += ((enabled ? 0.3 : 0) - reverbWet.gain.value) * 0.1;
      }
    }

    // 风阵风层（第二层高频抖动）
    let gustGain = null, gustFilter = null;
    function initGust() {
      if (!ctx || gustGain) return;
      const len = ctx.sampleRate * 3;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.sin(Math.PI * i / len);
      const src = ctx.createBufferSource();
      src.buffer = buf; src.loop = true;
      gustFilter = ctx.createBiquadFilter();
      gustFilter.type = 'bandpass';
      gustFilter.frequency.value = 1200;
      gustFilter.Q.value = 0.8;
      gustGain = ctx.createGain();
      gustGain.gain.value = 0;
      src.connect(gustFilter); gustFilter.connect(gustGain); gustGain.connect(indoor);
      src.start();
      // 阵风 LFO
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.13; // ~8s 周期
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 0.06;
      lfo.connect(lfoGain); lfoGain.connect(gustGain.gain);
      lfo.start();
    }

    // R10.13 自适应环境音乐：探索冷 pad / 战斗脉冲 / 暴雪嚎鸣——增益交叉渐变
    let ambient = null, padGain = null, pulseGain = null, howlGain = null, howlFilter = null, ambState = '';
    function initAmbient() {
      if (ambient || !ctx) return;
      ambient = ctx.createGain(); ambient.gain.value = 1; ambient.connect(indoor);
      // 探索 pad：双低频失谐正弦 + 慢低通
      padGain = ctx.createGain(); padGain.gain.value = 0;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 260;
      const o1 = ctx.createOscillator(); o1.type = 'sine'; o1.frequency.value = 55;
      const o2 = ctx.createOscillator(); o2.type = 'triangle'; o2.frequency.value = 110.3;
      const o3 = ctx.createOscillator(); o3.type = 'sine'; o3.frequency.value = 82.4;
      const og = ctx.createGain(); og.gain.value = 0.5;
      o1.connect(og); o2.connect(og); o3.connect(og);
      og.connect(lp); lp.connect(padGain); padGain.connect(ambient);
      o1.start(); o2.start(); o3.start();
      // 战斗脉冲：LFO 驱动的低频方波脉动——两级结构（LFO 调制摆幅级 0..1，
      // 音量级另设本底；避免 LFO 直连音量参数导致停战时负增益震荡）
      pulseGain = ctx.createGain(); pulseGain.gain.value = 0;
      const po = ctx.createOscillator(); po.type = 'square'; po.frequency.value = 61.7;
      const pLP = ctx.createBiquadFilter(); pLP.type = 'lowpass'; pLP.frequency.value = 180;
      const pSwing = ctx.createGain(); pSwing.gain.value = 0.5;
      const pLFO = ctx.createOscillator(); pLFO.type = 'sine'; pLFO.frequency.value = 1.25;
      const pLG = ctx.createGain(); pLG.gain.value = 0.5;
      pLFO.connect(pLG); pLG.connect(pSwing.gain);
      po.connect(pLP); pLP.connect(pSwing); pSwing.connect(pulseGain); pulseGain.connect(ambient);
      po.start(); pLFO.start();
      // 暴雪嚎鸣：带通噪声中心频率慢扫
      howlGain = ctx.createGain(); howlGain.gain.value = 0;
      const hBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const hd = hBuf.getChannelData(0);
      for (let i = 0; i < hd.length; i++) hd[i] = Math.random() * 2 - 1;
      const hSrc = ctx.createBufferSource(); hSrc.buffer = hBuf; hSrc.loop = true;
      howlFilter = ctx.createBiquadFilter(); howlFilter.type = 'bandpass'; howlFilter.Q.value = 8;
      howlFilter.frequency.value = 700;
      const hLFO = ctx.createOscillator(); hLFO.type = 'sine'; hLFO.frequency.value = 0.07;
      const hLG = ctx.createGain(); hLG.gain.value = 380;
      hLFO.connect(hLG); hLG.connect(howlFilter.frequency);
      hSrc.connect(howlFilter); howlFilter.connect(howlGain); howlGain.connect(ambient);
      hSrc.start(); hLFO.start();
    }
    function setAmbient(combat, storm, sled) {
      if (!padGain) return;
      const t = ctx.currentTime;
      const st2 = (combat ? 'C' : '') + (storm ? 'S' : '') + (sled ? 'D' : '');
      if (st2 === ambState) return;
      ambState = st2;
      const set = (g, v) => g.gain.setTargetAtTime(v, t, 1.8);
      // 探索 pad 常驻；战斗/滑行时压低让位
      set(padGain, combat ? 0.018 : sled ? 0.012 : 0.05);
      set(pulseGain, combat ? 0.028 : 0);
      set(howlGain, storm ? 0.05 : 0);
    }
    function updateWeather(p, indoorFlag, dt, powered) {
      updateFacilityAmbience(indoorFlag, !!powered, dt);
      if (!ctx) return;
      const windTarget = 0.04 + p.wind * 0.22;
      windGain.gain.value += (windTarget - windGain.gain.value) * Math.min(1, dt * 2);
      windFilter.frequency.value = 300 + p.wind * 700 + p.snow * 300;
      // R12 threshold hero transition：室内低通渐变（瞬切=像换场景；渐变=走进来）
      const targetLP = indoorFlag ? 900 : 20000;
      indoor.frequency.value += (targetLP - indoor.frequency.value) * Math.min(1, dt * 3);
      // R8：阵风层（暴风雪时更明显）
      initGust();
      initAmbient();
      if (gustGain) gustGain.gain.value = Math.max(gustGain.gain.value, p.wind * 0.08);
      if (gustFilter) gustFilter.frequency.value = 800 + p.wind * 800;
      // R10.13 风雪嚎鸣量随雪强渐入（setAmbient 只管开关，这里管强度）
      if (howlGain) howlGain.gain.value = Math.min(howlGain.gain.value + 0.0004, p.snow * 0.05 + 0.004);
      // R8：室内混响
      setReverb(indoorFlag);
    }

    function isRunning() { return ctx && ctx.state === 'running'; }
    // ---- R9.9 VS：设施室内机械层（通风低鸣 + 变压器嗡声，供电后增强）----
    let facHumGain = null, facHumOsc = null, facHumOsc2 = null, facNoise = null, facNoiseF = null;
    function ensureFacHum() {
      if (facHumGain || !ctx) return;
      facHumGain = ctx.createGain(); facHumGain.gain.value = 0;
      facHumGain.connect(master);
      facHumOsc = ctx.createOscillator(); facHumOsc.type = 'sine'; facHumOsc.frequency.value = 100;
      const g1 = ctx.createGain(); g1.gain.value = 0.5; facHumOsc.connect(g1); g1.connect(facHumGain);
      facHumOsc2 = ctx.createOscillator(); facHumOsc2.type = 'sine'; facHumOsc2.frequency.value = 149.7;
      const g2 = ctx.createGain(); g2.gain.value = 0.22; facHumOsc2.connect(g2); g2.connect(facHumGain);
      facNoiseF = ctx.createBiquadFilter(); facNoiseF.type = 'lowpass'; facNoiseF.frequency.value = 220; facNoiseF.Q.value = 0.4;
      facNoise = ctx.createBufferSource();
      const nb = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const nd = nb.getChannelData(0);
      for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
      facNoise.buffer = nb; facNoise.loop = true;
      const ng = ctx.createGain(); ng.gain.value = 0.35;
      facNoise.connect(facNoiseF); facNoiseF.connect(ng); ng.connect(facHumGain);
      facHumOsc.start(); facHumOsc2.start(); facNoise.start();
    }
    function updateFacilityAmbience(inFac, powered, dt) {
      if (!ctx) return;
      ensureFacHum();
      const want = inFac ? (powered ? 0.055 : 0.038) : 0;
      facHumGain.gain.value += (want - facHumGain.gain.value) * Math.min(1, dt * 2.2);
      if (facHumOsc) facHumOsc.frequency.value = powered ? 100 : 89;
      if (facHumOsc2) facHumOsc2.frequency.value = powered ? 149.7 : 132;
      if (facNoiseF) facNoiseF.frequency.value = powered ? 260 : 190;
    }
    // ---- 枪声室内/室外尾音分化（outdoor: 单次 slap-back 回声；indoor: 既有混响）----
    let outTail = null;
    function gunTailOutdoor() {
      if (!ctx) return;
      if (!outTail) {
        outTail = ctx.createDelay(0.6); outTail.delayTime.value = 0.19;
        const fb = ctx.createGain(); fb.gain.value = 0.22;
        const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900;
        outTail.connect(lp); lp.connect(fb); fb.connect(outTail); fb.connect(master);
      }
      const pulse = ctx.createGain(); pulse.gain.value = 1;
      pulse.connect(outTail);
      const t = ctx.currentTime;
      pulse.gain.setValueAtTime(0.32, t + 0.19);
      pulse.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
      setTimeout(() => { try { pulse.disconnect(); } catch {} }, 700);
    }

    function detailed() {
      if (!ctx) return { created: false };
      return {
        created: true, state: ctx.state, sampleRate: ctx.sampleRate,
        masterGain: master?.gain.value, wind: !!wind, windGain: windGain?.gain.value,
        currentTime: +ctx.currentTime.toFixed(2),
      };
    }

    // R7 PHASE 8：受击方向闷响（sector 0=正后，随扇区声像偏移）
    function damageThud(sector) {
      if (!ctx) return;
      const rad = ((sector ?? 0) * 45 + 180) * Math.PI / 180;
      const pan = Math.max(-1, Math.min(1, -Math.sin(rad)));
      thump(70, 0.55, 0.25, 0, pan);
      noiseBurst(0.18, 420, 0.4, 'lowpass', pan);
    }
    // R7 PHASE 9：命中敌人的方位闷响
    function enemyHit(pl, point) {
      if (!ctx || !pl) return;
      const dx = point[0] - pl.pos[0], dz = point[2] - pl.pos[2];
      const pan = Math.max(-1, Math.min(1, Math.sin(Math.atan2(-dx, -dz) - pl.yaw)));
      thump(190, 0.35, 0.07, 0, pan);
      noiseBurst(0.06, 800, 0.3, 'lowpass', pan);
    }
    // ===== AAA 手感层 =====
    // 低血心跳（lub-dub 双峰，sev 0..1 越低血越重越急）
    function heartbeat(sev) {
      thump(50, 0.22 + sev * 0.3, 0.15);
      thump(42, 0.16 + sev * 0.24, 0.13, 0.17);
    }
    // 弹壳落地金属叮（近距离可闻，每跳随机音高）
    function casingPing(pan, dist) {
      const g = Math.max(0.012, 0.13 * Math.pow(0.5, dist / 8));
      thump(4200 + Math.random() * 800, g, 0.05, 0, pan);
      thump(6300 + Math.random() * 900, g * 0.55, 0.032, 0.006, pan);
      noiseBurst(0.02, 5200, g * 0.7, 'highpass', pan);
    }
    // 击杀确认（克制：低频点击 + 两音上行）
    function killTone() {
      thump(230, 0.14, 0.05);
      thump(340, 0.12, 0.055, 0.07);
    }
    // 敌人无线电 bark：发送噪声点击 + 锯齿波咕哝人声 + 松开点击（零采样）
    function barkVoice(pan) {
      if (!ctx) return;
      noiseBurst(0.04, 2100, 0.09, 'bandpass', pan); // PTT 按下
      const n = 3 + (Math.random() * 3 | 0);
      for (let i = 0; i < n; i++) {
        const t0 = ctx.currentTime + 0.07 + i * (0.085 + Math.random() * 0.03);
        const f = 92 + Math.random() * 46;
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(f, t0);
        o.frequency.exponentialRampToValueAtTime(f * 0.82, t0 + 0.07);
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass'; bp.frequency.value = 760; bp.Q.value = 1.1;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.055, t0);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.075);
        const p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan));
        o.connect(bp); bp.connect(g); g.connect(p); p.connect(indoor);
        o.start(t0); o.stop(t0 + 0.1);
      }
      noiseBurst(0.03, 2400, 0.05, 'bandpass', pan, 0.1 + n * 0.085); // PTT 松开
    }
    playEvent.inFac = false; // main 每帧同步
    function slide(pan = 0) {  // R10.9 雪橇滑行：低频擦雪噪声
      noiseBurst(0.3, 340, 0.14, 'lowpass', pan);
    }
    return { start, resume, playEvent, footstep, updateWeather, isRunning, detailed, damageThud, enemyHit, enemyFootsteps, heartbeat, casingPing, killTone, barkVoice, updateFacilityAmbience, slide, setAmbient };
  }

  WNR.audio = { create };
})();
