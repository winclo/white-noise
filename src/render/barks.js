// ============================================================
// WN.R.barks — 敌方无线电喊话 + 字幕（AAA 叙事反馈层）
// 只观察权威 AI 状态迁移（patrol/suspect/investigate/search/
// combat/flee），不回写状态、不提供任何游戏性真值。
// 限频：全局 3.2s / 单兵 9s / 48m 内；combat 迁移可打断限频。
// ============================================================
(function () {
  'use strict';
  const WNR = (globalThis.WN.R = globalThis.WN.R || {});

  const LINES = {
    suspect: ['嗯？', '什么声音？', '有动静——'],
    investigate: ['去看看。', '我过去查一下。', '保持警戒，我看看那边。'],
    combat: ['接触！有敌人！', '发现目标！开火！', '敌袭！敌袭！'],
    search: ['他躲起来了，搜！', '散开！找到他！', '他还在这片，仔细搜。'],
    flee: ['压不住了——撤！', '撤退！撤退！', '请求支援！'],
  };

  function create(sim, audio, hud) {
    const prevState = new Map();   // id -> state
    const lastLine = new Map();    // id -> 上次台词（避免连 repetition）
    let globalCd = 0, first = true;

    function zoneName(e) {
      const z = (sim.zones ?? []).find(z2 => z2.id === e.zone);
      return z ? z.name : '巡逻队';
    }

    function update(dt) {
      globalCd = Math.max(0, globalCd - dt);
      for (const [k, v] of lastLine) {
        if (!k.startsWith('cd:')) continue;
        const nv = v - dt;
        if (nv <= 0) lastLine.delete(k); else lastLine.set(k, nv);
      }
      const pl = sim.player;
      let pending = null; // { pri, e, kind }
      for (const e of sim.enemies) {
        const prev = prevState.get(e.id);
        prevState.set(e.id, e.alive ? e.state : 'dead');
        if (first || !e.alive || prev == null || prev === e.state) continue;
        const kind = LINES[e.state] ? e.state : null;
        if (!kind) continue;
        const d = Math.hypot(e.pos[0] - pl.pos[0], e.pos[2] - pl.pos[2]);
        if (d > 48) continue;
        const pri = kind === 'combat' ? 2 : kind === 'flee' ? 1 : 0;
        if (!pending || pri > pending.pri) pending = { pri, e, kind, d };
      }
      first = false;
      if (!pending) return;
      // combat/flee 可打断全局冷却；普通迁移须等冷却 + 单兵冷却
      const perCd = lastLine.get('cd:' + pending.e.id) ?? 0;
      if (pending.pri === 0 && (globalCd > 0 || perCd > 0)) return;
      if (pending.pri > 0 && perCd > 4) return;
      globalCd = 3.2;
      lastLine.set('cd:' + pending.e.id, 9);
      const pool = LINES[pending.kind];
      let line = pool[(Math.random() * pool.length) | 0];
      if (pool.length > 1 && line === lastLine.get(pending.e.id)) line = pool[(pool.indexOf(line) + 1) % pool.length];
      lastLine.set(pending.e.id, line);
      // 方位声像
      const dx = pending.e.pos[0] - pl.pos[0], dz = pending.e.pos[2] - pl.pos[2];
      const pan = Math.max(-1, Math.min(1, Math.sin(Math.atan2(-dx, -dz) - pl.yaw)));
      audio.barkVoice(pan);
      hud.subtitle(zoneName(pending.e), line);
    }

    return { update };
  }

  WNR.barks = { create };
})();
