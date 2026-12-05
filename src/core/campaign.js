// Six regional chapters. Positions, interaction points, journal text and terrain
// pads share this definition; there is no second UI-only objective graph.
(function () {
  'use strict';
  const WN = globalThis.WN = globalThis.WN || {};
  const VERSION = 2;
  const SITES = [
    { id: 'convoy', name: '南线补给车队', x: -78, z: 228, h: 7, r: 35, rf: 19, style: 'convoy', chapter: 1 },
    { id: 'crossing', name: '冰河测量渡口', x: -156, z: 138, h: 3, r: 28, rf: 13, style: 'crossing', chapter: 1 },
    { id: 'forestry', name: '林务避风所', x: -295, z: 35, h: 8, r: 37, rf: 23, style: 'shelter', chapter: 1 },
    { id: 'sawmill', name: '西麓伐木场', x: -322, z: -36, h: 9, r: 43, rf: 28, style: 'sawmill', chapter: 2 },
    { id: 'weather', name: '高地气象站', x: -326, z: -116, h: 12, r: 42, rf: 25, style: 'weather', chapter: 2 },
    { id: 'railwest', name: '铁路检修所', x: -177, z: -244, h: 12, r: 33, rf: 19, style: 'shelter', chapter: 2 },
    { id: 'railyard', name: '北线脱轨货场', x: -136, z: -278, h: 13, r: 46, rf: 30, style: 'rail', chapter: 3 },
    { id: 'rescue', name: '山口救援残骸', x: -64, z: -291, h: 15, r: 28, rf: 17, style: 'wreck', chapter: 3 },
    { id: 'glacier', name: '冰川实验站', x: 130, z: -275, h: 16, r: 44, rf: 27, style: 'lab', chapter: 3 },
    { id: 'windbreak', name: '东岭避风站', x: 160, z: -214, h: 12, r: 31, rf: 18, style: 'shelter', chapter: 3 },
    { id: 'listening', name: '仿声监听阵地', x: 224, z: -218, h: 12, r: 35, rf: 23, style: 'array', chapter: 4 },
    { id: 'housing', name: 'K7 员工生活区', x: 300, z: -156, h: 11, r: 49, rf: 33, style: 'housing', chapter: 4 },
    { id: 'switchyard', name: '东翼变电场', x: 340, z: -90, h: 11, r: 34, rf: 23, style: 'power', chapter: 4 },
    { id: 'drillfield', name: '冻土深钻平台', x: 350, z: 35, h: 9, r: 46, rf: 31, style: 'drill', chapter: 5 },
    { id: 'quarry', name: '采石运输货场', x: 306, z: 142, h: 4, r: 53, rf: 32, style: 'quarry', chapter: 5 },
    { id: 'pumping', name: '冷却泵站', x: 178, z: 92, h: 7, r: 42, rf: 28, style: 'pump', chapter: 5 },
    { id: 'feedback', name: '反馈控制站', x: 142, z: -24, h: 9, r: 35, rf: 23, style: 'power', chapter: 5 },
    { id: 'frequency', name: '中央频率阵列', x: 92, z: -140, h: 12, r: 40, rf: 26, style: 'array', chapter: 6 },
    { id: 'ridgegate', name: '北岭双锁闸', x: 68, z: -254, h: 17, r: 40, rf: 26, style: 'gate', chapter: 6 },
    { id: 'isolation', name: '核心隔离环', x: 0, z: -352, h: 24, r: 43, rf: 12, style: 'gate', chapter: 6 },
    { id: 'extraction', name: '西岭应急掩体', x: -72, z: -339, h: 21, r: 38, rf: 22, style: 'shelter', chapter: 6 },
  ];
  const CHAPTERS = [
    { id: 1, title: '失联的补给线', region: '南部河谷 · 西林', start: [-2, 274], color: '#e9bf76', pace: '准备 → 首战 → 侦察 → 异常袭击 → 避风', intro: '先找补给车队。第九小队沿冰河向西走，林务站可能还有他们的消息。' },
    { id: 2, title: '哨兵之眼', region: '西麓工业带 · 雷达高地', start: [-295, 44], color: '#89c9a4', pace: '侧翼清场 → 观测 → 渗入 → 防守 → 补给', intro: '林场运走的不是木材。沿伐木场和气象站上高地，让哨兵雷达重新发声。' },
    { id: 3, title: '错误的归航', region: '北线铁路 · 山口通信网', start: [-177, -235], color: '#88bce6', pace: '搜救 → 追踪 → 高潮防守 → 声纹调查 → 转移', intro: '铁路记录里还有三段求援数据。沿北线查过去，再用长波塔呼叫撤离。' },
    { id: 4, title: '仿声者', region: '东北监听带 · K7 生活区与主站', start: [160, -205], color: '#b7a0dd', pace: '潜行选择 → 人物线索 → 外围突入 → 室内战 → 揭秘', intro: '撤离应答用了死者的声音。先关闭监听器，再去生活区寻找原始录音。' },
    { id: 5, title: '深钻计划', region: '东南钻井 · 采石货运 · 冷却管网', start: [312, -14], color: '#e1a078', pace: '维护路线 → 取芯防守 → 货场截断 → 泵站反击 → 休整', intro: 'K7 保存的是人的声纹。深钻工程把这些录音送入冻土，三条反馈支路仍在供能。' },
    { id: 6, title: '最后的静默', region: '中央阵列 · 北岭闸口 · 核心盆地', start: [142, -15], color: '#dd8a8a', pace: '解码 → 双锁 → 隔离环 → 终局防守 → 广播撤出', intro: '带着离线频谱向北。关闭反馈、隔离核心，再把停机指令送进源头。' },
  ];
  const at = (kind, text, x, z, extra = {}) => ({ kind, text, x, z, ...extra });
  const go = (text, x, z, r = 8) => at('move', text, x, z, { r });
  const use = (text, x, z, extra) => at('interact', text, x, z, extra);
  const hold = (text, x, z, seconds, extra) => at('hold', text, x, z, { seconds, r: 14, ...extra });
  const fight = (text, x, z, kinds, extra) => at('clear', text, x, z, { r: 55, encounter: kinds, ...extra });
  const defend = (text, x, z, seconds, waves, extra) => at('defend', text, x, z, { seconds, r: 24, waves, ...extra });
  const s = 'sentinel', d = 'drone', h = 'hound', H = 'heavy';
  const W = (at, kinds) => ({ at, kinds });
  const raw = [
    ['出发前的名单', 'convoy', [use('读取营地任务简报', -5, 270), go('沿南线抵达失联补给车队', -78, 240), fight('清除车队伏兵', -78, 228, [s, s]), use('取出车队西行路单', -76, 227, { clue: 'C2' })], '路单上的最后一项：向西林运送声学采样箱。第九小队没有前往核心区。'],
    ['冰河渡口', 'crossing', [use('接通渡口测量仪', -156, 138), hold('留在测量仪附近，确认冰层承载', -156, 138, 10), go('沿标杆通过冰河浅滩', -170, 108, 9)], '冰层足够通行。标杆北侧留着新鲜履带印，通向小队营地。'],
    ['林间救援', 'forestcamp', [go('搜索第九小队营地', -264, 116), fight('肃清营地巡逻队', -270, 112, [s, s]), use('调查小队野外日志', -276, 116, { clue: 'C1' })], '日志：救援频道里传来老陈的声音，但老陈从未带过这台电台。队伍转向林务站。'],
    ['黑日余波', 'blacksun', [use('连接黑太阳碑的取样探针', -286, 134), defend('保护探针并击退异常巡猎', -286, 134, 24, [W(0, [h]), W(12, [h])])], '这不是求救发射器，而是一台接收器。地下有什么东西，正学习我们的无线电。'],
    ['林务避风所', 'forestry', [go('进入林务避风所', -295, 41, 5), use('上传样本与林务运输记录', -299, 34), hold('完成离线比对', -299, 34, 8, { r: 10 })], '运输记录指向伐木场和西北雷达。林务站留下了干燥衣物、弹药与一段可以安心休息的夜晚。', { checkpoint: [-295, 44], rest: true }],
    ['伐木场侧翼', 'sawmill', [go('从东侧观察伐木场', -299, -23), fight('清除木材堆场守卫', -322, -36, [s, s, h]), use('查验军用货物清单', -318, -42)], '锯木设备已经停用，仓库却一直向气象站发送恒温箱。箱内标签写着“声纹标定”。'],
    ['高地观测', 'weather', [use('启动气象采集站', -320, -110), defend('保护观测设备，下载风暴窗口', -320, -110, 30, [W(0, [s]), W(16, [d])])], '数据中出现人为发射周期。先恢复雷达供电，才能分辨风暴和干扰。', { checkpoint: [-326, -105] }],
    ['哨兵电源', 'radar', [go('接近雷达发电机房', -228, -178), fight('肃清雷达南侧警戒线', -239, -181, [s, s, s]), use('重置发电机外部配电柜', -230, -181)], '柴油机重新转动。控制室可以启动了；天线下方的铁路编号，和小队的路单一致。'],
    ['风暴窗口', 'radar', [use('启动哨兵雷达控制台', -244.4, -198.4, { physical: 'radarConsole' }), defend('在南侧天线场保持同步并肃清增援', -248, -181, 40, [W(0, [s, s]), W(22, [s, d])], { r: 32, effect: 'radar' })], '雷达恢复天气预报。北线有三个求援数据包，沿铁路到长波塔能够逐一还原。', { checkpoint: [-244, -183] }],
    ['北线通行证', 'railwest', [go('抵达铁路检修所', -177, -236), use('读取北线封锁记录', -181, -245), hold('解开列车数据索引', -181, -245, 8, { r: 10 })], '封锁记录记载着三次失败撤离。最近的一次就在十九天前，第九小队仍有成员到过北线。', { checkpoint: [-177, -235], rest: true }],
    ['脱轨列车', 'railyard', [go('搜索北线脱轨货场', -140, -265), fight('清除列车旁的巡逻队', -136, -278, [s, s, h]), use('取回列车黑匣 · 运输时间', -130, -274, { clue: 'B1' })], '列车先运走了人，又把标着人名的设备运了回来。时间戳落在事故后的第九天。'],
    ['山口回声', 'rescue', [fight('排除救援残骸上空的无人机', -64, -291, [d, d]), use('回收救援黑匣 · 频道源头', -61, -288, { clue: 'B2' }), hold('过滤黑匣底噪', -61, -288, 10)], '撤离呼叫曾被转发到冰川实验站。先用长波塔呼叫基地，看看这次谁会回答。'],
    ['长波上线', 'commtower', [use('连接通信塔外部接线台', 45, -318), defend('守住长波链路，等待撤离应答', 43, -322, 44, [W(0, [s, h]), W(24, [s, d])], { r: 28 })], '“收到，原地等候。”应答用了老陈的呼号。可是他的死亡证明已经封存三年。', { checkpoint: [48, -306] }],
    ['不该出现的应答', 'glacier', [go('进入冰川实验站接收室', 130, -267, 6), use('回收实验站黑匣 · 原始声纹', 126, -276, { clue: 'B3' }), hold('比对原始声纹与撤离应答', 126, -276, 14, { r: 11 })], '应答在拼接旧录音，而且对你的坐标有反应。K7 的医务室保留着声纹采集名单。'],
    ['东行转移', 'windbreak', [fight('突破东岭截听小队', 160, -214, [s, s, h]), use('在避风站关闭主动呼叫', 156, -215)], '你拒绝了伪造的撤离指令。去东北监听站切断它的耳朵，再进入 K7 的生活区。', { checkpoint: [160, -205], rest: true }],
    ['无线电静默', 'listening', [go('沿西侧岩脊进入监听区', 200, -207, 7), go('避开正面哨位，接近设备背侧', 216, -228, 7), use('关闭仿声监听器', 223, -221)], '监听器已关。保持静默可让 K7 外围少一组追踪兵；被发现仍可强行突破。', { stealth: true, patrol: [s, s], checkpoint: [210, -231] }],
    ['名单上的人', 'housing', [go('搜索 K7 员工生活区', 300, -143), fight('肃清生活区庭院', 300, -156, [s, s, s]), use('在医务室核对采样名单', 296, -157), hold('从记录中恢复工程师留言', 296, -157, 12, { r: 10 })], '工程师林岚的留言：白噪系统保存了所有受试者的声纹。老陈是第一批样本，求救声不是活人的位置。', { checkpoint: [300, -145] }],
    ['东翼断眼', 'switchyard', [fight('清除东翼变电场警戒', 340, -90, [s, s], { alarmExtra: [h, s] }), use('切断 K7 外围定位回路', 336, -89)], '定位回路停了。穿过南侧维修门进入主站，主电网和监听回路是分开的。'],
    ['黑暗中的电机', 'facility', [go('进入 K7 大厅', 300, -28, 5), fight('清除大厅与实验走廊守卫', 300, -32, [s, s], { positions: [[296, -30], [308, -35]], r: 22 }), use('合上 K7 主断路器', 293.2, -31.1, { physical: 'breaker', effect: 'power' })], '主站照明恢复。档案柜的时间戳证实：事故不是泄漏，而是一次继续运行到今天的实验。'],
    ['活人的证词', 'facility', [use('恢复实验室封存证词', 308.2, -36.6, { physical: 'clueLab', clue: 'C3' }), hold('解密林岚留下的停机图纸', 307, -36, 12, { r: 9 }), go('从南侧离站，抵达维修集结点', 314, -17, 6)], '林岚留下了一条地面检修路。先取出冻土芯样，再切断货场、泵站与反馈站的三条供能支路。', { checkpoint: [312, -14], rest: true }],
    ['维护通道', 'drillfield', [use('开启 K7 外部检修线路图', 314, -17, { effect: 'hatchOpen' }), go('沿地面管廊抵达检修转角', 335, 4, 7), go('从西侧进入深钻平台', 336, 32, 7)], '维护井已经坍塌，地面管廊仍然相通。沿黄色检修标记绕行，无需进入无法通行的井下。'],
    ['冻土岩芯', 'drillfield', [fight('肃清钻井工作面', 350, 35, [s, s, h]), use('启动旧式取芯机', 347, 37), defend('保护取芯机并回收芯样', 347, 37, 38, [W(0, [s, h]), W(22, [H])], { effect: 'coreSample', r: 27 })], '芯样中不是天然矿层，而是大量金属谐振片。机器依靠三条地表支路保持共振。', { checkpoint: [340, 48] }],
    ['采石货场', 'quarry', [go('进入采石运输货场', 301, 128), fight('肃清货场中继守卫', 306, 142, [s, s, d]), use('断开运输中继与皮带供能', 302, 139, { effect: 'relay1' })], '一号支路停机。矿车里全是报废接收器；运输网曾把人的声音当作原料。'],
    ['冷却回路', 'pumping', [use('关闭泵站东侧进水阀', 191, 94), use('切换西侧旁路阀', 170, 84), defend('守住降压回路并清除反扑', 178, 92, 36, [W(0, [s, h]), W(20, [s, d])], { effect: 'relay2', r: 29 })], '冷却支路降压，远处的噪声开始断续。最后一条反馈线经过中央控制站。', { checkpoint: [178, 107] }],
    ['断开反馈', 'feedback', [go('抵达反馈控制站', 142, -11), use('隔离最后一条反馈支路', 138, -25, { effect: 'relay3' }), hold('离线整理芯样与雷达频谱', 138, -25, 14, { effect: 'relaysDown', r: 14 })], '三条反馈线全部隔离。你有了真实的停机频谱，中央阵列可以生成一次性的关闭码。', { checkpoint: [142, -15], rest: true }],
    ['频率之钥', 'frequency', [fight('肃清中央频率阵列', 92, -140, [s, h, d]), use('装载芯样频谱与黑匣密钥', 88, -140), hold('离线生成关闭频率', 88, -140, 18, { effect: 'freqKey', r: 16 })], '关闭码只在反馈线断开的情况下有效。先隔离北岭双锁，再突破核心封锁。'],
    ['山脊双锁', 'ridgegate', [fight('突破北岭闸口守卫', 68, -254, [s, s, h, d]), use('解除东侧隔离锁', 85, -251), use('解除西侧隔离锁', 55, -261)], '双锁解除。源头不再能把能量反送进区域电网，你终于可以进入隔离环。', { checkpoint: [67, -241] }],
    ['核心隔离环', 'isolation', [go('穿过核心区南侧断口', 0, -341, 8), fight('清除隔离环守卫', 0, -352, [s, s, H]), use('切开西侧回声导线', -22, -361), use('切开东侧回声导线', 22, -361)], '隔离完成。所有伪造的求援声汇聚到同一个源头；停机阵列就在盆地里。', { checkpoint: [0, -338] }],
    ['白噪之巢', 'core', [fight('肃清核心盆地守卫', 0, -399, [s, s, H], { positions: [[-20, -395], [20, -400], [0, -414]], r: 45 }), use('将关闭码写入核心阵列', 0, -406, { effect: 'coreDefense' }), defend('保护写入过程，肃清全部反扑', 0, -404, 56, [W(0, [s, h, d]), W(30, [s, h, H])], { r: 32, effect: 'coreLinked', angle: Math.PI / 2 })], '写入完成。阵列不再模仿人声，最后一步是确认广播，带着记录离开这里。', { checkpoint: [8, -388] }],
    ['静默广播', 'extraction', [use('确认广播停机指令', 1, -406), hold('保持链路直到广播结束', 1, -406, 12, { r: 28, effect: 'silenceBroadcast' }), go('沿西侧山脊撤入应急掩体', -72, -330, 7)], '频道里第一次只有风声。你带回了原始记录，也带回了那些一直被机器借用的名字。', { checkpoint: [-72, -330], rest: true }],
  ];
  const DEFS = {}, ORDER = [];
  raw.forEach(([title, site, steps, story, opts = {}], i) => {
    const id = `M${i + 1}`, chapter = Math.floor(i / 5) + 1;
    steps.forEach((o, j) => { o.id = `s${j + 1}`; o.key = `${id}:${o.id}`; o.r ??= 2.2; });
    DEFS[id] = { id, title, site, chapter, order: i, steps, story, desc: story, ...opts };
    ORDER.push(id);
  });
  function initialMissions(chapter = 1) {
    return Object.fromEntries(ORDER.map((id, i) => [id, { status: i < (chapter - 1) * 5 ? 'done' : i === (chapter - 1) * 5 ? 'active' : 'locked' }]));
  }
  function initialState(chapter = 1) {
    const [x, z] = CHAPTERS[chapter - 1].start;
    return { version: VERSION, chapter, steps: {}, encounters: {}, elapsed: 0, checkpoint: { x, z, chapter }, alarms: {}, chapterTimes: {} };
  }
  WN.Campaign = { VERSION, SITES, CHAPTERS, DEFS, ORDER, initialMissions, initialState };
})();
