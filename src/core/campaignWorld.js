// Regional level assemblies: walkable terrain, shelter bounds, collisions,
// cover, supplies and visual props are authored together.
(function () {
  'use strict';
  const WN = globalThis.WN = globalThis.WN || {};
  function build(wd, helpers) {
    const { pushBox: box, pushCyl: cyl, wallsRect: walls } = helpers;
    const { visuals, inters, pois, zones } = wd;
    const ground = (x, z) => WN.Terrain.height(x, z);
    // Superseded objectives cannot be triggered or leave obsolete glowing props.
    wd.inters = inters.filter(it => !['quest', 'console', 'breaker', 'clue'].includes(it.type));
    wd.visuals = visuals.filter(v => !['questtip', 'questbeacon', 'relaytower', 'drillrig'].includes(v.kind));
    // Helpers still append to the original array; collect authored geometry there
    // and filter only once after assembling new regions.
    const oldVisualCount = visuals.length;
    wd.spawns = []; // Regional encounters are activated and saved by Missions.
    for (const z of zones) { z.scripted = true; z.nospawn = true; }
    const mark = (v) => visuals.push(v);
    const prop = (kind, x, z, extra = {}) => {
      const y = ground(x, z); mark({ kind, x, z, y, ...extra });
      if (kind === 'rock') {
        const s = extra.s ?? 3;
        box([x-s*.72,y-s*.3,z-s*.62],[x+s*.72,y+s*.62,z+s*.62],{mat:'rock',visual:false});
      } else if (kind === 'wreck') {
        // Compact collision hull follows the visible tracked chassis.
        const a = extra.rot ?? 0, hx = Math.abs(Math.cos(a))*1.15+Math.abs(Math.sin(a))*.55, hz = Math.abs(Math.sin(a))*1.15+Math.abs(Math.cos(a))*.55;
        box([x-hx,y,z-hz],[x+hx,y+1.05,z+hz],{mat:'rust',visual:false});
      }
    };
    function sign(x, z, text, chapter) { prop('campaignSign', x, z, { text, chapter }); }
    function detail(shape, x, y, z, scale, rotation, mat) {
      mark({ kind: 'campaignDetail', shape, x, y, z, scale, rotation: rotation ?? [0, 0, 0], mat });
    }
    function crate(x, z) {
      const y = ground(x, z);
      box([x - .8, y, z - .55], [x + .8, y + .9, z + .55], { mat: 'crate' });
      for (const dx of [-.55, .55]) detail('box', x + dx, y + .48, z, [.09, 1, 1.15], null, 'metal');
    }
    function hut(x, z, w, d, name, chapter, mat = 'rust', h = 3.6) {
      const y = ground(x, z);
      mark({kind:'campaignBuilding',x,y,z,w,d,h,mat,chapter});
      walls(x - w / 2, z - d / 2, x + w / 2, z + d / 2, h, y,
        { mat, roofMat: 'metalroof', roofSnow: false, baseDrifts: true, gaps: [{ side: 's', off: x, w: 3, h: 2.65 }, { side: 'n', off: x + w / 4, w: 2.4, h: 2.65 }] });
      // Low plinth is visual only: the terrain is the actual walking surface.
      box([x - w / 2 - .3, y - .7, z - d / 2 - .3], [x + w / 2 + .3, y + .025, z + d / 2 + .3], { mat: 'concrete', collide: false, cover: false });
      const rise = .85, a = Math.atan2(rise, w / 2), panel = Math.hypot(w / 2, rise) + .4;
      for (const side of [-1, 1]) detail('box', x + side * w / 4, y + h + rise / 2 + .1, z, [panel, .18, d + .9], [0, 0, -side * a], 'metalroof');
      // Ridge, gutter, weathered vertical ribs and framed warm windows.
      detail('box', x, y + h + rise + .12, z, [.18, .13, d + 1], null, 'metal');
      for (const side of [-1, 1]) {
        detail('box', x + side * (w / 2 + .2), y + h, z, [.18, .2, d + .8], null, 'metal');
        for (let zz = -d / 2 + 1; zz < d / 2; zz += 2) detail('box', x + side * (w / 2 + .3), y + h / 2, z + zz, [.10, h, .09], null, 'metal');
        const wx = x + side * w * .32;
        detail('box', wx, y + 1.9, z + d / 2 + .30, [1.5, 1.2, .10], null, 'console');
        detail('box', wx, y + 1.9, z + d / 2 + .37, [1.25, .95, .05], null, 'warmglass');
        detail('box', wx, y + 1.9, z + d / 2 + .41, [.06, 1, .05], null, 'metal');
      }
      sign(x + w * .34, z + d / 2 + .7, name, chapter);
      prop('lampmast', x - w / 2 - 2, z + d / 2 - 1, { h: 4.2 });
    }
    function tanks(x, z, n, radius = 2.1) {
      const y = ground(x, z);
      for (let i = 0; i < n; i++) {
        const xx = x + i * (radius * 2 + 2);
        cyl(xx, z, radius, y, y + 4.8, { mat: 'tank' });
        detail('sphere', xx, y + 4.8, z, [radius, .7, radius], null, 'metal');
        for (const yy of [1.0, 3.5]) detail('torus', xx, y + yy, z, [radius + .04, radius + .04, radius + .04], [Math.PI / 2, 0, 0], 'console');
        for (let j = 0; j < 8; j++) detail('box', xx, y + .6 + j * .5, z + radius + .15, [.9, .07, .1], null, 'metal');
      }
    }
    function rail(x, z, length) {
      for (const dx of [-1.1, 1.1]) detail('box', x + dx, ground(x, z) + .12, z, [.14, .22, length], null, 'metal');
      for (let dz = -length / 2; dz < length / 2; dz += 1.8) detail('box', x, ground(x, z) + .05, z + dz, [3.1, .12, .22], null, 'pine');
    }
    function logs(x, z) {
      for (let i = 0; i < 8; i++) {
        const yy = ground(x, z) + .4 + (i > 4 ? .65 : 0), xx = x + (i % 5 - 2) * .75;
        detail('cylinder', xx, yy, z, [.36, 9, .36], [Math.PI / 2, 0, 0], 'pine');
      }
      const y = ground(x, z);
      box([x - 2.1, y, z - 4.4], [x + 2.1, y + 1.25, z + 4.4], { mat: 'pine', visual: false });
    }
    function mast(x, z, h = 12) { prop('relaytower', x, z, { h }); }
    for (const site of WN.Campaign.SITES) {
      const { x, z, name, chapter, style } = site, y = ground(x, z);
      pois.push({ id: site.id, name, x, z, landmark: false, chapter });
      zones.push({ id: site.id, name, x, z, r: site.rf + 8, scripted: true, nospawn: true });
      switch (style) {
        case 'convoy':
          for (const [dx, dz, rot] of [[-6, -5, .2], [7, 5, 2.2], [1, -13, -.5]]) prop('wreck', x + dx, z + dz, { rot });
          crate(x - 6, z + 8); crate(x + 7, z - 7); sign(x + 11, z + 11, name, chapter); break;
        case 'crossing':
          prop('tent', x + 9, z + 5, { rot: .5 });
          for (let i = 0; i < 6; i++) for (const dx of [-4, 4]) {
            const xx = x - i * 2 + dx, zz = z + 12 - i * 8, yy = ground(xx, zz);
            cyl(xx, zz, .07, yy, yy + 1.5, { mat: 'tower', collide: false });
            detail('box', xx, yy + 1.4, zz, [.6, .3, .03], null, 'hazard');
          }
          sign(x + 3, z + 4, '浅滩 / 冰层测量', chapter); break;
        case 'shelter': hut(x, z, 12, 12, name, chapter); crate(x + 9, z - 4); break;
        case 'sawmill':
          hut(x - 11, z - 5, 14, 18, '西麓 / 锯木车间', chapter, 'pine', 5);
          for (const dx of [8, 17]) logs(x + dx, z - 11);
          for (const zz of [-6, 6]) { crate(x + 8, z + zz); crate(x - 6, z + 13 + zz / 3); }
          // Open gantry leaves the central yard and its flanking lane walkable.
          for (const dx of [-8, 8]) box([x + dx - .2, y, z + 8], [x + dx + .2, y + 6, z + 8.4], { mat: 'metal', cover: false });
          detail('box', x, y + 6, z + 8.2, [17, .45, .6], null, 'tower');
          break;
        case 'weather':
          hut(x - 8, z - 5, 10, 10, 'WX-02 / 气象观测', chapter, 'metal');
          cyl(x + 8, z - 9, 3.8, y, y + 5.2, { mat: 'concrete' });
          detail('sphere', x + 8, y + 5.3, z - 9, [4.1, 3.2, 4.1], null, 'tank');
          mast(x + 13, z + 7); tanks(x - 12, z + 10, 1, 1.3); break;
        case 'rail':
          rail(x - 10, z, 50); rail(x + 13, z, 48);
          for (const [dx, dz, mat] of [[-10, -10, 'tower'], [-10, 9, 'rust'], [13, -12, 'gen']]) {
            box([x + dx - 1.8, y + .65, z + dz - 6], [x + dx + 1.8, y + 4.7, z + dz + 6], { mat });
            for (let dz2 = -5; dz2 <= 5; dz2 += 1.2) detail('box', x + dx, y + 2.7, z + dz + dz2, [3.7, 4, .08], null, 'console');
            for (const dd of [-4, 4]) for (const ddx of [-1.5, 1.5]) detail('cylinder', x + dx + ddx, y + .6, z + dz + dd, [.6, .22, .6], [0, 0, Math.PI / 2], 'console');
            detail('box',x+dx,y+1.05,z+dz,[3.85,.32,12.5],null,'metal');
            detail('box',x+dx,y+4.73,z+dz,[3.85,.15,12.4],null,'metalroof');
            for(const bogie of [-4,4]){
              detail('box',x+dx,y+.73,z+dz+bogie,[3.1,.25,1.8],null,'console');
              for(const axle of [-.63,.63]){
                detail('cylinder',x+dx,y+.48,z+dz+bogie+axle,[.08,3.1,.08],[0,0,Math.PI/2],'metal');
                for(const side of [-1,1])detail('cylinder',x+dx+side*1.5,y+.48,z+dz+bogie+axle,[.43,.18,.43],[0,0,Math.PI/2],'metal');
              }
            }
            for(const side of [-1,1]){
              detail('box',x+dx+side*1.86,y+2.83,z+dz,[.07,3.4,3.3],null,'metal');
              detail('box',x+dx+side*1.91,y+2.83,z+dz,[.035,3.1,3.04],null,mat);
              detail('box',x+dx+side*1.95,y+2.72,z+dz+.94,[.09,.38,.06],null,'console');
              detail('box',x+dx+side*1.93,y+4.48,z+dz,[.13,.09,5.6],null,'console');
            }
          }
          sign(x - 2, z + 18, '北线 / 04 货运站', chapter); crate(x + 2, z - 4); crate(x + 3, z + 9); break;
        case 'wreck': prop('wreck', x - 5, z - 3, { rot: 1.2 }); prop('tent', x + 7, z + 4, { rot: 2 }); crate(x - 8, z + 7); break;
        case 'lab':
          hut(x, z, 14, 18, '冰川实验站 / 接收室', chapter, 'metal');
          hut(x + 20, z - 6, 9, 12, '样本库', chapter, 'rust');
          mast(x - 12, z - 11); tanks(x - 15, z + 5, 1, 1.8); break;
        case 'housing':
          hut(x, z, 12, 14, '医务室 / 采样档案', chapter, 'metal');
          hut(x - 22, z - 8, 12, 18, 'K7 职工宿舍', chapter, 'pine');
          hut(x + 21, z - 10, 12, 16, '食堂 / 公共休息室', chapter, 'rust');
          for (const dx of [-10, 12]) { crate(x + dx, z + 13); prop('lampmast', x + dx, z + 9, { h: 5 }); }
          detail('box', x, y + 4.9, z + 7.4, [2, .4, .08], null, 'medwhite');
          detail('box', x, y + 4.9, z + 7.45, [.4, 2, .08], null, 'medwhite'); break;
        case 'array':
          for (const [dx, dz] of [[-15, -8], [15, -8], [8, 14]]) {
            mast(x + dx, z + dz);
            for (let j = 0; j < 3; j++) detail('box', x + dx, y + 5 + j * 2, z + dz, [7 - j, .16, .25], [0, j * .55, 0], 'metal');
          }
          hut(x - 10, z + 11, 8, 8, '频率处理室', chapter, 'console'); crate(x + 4, z - 5); break;
        case 'power':
          tanks(x + 6, z - 8, 2, 2);
          hut(x - 11, z - 6, 9, 10, '配电 / 禁止带电作业', chapter, 'gen');
          for (const dx of [-5, 4, 13]) {
            box([x + dx - 1.3, y, z + 5], [x + dx + 1.3, y + 2.2, z + 7.5], { mat: 'console' });
            for (const a of [-.7, .7]) detail('cylinder', x + dx + a, y + 2.7, z + 6.2, [.15, 1, .15], null, 'tank');
          }
          sign(x + 1, z + 12, name, chapter); break;
        case 'drill':
          // Four-legged derrick, visible working shaft and cross-braces.
          for (const dx of [-3, 3]) for (const dz of [-3, 3]) {
            box([x+3+dx-.18,y,z-4+dz-.18],[x+3+dx+.18,y+9,z-4+dz+.18],{mat:'metal',cover:false});
          }
          cyl(x+3,z-4,.34,y,y+16,{mat:'metal'});
          for (const yy of [3,6,9]) {
            detail('box',x+3,y+yy,z-1,[6.5,.20,.3],null,'tower');
            detail('box',x+3,y+yy,z-7,[6.5,.20,.3],null,'tower');
            for (const dx of [-3,3]) detail('box',x+3+dx,y+yy,z-4,[.3,.20,6.5],null,'tower');
          }
          for (const dx of [-3,3]) for (const yy of [1.5,4.5,7.5]) detail('box',x+3+dx,y+yy,z-4,[.16,.16,6.7],[.46,0,0],'metal');
          detail('box',x+3,y+9.3,z-4,[7,.3,7],null,'console');
          for (const dx of [-1.8,1.8]) detail('box',x+3+dx/2,y+12.5,z-4,[.22,7,.3],[0,0,dx*.11],'tower');
          detail('box',x+3,y+16,z-4,[1,.3,2],null,'metal');
          hut(x - 17, z - 9, 10, 14, '取芯控制间', chapter, 'rust');
          tanks(x + 9, z + 11, 2, 2.4); logs(x - 16, z + 13);
          sign(x - 7, z + 17, 'D-09 / 冻土深钻', chapter); break;
        case 'quarry':
          for (const [dx, dz, size] of [[-22, -14, 6], [20, -14, 7], [24, 13, 8], [-22, 19, 5]]) prop('rock', x + dx, z + dz, { s: size, seed: 270 + dx });
          rail(x + 12, z, 40);
          hut(x - 15, z - 11, 9, 12, '矿运调度', chapter, 'rust');
          // Elevated conveyor is machinery, not a purported traversable bridge.
          for (const dz of [-14, 3, 18]) for (const dx of [4, 8]) box([x + dx - .12, y, z + dz], [x + dx + .12, y + 4, z + dz + .3], { mat: 'metal' });
          detail('box', x + 6, y + 4.1, z + 2, [4.8, .5, 34], null, 'console');
          for (const dx of [-3, 6]) crate(x + dx, z + 13);
          mast(x - 4, z - 4); break;
        case 'pump':
          tanks(x + 1, z - 13, 2, 3.5);
          hut(x - 12, z + 2, 10, 14, '冷却泵房', chapter, 'metal');
          for (const dx of [0, 7]) detail('cylinder', x + dx, y + 2.8, z, [.55, 25, .55], [Math.PI / 2, 0, 0], 'bluepipe');
          for(const dx of [0,7])for(const dz of [-12.5,12.5]){
            detail('cylinder',x+dx,y+2.8,z+dz,[.67,.16,.67],[Math.PI/2,0,0],'metal');
            detail('torus',x+dx,y+2.8,z+dz+Math.sign(dz)*.09,[.60,.60,.60],null,'console');
            for(let n=0;n<8;n++){
              const a=n*Math.PI/4;detail('cylinder',x+dx+Math.cos(a)*.6,y+2.8+Math.sin(a)*.6,z+dz+Math.sign(dz)*.12,[.045,.06,.045],[Math.PI/2,0,0],'console');
            }
          }
          for (const dz of [-8, 8]) for (const dx of [0, 7]) box([x + dx - .5, y, z + dz - .4], [x + dx + .5, y + 2.5, z + dz + .4], { mat: 'concrete' });
          sign(x + 13, z + 10, name, chapter); break;
        case 'gate':
          for (const dx of [-12, 12]) {
            box([x + dx - 1.1, y, z - 1], [x + dx + 1.1, y + 6.5, z + 1], { mat: 'concrete' });
            detail('box', x + dx, y + 4.8, z + 1.1, [2.2, 1.1, .1], null, 'hazard');
          }
          detail('box', x, y + 6.5, z, [26, .8, 1.2], null, 'metal');
          for (const dx of [-24, 24]) {
            // Follow the slope with individual posts. A fourteen-metre slab
            // based on its centre height floated above the descending skirt.
            for (let offset = -6; offset <= 6; offset += 3) {
              const xx=x+dx+offset, yy=ground(xx,z);
              box([xx-.18,yy-.15,z-.18],[xx+.18,yy+1.4,z+.18],{mat:'metal',cover:false});
              detail('box',xx,yy+1.13,z+.2,[.4,.3,.05],null,'hazard');
            }
            prop('lampmast', x + dx, z - 2, { h: 5 });
          }
          sign(x + 8, z + 3, name, chapter); break;
      }
      // Supplies occupy a reachable, consistent south apron at every new region.
      // They are one-use, persisted pickups, with no infinite refill loop.
      const sx = x + 6, sz = z + site.rf - 3;
      wd.inters.push({ id: `supply_${site.id}`, type: 'ammocache', x: sx, z: sz, r: 2.2, label: `${name}弹药箱` });
      wd.inters.push({ id: `med_${site.id}`, type: 'pickup', give: 'med', x: sx + 2, z: sz, r: 1.6, label: '急救包' });
      crate(sx, sz); prop('supplybeacon', sx, sz);
    }
    // The finale needs a readable machine silhouette. It occupies the existing
    // 5.2 m array plinth; interaction cabinets remain on the south apron.
    {
      const z=-410,y=ground(0,z);
      cyl(0,z,1.18,y+.5,y+11.2,{mat:'k7wall'});
      for(const yy of [1.3,3.6,7.2,10.7]){
        detail('cylinder',0,y+yy,z,[1.47,.22,1.47],null,'metal');
        detail('torus',0,y+yy+.15,z,[1.4,1.4,1.4],[Math.PI/2,0,0],'coreglow');
      }
      for(let n=0;n<8;n++){
        const a=n*Math.PI/4,dx=Math.cos(a),dz=Math.sin(a);
        detail('box',dx*1.23,y+5.9,z+dz*1.23,[.24,8.8,.18],[0,-a+Math.PI/2,0],'console');
        detail('box',dx*1.335,y+5.9,z+dz*1.335,[.075,5.3,.045],[0,-a+Math.PI/2,0],'coreglow');
        detail('cylinder',dx*1.82,y+2.55,z+dz*1.82,[.115,4.3,.115],null,'metal');
      }
      detail('sphere',0,y+11.3,z,[1.25,.52,1.25],null,'metal');
      detail('cylinder',0,y+12.15,z,[.23,1.6,.23],null,'console');
      for(const side of [-1,1])detail('box',side*1.65,y+.58,z,[.35,.14,4.1],null,'hazard');
    }
    // The service route is physically visible above ground. No promise of a
    // traversable underground track when the collision model is a height field.
    for (let i = 0; i < 6; i++) {
      const x = 316 + i * 5, z = -13 + i * 8, y = ground(x, z);
      detail('cylinder', x + 5, y + 3, z, [.18, 10, .18], [Math.PI / 2 - .32, 0, -.53], 'bluepipe');
      cyl(x + 5, z, .1, y, y + 3.1, { mat: 'metal' });
      sign(x - 2, z, '检修通道 →', 5);
    }
    for (const def of Object.values(WN.Campaign.DEFS)) for (const o of def.steps) {
      if (o.kind !== 'interact') continue;
      const it = { id: `campaign_${o.key}`, type: 'campaign', campaignKey: o.key, mission: def.id,
        x: o.x, z: o.z, r: o.r, label: o.text };
      wd.inters.push(it);
      if (!o.physical) {
        // Offset cabinets a little: marker/interaction stands on the free apron.
        const y = ground(o.x, o.z);
        box([o.x - .44, y, o.z - .48], [o.x + .44, y + 1.06, o.z + .1], { mat: 'console' });
        mark({ kind: 'campaignTerminal', x: o.x, z: o.z, y, key: o.key });
      }
    }
    // Navigation stakes mark regional transfers without laying a straight road
    // through buildings. The map distinguishes planned route from explored land.
    for (const chapter of WN.Campaign.CHAPTERS) {
      const defs = Object.values(WN.Campaign.DEFS).filter(d => d.chapter === chapter.id);
      for (const def of defs) {
        const o = def.steps[0];
        sign(o.x + 5, o.z + 8, `${chapter.id} / ${def.title}`, chapter.id);
      }
    }
    wd.visuals.push(...visuals.slice(oldVisualCount));
    return wd;
  }
  WN.CampaignWorld = { build };
})();
