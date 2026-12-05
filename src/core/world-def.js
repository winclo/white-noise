// ============================================================
// WN.WorldDef — 禁区地图权威定义（round 1）
// 一份数据同时生成：碰撞体、渲染规格、交互点、地标、巡逻、藏身处
// 区域：营地(南) / 开放冻原 / 低能见度森林(西) / 哨兵雷达站(西北高地)
//       冻结河道 / 通信塔(北·地标) / 地下科研设施(东) / 事故核心区(极北·远观)
// 注意：门的 AABB 必须完全覆盖墙上预留的门洞（略厚于墙），防止穿缝。
// ============================================================
(function () {
  'use strict';
  const WN = (globalThis.WN = globalThis.WN || {});
  const C = WN.Collision;
  const T_ = { h: (x, z) => WN.Terrain.height(x, z) };

  function build(seed) {
    const world = C.createWorld();
    const visuals = [];   // 渲染规格（含所有碰撞盒的可见表达 + 纯装饰）
    const inters = [];    // 交互点
    const doors = [];     // 门注册（id→AABB + 标签/锁）
    const pois = [];      // 兴趣点/地标
    const spawns = [];    // 敌人初始布点
    const lights = [];    // 灯光规格（facility/power 等条件灯）
    const covers = [];    // 藏身点（构建期从矮墙/掩体生成）
    const shelters = [];  // Roof bounds used by weather rendering.
    const rng = WN.Rng.stream(seed, 'world');

    function pushBox(min, max, opt = {}) {
      if (opt.visual !== false) visuals.push({ kind: 'box', min, max, mat: opt.mat ?? 'concrete', id: opt.id ?? null });
      if (opt.collide !== false) C.addBox(world, min, max, { id: opt.id });
      if (opt.cover !== false && !opt.id) {
        const cx = (min[0] + max[0]) / 2, cz = (min[2] + max[2]) / 2;
        const hy = max[1] - min[1];
        if (hy > 0.7 && hy < 6 && (max[0] - min[0]) < 14 && (max[2] - min[2]) < 14) {
          covers.push(
            { x: max[0] + 0.9, z: cz, y: min[1], nx: 1, nz: 0 },
            { x: min[0] - 0.9, z: cz, y: min[1], nx: -1, nz: 0 },
            { x: cx, z: max[2] + 0.9, y: min[1], nx: 0, nz: 1 },
            { x: cx, z: min[2] - 0.9, y: min[1], nx: 0, nz: -1 },
          );
        }
      }
    }
    function pushCyl(x, z, r, y0, y1, opt = {}) {
      visuals.push({ kind: 'cyl', x, z, r, y0, y1, mat: opt.mat ?? 'metal' });
      if (opt.collide !== false) C.addCyl(world, x, z, r, y0, y1);
    }
    function addDoor(id, min, max, opt = {}) {
      C.addDoor(world, id, min, max);
      doors.push({ id, min, max, ...opt });
      visuals.push({ kind: 'door', id, min, max, mat: opt.mat ?? 'door' });
    }
    // 带门洞的矩形墙体（th 墙厚；gap.off 为沿墙坐标的洞中心）
    function wallsRect(x0, z0, x1, z1, h, y0, opt = {}) {
      const th = opt.th ?? 0.28, gaps = opt.gaps ?? [];
      const mat = opt.mat ?? 'concrete';
      function seg(side, a, b) {
        if (b - a < 0.01) return;
        if (side === 'n') pushBox([a, y0, z0 - th], [b, y0 + h, z0], { mat });
        else if (side === 's') pushBox([a, y0, z1], [b, y0 + h, z1 + th], { mat });
        else if (side === 'w') pushBox([x0 - th, y0, a], [x0, y0 + h, b], { mat });
        else pushBox([x1, y0, a], [x1 + th, y0 + h, b], { mat });
      }
      for (const side of ['n', 's', 'w', 'e']) {
        const L0 = side === 'n' || side === 's' ? x0 : z0;
        const L1 = side === 'n' || side === 's' ? x1 : z1;
        const gs = gaps.filter(g => g.side === side).sort((a, b) => a.off - b.off);
        let cur = L0;
        for (const g of gs) {
          const g0 = g.off - g.w / 2, g1 = g.off + g.w / 2;
          if (g0 > cur) seg(side, cur, g0);
          if (g.h) { // 门楣
            if (side === 'n') pushBox([g0, y0 + g.h, z0 - th], [g1, y0 + h, z0], { mat });
            else if (side === 's') pushBox([g0, y0 + g.h, z1], [g1, y0 + h, z1 + th], { mat });
            else if (side === 'w') pushBox([x0 - th, y0 + g.h, g0], [x0, y0 + h, g1], { mat });
            else pushBox([x1, y0 + g.h, g0], [x1 + th, y0 + h, g1], { mat });
          }
          cur = g1;
        }
        if (cur < L1) seg(side, cur, L1);
      }
      if (opt.roof !== false) {
        shelters.push({ min: [x0 - th, y0, z0 - th], max: [x1 + th, y0 + h + .22, z1 + th] });
        pushBox([x0 - th, y0 + h, z0 - th], [x1 + th, y0 + h + 0.22, z1 + th], { mat: opt.roofMat ?? 'dark', cover: false });
        // R15 屋顶雪被；R17.4 外覆垂边（旧内缩式从低角度读作"悬空白板"）
        if (opt.roofSnow !== false) {
          pushBox([x0 - th - 0.07, y0 + h + 0.1, z0 - th - 0.07], [x1 + th + 0.07, y0 + h + 0.3, z1 + th + 0.07], { mat: 'snow', cover: false });
        }
      }
      // R15 墙根雪堆：四周自动撒 2~4 个压扁雪丘，把建筑"坐"进雪里（避开门洞）
      if (opt.baseDrifts !== false) {
        const cxm = (x0 + x1) / 2, czm = (z0 + z1) / 2;
        const spots = [
          [cxm, z0 - th - 0.9], [x0 - th - 0.9, czm],
          [x0 + (x1 - x0) * 0.24, z1 + th + 0.9], [x1 + th + 0.9, z0 + (z1 - z0) * 0.3],
        ];
        let di = 0;
        for (const [dx, dz2] of spots) {
          // 离任一门洞中心 <3.5m 的位置跳过（不堵门）
          const nearGap = gaps.some(g => {
            const gx = g.side === 'w' ? x0 - th : g.side === 'e' ? x1 + th : g.off;
            const gz = g.side === 'n' ? z0 - th : g.side === 's' ? z1 + th : g.off;
            return Math.hypot(dx - gx, dz2 - gz) < 3.5;
          });
          if (nearGap) continue;
          visuals.push({ kind: 'drift', x: dx, z: dz2, y: T_.h(dx, dz2), s: 0.8 + ((di++ * 7 + x0 + z0) % 3) * 0.18 });
        }
      }
    }

    // ================= 营地（安全据点，南）=================
    {
      const bx = 0, bz = 270;
      for (const [ox, oz, rot] of [[-8, -6, 0.4], [9, -2, 2.2], [2, 10, 1.2]]) {
        visuals.push({ kind: 'tent', x: bx + ox, z: bz + oz, rot });
      }
      for (const [sx2, sz2] of [[bx - 6, bz + 14], [bx + 3.4, bz + 15]]) {
        pushCyl(sx2, sz2, 0.55, T_.h(sx2, sz2), T_.h(sx2, sz2) + 0.3, { mat: 'wood', collide: false });
        pushCyl(sx2, sz2, 0.18, T_.h(sx2, sz2) + 0.3, T_.h(sx2, sz2) + 0.78, { mat: 'wood', collide: false });
      }
      pushBox([bx + 12, T_.h(bx + 12, bz + 13), bz + 12], [bx + 13.6, T_.h(bx + 12, bz + 13) + 1.2, bz + 15.2], { mat: 'crate' });
      pushBox([bx - 14, T_.h(bx - 14, bz + 6), bz + 5], [bx - 12.4, T_.h(bx - 14, bz + 6) + 1.0, bz + 8], { mat: 'crate' });
      pushCyl(bx + 4, bz - 10, 0.18, 0, 11, { mat: 'mast' });
      lights.push({ x: bx - 8, y: T_.h(bx, bz) + 2.6, z: bz - 6, color: 0xffc88a, i: 2.2, d: 18, always: true });
      lights.push({ x: bx + 9, y: T_.h(bx, bz) + 2.6, z: bz - 2, color: 0xffc88a, i: 1.8, d: 14, always: true });
      inters.push({ id: 'supply', type: 'supply', x: bx + 8, z: bz + 14, r: 2.0, label: '补给箱' });
      pois.push({ id: 'basecamp', name: '七号营地', x: bx, z: bz, landmark: false });
      // 指挥帐篷（大）+ 通信桌 + 发电机 + 电缆 + 灯串 + 指路牌 + 热源
      visuals.push({ kind: 'tent', x: bx - 13, z: bz - 12, rot: 0.8, big: true });
      // R15：旧 tarp 方箱已由 A-frame 大帐模型取代（避免重叠）
      pushBox([bx - 14.8, T_.h(bx - 15, bz - 13), bz - 13.8], [bx - 14.2, T_.h(bx - 15, bz - 13) + 1.0, bz - 12.6], { mat: 'crate' }); // 通信桌
      pushCyl(bx - 13, bz - 13.2, 0.05, T_.h(bx - 13, bz - 13.2) + 1.0, T_.h(bx - 13, bz - 13.2) + 3.4, { mat: 'mast', collide: false });
      // 发电机（柴油+排气管）
      pushBox([bx + 6.2, T_.h(bx + 6.5, bz + 4), bz + 3.2], [bx + 8.2, T_.h(bx + 6.5, bz + 4) + 1.1, bz + 5.2], { mat: 'gen' });
      pushCyl(bx + 7.8, bz + 4.8, 0.09, T_.h(bx + 7.8, bz + 4.8) + 1.1, T_.h(bx + 7.8, bz + 4.8) + 2.1, { mat: 'stack', collide: false });
      // 电缆：发电机 → 桅杆 → 帐篷
      visuals.push({ kind: 'cable', x1: bx + 8.2, z1: bz + 4.2, x2: bx + 4.2, z2: bz - 9.8, y: T_.h(bx, bz) + 0.4 });
      // 补给箱堆叠
      pushBox([bx + 9.6, T_.h(bx + 9.8, bz + 13.4), bz + 12.8], [bx + 11.2, T_.h(bx + 9.8, bz + 13.4) + 0.9, bz + 14.4], { mat: 'crate' });
      pushBox([bx + 9.8, T_.h(bx + 9.8, bz + 13.4) + 0.95, bz + 13.0], [bx + 11.0, T_.h(bx + 9.8, bz + 13.4) + 1.6, bz + 14.2], { mat: 'crate' });
      // 两幅有通道的挡风布：碰撞与可见布面同形，中央保留营地视线和行走入口。
      for (const cx of [-4.2, 4.2]) {
        const z = bz + 18;
        const y = T_.h(cx, z);
        C.addBox(world, [cx - 1.8, y, z - 0.12], [cx + 1.8, y + 1.45, z + 0.12]);
        visuals.push({ kind: 'windbreak', x: cx, y, z, w: 3.6, h: 1.45 });
      }
      // 灯串（发电机→桅杆→指挥帐篷之间的小灯）
      for (const [lx, lz] of [[bx + 5.5, bz - 3], [bx + 2, bz - 6], [bx - 6, bz - 9], [bx - 10, bz - 11]]) {
        visuals.push({ kind: 'bulb', x: lx, z: lz, y: T_.h(lx, lz) + 2.3 });
      }
      lights.push({ x: bx - 4, y: T_.h(bx, bz) + 2.4, z: bz - 7, color: 0xffd9a0, i: 0.9, d: 9, always: true });
      // 指路牌（视觉方向指示：雷达站← / K-7→）
      visuals.push({ kind: 'signpost', x: bx - 2, z: bz + 14, y: T_.h(bx - 2, bz + 14) });
      // 通道内的成对雪地脚印；旧坐标 z=367..372 在营地外，因而从未出现。
      for (let step = 0; step < 13; step++) {
        const fx = (step % 2 ? 0.43 : -0.43) + Math.sin(step * 2.1) * 0.08;
        const fz = bz + 30 - step * 1.45;
        visuals.push({ kind: 'footprint', x: fx, z: fz, y: T_.h(fx, fz) + 0.035, rot: Math.sin(step * 1.7) * 0.1 });
      }
      visuals.push({ kind: 'decal', x: bx + 6, z: bz + 8, y: T_.h(bx + 6, bz + 8) + 0.03, w: 0.7, d: 6 }); // 拖痕
      visuals.push({ kind: 'drift', x: bx - 6, z: bz + 17, y: T_.h(bx - 6, bz + 17), s: 2.2 });
      visuals.push({ kind: 'drift', x: bx + 11, z: bz + 16, y: T_.h(bx + 11, bz + 16), s: 1.6 });
    }

    // ================= 哨兵雷达站（西北高地）=================
    {
      const px = -248, pz = -195, gy = 15.0;
      // 主营房（可进入，双房间）：南门 R-1、西门 R-2
      wallsRect(px - 9, pz - 5.5, px + 9, pz + 5.5, 3.1, gy, {
        mat: 'metal', roofMat: 'metalroof',
        gaps: [{ side: 's', off: px + 4, w: 1.7, h: 2.2 }, { side: 'w', off: pz, w: 1.6, h: 2.2 }],
      });
      addDoor('R-1', [px + 3.1, gy, pz + 5.42], [px + 4.9, gy + 2.2, pz + 5.86], { label: '雷达站木门' });
      addDoor('R-2', [px - 9.36, gy, pz - 0.8], [px - 8.92, gy + 2.2, pz + 0.8], { label: '西侧铁门' });
      // 内隔墙（东侧房间到 z=pz+1.2，南侧为开放式通道）
      pushBox([px - 0.14, gy, pz - 5.5], [px + 0.14, gy + 3.1, pz + 1.2], { mat: 'metal', cover: false });
      lights.push({ x: px - 4.5, y: gy + 2.7, z: pz - 2, color: 0xffd9a0, i: 0, d: 13, facility: 'radar' });
      lights.push({ x: px + 4.5, y: gy + 2.7, z: pz + 2.5, color: 0x9fd8ff, i: 1.4, d: 11, always: true }); // 应急灯常亮
      pushBox([px + 4.4, gy, pz - 4.2], [px + 6.2, gy + 1.05, pz - 2.6], { mat: 'console' }); // 控制台体
      inters.push({ id: 'radarConsole', type: 'console', x: px + 3.6, z: pz - 3.4, r: 1.4, label: '雷达控制台', mission: 'M1' });
      // R14.4 寻路性：控制台在暗室内部，室外看不出入口——塔尖提示 + R-1 门口暖光
      visuals.push({ kind: 'questtip', x: px + 3.6, z: pz - 3.4, y: gy + 3.6, flag: 'radarOn' });
      lights.push({ x: px + 4, y: gy + 2.8, z: pz + 4.8, color: 0xffd9a0, i: 1.1, d: 9, always: true });
      // 发电机房（西门 G-1）
      wallsRect(px + 16, pz + 1, px + 23, pz + 6.5, 2.7, gy, {
        mat: 'rust', roofMat: 'rustroof', gaps: [{ side: 'w', off: pz + 3.7, w: 1.5, h: 2.15 }],
      });
      addDoor('G-1', [px + 15.64, gy, pz + 2.9], [px + 16.08, gy + 2.15, pz + 4.5], { label: '机房铁门' });
      pushCyl(px + 19.5, pz + 3.7, 0.8, gy, gy + 1.5, { mat: 'gen', collide: false });
      // 雷达塔 + 天线（地标）
      pushCyl(px - 22, pz + 22, 1.5, gy, gy + 34, { mat: 'tower' });
      for (let i = 1; i < 5; i++) {
        pushCyl(px - 22 + Math.cos(i * 1.7) * 1.4, pz + 22 + Math.sin(i * 1.7) * 1.4, 0.22, gy, gy + 30, { mat: 'tower', collide: false });
      }
      visuals.push({ kind: 'dish', x: px - 22, z: pz + 22, y: gy + 36, r: 9 });
      // 塔顶信标（恢复后闪烁——远距离可读的状态变化）
      visuals.push({ kind: 'beacon', x: px - 22, z: pz + 22, y: gy + 45.5 });
      // 天线支撑斜杆 + 配重
      pushCyl(px - 24.5, pz + 19.5, 0.18, gy + 6, gy + 30, { mat: 'tower', collide: false });
      pushCyl(px - 19.5, pz + 24.5, 0.18, gy + 6, gy + 30, { mat: 'tower', collide: false });
      pushBox([px - 23.5, gy + 6, pz + 20], [px - 20.5, gy + 7.2, pz + 24], { mat: 'concrete' });
      // 围栏（部分雪埋断口）
      for (const [fx0, fz0, fx1, fz1] of [[px - 14, pz - 16, px + 14, pz - 15.8], [px - 14, pz - 16, px - 13.8, pz - 6]]) {
        pushBox([fx0, gy, fz0], [fx1, gy + 1.1, fz1], { mat: 'fence', cover: false });
      }
      // 维修平台（混凝土+电缆卷轴）
      pushBox([px - 16, gy, pz - 12], [px - 8, gy + 0.25, pz - 6], { mat: 'concrete', cover: false });
      pushCyl(px - 12, pz - 8, 0.7, gy + 0.25, gy + 1.3, { mat: 'stack', collide: false });
      // 燃料罐→机房 电缆
      visuals.push({ kind: 'cable', x1: px + 4, z1: pz - 14, x2: px + 18, z2: pz + 2, y: gy + 0.3 });
      // 控制室冰冻设备（恢复前的白霜箱）
      pushBox([px + 4.6, gy, pz - 1.6], [px + 6.0, gy + 0.7, pz - 0.4], { mat: 'snowfrost' });
      pois.push({ id: 'radar', name: '哨兵雷达站', x: px, z: pz, landmark: true, lh: gy + 45 });
      // 燃料罐 / 板条箱 / 沙袋
      pushCyl(px + 2, pz - 14, 1.6, gy, gy + 3.4, { mat: 'tank' });
      pushCyl(px + 6.5, pz - 14, 1.6, gy, gy + 3.4, { mat: 'tank' });
      pushBox([px - 6, gy, pz + 9], [px - 3.6, gy + 1.15, pz + 11], { mat: 'crate' });
      pushBox([px - 7, gy, pz + 11.2], [px - 5.2, gy + 1.15, pz + 12.6], { mat: 'crate' });
      pushBox([px + 10, gy, pz - 9], [px + 13, gy + 0.85, pz - 7.6], { mat: 'sandbag' });
      inters.push({ id: 'ammoRadar', type: 'pickup', give: 'ammo556', x: px - 4.8, z: pz - 3, r: 1.8, label: '5.56 弹药箱' });
      inters.push({ id: 'cacheRadar', type: 'ammocache', x: px + 5, z: pz - 4, r: 2.2, label: '弹药补给箱' });
      inters.push({ id: 'medRadar', type: 'pickup', give: 'med', x: px - 6.5, z: pz + 10.0, r: 1.8, label: '急救包' });
    }

    // ================= K-7 地质观察站（东侧，半掩埋）=================
    // 空间层次：入口缓冲区 → 工业通道 → 主大厅 → 设备区(东) → 控制区(西)
    // 战术结构：正面路线(S-1 壕沟) + 侧翼路线(S-3 东侧维护门)；
    //           两掩体高度（半墙1.1 / 机械块1.7）；柱+机械+半墙构成视线断点
    {
      const px = 300, pz = -32, gy = 10.5, H = 7.2, gyF = gy;
      wallsRect(px - 10, pz - 10, px + 10, pz + 6.5, H, gyF, {
        mat: 'k7wall', roofMat: 'k7steel', th: 0.5,
        gaps: [{ side: 's', off: px, w: 3.2, h: 3.0 }, { side: 'e', off: pz + 0.2, w: 2.8, h: 3.0 }],
      });
      // 室内工业地坪与室外雪面分开：暗色防滑地面让空间体量和设备更易读。
      pushBox([px - 9.5, gy - 0.12, pz - 9.5], [px + 9.5, gy + 0.02, pz + 6.0],
        { mat: 'k7floor', cover: false, collide: false });
      for (const [cx0, cz0, cx1, cz1] of [
        [px - 9.2, pz - 5.6, px + 6, pz - 5.6],
        [px + 9.2, pz - 5.6, px + 9.2, pz + 5.6],
      ]) {
        visuals.push({ kind: 'cableRun', x: (cx0 + cx1) / 2, z: (cz0 + cz1) / 2,
          w: Math.abs(cx1 - cx0) || 0.12, d: Math.abs(cz1 - cz0) || 0.12, y: gy + 0.05 });
      }
      pushBox([px - 2.6, gyF - 2.6, pz + 7.0], [px - 1.9, gyF + 2.4, pz + 15], { mat: 'concrete' });
      pushBox([px + 1.9, gyF - 2.6, pz + 7.0], [px + 2.6, gyF + 2.4, pz + 15], { mat: 'concrete' });
      addDoor('S-1', [px - 1.6, gyF, pz + 6.3], [px + 1.6, gyF + 3.0, pz + 7.2], { label: '设施气闸 S-1' });
      // 东侧维护门 S-3（侧翼路线：装卸平台 → 设备区）
      addDoor('S-3', [px + 9.9, gyF, pz - 1.3], [px + 10.6, gyF + 3.0, pz + 1.7], { label: '维护门 S-3' });
      pushBox([px + 10.6, gyF - 0.5, pz - 3.4], [px + 15.4, gyF, pz + 0.6], { mat: 'concrete', cover: false });
      pushCyl(px + 15.0, pz - 3.0, 0.14, gyF, gyF + 1.0, { mat: 'fence' });
      pushCyl(px + 15.0, pz + 0.2, 0.14, gyF, gyF + 1.0, { mat: 'fence' });

      // 入口缓冲区半墙（腰高 1.1，与机械块 1.7 形成两档掩体高度）
      pushBox([px - 3.4, gyF, pz + 4.2], [px - 1.6, gyF + 1.1, pz + 4.55], { mat: 'concrete' });
      pushBox([px + 1.6, gyF, pz + 4.2], [px + 3.4, gyF + 1.1, pz + 4.55], { mat: 'concrete' });
      for (const [ox, oz] of [[-5.5, -2.6], [5.5, -2.6], [-5.5, 2.6], [5.5, 2.6]]) {
        pushCyl(px + ox, pz + oz, 0.42, gyF, gyF + H - 0.2, { mat: 'concrete' });
      }
      // 工业通道：西墙管线
      pushCyl(px - 9.4, pz + 4.5, 0.16, gyF, gyF + H - 0.4, { mat: 'stack' });
      pushCyl(px - 9.4, pz - 3.0, 0.16, gyF + 2.4, gyF + 2.62, { mat: 'stack', collide: false });
      pushCyl(px - 9.4, pz + 0.8, 0.16, gyF + 2.4, gyF + 2.62, { mat: 'stack', collide: false });
      // 设备区机械块 ×2（1.7m 掩体，顶部管线）
      pushBox([px + 2.2, gyF, pz - 2.2], [px + 4.6, gyF + 1.7, pz - 0.2], { mat: 'k7steel', visual: false });
      pushCyl(px + 2.8, pz - 1.2, 0.18, gyF + 1.7, gyF + 2.4, { mat: 'stack', collide: false });
      pushBox([px + 5.6, gyF, pz - 1.0], [px + 8.0, gyF + 1.7, pz + 1.0], { mat: 'k7steel', visual: false });
      pushCyl(px + 6.8, pz, 0.18, gyF + 1.7, gyF + 2.5, { mat: 'stack', collide: false });
      pushBox([px + 5.4, gyF, pz - 1.0], [px + 7.6, gyF + 1.1, pz - 0.65], { mat: 'concrete' }); // S-3 内侧掩体（半墙）
      // 断路器室（西侧凹室）
      pushBox([px - 10, gyF, pz - 0.9], [px - 6.5, gyF + 2.8, pz - 0.5], { mat: 'k7steel', cover: false });
      pushBox([px - 10, gyF, pz + 2.0], [px - 6.5, gyF + 2.8, pz + 4.7], { mat: 'k7steel', cover: false });
      pushBox([px - 6.5, gyF + 3.2, pz - 0.9], [px - 6.15, gyF + 4.0, pz + 3.2], { mat: 'k7steel', cover: false }); // 门楣净空 2.0m
      pushBox([px - 9.7, gyF, pz - 0.4], [px - 9.3, gyF + 1.6, pz + 3.0], { mat: 'console' });
      // R8 PHASE 12：断路器状态灯（供电后变绿的可读信号；渲染层随 state 切换）
      visuals.push({ kind: 'breakerlamp', x: px - 9.34, y: gyF + 1.15, z: pz + 1.3 });
      inters.push({ id: 'breaker', type: 'breaker', x: px - 6.8, z: pz + 0.9, r: 1.6, label: '主断路器', mission: 'M3' });
      // 控制区控制台 ×2
      pushBox([px - 2.4, gyF, pz + 3.4], [px - 1.4, gyF + 1.0, pz + 4.4], { mat: 'console' });
      pushBox([px + 1.4, gyF, pz + 3.4], [px + 2.6, gyF + 1.0, pz + 4.4], { mat: 'console' });
      // Ceiling ribs, upper service galleries, lighting and floor markings share
      // the same floor datum as collision and the imported equipment.
      visuals.push({ kind: 'k7interior', x: px, y: gyF + 0.025, z: pz, h: H });
      // 侧实验室（线索 C3）——入口净宽 2.4m（R6：原 1.15m 过窄导致 nav 格网视为不可走）
      pushBox([px + 6.5, gyF, pz - 6.5], [px + 6.85, gyF + 2.8, pz - 4.0], { mat: 'k7steel', cover: false });
      pushBox([px + 6.5, gyF, pz - 1.0], [px + 6.85, gyF + 2.8, pz + 1.0], { mat: 'k7steel', cover: false });
      pushBox([px + 6.5, gyF + 2.1, pz - 6.5], [px + 6.85, gyF + 2.8, pz + 1.0], { mat: 'k7steel', cover: false });
      inters.push({ id: 'clueLab', type: 'clue', clue: 'C3', x: px + 8.2, z: pz - 4.6, r: 2.4, label: '调查队设备' });
      // S-2 安全室
      pushBox([px - 4, gyF, pz - 4.5], [px - 1.6, gyF + 1.0, pz - 4.2], { mat: 'k7steel', cover: false });
      pushBox([px - 4, gyF + 1.0, pz - 4.48], [px - 1.6, gyF + 3.1, pz - 4.22], { mat: 'k7glass', cover: false });
      pushBox([px + 1.6, gyF, pz - 4.5], [px + 4, gyF + 1.0, pz - 4.2], { mat: 'k7steel', cover: false });
      pushBox([px + 1.6, gyF + 1.0, pz - 4.48], [px + 4, gyF + 3.1, pz - 4.22], { mat: 'k7glass', cover: false });
      pushBox([px - 0.9, gyF + 3.12, pz - 4.5], [px + 0.9, gyF + 3.20, pz - 4.2], { mat: 'k7steel', cover: false });
      addDoor('S-2', [px - 1.6, gyF, pz - 4.6], [px + 1.6, gyF + 2.2, pz - 4.1], { label: '安全门 S-2', locked: 'power' });
      pushBox([px - 3, gyF, pz - 9.8], [px + 3, gyF + 1.2, pz - 9.3], { mat: 'shelf', cover: false });
      inters.push({ id: 'lockerFac', type: 'pickup', give: 'ammo12', x: px + 2, z: pz - 5.3, r: 1.8, label: '霰弹备弹' });
      inters.push({ id: 'cacheK7', type: 'ammocache', x: px - 5, z: pz - 6, r: 2.2, label: '弹药补给箱' });
      inters.push({ id: 'hatch', type: 'quest', flag: 'hatchOpen', x: px + 6, z: pz + 3, r: 2.2, label: '打开 K-7 维护井', mission: 'M17' });
      // 照明：应急红灯常亮；顶灯 ×3 供电后分批亮起
      lights.push({ x: px, y: gyF + 2.6, z: pz, color: 0xff3524, i: 1.1, d: 16, always: true, manual: true }); // R8：三态照明专用
      lights.push({ x: px - 5, y: gyF + 5.8, z: pz - 2, color: 0xcfe4f4, i: 0, d: 14, facility: 'power', delay: 0 });
      lights.push({ x: px + 5, y: gyF + 5.8, z: pz - 2, color: 0xcfe4f4, i: 0, d: 14, facility: 'power', delay: 0.8 });
      lights.push({ x: px, y: gyF + 5.8, z: pz - 5.2, color: 0xcfe4f4, i: 0, d: 12, facility: 'power', delay: 1.6 });
      for (const [lx, lz] of [[px - 5, pz - 2], [px + 5, pz - 2], [px, pz - 5.2]]) {
        pushBox([lx - 0.5, gyF + H - 0.45, lz - 0.18], [lx + 0.5, gyF + H - 0.25, lz + 0.18], { mat: 'lampfix', cover: false, collide: false });
      }
      lights.push({ x: px, y: gyF + 2.9, z: pz + 6.9, color: 0xffb45a, i: 0, d: 10, facility: 'power' });
      // ---- R11：Power Core 视觉由 GLB Hero Asset 承担（wn-power-core.glb，
      // structuresView 放置于 (300, 9.3, -37.4)）。旧 procedural pccore/pipeV/
      // pcband/pcvent 移除（与新 GLB 同位重叠）。保留警示牌 + 供电光锥。----
      {
        const gyPC = gyF;
        const pcx = px, pcz = pz - 7.0;
        visuals.push({ kind: 'vssign', x: pcx - 2.2, y: gyPC + 1.35, z: pcz + 0.9, w: 0.7, h: 0.7,
          tex: { text: '!', sub: 'HIGH VOLTAGE', bg: '#c9a227', color: '#15181a', big: 140, warn: true } });
      }
      // ---- R9.9 VS：可破坏吊灯（大厅西顶灯下悬挂件，击中后火花+永久熄灭）----
      visuals.push({ kind: 'breaklamp', x: px - 5, y: gyF + 3.05, z: pz - 2 });

      // Maintenance props stay outside the entrance-to-core sightline.
      for (const [cx, cz] of [[px - 8.8, pz - 4.8], [px - 8.8, pz - 3.6]]) {
        pushBox([cx, gyF, cz], [cx + 0.65, gyF + 2.15, cz + 0.9], { mat: 'k7steel' });
      }
      pushBox([px - 2.1, gyF, pz - 0.6], [px - 1.0, gyF + 0.75, pz + 0.1], { mat: 'k7steel', visual: false });
      lights.push({ x: px - 8.2, y: gyF + 2.6, z: pz + 2, color: 0xffd9a0, i: 0.8, d: 7, always: true });
      lights.push({ x: px + 8.2, y: gyF + 2.6, z: pz - 5, color: 0xffd9a0, i: 0.8, d: 7, always: true });
      for (const [sx, sz, r, h] of [[px - 14, pz + 10, 1.1, 8.5], [px + 14, pz - 12, 0.9, 6.5]]) {
        C.addCyl(world, sx, sz, r, gyF, gyF + h);
        visuals.push({ kind: 'ventstack', x: sx, y: gyF, z: sz, r, h });
      }
      // 屋面机组露出雪檐，给低矮的设施一组明确的工业剪影。
      for (const [vx, vz, rot] of [[px - 6.2, pz - 1.5, 0], [px + 5.9, pz - 2.6, 0.2]]) {
        visuals.push({ kind: 'roofunit', x: vx, y: gyF + H + 0.35, z: vz, rot });
      }
      // 从南侧主路线可见的屋顶观测/通信上层：抬起 K-7 的天际线，
      // 与入口矮墙、两侧设备形成高—低—高的工业设施层次。
      visuals.push({ kind: 'k7super', x: px, y: gyF + H + 0.26, z: pz - 1.5 });
      // ---- R5 Phase 11：主入口 hero facade（S-1 为中心，左右约 30m）----
      // 规则：几何优先（隐藏纹理仍须读作工业设施）；全部走现有材质桶；
      //       不得堵死 S-1 走廊（px±1.0 净通道）与 K2 路线。
      //       R9.1：地图压缩 ×0.75 时此块曾被遗留为旧绝对坐标（x≈398-424），
      //       整组立面悬空在主楼以东 100m 的冻原上——现全部重基底为 px 相对。
      {
        const fz = pz + 6.5;          // 南墙外沿（pz=-32 → z=-25.5）
        // 厚防爆门框（双柱 + 楣梁）。R9.2：门柱与壕沟走廊墙**齐平**（px±1.9..2.8，
        // 填充走廊墙与立面护墙之间的缺口）——旧布置把柱子插进走廊内（px±1.0..1.9），
        // 3.8m 走廊被捏成 1.24m 可通行缝，bot 的 2.5m 侧移脱困比缝还宽、越踢越卡
        //（K4 实测门口磨 90s），真人推挤体验同样差。齐平布置保留纪念性门脸且净空不变。
        pushBox([px - 2.8, gyF, fz + 0.9], [px - 1.9, gyF + 4.2, fz + 2.2], { mat: 'concrete' });
        pushBox([px + 1.9, gyF, fz + 0.9], [px + 2.8, gyF + 4.2, fz + 2.2], { mat: 'concrete' });
        pushBox([px - 2.8, gyF + 3.2, fz + 0.9], [px + 2.8, gyF + 4.2, fz + 2.2], { mat: 'concrete' });
        // 门框警示条（hazard 贴面，非碰撞，贴柱身南面）
        pushBox([px - 2.7, gyF + 0.9, fz + 0.78], [px - 1.9, gyF + 1.5, fz + 0.9], { mat: 'hazard', collide: false, cover: false });
        pushBox([px + 1.9, gyF + 0.9, fz + 0.78], [px + 2.7, gyF + 1.5, fz + 0.9], { mat: 'hazard', collide: false, cover: false });
        // 门斗雨棚（壕沟上方顶盖，非碰撞）
        pushBox([px - 2.2, gyF + 3.4, pz + 6.6], [px + 2.2, gyF + 3.72, pz + 11.5], { mat: 'metal', collide: false, cover: false });
        pushBox([px - 2.4, gyF + 3.72, pz + 6.6], [px + 2.4, gyF + 3.92, pz + 7.4], { mat: 'snowfrost', collide: false, cover: false });
        // 双层墙体（外层护墙，中空 0.9m；壕沟走廊 px±2.8 留断口）
        pushBox([px - 15, gyF - 0.5, fz + 1.3], [px - 2.8, gyF + 2.6, fz + 1.6], { mat: 'dark' });
        pushBox([px + 2.8, gyF - 0.5, fz + 1.3], [px + 15, gyF + 2.6, fz + 1.6], { mat: 'dark' });
        pushBox([px - 15, gyF + 2.6, fz + 1.28], [px - 2.8, gyF + 2.78, fz + 1.62], { mat: 'snowfrost', collide: false, cover: false });
        pushBox([px + 2.8, gyF + 2.6, fz + 1.28], [px + 15, gyF + 2.78, fz + 1.62], { mat: 'snowfrost', collide: false, cover: false });
        // 结构扶壁梁（垂直肋，凸出南墙外面，间隔约 8m）
        for (const bx of [px - 22, px - 14, px - 6, px + 6, px + 14, px + 22]) {
          pushBox([bx - 0.35, gyF, fz + 0.5], [bx + 0.35, gyF + 3.8, fz + 1.0], { mat: 'concrete' });
          pushBox([bx - 0.4, gyF + 3.8, fz + 0.45], [bx + 0.4, gyF + 3.98, fz + 1.05], { mat: 'snowfrost', collide: false, cover: false });
        }
        // 外墙管线束（三根水平干管，非碰撞）——R9.1：在壕沟走廊净空（px±2.8）
        // 断开。这些干管在视线高度带（gyF+1.1..2.5），整体横穿走廊会挡住
        // S-1 门框两侧的敌方 LOS（K4 门斗决斗实测敌人开火数骤降）——
        // 与护墙同款走"走廊断口"布置，也更符合入口净空的实际管线走向。
        pushBox([px - 28, gyF + 1.9, fz + 0.75], [px - 2.8, gyF + 2.16, fz + 1.0], { mat: 'stack', collide: false, cover: false });
        pushBox([px + 2.8, gyF + 1.9, fz + 0.75], [px + 24, gyF + 2.16, fz + 1.0], { mat: 'stack', collide: false, cover: false });
        pushBox([px - 28, gyF + 2.3, fz + 0.72], [px - 2.8, gyF + 2.5, fz + 1.02], { mat: 'stack', collide: false, cover: false });
        pushBox([px + 2.8, gyF + 2.3, fz + 0.72], [px + 24, gyF + 2.5, fz + 1.02], { mat: 'stack', collide: false, cover: false });
        pushBox([px - 26, gyF + 1.1, fz + 0.78], [px - 2.8, gyF + 1.3, fz + 1.02], { mat: 'rust', collide: false, cover: false });
        pushBox([px + 2.8, gyF + 1.1, fz + 0.78], [px + 20, gyF + 1.3, fz + 1.02], { mat: 'rust', collide: false, cover: false });
        // 阀组（阀轮可视化 + 阀体凸台）
        for (const vx of [px - 20, px - 4, px + 10]) {
          visuals.push({ kind: 'valve', x: vx, y: gyF + 2.03, z: fz + 0.88 });
          pushBox([vx - 0.18, gyF + 1.75, fz + 0.6], [vx + 0.18, gyF + 2.3, fz + 1.15], { mat: 'metal', collide: false, cover: false });
        }
        // cable tray（桥架 + 立管下引）
        pushBox([px - 26, gyF + 3.05, fz + 0.72], [px + 20, gyF + 3.22, fz + 1.05], { mat: 'metal', collide: false, cover: false });
        pushBox([px + 19.8, gyF + 1.15, fz + 0.76], [px + 20.1, gyF + 3.05, fz + 1.02], { mat: 'metal', collide: false, cover: false });
        // 通风机组（外壳凸出外面 + 风扇可视化，供电后旋转）
        pushBox([px + 4.2, gyF + 1.6, fz + 0.5], [px + 5.8, gyF + 3.2, fz + 1.1], { mat: 'metal', collide: false, cover: false });
        visuals.push({ kind: 'fan', x: px + 5.0, y: gyF + 2.4, z: fz + 1.12 });
        pushBox([px - 11.8, gyF + 1.6, fz + 0.5], [px - 10.2, gyF + 3.2, fz + 1.1], { mat: 'metal', collide: false, cover: false });
        visuals.push({ kind: 'fan', x: px - 11.0, y: gyF + 2.4, z: fz + 1.12 });
        // 维护平台（西段格栅走台 + 栏杆，按地形起算）
        const pgy = T_.h(px - 11, pz + 8.2);
        pushBox([px - 14, pgy - 0.15, fz + 0.1], [px - 8, pgy + 0.38, fz + 1.9], { mat: 'metal' });
        for (const rx of [px - 13.8, px - 11, px - 8.2]) {
          pushBox([rx - 0.04, pgy + 0.38, fz + 1.7], [rx + 0.04, pgy + 1.4, fz + 1.78], { mat: 'fence', collide: false, cover: false });
        }
        pushBox([px - 14, pgy + 1.32, fz + 1.66], [px - 8, pgy + 1.44, fz + 1.82], { mat: 'fence', collide: false, cover: false });
        // 墙脚污迹（深色基脚带，按地形起算，非碰撞）
        const bgy = T_.h(px - 10, pz + 7.6);
        pushBox([px - 26, bgy - 0.25, fz + 0.42], [px + 24, bgy + 0.42, fz + 0.62], { mat: 'dark', collide: false, cover: false });
        // 门口雪堆（装饰）
        visuals.push({ kind: 'drift', x: px - 3.6, z: pz + 8.2, y: T_.h(px - 3.6, pz + 8.2), s: 1.2 });
        visuals.push({ kind: 'drift', x: px + 3.6, z: pz + 8.6, y: T_.h(px + 3.6, pz + 8.6), s: 1.0 });
      }
      pois.push({ id: 'facility', name: 'K-7 地质观察站', x: px, z: pz, landmark: true, lh: gyF + 8.5 });
      pushBox([px + 12, gyF, pz + 9], [px + 13.4, gyF + 1.1, pz + 11.4], { mat: 'crate' });
      pushBox([px + 5.5, gyF - 0.2, pz + 10], [px + 8.3, gyF + 1.3, pz + 12.6], { mat: 'tarp' });
      pushBox([px - 8.5, gyF - 0.2, pz + 10.5], [px - 6.1, gyF + 1.0, pz + 12.7], { mat: 'tarp' });
    }

    // ---- R9.9 VS Hero Pass：K-7 主入口标识/警示/泛光/叙事 ----
    {
      // 门楣大字标识（canvas 文字 quad，朝南）
      visuals.push({ kind: 'vssign', x: 300, y: 10.5 + 5.8, z: -24.98, w: 5.8, h: 1.35,
        tex: { text: 'K-7', sub: 'RESEARCH FACILITY · SECTOR A', bg: '#2e3336', color: '#cfd6da', big: 150 } });
      // 门右侧警示牌
      visuals.push({ kind: 'vssign', x: 303.4, y: 10.5 + 2.4, z: -25.4, w: 0.95, h: 0.95,
        tex: { text: '!', sub: 'AUTHORIZED PERSONNEL ONLY', bg: '#c9a227', color: '#15181a', big: 130, warn: true } });
      // 门左侧编号牌
      visuals.push({ kind: 'vssign', x: 296.6, y: 10.5 + 2.4, z: -25.4, w: 0.8, h: 0.8,
        tex: { text: 'A-01', sub: 'AIRLOCK', bg: '#444a4e', color: '#c9ced2', big: 120 } });
      // 警示斜纹条（门框横带）
      visuals.push({ kind: 'vssign', x: 300, y: 10.5 + 3.35, z: -25.41, w: 4.4, h: 0.35, hazard: true });
      // 入口泛光灯 + 体积感光锥（雪幕中可读）
      lights.push({ x: 300, y: 10.5 + 4.4, z: -24.2, color: 0xfff2d8, i: 1.5, d: 26, always: true });
      visuals.push({ kind: 'lightcone', x: 300, y: 10.5 + 4.3, z: -24.4, r: 2.6, h: 5.2, c: 0xfff2d8, a: 0.10 });
      // 屋顶航空警示红灯（远距离身份闪烁）
      pushCyl(300, -26, 0.05, 10.5 + 5.6, 10.5 + 7.1, { mat: 'mast', collide: false });
      visuals.push({ kind: 'strobered', x: 300, y: 10.5 + 7.2, z: -26 });
      // 门侧导管束（竖管 ×3 + 横联管）
      for (const cx of [295.1, 295.5, 295.9]) {
        const gc = T_.h(cx, -25.1);
        visuals.push({ kind: 'pipeV', x: cx, z: -25.15, y: 9.3, h: 3.4 });
      }
      visuals.push({ kind: 'pipeV', x: 295.5, z: -25.15, y: 10.5 + 2.2, h: 0.12, horiz: 0.9 });
      // 雪檐（门楣积雪）——R14.4：drift 球体卡在门洞里读作"白色泡泡"（用户截图
      // 实锤），改扁平雪帽贴在门楣顶
      visuals.push({ kind: 'snowcap', x: 300, y: 12.3, z: -25.45, w: 2.2, d: 0.5, h: 0.24 });
      // 叙事 vignette：中断的检修（工具车 + 敞开面板 + 散落工具，K-7 东墙）
      visuals.push({ kind: 'decal', x: 307.5, y: 10.5 + 0.03, z: -33.5, w: 2.2, d: 1.6 });
      visuals.push({ kind: 'vssign', x: 307.6, y: 10.5 + 0.9, z: -33.6, w: 0.9, h: 0.6,
        tex: { text: '', sub: 'MAINTENANCE', bg: '#c9a227', color: '#15181a', big: 10 } });
      // 叙事 vignette：检查站遗弃（壕沟口沙袋 + 弹壳痕迹 decal）
      visuals.push({ kind: 'decal', x: 300, y: 10.5 + 0.03, z: -21.5, w: 1.8, d: 2.6 });
    }

    // ================= 中继通信塔（北方地标）=================
    {
      const px = 30, pz = -322, gy = 17.0;
      for (const [ox, oz] of [[-2.2, -2.2], [2.2, -2.2], [-2.2, 2.2], [2.2, 2.2]]) {
        pushCyl(px + ox, pz + oz, 0.3, gy, gy + 58, { mat: 'tower' });
      }
      for (let h = 8; h < 56; h += 8) pushBox([px - 2.5, gy + h, pz - 2.5], [px + 2.5, gy + h + 0.3, pz + 2.5], { mat: 'tower', cover: false });
      // R16 桁架加密：4m 间横撑 + 顶段收窄（地标剪影）
      for (let h = 4; h < 56; h += 4) {
        if (h % 8 === 0) continue;
        const inset = h > 40 ? 1.2 : 0;
        pushBox([px - 2.5 + inset, gy + h, pz - 2.5 + inset], [px + 2.5 - inset, gy + h + 0.18, pz + 2.5 - inset], { mat: 'tower', cover: false });
      }
      pushBox([px - 0.5, gy + 56, pz - 0.5], [px + 0.5, gy + 60, pz + 0.5], { mat: 'tower', cover: false });
      visuals.push({ kind: 'beacon', x: px, y: gy + 60.4, z: pz });
      const F = 12, fh = 1.05;
      pushBox([px - F, gy, pz - F], [px + F, gy + fh, pz - F + 0.15], { mat: 'fence', cover: false });
      pushBox([px - F, gy, pz + F - 0.15], [px + F, gy + fh, pz + F], { mat: 'fence', cover: false });
      pushBox([px - F, gy, pz - F], [px - F + 0.15, gy + fh, pz + F], { mat: 'fence', cover: false });
      pushBox([px + F - 0.15, gy, pz - F], [px + F, gy + fh, pz - 4], { mat: 'fence', cover: false });
      pushBox([px + F - 0.15, gy, pz - 1], [px + F, gy + fh, pz + F], { mat: 'fence', cover: false });
      wallsRect(px - 3, pz - 3, px + 3, pz + 3, 2.6, gy, {
        mat: 'rust', roofMat: 'rustroof', gaps: [{ side: 'e', off: pz - 1, w: 1.4, h: 2.1 }],
      });
      addDoor('T-1', [px + 2.9, gy, pz - 1.75], [px + 3.38, gy + 2.1, pz - 0.25], { label: '设备间（卡死）', jammed: true });
      pois.push({ id: 'commtower', name: '中继通信塔', x: px, z: pz, landmark: true, lh: gy + 58 });
    }

    // ================= 森林哨站（西侧）=================
    {
      const px = -270, pz = 112, gy = T_.h(px, pz);
      visuals.push({ kind: 'tent', x: px - 6, z: pz + 4, rot: 2.6 });
      visuals.push({ kind: 'campfire', x: px, z: pz, y: gy });
      pushBox([px + 4, gy, pz - 3], [px + 5.6, gy + 1.0, pz - 1.4], { mat: 'crate' });
      inters.push({ id: 'clueCamp', type: 'clue', clue: 'C1', x: px - 6, z: pz + 4, r: 2.6, label: '第九小队营地日志' });
      // R10.10 第四~六章交互点
      inters.push({ id: 'campAnswer', type: 'quest', flag: 'campAnswer', x: -5, z: 270, r: 2.2, label: '复核撤离应答录音', mission: 'M14' });
      inters.push({ id: 'v1', type: 'quest', flag: 'voiceV1', x: -31, z: -385, r: 2.2, label: '录制底噪 · 一号', mission: 'M15' });
      inters.push({ id: 'v2', type: 'quest', flag: 'voiceV2', x: 26, z: -398, r: 2.2, label: '录制底噪 · 二号', mission: 'M15' });
      inters.push({ id: 'v3', type: 'quest', flag: 'voiceV3', x: -7, z: -396, r: 2.2, label: '录制底噪 · 三号', mission: 'M15' });
      inters.push({ id: 'ammoForest', type: 'pickup', give: 'ammo9', x: px + 4.8, z: pz - 2.2, r: 1.8, label: '9mm 弹药盒' });
      inters.push({ id: 'cacheForest', type: 'ammocache', x: px + 7, z: pz - 4.5, r: 2.2, label: '弹药补给箱' });
      inters.push({ id: 'medForest', type: 'pickup', give: 'med', x: px - 2, z: pz - 1, r: 1.8, label: '急救包' });
      pois.push({ id: 'forestcamp', name: '第九小队营地', x: px, z: pz, landmark: false });
    }

    // ================= 河道残骸（线索 C2）=================
    {
      const gy = T_.h(112, 136);
      visuals.push({ kind: 'wreck', x: 112, z: 136, rot: 0.8 });
      pushBox([112, gy - 0.4, 136], [115.1, gy + 0.9, 138.5], { mat: 'rust' });
      inters.push({ id: 'clueWreck', type: 'clue', clue: 'C2', x: 113.6, z: 139.1, r: 1.6, label: '雪地车残骸记录仪' });
    }

    // ================= 岩石 / 树木（掩体 & 森林）=================
    {
      const rocks = [
        [-120, 240, 3.2], [-60, 60, 2.4], [80, 150, 3.6], [180, 260, 2.8], [260, 120, 3.0],
        [-220, -60, 3.4], [-160, -180, 2.6], [120, -140, 3.1], [-60, -260, 2.5], [220, -260, 3.3],
        [-420, 20, 3.0], [-280, 320, 2.7], [320, 200, 2.9], [430, -180, 3.2], [-140, 20, 2.2],
        [40, 40, 2.6], [-30, -120, 3.5], [160, -30, 2.3], [-240, 160, 2.8], [300, 40, 2.6],
      ];
      for (const [x, z, s] of rocks) {
        const gy = WN.Terrain.height(x, z);
        visuals.push({ kind: 'rock', x, z, y: gy, s, seed: rng.int(0, 9999) });
        // 岩石碰撞仍是稳定 AABB；旧实现把这个代理盒也直接画出来，
        // 远看雪地里到处是方形石块。可见形体由 rock 专用网格承担。
        pushBox([x - s * 0.72, gy - s * 0.3, z - s * 0.62], [x + s * 0.72, gy + s * 0.62, z + s * 0.62], { mat: 'rock', visual: false });
      }
      const trng = WN.Rng.stream(seed ^ 77, 'forest');
      for (let i = 0; i < 210; i++) {
        const a = trng.angle(), d = trng.float(8, 95);
        const x = -270 + Math.cos(a) * d * 1.35, z = 112 + Math.sin(a) * d;
        if (Math.abs(x) > 410 || Math.abs(z) > 410) continue;
        if (WN.Campaign.SITES.some(p => Math.hypot(x - p.x, z - p.z) < p.rf + 4)) continue;
        if (Math.hypot(x + 270, z - 112) < 14) continue;
        const h = trng.float(5.5, 14);
        const kind = trng() < 0.14 ? 'deadtree' : 'tree';
        visuals.push({ kind, x, z, y: WN.Terrain.height(x, z), h, tilt: trng.float(-0.15, 0.15), seed: trng.int(0, 9999) });
        C.addCyl(world, x, z, 0.24, WN.Terrain.height(x, z), WN.Terrain.height(x, z) + h);
      }
      // 倒木（0.45m 高，可跨越）
      for (const [lx, lz] of [[-320, 130], [-300, 165], [-280, 140], [-340, 175]]) {
        const gy2 = WN.Terrain.height(lx, lz);
        pushBox([lx - 2.5, gy2, lz - 0.28], [lx + 2.5, gy2 + 0.45, lz + 0.28], { mat: 'pine' });
      }
      for (const [x, z] of [[-150, 330], [230, 300], [90, -320], [-260, -320]]) {
        const h = 9;
        visuals.push({ kind: 'tree', x, z, y: WN.Terrain.height(x, z), h, seed: 3 });
        C.addCyl(world, x, z, 0.26, WN.Terrain.height(x, z), WN.Terrain.height(x, z) + h);
      }
    }

    // ================= 冻原风蚀雪脊（大尺度地形语言，视觉装饰）=================
    for (const [rx, rz, rs, rr] of [[60, -80, 7, 0.3], [-80, -140, 9, 1.2], [180, -40, 6, 2.1], [-200, 90, 8, 0.6], [140, 220, 7.5, 1.8], [-40, 260, 6.5, 2.8], [300, -60, 8, 0.2], [-320, -40, 7, 1.5]]) {
      visuals.push({ kind: 'ridge', x: rx, z: rz, y: WN.Terrain.height(rx, rz), s: rs, rot: rr });
    }

    // ================= 事故核心区（极北·远观）=================
    {
      visuals.push({ kind: 'anomaly', x: 0, z: -420, y: 26 });
      pois.push({ id: 'core', name: '事故核心区', x: 0, z: -405, landmark: true, lh: 40 });
      // ---- 第二章：调查队黑匣 ×3 + 中继阵列（R9）----
      const ped = (x, z, id, clue, label) => {
        const g = T_.h(x, z);
        pushBox([x - 0.7, g, z - 0.7], [x + 0.7, g + 0.85, z + 0.7], { mat: 'metal' });
        inters.push({ id, type: 'clue', clue, x, z, r: 2.2, label });
      };
      ped(-31.3, -385.3, 'bk1', 'B1', '黑匣碎片 · 一号');
      ped(25.6, -397.8, 'bk2', 'B2', '黑匣碎片 · 二号');
      ped(-7.4, -396.4, 'bk3', 'B3', '黑匣碎片 · 三号');
      // 中继阵列（基座 + 桅杆）
      const gyA = T_.h(0, -410);
      pushBox([-1.4, gyA, -411.4], [1.4, gyA + 1.1, -408.6], { mat: 'console' });
      pushCyl(0, -410, 0.12, gyA + 1.1, gyA + 6.5, { mat: 'mast' });
      pushBox([-2.6, gyA, -412.6], [2.6, gyA + 0.5, -407.4], { mat: 'concrete' }); // 阵列基座台
      pushCyl(-1.8, -410, 0.09, gyA + 1.1, gyA + 7.4, { mat: 'mast', collide: false });
      pushCyl(1.8, -410, 0.09, gyA + 1.1, gyA + 7.0, { mat: 'mast', collide: false });
      for (const [bx, bz] of [[-9, -407], [9, -407]]) {
        const g = T_.h(bx, bz);
        pushBox([bx - 1.6, g, bz - 0.4], [bx + 1.6, g + 1.0, bz + 0.4], { mat: 'concrete' }); // 混凝土护栏
      }
      inters.push({ id: 'coreConsole', type: 'console', x: 0, z: -410, r: 2.6, label: '中继阵列' });
      // ---- R9.5 守御战场（M8）：阵列周边掩体弧 + 板条箱 + 残骸 + 通电泛光灯 ----
      // 沙袋墙 ×3（R9.8：整体大箱读作'雪地上的方块'——改两层错缝小沙袋堆，
      // 同材质桶 InstancedMesh 仍是 1 draw call）
      for (const [bx, bz] of [[-4.5, -404.5], [4.5, -404.5], [0, -402.5]]) {
        const g = T_.h(bx, bz);
        for (let row = 0; row < 2; row++) {
          for (let i = 0; i < 4; i++) {
            const ox = (i - 1.5) * 1.08 + (row % 2 ? 0.52 : 0);
            const j = ((i * 7 + row * 13) % 5 - 2) * 0.04;
            pushBox(
              [bx + ox - 0.52, g + row * 0.4, bz - 0.28 + j],
              [bx + ox + 0.52, g + row * 0.4 + 0.42, bz + 0.28 + j],
              { mat: 'sandbag' }
            );
          }
        }
      }
      // 板条箱堆（西北侧）
      const gyC = T_.h(-6, -412);
      pushBox([-7, gyC, -413], [-5.8, gyC + 0.9, -411.8], { mat: 'crate' });
      pushBox([-6.6, gyC + 0.9, -412.6], [-5.9, gyC + 1.6, -411.9], { mat: 'crate' });
      // 调查队雪橇残骸（东侧——叙事：上一支队伍在这里撑过一阵）
      // R21：rust 大平箱读作"雪地里的方块"→ 专用 sledwreck 视觉件（滑橇+破板+货箱+苫布雪），无碰撞
      const gyW = T_.h(6.5, -412.5);
      visuals.push({ kind: 'sledwreck', x: 6.75, y: gyW, z: -412.5, rot: 0.35 });
      pushCyl(7.5, -412, 0.1, gyW + 0.7, gyW + 1.6, { mat: 'mast', collide: false });
      // 地面细节（AA：空场地→作业区）——分区标线/油渍/边缘雪堆
      visuals.push({ kind: 'decal', x: 0, y: gyA + 0.04, z: -404.5, w: 8, d: 1.2 });
      visuals.push({ kind: 'decal', x: -3, y: gyA + 0.04, z: -410, w: 1.2, d: 6 });
      visuals.push({ kind: 'drift', x: -9, z: -399, y: T_.h(-9, -399), s: 0.8 });
      visuals.push({ kind: 'drift', x: 10, z: -408, y: T_.h(10, -408), s: 0.7 });
      // 泛光灯桅 ×2（coreLinked 后点亮——链路完成的可读奖励）
      // R21：补灯杆/灯头视觉——此前只有悬浮 PointLight，光斑在地上找不到光源
      visuals.push({ kind: 'lampmast', x: -5, y: gyA, z: -412, h: 5.45 });
      visuals.push({ kind: 'lampmast', x: 5, y: gyA, z: -412, h: 5.45 });
      lights.push({ x: -5, y: gyA + 5.6, z: -412, color: 0xcfe4f4, i: 0, d: 20, facility: 'core' });
      lights.push({ x: 5, y: gyA + 5.6, z: -412, color: 0xcfe4f4, i: 0, d: 20, facility: 'core', delay: 0.6 });
      // ---- 第三章（R9.4）：黑站天线阵（雷达站）+ 森林信标 ×2 + 撤离电台 ----
      // 布置在主营房南墙外沿（挂壁式）——室内交互会因 nav 门洞格网盲区变脆
      const gyB = T_.h(-248, -188.6);
      pushBox([-250.2, gyB, -189.4], [-247.4, gyB + 1.15, -188.6], { mat: 'console' });
      pushCyl(-248.8, -189, 0.1, gyB + 1.15, gyB + 5.2, { mat: 'mast' });
      inters.push({ id: 'cacheWest', type: 'ammocache', x: -244, z: -184, r: 2.2, label: '弹药补给箱' });
      // R10.10 四~六章交互点
      inters.push({ id: 'drillrig', type: 'quest', flag: 'coreSample', x: 388, z: -16, r: 2.6, label: '取回地质芯样', mission: 'M18' });
      inters.push({ id: 'relay1', type: 'quest', flag: 'relay1', x: 398, z: -60, r: 2.4, label: '拆除一号中继', mission: 'M19' });
      inters.push({ id: 'relay2', type: 'quest', flag: 'relay2', x: 395, z: 150, r: 2.4, label: '拆除二号中继', mission: 'M19' });
      inters.push({ id: 'relay3', type: 'quest', flag: 'relay3', x: 200, z: 30, r: 2.4, label: '拆除三号中继', mission: 'M19' });
      inters.push({ id: 'freqkey', type: 'quest', flag: 'freqKey', x: -246, z: -191, r: 2.2, label: '提取关闭频率', mission: 'M20' });
      inters.push({ id: 'silence', type: 'quest', flag: 'silenceBroadcast', x: 1, z: -409, r: 2.4, label: '广播关闭频率', mission: 'M22' });
      inters.push({ id: 'cacheCore', type: 'ammocache', x: 6, z: -406, r: 2.2, label: '弹药补给箱' });
      inters.push({ id: 'blackarray', type: 'quest', flag: 'blackarrayOn', x: -248.8, z: -189, r: 2.4, label: '校准黑站天线阵', mission: 'M10' });
      inters.push({ id: 'radio', type: 'quest', flag: 'radioCalled', x: -254.5, z: -188.6, r: 2.2, label: '用电台呼叫撤离', mission: 'M13' }); // 西移避开 R-1 门 prompt 冲突
      const beacon = (x, z, id, flag) => {
        const g = T_.h(x, z);
        pushCyl(x, z, 0.09, g, g + 3.2, { mat: 'mast' });
        visuals.push({ kind: 'questbeacon', x, z, y: g });  // R22a：光柱本体（此前只有细杆+菱形标）
        visuals.push({ kind: 'questtip', x, z, y: g + 3.2, flag });
        inters.push({ id, type: 'quest', flag, x, z, r: 2.2, label: '布设信标', mission: 'M11' });
      };
      beacon(-276, 168, 'beaconW1', 'beaconW1'); // 林缘北侧——避开 e_x1 重装巡逻线
      beacon(-246, 78, 'beaconW2', 'beaconW2');
      // ---- R9.5 三章地标：「黑太阳」碑体（信号源实体，西林缘远可读）----
      {
        const gx = -292, gz = 138, gyM = T_.h(gx, gz);
        pushBox([gx - 1.7, gyM, gz - 1.7], [gx + 1.7, gyM + 19, gz + 1.7], { mat: 'dark' });
        visuals.push({ kind: 'monolithband', x: gx, y: gyM + 13.5, z: gz });
        visuals.push({ kind: 'monolithband', x: gx, y: gyM + 7.5, z: gz });
        lights.push({ x: gx, y: gyM + 13.5, z: gz, color: 0xff3524, i: 2.4, d: 42, always: true }); // 雪原远读红光
        for (const [sx, sz] of [[gx - 7, gz + 3], [gx + 5, gz + 6], [gx + 2, gz - 7]]) {
          const gs = T_.h(sx, sz);
          pushBox([sx - 0.5, gs, sz - 0.5], [sx + 0.5, gs + 2.6, sz + 0.5], { mat: 'dark' });
        }
        visuals.push({ kind: 'decal', x: gx, y: gyM + 0.05, z: gz, w: 9, d: 9 }); // 焦痕
        pois.push({ id: 'blacksun', name: '黑太阳碑', x: gx, z: gz, landmark: true, lh: gyM + 16 });
      }
      // 补给点世界信标（琥珀色立柱——与任务标记的青色菱形明确区分）
      for (const it of inters) {
        if (it.type === 'pickup' || it.type === 'ammocache') visuals.push({ kind: 'supplybeacon', x: it.x, z: it.z, y: T_.h(it.x, it.z) });
        // R10.10：中继塔（红顶柱）与钻井平台（高塔）专用视觉
        if (it.id === 'relay1' || it.id === 'relay2' || it.id === 'relay3') visuals.push({ kind: 'relaytower', x: it.x, z: it.z, y: T_.h(it.x, it.z) });
        if (it.id === 'drillrig') visuals.push({ kind: 'drillrig', x: it.x, z: it.z, y: T_.h(it.x, it.z) });
        if (it.id === 'hatch') visuals.push({ kind: 'supplybeacon', x: it.x, z: it.z, y: T_.h(it.x, it.z) });

      }
    }

    const zones = [
      { id: 'basecamp', name: '七号营地', x: 0, z: 270, r: 71, safe: true },
      { id: 'tundra', name: '开放冻原', x: 0, z: 45, r: 188 },
      { id: 'radar', name: '哨兵雷达站', x: -248, z: -195, r: 86 },
      { id: 'forest', name: '低能见度森林', x: -270, z: 112, r: 75 },
      { id: 'facility', name: 'K-7 地质观察站', x: 300, z: -32, r: 82 },
      { id: 'commtower', name: '中继通信塔', x: 30, z: -322, r: 60 },
      { id: 'core', name: '事故核心区', x: 0, z: -409, r: 98, nospawn: true },
      { id: 'west', name: '黑日林缘', x: -270, z: 112, r: 96, nospawn: true }, // 第三章：黑太阳信号区（重装驻守）
    ];

    return WN.CampaignWorld.build({ world, visuals, inters, doors, pois, spawns, lights, covers, zones, shelters }, { pushBox, pushCyl, wallsRect });
  }

  WN.WorldDef = { build };
})();
