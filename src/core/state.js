// ============================================================
// WN.State — 权威世界状态（唯一事实源）
// 规则：UI/任务/AI/音频一律从本结构派生；禁止并行真值。
// 存档 = 本结构的 JSON 投影（版本化），浏览器 localStorage /
// Node 测试共用 encode/decode。
// ============================================================
(function () {
  'use strict';
  const WN = (globalThis.WN = globalThis.WN || {});

  const VERSION = 2;
  const AMMO_CAPS = { ammo556: 150, ammo9: 180, ammo12: 40, ammo762: 40, grenade: 8 };
  const MAGS = { ar: 30, smg: 36, sg: 6, sniper: 5 };  // R14 狙击独立 7.62 弹池 + 标准弹仓 5 发（用户：子弹数按正常狙击枪）

  function create(seed = 20260916) {
    return {
      v: VERSION,
      seed,
      tMin: 8 * 60,            // 世界时钟（分钟），第 1 日 08:00 起，真实时间流逝
      supply: { charges: 3 },  // 营地补给次数（恢复设施可增加）
      player: {
        x: -2, y: 7.0, z: 274, yaw: Math.PI, pitch: 0,
        hp: 100, crouch: false,
        weapons: ['ar', 'sg', 'sniper'], weapon: 'ar',
        mag: { ar: 30, sg: 6, sniper: 5 },
        ammo: { ammo556: 90, ammo9: 60, ammo12: 16, ammo762: 20, grenade: 2 },
        meds: 2, flashlight: false,
      },
      doors: {},                 // id → open(bool)；未记录 = 关闭
      facilities: { radar: false, power: false },
      zones: {                   // 控制权 + 威胁压力
        tundra: { control: 'hostile', pressure: 0 },
        radar: { control: 'hostile', pressure: 0 },
        forest: { control: 'hostile', pressure: 0 },
        facility: { control: 'hostile', pressure: 0 },
        commtower: { control: 'empty', pressure: 0 },
        core: { control: 'empty', pressure: 0 },
      },
      enemies: null,             // 存档时的敌人快照（sim 序列化）；null=初始
      intel: {
        pois: ['basecamp'],      // 已发现兴趣点
        clues: [],               // C1 C2 C3
        explored: [],            // 48×48 迷雾网格（0/1）
        logs: [],                // 剧情日志 id
      },
      looted: {},                // 已拾取的固定物资点
      missions: WN.Campaign.initialMissions(),
      campaign: WN.Campaign.initialState(),
      stats: { kills: 0, shots: 0, hits: 0, deaths: 0, saves: 0 },
      flags: { intro: false },
    };
  }

  // ---- 序列化（稳定键序；白名单字段，防杂质进入存档）----
  const KEYS = ['v', 'seed', 'tMin', 'supply', 'player', 'doors', 'facilities',
    'zones', 'enemies', 'intel', 'looted', 'missions', 'campaign', 'stats', 'flags'];

  function encode(st) {
    const o = {};
    for (const k of KEYS) o[k] = st[k];
    return JSON.stringify(o);
  }
  function decode(text) {
    // R10.8 老存档迁移：补第 3 槽狙击枪（weapons 列表后补不影响既有弹药）
    const o = JSON.parse(text);
    if (o.v !== 1 && o.v !== VERSION) throw new Error(`save version mismatch: ${o.v} != ${VERSION}`);
    const st = create(o.seed);
    for (const k of KEYS) if (o[k] !== undefined) st[k] = o[k];
    // R27: old IDs had different meanings. Resume at the corresponding new
    // chapter's safe opening, retaining inventory/statistics and a full original
    // snapshot for recovery; never infer new objective completion from old flags.
    if (o.v === 1 || !o.campaign) {
      const old = o.missions ?? {};
      const oldChapter = n => n <= 5 ? 1 : n <= 9 ? 2 : n <= 13 ? 3 : n <= 16 ? 4 : n <= 19 ? 5 : 6;
      let chapter = 1;
      for (const [id, m] of Object.entries(old)) if (m.status !== 'locked') chapter = Math.max(chapter, oldChapter(Number(id.slice(1))));
      for (const [id, c] of [['M5', 2], ['M9', 3], ['M13', 4], ['M16', 5], ['M19', 6]]) if (old[id]?.status === 'done') chapter = Math.max(chapter, c);
      st.campaign = WN.Campaign.initialState(chapter);
      st.campaign.legacySave = JSON.stringify(o);
      st.campaign.migrationNote = `六章已重编：保留装备与统计，从第 ${chapter} 章安全起点继续；原存档已备份。`;
      st.missions = WN.Campaign.initialMissions(chapter);
      st.flags = { intro: true, introCine: true };
      st.facilities = { radar: chapter > 2, power: chapter > 4 };
      st.flags.radarOn = st.facilities.radar;
      st.zones = {}; st.enemies = null; st.doors = {};
      const { x, z } = st.campaign.checkpoint;
      Object.assign(st.player, { x, z, y: WN.Terrain.height(x, z), hp: Math.max(70, st.player.hp), yaw: 0, pitch: 0 });
      st.intel.logs = st.intel.logs.filter(id => !/^L_M\d+$/.test(id));
      if (old.M22?.status === 'done') {
        for (const m of Object.values(st.missions)) m.status = 'done';
        st.flags.silence = true; st.flags.silenceBroadcast = true;
        st.campaign.migrationNote = '已保留旧版通关记录与装备；选择重新开始可以体验重编后的完整六章。原存档已备份。';
      }
    }
    st.v = VERSION;
    // R9.4：旧档缺手榴弹弹药池 → 补初始量
    if (st.player.ammo.grenade === undefined) st.player.ammo.grenade = 2;
    // R10.8：旧档补第 3 槽狙击枪
    if (!st.player.weapons.includes('sniper')) st.player.weapons.push('sniper');
    if (st.player.mag && st.player.mag.sniper === undefined) st.player.mag.sniper = MAGS.sniper;
    // R14：狙击独立 7.62 弹池（旧档 5.56 备弹不折算——一次性补偿 10 发）
    if (st.player.ammo.ammo762 === undefined) st.player.ammo.ammo762 = 10;
    if (st.player.mag && st.player.mag.sniper > MAGS.sniper) st.player.mag.sniper = MAGS.sniper;
    return st;
  }

  // ---- 派生查询（权威读取入口）----
  const Q = {
    doorOpen: (st, id) => !!st.doors[id],
    facility: (st, key) => !!st.facilities[key],
    forecastAvailable: (st) => !!st.facilities.radar,
    cluesFound: (st) => st.intel.clues.length,
    ammoOf: (st, wid) => st.player.ammo[AMMO_OF[wid]] ?? 0,
  };
  const AMMO_OF = { ar: 'ammo556', smg: 'ammo9', sg: 'ammo12', sniper: 'ammo762' };  // R14 狙击独立 7.62 弹池（此前共享 5.56 → 狙击备弹虚高）

  WN.State = { create, encode, decode, VERSION, Q, AMMO_CAPS, MAGS, AMMO_OF };
})();
