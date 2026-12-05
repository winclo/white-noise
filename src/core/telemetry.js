// ============================================================
// WN.Telemetry — 战斗遥测（R7 PHASE 1）
// 目的：回答"为什么死/为什么赢"——感知、战术、枪法还是资源管理。
// 记录分两层：
//   rows  — 节流采样（默认 0.1s）：状态快照
//   events— 事件流：PLAYER_SHOT / PLAYER_HIT / PLAYER_HURT / ENEMY_SHOT /
//           ENEMY_HIT / LOS_GAIN / LOS_LOST / COVER_ENTER / COVER_EXIT /
//           RELOAD_START / RELOAD_END / HEAL / ENEMY_FLANK / ENEMY_PUSH / ENEMY_RETREAT
// 遥测是分析侧数据：允许含敌人真值（bot 侧零使用；两套管线互不污染）。
// ============================================================
(function () {
  'use strict';
  const WN = (globalThis.WN = globalThis.WN || {});

  const SAMPLE_DT = 0.1; // 采样间隔（s）

  function bucket(d) {
    return d < 10 ? '<10' : d < 20 ? '10-20' : d < 40 ? '20-40' : d < 60 ? '40-60' : '60+';
  }

  function create(sim) {
    return {
      sim, t0: sim.time, lastSample: -1,
      rows: [], events: [],
      counters: { shotsFired: 0, shotsHit: 0, shotsReceived: 0, reloads: 0, heals: 0 },
      losState: {}, // enemyId → true/false（LOS 变化沿检测）
      coverState: false,
    };
  }

  function event(rec, type, data = {}) {
    rec.events.push({ t: +rec.sim.time.toFixed(3), type, ...data });
  }

  // 采样一行（每 SAMPLE_DT 调用一次；由测试循环驱动）
  function sample(rec, opts = {}) {
    const sim = rec.sim;
    if (sim.time - rec.lastSample < SAMPLE_DT) return;
    rec.lastSample = sim.time;
    const pl = sim.player;
    const wid = sim.st.player.weapon;
    const row = {
      t: +sim.time.toFixed(2),
      hp: +pl.hp.toFixed(1),
      enemies: sim.enemies.filter(e => e.alive).map(e => ({ id: e.id, hp: e.hp, d: +Math.hypot(e.pos[0] - pl.pos[0], e.pos[2] - pl.pos[2]).toFixed(1), state: e.state })),
      ammo: sim.st.player.mag[wid] ?? 0,
      weapon: wid,
      ads: !!opts.ads, sprint: !!pl.sprinting, crouch: !!pl.crouch,
      pos: [pl.pos[0], pl.pos[2]].map(v => +v.toFixed(1)),
      lastDamageSector: bot_lastDamageSector(opts),
      visibleEnemies: opts.visibleCount ?? null,          // bot 的 PP 视角（可选）
      truthVisibleCount: truthVisibleCount(sim),          // 分析侧真值视角
      cover: !!opts.cover,
      speed: +Math.hypot(pl.vel[0], pl.vel[2]).toFixed(2),
      reloading: !!(sim.weapons[wid] && sim.weapons[wid].reloading > 0),
      counters: { ...rec.counters },
      intent: opts.intent ?? null,
      targetConf: opts.targetConf ?? null,
    };
    rec.rows.push(row);
  }

  function bot_lastDamageSector(opts) {
    return opts.lastDamageSector ?? null;
  }

  function truthVisibleCount(sim) {
    let n = 0;
    for (const e of sim.enemies) {
      if (!e.alive) continue;
      const vis = WN.Perception.vision(sim, e);
      if (vis.visible) n++;
    }
    return n;
  }

  // 消费 sim.events 中的战斗事件（Sim.tick 之后调用）
  function consume(rec, sim, bot) {
    for (const ev of sim.events) {
      switch (ev.type) {
        case 'muzzle': rec.counters.shotsFired += (WN.Weapons.DEFS[sim.st.player.weapon]?.pellets ?? 1); event(rec, 'PLAYER_SHOT'); break;
        case 'hitEnemy': rec.counters.shotsHit++; event(rec, 'PLAYER_HIT', { id: ev.id, head: !!ev.head }); break;
        case 'playerHurt': rec.counters.shotsReceived++; event(rec, 'PLAYER_HURT', { dmg: ev.dmg, sector: ev.sector ?? null }); break;
        case 'enemyMuzzle': event(rec, 'ENEMY_SHOT', { id: ev.id }); break;
        case 'reloadStart': event(rec, 'RELOAD_START', { wid: ev.wid }); rec.counters.reloads++; break;
        case 'reloadDone': event(rec, 'RELOAD_END', { wid: ev.wid }); break;
        case 'med': event(rec, 'HEAL'); rec.counters.heals++; break;
        case 'squadEvent': event(rec, ev.kind === 'flank' ? 'ENEMY_FLANK' : ev.kind === 'push' ? 'ENEMY_PUSH' : ev.kind === 'retreat' ? 'ENEMY_RETREAT' : ev.kind, { id: ev.id, detail: ev.detail ?? null }); break;
      }
    }
    // LOS 沿检测（bot 的 PP 视角）
    if (bot && bot.visible) {
      const seen = new Set(bot.visible.map(v => v.id));
      for (const v of bot.visible) {
        if (!rec.losState[v.id]) { rec.losState[v.id] = true; event(rec, 'LOS_GAIN', { id: v.id, distM: v.distM }); }
      }
      for (const id of Object.keys(rec.losState)) {
        if (!seen.has(id)) { rec.losState[id] = false; event(rec, 'LOS_LOST', { id }); }
      }
    }
    // COVER 沿检测
    if (bot) {
      const inCover = !!bot.coverEver && !!bot._cover;
      if (inCover && !rec.coverState) event(rec, 'COVER_ENTER');
      if (!inCover && rec.coverState) event(rec, 'COVER_EXIT');
      rec.coverState = inCover;
    }
  }

  // 汇总：stationaryCombatRatio（交战活跃段内速度 <0.2m/s 的占比）
  // 活跃段 = 敌可见（truthVisibleCount>0）或换弹中——战后清扫/待机不计入
  function summarize(rec, fightWindow) {
    const [t0, t1] = fightWindow;
    let combatTicks = 0, stillTicks = 0;
    for (const r of rec.rows) {
      if (r.t < t0 || r.t > t1) continue;
      const active = (r.truthVisibleCount ?? 0) > 0 || r.reloading;
      if (!active) continue;
      combatTicks++;
      const still = r.speed !== undefined && r.speed < 0.2;
      if (still) stillTicks++;
    }
    return {
      window: [t0, t1], combatSamples: combatTicks,
      stationaryRatio: combatTicks ? +(stillTicks / combatTicks).toFixed(3) : null,
      counters: { ...rec.counters },
      events: rec.events.length,
    };
  }

  WN.Telemetry = { create, sample, consume, event, summarize, bucket };
})();
