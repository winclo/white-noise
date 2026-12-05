// ============================================================
// WN.R.hud — HUD（准星/生命/弹药/罗盘/天气/任务/提示/伤害方向/F3）
// 全部数据派生自权威状态，无平行真值
// ============================================================
(function () {
  'use strict';
  const WNR = (globalThis.WN.R = globalThis.WN.R || {});

  const $ = (id) => document.getElementById(id);

  function create() {
    const els = {
      crosshair: $('crosshair'), hp: $('hp-fill'), hpText: $('hp-text'),
      ammo: $('ammo'), weapon: $('weapon'), meds: $('meds'),
      compass: $('compass'), weather: $('weather'), missions: $('missions'),
      objective: $('objective'), hint: $('hint'),
      prompt: $('prompt'), toasts: $('toasts'), vignette: $('vignette'),
      debug: $('debug'), death: $('death'), interact: $('interact-box'),
      lamp: $('lamp'), map: $('map-wrap'), mapCanvas: $('map-canvas'),
      forecast: $('forecast'), hitmark: $('hitmark'),
      objMarker: $('obj-marker'), objDist: document.querySelector('#obj-marker .dist'),
      status: $('status'),
    };
    let toastQ = [];
    let mapOpen = false;
    // R10.9 狙击镜 overlay：黑色环形遮罩 + 十字线（纯 DOM/CSS，零 draw call）
    const scopeEl = document.createElement('div');
    scopeEl.id = 'scope-overlay';
    // R14.2 评审修复：①遮罩全不透明（0.97 时 HUD/横幅 3% 透出鬼影）
    // ②十字线裁剪进镜圆（旧 left:0;right:0 全屏线在镜外呈灰线贯穿到边）
    scopeEl.style.cssText = 'position:fixed;inset:0;z-index:30;display:none;pointer-events:none;' +
      'background:radial-gradient(circle at 50% 50%, transparent 0 33.6vmin, #000 34.3vmin)';
    scopeEl.innerHTML = '<div style="position:absolute;left:50%;top:50%;width:68vmin;height:68vmin;transform:translate(-50%,-50%);border-radius:50%;box-shadow:inset 0 0 60px rgba(0,0,0,0.85), inset 0 0 8px rgba(120,180,255,0.18)"></div>' +
      '<div style="position:absolute;left:50%;top:50%;width:67vmin;height:67vmin;transform:translate(-50%,-50%);border-radius:50%;overflow:hidden">' +
        '<div style="position:absolute;left:0;right:0;top:50%;height:1px;background:rgba(20,24,26,0.85)"></div>' +
        '<div style="position:absolute;top:0;bottom:0;left:50%;width:1px;background:rgba(20,24,26,0.85)"></div>' +
      '</div>' +
      '<div style="position:absolute;left:50%;top:50%;width:12px;height:1px;transform:translate(-50%,-50%);background:rgba(180,20,16,0.9)"></div>' +
      '<div style="position:absolute;left:50%;top:50%;width:1px;height:12px;transform:translate(-50%,-50%);background:rgba(180,20,16,0.9)"></div>';
    document.body.appendChild(scopeEl);
    let scoped = false;
    function setScope(on) {
      if (on === scoped) return;
      scoped = on;
      scopeEl.style.display = on ? 'block' : 'none';
      els.crosshair.style.display = on ? 'none' : '';
    }
    const names = { ar: 'AR-7 风暴', smg: 'VX-9 短刃', sg: 'M-破冰 12', sniper: 'LR-9 长夜' };

    // R9.5：toast 上限 3 条（超出最旧立即淡出）+ 同文 2s 内合并计数——
    // 击杀掉落必掉化后，战斗中'缴获'刷屏会盖住战斗画面（评审实测 11 条叠框）
    let toastLast = { text: '', n: 0, t: 0 };
    function toast(text, good) {
      const now = performance.now();
      if (text === toastLast.text && now - toastLast.t < 2000) {
        toastLast.n++;
        toastLast.t = now;
        const first = els.toasts.firstChild;
        if (first) first.textContent = toastLast.n > 1 ? `${text} ×${toastLast.n}` : text;
        return;
      }
      toastLast = { text, n: 1, t: now };
      const div = document.createElement('div');
      div.className = 'toast' + (good ? ' good' : '');
      div.textContent = text;
      els.toasts.appendChild(div);
      while (els.toasts.children.length > 3) els.toasts.firstChild.remove();
      setTimeout(() => { div.style.opacity = '0'; }, 3400);
      setTimeout(() => div.remove(), 3900);
    }

    function compassTick(sim) {
      // 罗盘：已发现地标按方位标注
      const st = sim.st;
      const W = 320, H = 26;
      const ctx = els.compass.getContext('2d');
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = 'rgba(10,14,18,0.55)';
      ctx.fillRect(0, 0, W, H);
      const yaw = sim.viewYaw;
      ctx.font = '10px monospace';
      ctx.textAlign = 'center';
      const dirNames = [['N', 0], ['NE', -Math.PI / 4], ['E', -Math.PI / 2], ['SE', -3 * Math.PI / 4], ['S', Math.PI], ['SW', 3 * Math.PI / 4], ['W', Math.PI / 2], ['NW', Math.PI / 4]];
      for (const [nm, ang] of dirNames) {
        let d = ang - yaw;
        while (d > Math.PI) d -= 2 * Math.PI;
        while (d < -Math.PI) d += 2 * Math.PI;
        const x = W / 2 + d / (Math.PI / 2) * (W / 2);
        if (x < -20 || x > W + 20) continue;
        ctx.fillStyle = nm.length === 1 ? '#dfe8ee' : '#7d8f9a';
        ctx.fillText(nm, x, 12);
      }
      for (const poi of sim.wd.pois) {
        if (!st.intel.pois.includes(poi.id) || !poi.landmark) continue;
        const ang = Math.atan2(-(poi.x - sim.player.pos[0]), -(poi.z - sim.player.pos[2]));
        let d = ang - yaw;
        while (d > Math.PI) d -= 2 * Math.PI;
        while (d < -Math.PI) d += 2 * Math.PI;
        const x = W / 2 + d / (Math.PI / 2) * (W / 2);
        if (x < 6 || x > W - 6) continue;
        ctx.fillStyle = '#ffc46b';
        ctx.fillRect(x - 1, 15, 2, 6);
      }
      ctx.fillStyle = '#ffc46b';
      ctx.fillRect(W / 2 - 1, 2, 2, 5);
      // R8 PHASE 3：当前任务目标方位标记（青色菱形）
      const tgt = WN.Missions.objectiveTarget && WN.Missions.objectiveTarget(st, sim);
      if (tgt) {
        const ang = Math.atan2(-(tgt.x - sim.player.pos[0]), -(tgt.z - sim.player.pos[2]));
        let d = ang - yaw;
        while (d > Math.PI) d -= 2 * Math.PI;
        while (d < -Math.PI) d += 2 * Math.PI;
        const x = W / 2 + d / (Math.PI / 2) * (W / 2);
        const cx2 = Math.max(6, Math.min(W - 6, x));
        ctx.fillStyle = '#7fd8ff';
        ctx.beginPath();
        ctx.moveTo(cx2, 16); ctx.lineTo(cx2 + 4, 20); ctx.lineTo(cx2, 24); ctx.lineTo(cx2 - 4, 20);
        ctx.closePath(); ctx.fill();
      }
    }
    // R8 PHASE 3：当前目标文字行（含距离——大地图导航指引）
    function objectiveLine(sim) {
      if (!els.objective) return;
      const tgt = WN.Missions.objectiveTarget ? WN.Missions.objectiveTarget(sim.st, sim) : null;
      if (!tgt) { els.objective.textContent = ''; return; }
      const d = Math.hypot(tgt.x - sim.player.pos[0], tgt.z - sim.player.pos[2]) | 0;
      els.objective.textContent = '◆ ' + tgt.text + ' · ' + d + 'm';
    }
    // R8+：屏幕空间目标标记（main 投影后传入屏幕坐标；null = 隐藏）
    function objectiveMarker(m) {
      const el = els.objMarker;
      if (!el) return;
      if (!m) { el.style.display = 'none'; return; }
      el.style.display = 'block';
      el.style.left = m.x + 'px';
      el.style.top = m.y + 'px';
      el.classList.toggle('edge', !!m.edge);
      if (els.objDist) els.objDist.textContent = m.dist + 'm';
    }
    // R8 PHASE 2：一次性 contextual hint（4s 渐隐）
    let hintT = 0;
    function hint(text) {
      if (!els.hint) return;
      els.hint.textContent = text;
      els.hint.classList.add('show');
      hintT = 4;
    }
    function tickHint(dt) {
      if (hintT > 0) { hintT -= dt; if (hintT <= 0) els.hint?.classList.remove('show'); }
    }
    function showEnding(kind) {
      const b = document.getElementById('ending-banner');
      if (!b) return;
      const title = b.querySelector('.eb-title'), sub = b.querySelector('.eb-sub');
      if (kind === 2) {
        title.textContent = '归 航 信 号';
        sub.textContent = '第二章 · 归航信号 完 —— 老陈的频道还在响 · 感谢调查';
      } else if (kind === 3) {
        title.textContent = '白 噪 已 静';
        sub.textContent = '第三章 · 黑太阳 完 —— 但应答里有个死人的声音 · 感谢调查';
      } else if (kind === 6) {
        title.textContent = '静 默';
        sub.textContent = '第六章 · 最后的静默 完 —— 三十项任务完成，调查记录已带回';
      } else {
        title.textContent = '信 号 已 归 档';
        sub.textContent = '主线完成 · 撤离窗口开启 · 感谢调查';
      }
      b.classList.add('show');
    }

    function missionText(sim) {
      const c = WN.Missions.current(sim.st);
      if (!c) return '<div class="chap">六章战役完成</div><b>静默广播</b><div>记录已带回 · 可继续探索</div>';
      const ch = WN.Campaign.CHAPTERS[c.def.chapter - 1];
      const rows = c.def.steps.filter(o => !sim.st.campaign.steps[o.key]?.done).slice(0, 2);
      const target = WN.Missions.objectiveTarget(sim.st, sim);
      return `<div class="chap">第 ${ch.id} 章 / ${ch.title} · ${c.def.order % 5 + 1}/5</div><div class="mission"><b>${c.def.title}</b><div class="obj">◆ ${target.text}</div>${rows[1] ? `<div class="obj" style="opacity:.5">随后：${rows[1].text}</div>` : ''}</div>${c.def.stealth ? '<small>静默奖励：不开火、关闭手电、步行避开警戒。警报后仍可完成。</small><br>' : ''}<small>J / M · 路线与调查记录</small>`;
    }

    let helpOpen = false;
    function toggleHelp() {
      helpOpen = !helpOpen;
      document.getElementById('help')?.classList.toggle('show', helpOpen);
    }

    let lastHp = 100, dmgAngle = 0, dmgT = 0;
    function update(sim, inp, dt, spreadDeg, fpsInfo) {
      const st = sim.st;
      const pl = sim.player;
      // 准星（随散布张开）
      const gap = 6 + Math.min(30, spreadDeg * 9);
      els.crosshair.style.setProperty('--gap', gap + 'px');
      els.crosshair.style.opacity = inp.ads ? 0.55 : 0.9;
      // 生命
      const hp = Math.max(0, Math.round(pl.hp));
      els.hp.style.width = hp + '%';
      els.hp.style.background = hp > 55 ? '#8fbf8f' : hp > 25 ? '#d8b25a' : '#c05050';
      els.hp.classList.toggle('warn', hp <= 55 && hp > 25);
      els.hp.classList.toggle('crit', hp <= 25);
      els.hpText.textContent = hp;
      const statusEl = els.status;
      statusEl?.classList.toggle('warn', hp <= 55 && hp > 25);
      statusEl?.classList.toggle('crit', hp <= 25);
      if (hp < lastHp) { dmgT = 0.9; els.vignette.classList.add('hurt'); }
      if (hp <= 0) els.vignette.classList.add('hurt');
      else els.vignette.classList.toggle('hurt', hp < 35);
      lastHp = hp;
      // 弹药/武器/医疗
      const wid = st.player.weapon;
      const ws = sim.weapons[wid];
      const gN = st.player.ammo.grenade ?? 0;
      // R9.8：手雷计数独立样式+明确文字（旧 G×n 被误读为弹夹数）
      const magNow = st.player.mag[wid] ?? 0, magFull = WN.State.MAGS[wid] ?? 30;
      const ammoCls = magNow === 0 ? 'crit' : magNow <= magFull * 0.25 ? 'low' : '';
      els.ammo.innerHTML = (ws.reloading > 0 ? '装填中…' : `${magNow} <i>/</i> ${st.player.ammo[WN.State.AMMO_OF[wid]] ?? 0}`) + (gN > 0 ? ` <span class="nade">手雷 ×${gN}</span>` : '');
      els.ammo.classList.toggle('low', ammoCls === 'low');
      els.ammo.classList.toggle('crit', ammoCls === 'crit');
      // 槽位号随显示（切枪可感知：按 1/2/3 对应已持有槽位）
      const slot = st.player.weapons.indexOf(wid) + 1;
      els.weapon.textContent = (slot > 0 ? `[${slot}] ` : '') + (names[wid] ?? wid);
      els.meds.textContent = `医疗包 ×${st.player.meds}`;
      els.lamp.style.opacity = st.player.flashlight ? 1 : 0.25;
      // 罗盘
      compassTick(sim);
      // 天气/预报
      const wx = sim.wx;
      const NAMES = { CLEAR: '晴冷', LIGHT: '轻雪', BLIZZARD: '暴风雪' };
      let wxText = `${NAMES[wx.cur]}`;
      if (WN.State.Q.forecastAvailable(st)) {
        const mm = Math.max(0, Math.ceil(wx.etaMin));
        wxText += ` → ${NAMES[wx.next]} · ${mm} 分钟`;
        els.forecast.textContent = '📡 哨兵雷达在线';
      } else {
        wxText += ` → ???`;
        els.forecast.textContent = '📡 雷达离线 —— 恢复哨兵雷达站以获取天气预报';
      }
      els.weather.textContent = wxText;
      // 任务
      els.missions.innerHTML = missionText(sim);
      // 交互提示
      const prompt = WN.Interact.promptText(sim, sim.prompt);
      els.prompt.textContent = prompt ?? '';
      els.interact.style.display = prompt ? 'block' : 'none';
      // 死亡
      els.death.style.display = pl.dead ? 'flex' : 'none';
      // F3
      if (els.debug.style.display === 'block') {
        const eInfos = sim.enemies.filter(e => e.alive).map(e => `${e.id}:${e.state}@${Math.hypot(e.pos[0] - pl.pos[0], e.pos[2] - pl.pos[2]).toFixed(0)}`).join(' ');
        els.debug.innerHTML =
          `FPS ${fpsInfo.fps} · draw ${fpsInfo.calls} · tris ${(fpsInfo.tris / 1000).toFixed(0)}k<br>` +
          `pos ${pl.pos[0].toFixed(0)},${pl.pos[2].toFixed(0)} · zone ${WN.Zones.hostilesAlive ? '' : ''}${sim.zoneOf?.(pl.pos) ?? ''}<br>` +
          `t=${Math.floor(st.tMin / 60)}日${Math.floor(st.tMin % 60) % 60}分 · weather ${wx.cur} seg${wx.segIdx}<br>` +
          `enemies: ${eInfos}`;
      }
    }

    let hitT = 0;
    // AAA：击杀确认（琥珀菱形标记，0.55s 收缩淡出）
    let killT = 0;
    function killConfirm() {
      const el = document.getElementById('killmark');
      if (!el) return;
      el.classList.add('show');
      killT = 0.55;
    }
    function tickKill(dt) {
      if (killT > 0) { killT -= dt; if (killT <= 0) document.getElementById('killmark')?.classList.remove('show'); }
    }
    // AAA：敌方无线电字幕（底部居中，3s 渐隐）
    let subT = 0;
    function subtitle(name, line) {
      const el = document.getElementById('subtitle');
      if (!el) return;
      el.innerHTML = `<b>${name}</b>「${line}」`;
      el.classList.add('show');
      subT = 3.0;
    }
    function tickSubtitle(dt) {
      if (subT > 0) { subT -= dt; if (subT <= 0) document.getElementById('subtitle')?.classList.remove('show'); }
    }

    // R7 PHASE 8：受击方向楔形（sector 0=正后，每档 45°；0.5s 渐隐）
    let dmgDirT = 0;
    function damageDirection(sector) {
      const el = document.getElementById('dmgdir');
      if (!el) return;
      // 屏幕旋转角：sector 0=后方=0deg，1=右后=45deg … 4=正前=180deg
      const deg = ((sector ?? 0) * 45 + 180) % 360;
      el.style.transform = `rotate(${deg}deg)`;
      el.classList.add('show');
      dmgDirT = 0.5;
    }
    function tickDmgDir(dt) {
      if (dmgDirT > 0) { dmgDirT -= dt; if (dmgDirT <= 0) document.getElementById('dmgdir')?.classList.remove('show'); }
    }

    function hit(head) {
      hitT = 0.18;
      els.hitmark.style.borderColor = head ? '#ffd24a' : '#e8f0f4';
      els.hitmark.style.opacity = '1';
      els.hitmark.style.transform = 'translate(-50%,-50%) rotate(45deg) scale(' + (head ? 1.25 : 1) + ')';
    }
    function tickHit(dt) {
      if (hitT > 0) { hitT -= dt; if (hitT <= 0) els.hitmark.style.opacity = '0'; }
    }
    function toggleMap(force) {
      mapOpen = force ?? !mapOpen;
      els.map.style.display = mapOpen ? 'flex' : 'none'; // flex：地图画布居中（block 会顶到左上角）
      return mapOpen;
    }

    return { els, toast, update, hit, tickHit, toggleMap, mapOpen: () => mapOpen, damageDirection, tickDmgDir, hint, tickHint, objectiveLine, objectiveMarker, showEnding, killConfirm, tickKill, subtitle, tickSubtitle, setScope, toggleHelp, get dmgT() { return dmgT; } };
  }

  WNR.hud = { create };
})();
