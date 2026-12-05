// ============================================================
// WN.Missions — 任务系统（目标谓词全部派生自权威状态，
// 不允许 UI 成功而世界未变的平行真值）
// M1 重启哨兵之眼 / M2 第九小队的足迹 / M3 黑暗中的电机
// M4 风暴前的测绘 / M5 核心区信号
// ============================================================
(function () {
  'use strict';
  const WN = (globalThis.WN = globalThis.WN || {});

  const DEFS = {
    M1: {
      title: '重启哨兵之眼',
      desc: '抵达西北高地的哨兵雷达站，清除驻守的敌对人员，重启雷达控制台。',
      objectives: [
        { id: 'go', text: '抵达哨兵雷达站', test: (st) => st.intel.pois.includes('radar') },
        { id: 'clear', text: '清除站内敌对人员', test: (st, sim) => sim ? WN.Zones.hostilesAlive(sim, 'radar') === 0 : false },
        { id: 'on', text: '激活雷达控制台', test: (st) => !!st.facilities.radar },
      ],
      unlock: 'M4',
    },
    M2: {
      title: '第九小队的足迹',
      desc: '寻找失联调查队的踪迹：西侧森林的营地、冻原上的雪地车残骸、K-7 站内的设备。',
      objectives: [
        { id: 'c1', text: '森林营地日志', test: (st) => st.intel.clues.includes('C1') },
        { id: 'c2', text: '雪地车记录仪', test: (st) => st.intel.clues.includes('C2') },
        { id: 'c3', text: 'K-7 站内设备', test: (st) => st.intel.clues.includes('C3') },
      ],
    },
    M3: {
      title: '黑暗中的电机',
      desc: 'K-7 观察站断电多年。摸黑进入大厅，合上主断路器。注意：通电会惊动什么。',
      objectives: [
        { id: 'enter', text: '进入 K-7 大厅', test: (st) => st.flags.enteredFacility === true },
        { id: 'power', text: '合上主断路器', test: (st) => !!st.facilities.power },
      ],
    },
    M4: {
      title: '风暴前的测绘',
      desc: '借恢复的雷达网，在下次暴风雪前确认三处关键地标：通信塔围栏、河道冰面、北岭瞭望点。',
      objectives: [
        { id: 'v1', text: '确认中继通信塔', test: (st) => st.intel.pois.includes('commtower') },
        { id: 'v2', text: '确认河道冰面', test: (st) => st.intel.pois.includes('creek') },
        { id: 'v3', text: '抵达北岭瞭望点', test: (st) => st.intel.pois.includes('northridge') },
      ],
    },
    M5: {
      title: '核心区信号',
      desc: '雷达与电网恢复后，旧军用频段出现了有规律的噪音。源头指向事故核心区的围栏线。',
      objectives: [
        { id: 'near', text: '接近核心区围栏', test: (st) => st.flags.coreFence === true },
      ],
    },
    // ===== 第二章：归航信号（R9；M5 完成后解锁）=====
    M6: {
      title: '破壁',
      desc: '围栏的雪埋断口就在异常体正南。穿过它，站到信号的核心里去。',
      objectives: [
        { id: 'enter', text: '进入事故核心区', test: (st) => st.flags.coreEntered === true },
      ],
    },
    M7: {
      title: '三枚黑匣',
      desc: '冻土上散落着调查队的黑匣碎片。找回全部三枚——它们记录着这里发生过什么。',
      objectives: [
        { id: 'bk1', text: '黑匣碎片 · 一号', test: (st) => st.intel.clues.includes('B1') },
        { id: 'bk2', text: '黑匣碎片 · 二号', test: (st) => st.intel.clues.includes('B2') },
        { id: 'bk3', text: '黑匣碎片 · 三号', test: (st) => st.intel.clues.includes('B3') },
      ],
    },
    M8: {
      title: '升链者',
      desc: '把三枚黑匣的数据灌进中继阵列。链路建立需要时间——白噪不会让你独自站着等。',
      objectives: [
        { id: 'link', text: '激活中继阵列并守住它', test: (st) => st.flags.coreLinked === true },
      ],
    },
    M9: {
      title: '西方的信标',
      desc: '黑匣的坐标数据指向西边的旧军用频道。到凹盆西缘，用肉眼确认那个方向有什么。',
      objectives: [
        { id: 'west', text: '抵达凹盆西缘确认方位', test: (st, sim) => sim ? (sim.player.pos[0] < -36 && Math.abs(sim.player.pos[2] + 402) < 28) : false },
      ],
    },
    // ===== 第三章：黑太阳（R9.4；M9 完成后解锁——全程集中于西部区域）=====
    M10: {
      title: '雷达站归来',
      desc: '信号指向西方高地。回到哨兵雷达站，校准黑站天线阵——找出信号的准确来源。',
      objectives: [
        { id: 'array', text: '校准黑站天线阵', test: (st) => st.flags.blackarrayOn === true },
      ],
    },
    M11: {
      title: '森林信标',
      desc: '天线阵给出的两个坐标都落在低能见度森林。布设信标，把白噪从它的巢里逼出来。',
      objectives: [
        { id: 'b1', text: '布设西麓信标', test: (st) => st.flags.beaconW1 === true },
        { id: 'b2', text: '布设南麓信标', test: (st) => st.flags.beaconW2 === true },
      ],
    },
    M12: {
      title: '黑太阳',
      desc: '信标锁定了。信号源不再隐藏——它带着守卫来了。在黑日林缘肃清它们。',
      objectives: [
        { id: 'clear', text: '肃清黑日林缘', test: (st, sim) => sim ? WN.Zones.hostilesAlive(sim, 'west') === 0 : false },
      ],
    },
    M13: {
      title: '归航',
      desc: '信号死了。用雷达站的电台呼叫撤离——然后回家。',
      objectives: [
        { id: 'radio', text: '呼叫撤离', test: (st) => st.flags.radioCalled === true },
      ],
    },
    // ===== 第四章：仿声者（R10.10；撤离应答里混进了死人的声纹）=====
    M14: {
      title: '不该出现的应答',
      desc: '撤离应答里混进了第二个人声——声纹属于三年前死在核心区的领队。回营地电台，把那段应答调出来听清楚。',
      objectives: [
        { id: 'check', text: '在营地电台复核应答录音', test: (st) => st.flags.campAnswer === true },
      ],
    },
    M15: {
      title: '干净声纹',
      desc: '要证明应答是伪造的，需要三段无人接触过的环境底噪。黑匣原位是最干净的采样点——它们散在核心凹盆里。',
      objectives: [
        { id: 'v1', text: '一号采样点 · 录制底噪', test: (st) => st.flags.voiceV1 === true },
        { id: 'v2', text: '二号采样点 · 录制底噪', test: (st) => st.flags.voiceV2 === true },
        { id: 'v3', text: '三号采样点 · 录制底噪', test: (st) => st.flags.voiceV3 === true },
      ],
    },
    M16: {
      title: '静默行军',
      desc: '仿声者开始用电台报你的坐标。关掉一切发射源，徒步、无声，回到 K-7 站内。',
      objectives: [
        { id: 'back', text: '无声返回 K-7 站内', test: (st, sim) => sim ? (Math.abs(sim.player.pos[0] - 300) < 11 && sim.player.pos[2] > -50 && sim.player.pos[2] < -24) : false },
      ],
    },
    // ===== 第五章：深钻（白噪不是天气，是工程）=====
    M17: {
      title: '维护井',
      desc: '站内图纸的东墙有一口封死的维护井，图纸上标注的深度远超地基。打开它。',
      objectives: [
        { id: 'hatch', text: '打开 K-7 维护井', test: (st) => st.flags.hatchOpen === true },
      ],
    },
    M18: {
      title: '钻井平台',
      desc: '井下轨道通向站外东南的旧钻井平台。当年有人在冻土深处取芯——把那段岩芯找回来。',
      objectives: [
        { id: 'sample', text: '取回地质芯样', test: (st) => st.flags.coreSample === true },
      ],
    },
    M19: {
      title: '野山中继',
      desc: '芯样里有金属碎片和频率残留：白噪是三个仍在工作的野山中继喂出来的。逐一拆除它们——守卫会来。',
      objectives: [
        { id: 'r1', text: '拆除一号中继', test: (st) => st.flags.relay1 === true },
        { id: 'r2', text: '拆除二号中继', test: (st) => st.flags.relay2 === true },
        { id: 'r3', text: '拆除三号中继', test: (st) => st.flags.relay3 === true },
      ],
    },
    // ===== 第六章：白噪之巢（终局）=====
    M20: {
      title: '频率之钥',
      desc: '岩芯频谱和黑站日志拼出了同一个结论：白噪有关闭码，就存在雷达站的军用频段里。提取它。',
      objectives: [
        { id: 'key', text: '提取关闭频率', test: (st) => st.flags.freqKey === true },
      ],
    },
    M21: {
      title: '巢穴',
      desc: '关闭码要从源头灌入。回到核心凹盆——白噪把最后的力量都压在了那里。肃清它们。',
      objectives: [
        { id: 'clear', text: '肃清巢穴守卫', test: (st, sim) => sim ? WN.Zones.hostilesAlive(sim, 'nest') === 0 : false },
      ],
    },
    M22: {
      title: '静默广播',
      desc: '在中继阵列输入关闭频率，向整片封锁区广播。这一次，让它永远安静。',
      objectives: [
        { id: 'cast', text: '广播关闭频率', test: (st) => st.flags.silenceBroadcast === true },
      ],
    },
  };

  // R8 PHASE 3：当前目标推导（供 HUD 罗盘标记 + 目标行 + 屏幕标记 + 地图导航线）。
  // 只依赖权威状态与公开 POI 坐标——玩家从任务面板+罗盘即可知道去哪。
  // R9 地图压缩：全部坐标 ×0.75（站点内部按 delta 平移）。
  const TARGETS = {
    'M1:go': { x: -248, z: -195, label: '抵达哨兵雷达站' },
    'M1:clear': { x: -248, z: -195, label: '清除站内敌对人员' },
    'M1:on': { x: -248, z: -195, label: '激活雷达控制台' },
    'M2:c1': { x: -270, z: 112, label: '森林营地日志' },
    'M2:c2': { x: 112, z: 136, label: '雪地车记录仪' },
    'M2:c3': { x: 300, z: -32, label: 'K-7 站内设备' },
    'M3:enter': { x: 300, z: -25, label: '进入 K-7 大厅' },
    'M3:power': { x: 293, z: -31, label: '合上主断路器' },
    'M4:v1': { x: 30, z: -322, label: '确认中继通信塔' },
    'M4:v2': { x: -75, z: 128, label: '确认河道冰面' },
    'M4:v3': { x: 0, z: -285, label: '抵达北岭瞭望点' },
    'M5:near': { x: 0, z: -352, label: '接近核心区围栏' },
    'M6:enter': { x: 0, z: -405, label: '进入事故核心区' },
    'M7:bk1': { x: -31, z: -385, label: '黑匣碎片 · 一号' },
    'M7:bk2': { x: 26, z: -398, label: '黑匣碎片 · 二号' },
    'M7:bk3': { x: -7, z: -396, label: '黑匣碎片 · 三号' },
    'M8:link': { x: 0, z: -410, label: '激活中继阵列' },
    'M9:west': { x: -42, z: -402, label: '抵达凹盆西缘' },
    'M10:array': { x: -248.8, z: -189, label: '校准黑站天线阵' },
    'M11:b1': { x: -276, z: 168, label: '布设西麓信标' },
    'M11:b2': { x: -246, z: 78, label: '布设南麓信标' },
    'M12:clear': { x: -270, z: 118, label: '肃清黑日林缘' },
    'M13:radio': { x: -254.5, z: -188.6, label: '用电台呼叫撤离' },
    'M14:check': { x: -5, z: 270, label: '营地电台复核应答' },
    'M15:v1': { x: -31, z: -385, label: '一号采样点' },
    'M15:v2': { x: 26, z: -398, label: '二号采样点' },
    'M15:v3': { x: -7, z: -396, label: '三号采样点' },
    'M16:back': { x: 300, z: -32, label: '无声返回 K-7' },
    'M17:hatch': { x: 306, z: -29, label: '打开 K-7 维护井' },
    'M18:sample': { x: 388, z: -16, label: '取回地质芯样' },
    'M19:r1': { x: 398, z: -60, label: '拆除一号中继' },
    'M19:r2': { x: 395, z: 150, label: '拆除二号中继' },
    'M19:r3': { x: 200, z: 30, label: '拆除三号中继' },
    'M20:key': { x: -248.8, z: -189, label: '提取关闭频率' },
    'M21:clear': { x: 0, z: -405, label: '肃清巢穴守卫' },
    'M22:cast': { x: 0, z: -410, label: '广播关闭频率' },
  };
  function objectiveTarget(st, sim) {
    const order = ['M1', 'M3', 'M2', 'M5', 'M6', 'M7', 'M8', 'M9', 'M10', 'M11', 'M12', 'M13', 'M14', 'M15', 'M16', 'M17', 'M18', 'M19', 'M20', 'M21', 'M22', 'M4']; // M1 首要；二~六章优先于支线 M4
    for (const mid of order) {
      const m = st.missions[mid];
      if (!m || m.status !== 'active') continue;
      const def = DEFS[mid];
      for (const o of def.objectives) {
        if (!o.test(st, sim)) {
          const key = `${mid}:${o.id}`;
          if (TARGETS[key]) return { key, x: TARGETS[key].x, z: TARGETS[key].z, text: o.text };
        }
      }
    }
    const m5 = st.missions.M5;
    const m13 = st.missions.M13;
    const m22 = st.missions.M22;
    if (m22 && m22.status === 'done') return { key: 'ending6', x: 0, z: -410, text: '静默已广播' };
    if (m13 && m13.status === 'done') return { key: 'ending3', x: -245, z: -193, text: '撤离已呼叫——但应答不对' };
    if (m5 && m5.status === 'done') return { key: 'ending', x: 0, z: -405, text: '主线完成' };
    return null;
  }

  // 每帧（或低频）推导任务状态；返回新完成/新解锁事件
  function update(sim) {
    const st = sim.st;
    const events = [];
    for (const [id, def] of Object.entries(DEFS)) {
      const m = st.missions[id];
      if (!m || m.status !== 'active') continue;
      if (def.objectives.every(o => o.test(st, sim))) {
        m.status = 'done';
        events.push({ type: 'missionDone', id, title: def.title });
        onDone(sim, id, events);
      }
    }
    // 解锁链（目标处理之后，同 tick 生效）
    if (st.missions.M1.status === 'done' && st.missions.M4.status === 'locked') {
      st.missions.M4.status = 'active'; events.push({ type: 'missionUnlocked', id: 'M4' });
    }
    if (st.missions.M1.status === 'done' && st.missions.M3.status === 'done' && st.missions.M5.status === 'locked') {
      st.missions.M5.status = 'active'; events.push({ type: 'missionUnlocked', id: 'M5' });
    }
    // 第二章解锁链（R9）：M5 完成 → M6 → M7 → M8 → M9
    if (st.missions.M5.status === 'done' && st.flags.ending && st.missions.M6.status === 'locked') {
      st.missions.M6.status = 'active'; events.push({ type: 'chapter2' }); events.push({ type: 'missionUnlocked', id: 'M6' });
    }
    if (st.missions.M6.status === 'done' && st.missions.M7.status === 'locked') {
      st.missions.M7.status = 'active'; events.push({ type: 'missionUnlocked', id: 'M7' });
    }
    if (st.missions.M7.status === 'done' && st.missions.M8.status === 'locked') {
      st.missions.M8.status = 'active'; events.push({ type: 'missionUnlocked', id: 'M8' });
    }
    if (st.missions.M8.status === 'done' && st.missions.M9.status === 'locked') {
      st.missions.M9.status = 'active'; events.push({ type: 'missionUnlocked', id: 'M9' });
    }
    // 第三章解锁链（R9.4）：M9 完成 → M10 → M11 → M12 → M13（全程西部区域）
    if (st.missions.M9.status === 'done' && st.missions.M10.status === 'locked') {
      st.missions.M10.status = 'active'; events.push({ type: 'chapter3' }); events.push({ type: 'missionUnlocked', id: 'M10' });
    }
    if (st.missions.M10.status === 'done' && st.missions.M11.status === 'locked') {
      st.missions.M11.status = 'active'; events.push({ type: 'missionUnlocked', id: 'M11' });
    }
    if (st.missions.M11.status === 'done' && st.missions.M12.status === 'locked') {
      st.missions.M12.status = 'active'; events.push({ type: 'missionUnlocked', id: 'M12' });
    }
    if (st.missions.M12.status === 'done' && st.missions.M13.status === 'locked') {
      st.missions.M13.status = 'active'; events.push({ type: 'missionUnlocked', id: 'M13' });
    }
    // ===== 第四章解锁链（R10.10）：M13 完成 → M14 → M15 → M16 =====
    if (st.missions.M13.status === 'done' && st.missions.M14.status === 'locked') {
      st.missions.M14.status = 'active'; events.push({ type: 'chapter4' }); events.push({ type: 'missionUnlocked', id: 'M14' });
    }
    if (st.missions.M14.status === 'done' && st.missions.M15.status === 'locked') {
      st.missions.M15.status = 'active'; events.push({ type: 'missionUnlocked', id: 'M15' });
    }
    if (st.missions.M15.status === 'done' && st.missions.M16.status === 'locked') {
      st.missions.M16.status = 'active'; events.push({ type: 'missionUnlocked', id: 'M16' });
    }
    // ===== 第五章解锁链：M16 完成 → M17 → M18 → M19 =====
    if (st.missions.M16.status === 'done' && st.missions.M17.status === 'locked') {
      st.missions.M17.status = 'active'; events.push({ type: 'chapter5' }); events.push({ type: 'missionUnlocked', id: 'M17' });
    }
    if (st.missions.M17.status === 'done' && st.missions.M18.status === 'locked') {
      st.missions.M18.status = 'active'; events.push({ type: 'missionUnlocked', id: 'M18' });
    }
    if (st.missions.M18.status === 'done' && st.missions.M19.status === 'locked') {
      st.missions.M19.status = 'active'; events.push({ type: 'missionUnlocked', id: 'M19' });
    }
    // ===== 第六章解锁链：M19 完成 → M20 → M21 → M22 =====
    if (st.missions.M19.status === 'done' && st.missions.M20.status === 'locked') {
      st.missions.M20.status = 'active'; events.push({ type: 'chapter6' }); events.push({ type: 'missionUnlocked', id: 'M20' });
    }
    if (st.missions.M20.status === 'done' && st.missions.M21.status === 'locked') {
      st.missions.M21.status = 'active'; events.push({ type: 'missionUnlocked', id: 'M21' });
    }
    if (st.missions.M21.status === 'done' && st.missions.M22.status === 'locked') {
      st.missions.M22.status = 'active'; events.push({ type: 'missionUnlocked', id: 'M22' });
    }
    return events;
  }

  function onDone(sim, id, events) {
    const st = sim.st;
    if (id === 'M2') {
      // 奖励：K-7 平面测绘（自动探明设施区域迷雾）
      reveal(sim, 300, -32, 55);
      st.intel.logs.push('L_M2');
      events.push({ type: 'toast', text: '获得 K-7 站平面测绘' });
    }
    if (id === 'M4') { st.intel.logs.push('L_M4'); reveal(sim, 0, -285, 60); }
    if (id === 'M5') {
      st.intel.logs.push('L_M5');
      st.flags.ending = true; // R8 PHASE 3：主线终局态
      events.push({ type: 'ending' });
    }
    // ===== 第二章（R9）=====
    if (id === 'M6') { reveal(sim, 0, -405, 70); st.intel.logs.push('L_M6'); }
    if (id === 'M7') { st.intel.logs.push('L_M7'); events.push({ type: 'toast', text: '黑匣数据齐备 —— 前往中继阵列' }); }
    if (id === 'M8') { st.intel.logs.push('L_M8'); }
    if (id === 'M9') {
      st.intel.logs.push('L_M9');
      events.push({ type: 'chapter2end' }); // 第二章收束过场（凹盆西缘望向西方）
    }
    // ===== 第三章（R9.4）=====
    if (id === 'M10') { st.intel.logs.push('L_M10'); reveal(sim, -248, -195, 60); }
    if (id === 'M11') {
      st.intel.logs.push('L_M11');
      reveal(sim, -292, 138, 80);
      if (!st.intel.pois.includes('blacksun')) st.intel.pois.push('blacksun');
      events.push({ type: 'poiFound', name: '黑太阳碑' });
      events.push({ type: 'toast', text: '信标上线 —— 白噪有反应了', good: true });
    }
    if (id === 'M12') {
      st.intel.logs.push('L_M12');
      st.flags.blacksunDown = true;
      events.push({ type: 'toast', text: '信号源沉默了', good: true });
      sim.autosave('黑太阳沉寂');
    }
    if (id === 'M13') {
      st.intel.logs.push('L_M13');
      st.flags.homecoming = true; // 归航（第三章终局态；四~六章继续）
      events.push({ type: 'ending3' });
    }
    // ===== 第四章（R10.10）=====
    if (id === 'M14') { st.intel.logs.push('L_M14'); events.push({ type: 'toast', text: '声纹比对：应答是合成的', good: true }); }
    if (id === 'M15') {
      st.intel.logs.push('L_M15');
      events.push({ type: 'toast', text: '底噪齐了——它模仿的每一帧都有源', good: true });
      sim.autosave('干净声纹');
    }
    if (id === 'M16') { st.intel.logs.push('L_M16'); events.push({ type: 'ch4end' }); }
    // ===== 第五章（R10.10）=====
    if (id === 'M17') { st.intel.logs.push('L_M17'); reveal(sim, 388, -16, 60); events.push({ type: 'toast', text: '井下有轨道——通向站外', good: true }); }
    if (id === 'M18') {
      st.intel.logs.push('L_M18');
      if (!st.intel.pois.includes('drillrig')) st.intel.pois.push('drillrig');
      events.push({ type: 'poiFound', name: '钻井平台' });
      events.push({ type: 'toast', text: '岩芯里有金属碎片——和频率残留', good: true });
      sim.autosave('地质芯样');
    }
    if (id === 'M19') {
      st.intel.logs.push('L_M19');
      st.flags.relaysDown = true;
      events.push({ type: 'ch5end' });
      sim.autosave('中继拆除');
    }
    // ===== 第六章（R10.10）=====
    if (id === 'M20') {
      st.intel.logs.push('L_M20');
      // 巢穴守卫此时刷新满编：玩家可能在早期章节就清过凹盆——
      // 不刷新会让 M21"肃清守卫"瞬间空完成（死人在任务开始前就不在场）
      sim.enemies = sim.enemies.filter(e => e.zone !== 'nest');
      const nestSpawn = (id2, x, z, hp) => {
        const e = WN.AI.makeEnemy({ id: id2, zone: 'nest', x, z, yaw: 0, patrol: null });
        e.hp = hp;
        e.pos = [x, WN.Terrain.height(x, z), z];
        sim.enemies.push(e);
      };
      nestSpawn('e_n1', -10, -392, 100);
      nestSpawn('e_n2', 16, -414, 100);
      nestSpawn('e_c9', 0, -430, 160);
      events.push({ type: 'toast', text: '关闭频率到手——回核心区', good: true });
    }
    if (id === 'M21') {
      st.intel.logs.push('L_M21');
      st.flags.nestCleared = true;
      if (!st.intel.pois.includes('nest')) st.intel.pois.push('nest');
      events.push({ type: 'toast', text: '守卫沉默了。阵列还亮着。', good: true });
      sim.autosave('巢穴肃清');
    }
    if (id === 'M22') {
      st.intel.logs.push('L_M22');
      st.flags.silence = true; // 真终局：静默广播
      events.push({ type: 'ending6' });
      sim.autosave('静默广播');
    }
  }

  // 迷雾揭示（世界坐标圆 → 网格）
  function reveal(sim, x, z, r) {
    const st = sim.st;
    const G = 48, W = 1000;
    if (st.intel.explored.length !== G * G) st.intel.explored = new Array(G * G).fill(0);
    for (let iz = 0; iz < G; iz++) for (let ix = 0; ix < G; ix++) {
      const wx = (ix + 0.5) / G * W - 500, wz = (iz + 0.5) / G * W - 500;
      if (Math.hypot(wx - x, wz - z) < r) st.intel.explored[iz * G + ix] = 1;
    }
  }

  function objectiveStates(st, sim) {
    const out = [];
    for (const [id, def] of Object.entries(DEFS)) {
      const m = st.missions[id];
      if (!m || m.status === 'locked') continue;
      out.push({
        id, title: def.title, desc: def.desc, status: m.status,
        objectives: def.objectives.map(o => ({ text: o.text, done: !!o.test(st, sim) })),
      });
    }
    return out;
  }

  WN.Missions = { DEFS, update, objectiveStates, reveal, objectiveTarget };
})();
