// Campaign progression and finite encounter director. All clocks, completed
// steps and wave receipts are saved; loading never restarts a defense clock.
(function () {
  'use strict';
  const WN = globalThis.WN = globalThis.WN || {};
  const C = WN.Campaign, DEFS = C.DEFS;
  const dist = (sim, o) => Math.hypot(sim.player.pos[0] - o.x, sim.player.pos[2] - o.z);
  const progress = (st, key) => st.campaign.steps[key] ?? (st.campaign.steps[key] = { done: false, elapsed: 0 });
  const done = (st, mid, o) => st.missions[mid]?.status === 'done' || !!st.campaign.steps[o.key]?.done;
  for (const def of Object.values(DEFS)) def.objectives = def.steps.map(o => ({ ...o, test: st => done(st, def.id, o) }));

  function active(st) { return C.ORDER.find(id => st.missions[id]?.status === 'active') ?? null; }
  function current(st) {
    const mid = active(st); if (!mid) return null;
    const def = DEFS[mid], step = def.steps.find(o => !done(st, mid, o));
    return step ? { mid, def, step } : null;
  }
  function applyEffect(sim, effect) {
    if (!effect) return;
    const st = sim.st;
    if (effect === 'radar') {
      st.facilities.radar = true; st.flags.radarOn = true;
      sim.events.push({ type: 'radarOn' });
    } else if (effect === 'power') {
      st.facilities.power = true; st.flags.enteredFacility = true;
      WN.Nav.unlockPoweredDoors(sim.nav);
      sim.events.push({ type: 'powerOn' });
    } else st.flags[effect] = effect === 'coreDefense' ? 1 : true;
    if (effect === 'coreLinked') st.flags.coreDefense = 2;
  }
  function completeStep(sim, mid, o) {
    const p = progress(sim.st, o.key);
    if (p.done) return;
    p.done = true;
    if (o.clue && !sim.st.intel.clues.includes(o.clue)) sim.st.intel.clues.push(o.clue);
    applyEffect(sim, o.effect);
    sim.events.push({ type: 'objectiveDone', text: o.text });
  }
  function available(st, it) {
    const c = current(st);
    return !!c && it.campaignKey === c.step.key && c.step.kind === 'interact';
  }
  function interact(sim, it) {
    if (!available(sim.st, it) || sim.player.dead || dist(sim, it) > (it.r ?? 2.2) + 1.6) return null;
    if (WN.Collision.losBlocked(sim.world, WN.Sim.eyePos(sim), [it.x, WN.Terrain.height(it.x, it.z) + 1.62, it.z])) return null;
    const c = current(sim.st);
    completeStep(sim, c.mid, c.step);
    sim.emitSound([it.x, WN.Terrain.height(it.x, it.z), it.z], 'machinery', 20, { byPlayer: false });
    // Update the mission before saving so completion and the next unlock are atomic.
    sim.events.push(...update(sim));
    sim.autosave(it.label);
    return { toast: it.label, good: true };
  }
  function members(sim, receipt) {
    const ids = new Set(receipt?.ids ?? []);
    return sim.enemies.filter(e => ids.has(e.id) && e.alive);
  }
  function alive(sim, key) { return members(sim, sim.st.campaign.encounters[key]).length; }

  // Authoring uses explicit positions for interior encounters. Outdoor waves
  // search a deterministic ring, reject collisions, bounds and disconnected nav.
  function spawnEncounter(sim, key, o, kinds, assault = false) {
    const receipts = sim.st.campaign.encounters;
    let rec = receipts[key];
    if (rec?.spawned || (rec?.retryAt ?? 0) > sim.st.campaign.elapsed) return rec;
    rec ??= receipts[key] = { ids: [], spawned: false, count: kinds.length };
    const target = sim.player.pos.slice();
    for (let i = rec.ids.length; i < kinds.length; i++) {
      let point = null;
      if (o.positions?.[i]) {
        const [x, z] = o.positions[i], y = WN.Terrain.height(x, z);
        if (!WN.Collision.horizBlocked(sim.world, x, z, y, y + 1.75, .4)) point = [x, y, z];
      } else {
        const salt = WN.Rng.hashStr(key) % 628 / 100;
        for (let attempt = 0; attempt < 40; attempt++) {
          const a = (o.angle ?? salt) + (i - (kinds.length - 1) / 2) * .85 + (attempt % 12 - 5.5) * .27;
          const r = assault ? 29 + Math.floor(attempt / 12) * 5 : 16 + Math.floor(attempt / 12) * 5;
          const x = o.x + Math.cos(a) * r, z = o.z + Math.sin(a) * r;
          if (Math.abs(x) > WN.Terrain.BOUNDS - 3 || Math.abs(z) > WN.Terrain.BOUNDS - 3) continue;
          const y = WN.Terrain.height(x, z);
          if (Math.hypot(x - sim.player.pos[0], z - sim.player.pos[2]) < 12) continue;
          if (WN.Collision.horizBlocked(sim.world, x, z, y, y + 1.75, .42)) continue;
          if (!WN.Nav.findPath(sim.nav, [x, y, z], target)) continue;
          if (sim.enemies.some(e => e.alive && Math.hypot(e.pos[0] - x, e.pos[2] - z) < 2)) continue;
          point = [x, y, z]; break;
        }
      }
      if (!point) { rec.retryAt = sim.st.campaign.elapsed + 1; return rec; } // No receipt for a missing enemy; retry on next tick.
      const kind = kinds[i];
      const prefix = kind === 'heavy' ? 'dfh' : kind === 'hound' ? 'sq' : kind === 'drone' ? 'e_t' : 'rg';
      const id = `${prefix}_campaign_${key.replace(/:/g, '_')}_${i}`;
      const yaw = Math.atan2(point[0] - o.x, point[2] - o.z);
      const e = WN.AI.makeEnemy({ id, zone: `campaign:${key}`, x: point[0], z: point[2], yaw, hp: kind === 'heavy' ? 160 : 100, patrol: null });
      e.state = assault ? 'investigate' : 'hold';
      if (assault) e.lastKnown = target.slice();
      sim.enemies.push(e); rec.ids.push(id);
    }
    rec.spawned = rec.ids.length === kinds.length;
    return rec;
  }
  function kindsFor(st, def, o) {
    return [...(o.encounter ?? []), ...(o.alarmExtra && st.campaign.alarms.M16 ? o.alarmExtra : [])];
  }
  function tick(sim, dt, inp = {}) {
    const st = sim.st, c = current(st);
    if (!c || sim.player.dead) return;
    st.campaign.elapsed += dt;
    st.campaign.chapterTimes[c.def.chapter] = (st.campaign.chapterTimes[c.def.chapter] ?? 0) + dt;
    const { mid, def, step: o } = c;
    // Prepare the mission's authored patrol before the player walks into it.
    for (const f of def.steps) if (f.kind === 'clear' && !done(st, mid, f) && dist(sim, f) < 85) {
      spawnEncounter(sim, f.key, f, kindsFor(st, def, f));
    }
    if (def.stealth) {
      const end = def.steps.at(-1);
      if (dist(sim, end) < 80) {
        const p = progress(st, `${mid}:stealth`);
        if (p.shots === undefined) p.shots = st.stats.shots;
        spawnEncounter(sim, `${mid}:patrol`, { x: 242, z: -207, angle: 0 }, def.patrol);
        const spotted = sim.enemies.some(e => e.alive && e.state === 'combat' && Math.hypot(e.pos[0] - sim.player.pos[0], e.pos[2] - sim.player.pos[2]) < 70);
        if (!st.campaign.alarms[mid] && (st.stats.shots > p.shots || st.player.flashlight || sim.player.sledding || spotted)) {
          st.campaign.alarms[mid] = true;
          sim.events.push({ type: 'toast', text: '监听站发现了你——可继续强行断线，东翼将增派守卫', warn: true });
          sim.autosave('监听警报');
        }
      }
    }
    const p = progress(st, o.key);
    if (o.kind === 'move') {
      if (dist(sim, o) <= o.r) completeStep(sim, mid, o);
    } else if (o.kind === 'clear') {
      const rec = st.campaign.encounters[o.key];
      if (dist(sim, o) <= o.r) p.visited = true;
      if (p.visited && rec?.spawned && alive(sim, o.key) === 0) completeStep(sim, mid, o);
    } else if (o.kind === 'hold' || o.kind === 'defend') {
      if (dist(sim, o) > o.r) { p.paused = true; return; }
      p.paused = false;
      // A wave budget caps simultaneous attackers; the clock can finish while
      // remaining waves wait for space, but the objective cannot complete early.
      p.elapsed = Math.min(o.seconds, p.elapsed + dt);
      if (o.kind === 'defend') {
        const living = o.waves.reduce((n, _, i) => n + alive(sim, `${o.key}:wave${i}`), 0);
        for (const [i, w] of o.waves.entries()) {
          const key = `${o.key}:wave${i}`;
          if (p.elapsed >= w.at && !st.campaign.encounters[key]?.spawned && living + w.kinds.length <= 5) {
            const rec = spawnEncounter(sim, key, o, w.kinds, true);
            if (rec.spawned && !rec.announced) {
              rec.announced = true;
              sim.events.push({ type: 'toast', text: `增援 ${i + 1}/${o.waves.length}：${w.kinds.length} 个目标接近`, warn: true });
              sim.autosave('防守增援到达');
            }
            break;
          }
        }
        if (!o.waves.every((_, i) => st.campaign.encounters[`${o.key}:wave${i}`]?.spawned && alive(sim, `${o.key}:wave${i}`) === 0)) return;
      }
      if (p.elapsed >= o.seconds) completeStep(sim, mid, o);
    }
  }
  function rest(sim) {
    const st = sim.st;
    sim.player.hp = Math.max(sim.player.hp, 85);
    st.player.meds = Math.max(st.player.meds, 3);
    for (const [key, n] of Object.entries({ ammo556: 60, ammo12: 10, ammo762: 10, grenade: 1 }))
      st.player.ammo[key] = Math.min(WN.State.AMMO_CAPS[key], (st.player.ammo[key] ?? 0) + n);
    sim.events.push({ type: 'toast', text: '完成休整：治疗、医疗包与各枪种弹药补充', good: true });
  }
  function update(sim) {
    const st = sim.st, events = [];
    const mid = active(st);
    if (!mid) return events;
    const def = DEFS[mid];
    if (!def.steps.every(o => done(st, mid, o))) return events;
    st.missions[mid].status = 'done';
    if (!st.intel.logs.includes(`L_${mid}`)) st.intel.logs.push(`L_${mid}`);
    events.push({ type: 'missionDone', id: mid, title: def.title }, { type: 'story', text: def.story });
    if (def.stealth && !st.campaign.alarms[mid]) {
      st.flags.quietApproach = true;
      events.push({ type: 'toast', text: '静默断线成功：东翼追踪增援已取消', good: true });
    }
    if (def.checkpoint) {
      const [x, z] = def.checkpoint;
      st.campaign.checkpoint = { x, z, chapter: def.chapter, mission: mid };
    }
    if (def.rest) rest(sim);
    const next = C.ORDER[def.order + 1];
    if (next) {
      st.missions[next].status = 'active';
      const nc = DEFS[next].chapter;
      st.campaign.chapter = nc;
      if (nc !== def.chapter) events.push({ type: 'chapterStarted', chapter: nc });
      else events.push({ type: 'missionUnlocked', id: next });
    } else {
      st.flags.silence = true;
      events.push({ type: 'ending6' });
    }
    // Mission activation and save are one transition, never a frame apart.
    sim.autosave(`任务完成：${def.title}`);
    return events;
  }
  function stepText(st, o) {
    const p = st.campaign.steps[o.key];
    if (o.kind === 'hold' || o.kind === 'defend') {
      const seconds = Math.ceil(Math.max(0, o.seconds - (p?.elapsed ?? 0)));
      return `${o.text} · ${seconds ? seconds + '秒' : '肃清剩余目标'}${p?.paused ? '（返回标记范围继续）' : ''}`;
    }
    return o.text;
  }
  function objectiveTarget(st, sim) {
    const c = current(st); if (!c) return null;
    const o = c.step;
    // After the clock expires the marker follows a surviving attacker, so an
    // enemy pursuing around a wall cannot leave the player searching blindly.
    if (sim && (o.kind === 'clear' || o.kind === 'defend')) {
      const receipts = o.kind === 'clear' ? [o.key] : o.waves.map((_, i) => `${o.key}:wave${i}`);
      const remaining = receipts.flatMap(key => members(sim, st.campaign.encounters[key]));
      if (remaining.length && (o.kind === 'clear' || (st.campaign.steps[o.key]?.elapsed ?? 0) >= o.seconds)) {
        const e = remaining.reduce((a, b) => Math.hypot(a.pos[0] - sim.player.pos[0], a.pos[2] - sim.player.pos[2]) < Math.hypot(b.pos[0] - sim.player.pos[0], b.pos[2] - sim.player.pos[2]) ? a : b);
        return { key: o.key, x: e.pos[0], z: e.pos[2], text: `${o.text} · 剩余 ${remaining.length}`, chapter: c.def.chapter };
      }
    }
    return { key: o.key, x: o.x, z: o.z, text: stepText(st, o), chapter: c.def.chapter };
  }
  function objectiveStates(st, sim) {
    return C.ORDER.filter(id => st.missions[id]?.status !== 'locked').map(id => {
      const def = DEFS[id];
      return { id, title: def.title, desc: def.story, chapter: def.chapter, status: st.missions[id].status,
        objectives: def.steps.map(o => ({ text: stepText(st, o), done: done(st, id, o) })) };
    });
  }
  function reveal(sim, x, z, r) {
    const st = sim.st, G = 48, W = 1000;
    if (st.intel.explored.length !== G * G) st.intel.explored = new Array(G * G).fill(0);
    for (let iz = 0; iz < G; iz++) for (let ix = 0; ix < G; ix++) {
      if (Math.hypot((ix + .5) / G * W - 500 - x, (iz + .5) / G * W - 500 - z) < r) st.intel.explored[iz * G + ix] = 1;
    }
  }
  WN.Missions = { DEFS, update, tick, active, current, available, interact, objectiveStates, objectiveTarget, reveal };
})();
