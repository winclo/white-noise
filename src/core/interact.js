// ============================================================
// WN.Interact — 交互系统（E 键）：门 / 控制台 / 断路器 / 线索 /
// 拾取 / 补给。所有结果写入权威 state 并广播事件。
// ============================================================
(function () {
  'use strict';
  const WN = (globalThis.WN = globalThis.WN || {});
  const { dist2d } = WN.Mx;

  const CAP = WN.State.AMMO_CAPS;

  // 找到玩家面前的最佳交互点（距离 + 朝向加权）
  function find(sim) {
    const pl = sim.player;
    let best = null, bs = 1e9;
    for (const it of sim.wd.inters) {
      if (it.consumed) continue;
      if (it.type === 'campaign' && !WN.Missions.available(sim.st, it)) continue;
      // worldDef 每次读档会重建；是否已拾取必须以存档状态判断。
      if (it.type === 'clue' && sim.st.intel.clues.includes(it.clue)) continue;
      if ((it.type === 'pickup' || it.type === 'ammocache') && sim.st.looted?.[it.id]) continue;
      // R10.11 quest 任务门控：所属任务未激活/已完成 → 不出 prompt
      // （否则终局交互可被提前完成——M22 locked 时即可置位 silenceBroadcast，实测踩坑）
      if (it.type === 'quest' && it.mission) {
        const m = sim.st.missions[it.mission];
        if (!m || m.status !== 'active') continue;
      }
      const d = dist2d(pl.pos, [it.x, 0, it.z]);
      if (d > (it.r + 1.6)) continue;
      if (it.type === 'campaign' && WN.Collision.losBlocked(sim.world, WN.Sim.eyePos(sim), [it.x, WN.Terrain.height(it.x, it.z) + 1.62, it.z])) continue;
      // 朝向：不看向也不硬性排除，仅加权
      const ang = Math.atan2(-(it.x - pl.pos[0]), -(it.z - pl.pos[2]));
      const off = Math.abs(WN.Mx.angDiff(ang, pl.yaw));
      if (off > 1.5 && d > 1.6) continue;
      const s = d + off * 2.5;
      if (s < bs) { bs = s; best = it; }
    }
    // 门：作为交互点动态生成
    for (const dr of sim.wd.doors) {
      const cx = (dr.min[0] + dr.max[0]) / 2, cz = (dr.min[2] + dr.max[2]) / 2;
      const d = dist2d(pl.pos, [cx, 0, cz]);
      if (d > 2.2) continue;
      const s = d - 0.5; // 门优先
      if (s < bs) {
        bs = s;
        best = { doorRef: dr, id: dr.id, label: dr.label, x: cx, z: cz, type: 'door' };
      }
    }
    return best;
  }

  function promptText(sim, it) {
    if (!it) return null;
    if (it.type === 'campaign') return `[E] ${it.label}`;
    if (it.type === 'door') {
      const dr = it.doorRef;
      if (dr.jammed) return `[E] ${dr.label} —— 卡死`;
      if (dr.locked === 'power' && !sim.st.facilities.power) return `[E] ${dr.label} —— 无电`;
      return WN.State.Q.doorOpen(sim.st, dr.id) ? `[E] 关上 ${dr.label}` : `[E] 打开 ${dr.label}`;
    }
    if (it.type === 'console') {
      if (it.id === 'coreConsole') {
        if (sim.st.flags.coreLinked) return '中继阵列运行中';
        if (sim.st.flags.coreDefense) return '链路建立中——守住阵列！';
        return `[E] 启动 ${it.label}`;
      }
      return sim.st.facilities.radar ? '雷达运行中' : `[E] 启动 ${it.label}`;
    }
    if (it.type === 'quest') return sim.st.flags[it.flag] ? '已完成' : `[E] ${it.label}`;
    if (it.type === 'breaker') return sim.st.facilities.power ? '电网运行中' : `[E] 合上 ${it.label}`;
    if (it.type === 'clue') return `[E] 调查 ${it.label}`;
    if (it.type === 'pickup') return sim.st.looted?.[it.id] ? '已取空' : `[E] 拾取 ${it.label}`;
    if (it.type === 'ammocache') return sim.st.looted?.[it.id] ? '已取空' : `[E] 打开 ${it.label}`;
    if (it.type === 'supply') {
      const c = sim.st.supply.charges;
      return c > 0 ? `[E] 补给（剩余 ${c} 次）` : '补给耗尽 —— 恢复设施可获补给';
    }
    return null;
  }

  function use(sim, it) {
    const st = sim.st;
    if (!it) return null;
    if (it.type === 'campaign') return WN.Missions.interact(sim, it);
    if (it.type === 'door') return useDoor(sim, it.doorRef);
    if (it.type === 'console') {
      // R9 第二章：核心区中继阵列——启动后进入守御战（两波敌人），肃清后链路完成
      if (it.id === 'coreConsole') {
        if (st.flags.coreLinked) return null;
        if (st.flags.coreDefense) return { toast: '链路建立中——守住阵列！', warn: true };
        st.flags.coreDefense = 1; // sim 主循环守御导演接管（计时刷波 + 肃清判定）
        st.supply.charges += 2;
        sim.emitSound([it.x, 0, it.z], 'machinery', 140, { byPlayer: false });
        sim.autosave('中继阵列启动');
        return { toast: '链路建立中——白噪来了，守住阵列！', good: true };
      }
      if (st.facilities.radar) return null;
      st.facilities.radar = true;
      st.flags.radarOn = true;  // R14.4 雷达站控制台塔尖点亮用
      st.supply.charges += 2;
      sim.events.push({ type: 'radarOn' });
      sim.emitSound([it.x, 0, it.z], 'machinery', 80, { byPlayer: false });
      sim.autosave('雷达站恢复');
      return { toast: '哨兵雷达已上线 —— 天气预报可用（J / M 查看任务地图）', good: true };
    }
    // R9.4 第三章：一次性剧情交互（天线阵校准/信标布设/电台呼叫）
    if (it.type === 'quest') {
      if (st.flags[it.flag]) return null;
      if (it.mission && sim.st.missions[it.mission]?.status !== 'active') return null;  // R10.11 门控兜底
      st.flags[it.flag] = true;
      sim.emitSound([it.x, 0, it.z], 'machinery', 40, { byPlayer: true });
      sim.autosave(it.label);
      return { toast: `${it.label} —— 完成`, good: true };
    }
    if (it.type === 'breaker') {
      if (st.facilities.power) return null;
      st.facilities.power = true;
      st.supply.charges += 2;
      st.flags.enteredFacility = true;
      sim.events.push({ type: 'powerOn' });
      sim.emitSound([it.x, 0, it.z], 'machinery', 100, { byPlayer: false });
      // 通电的代价：惊动附近敌对单位（世界事件，因果明确；R9.4 修正为压缩后设施坐标）
      sim.emitSound([300, 0, -32], 'alarm', 260, { byPlayer: false });
      sim.autosave('K-7 电网恢复');
      return { toast: '电网恢复 —— K-7 照明与安全门 S-2 已通电', good: true };
    }
    if (it.type === 'clue') {
      if (!st.intel.clues.includes(it.clue)) {
        st.intel.clues.push(it.clue);
        it.consumed = true; // 已调查的线索不再出 prompt（R6：残留 prompt 曾刷 E）
        const NOTES = {
          C1: '营地日志：「……风暴比预报早了六个小时。老陈去 K-7 查主断路器，还没回来。」',
          C2: '记录仪：「有人从核心区方向过来。他们穿着我们的制服，但频道里全是白噪。」',
          C3: '设备残骸：最后一帧数据指向核心区，时间戳在事故后第 9 天。',
          B1: '黑匣一号：「离信号源越近，表就走得越慢。别在这里过夜。」',
          B2: '黑匣二号：「不是设备在响。是冻土下面有什么，在学我们的设备响。」',
          B3: '黑匣三号：「白噪有节律了——是求援码。发信人署名：老陈。」',
        };
        st.intel.logs.push('L_' + it.clue);
        sim.autosave('线索：' + it.label);
        return { toast: NOTES[it.clue] ?? it.label, good: true };
      }
      return { toast: '已调查过。' };
    }
    // R10.8 弹药补给箱：全弹药 reserves 补给（用户反馈"每个据点要有弹药补给"）——与 pickup 同级
    if (it.type === 'ammocache') {
      st.looted = st.looted ?? {};
      if (st.looted[it.id]) return null;
      st.looted[it.id] = true;
      it.consumed = true;
      const pl2 = st.player;
      pl2.ammo.ammo556 = Math.min(CAP.ammo556, (pl2.ammo.ammo556 ?? 0) + 60);
      pl2.ammo.ammo9 = Math.min(CAP.ammo9, (pl2.ammo.ammo9 ?? 0) + 40);
      pl2.ammo.ammo12 = Math.min(CAP.ammo12, (pl2.ammo.ammo12 ?? 0) + 8);
      pl2.ammo.ammo762 = Math.min(CAP.ammo762, (pl2.ammo.ammo762 ?? 0) + 10);  // R14 狙击 7.62 入补给池
      pl2.ammo.grenade = Math.min(CAP.grenade, (pl2.ammo.grenade ?? 0) + 1);
      sim.events.push({ type: 'pickup' });
      return { toast: '弹药补给：5.56+60 · 9mm+40 · 12号+8 · 7.62+10 · 手雷+1', good: true };
    }
    if (it.type === 'pickup') {
      st.looted = st.looted ?? {};
      if (st.looted[it.id]) return null;
      st.looted[it.id] = true;
      it.consumed = true;
      const ammoKey = it.give; // 必须先于使用声明（R6：TDZ 曾炸掉主循环——K5 输入管道首次踩中）
      if (ammoKey === 'med') {
        st.player.meds = Math.min(3, (st.player.meds ?? 0) + 1);
        sim.events.push({ type: 'pickup' });
        return { toast: '急救包 +1', good: true };
      }
      const gives = { ammo556: 40, ammo9: 50, ammo12: 10, ammo762: 10 };
      st.player.ammo[ammoKey] = Math.min(CAP[ammoKey], (st.player.ammo[ammoKey] ?? 0) + (gives[ammoKey] ?? 20));
      sim.events.push({ type: 'pickup' });
      return { toast: `${it.label} +${gives[ammoKey] ?? 20}`, good: true };
    }
    if (it.type === 'supply') {
      if (st.supply.charges <= 0) return { toast: '补给耗尽。', warn: true };
      st.supply.charges--;
      const pl = st.player;
      for (const k of Object.keys(CAP)) pl.ammo[k] = CAP[k];
      for (const wid of pl.weapons) pl.mag[wid] = WN.State.MAGS[wid];
      pl.meds = 5;
      sim.events.push({ type: 'pickup' });
      sim.autosave('营地补给');
      return { toast: '补给完成：弹药与医疗包已补满', good: true };
    }
    return null;
  }

  function useDoor(sim, dr) {
    const st = sim.st;
    if (dr.jammed) return { toast: '门轴锈死，打不开。', warn: true };
    if (dr.locked === 'power' && !st.facilities.power) return { toast: '电磁锁未通电。', warn: true };
    const open = WN.State.Q.doorOpen(st, dr.id);
    st.doors[dr.id] = !open;
    const cx = (dr.min[0] + dr.max[0]) / 2, cz = (dr.min[2] + dr.max[2]) / 2;
    sim.emitSound([cx, 0, cz], 'door', 8, { byPlayer: true }); // 门轴声很轻：逐屋拉怪而非惊动全站
    sim.events.push({ type: 'door', id: dr.id, open: !open });
    return null;
  }

  WN.Interact = { find, use, promptText };
})();
