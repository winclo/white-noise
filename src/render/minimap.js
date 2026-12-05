// ============================================================
// WN.R.minimap — 迷雾地图（M 键）：探索格 + 已发现 POI + 玩家
// 信息不完全原则：未探索区域不显示
// ============================================================
(function () {
  'use strict';
  const WNR = (globalThis.WN.R = globalThis.WN.R || {});

  function create(canvas) {
    const ctx = canvas.getContext('2d');
    const SIZE = canvas.width;

    function draw(sim) {
      const st = sim.st;
      ctx.fillStyle = '#0a0e12';
      ctx.fillRect(0, 0, SIZE, SIZE);
      const G = 48, W = 1000, cell = SIZE / G;
      const exp = st.intel.explored;
      for (let iz = 0; iz < G; iz++) for (let ix = 0; ix < G; ix++) {
        const seen = !!exp[iz * G + ix];
        const h = WN.Terrain.height((ix + 0.5) / G * W - 500, (iz + 0.5) / G * W - 500);
        const v = Math.max(0.35, Math.min(1, 0.5 + h / 40));
        ctx.fillStyle = seen ? `rgba(${120 * v | 0},${140 * v | 0},${150 * v | 0},0.9)` : `rgb(${17 + 8*v|0},${25+11*v|0},${31+14*v|0})`;
        ctx.fillRect(ix * cell, iz * cell, cell + 0.5, cell + 0.5);
      }
      // Briefing route: chapter-local, numbered mission anchors. Terrain and
      // unrelated POIs still require exploration. Straight segments are a route
      // schematic, not a claim that the player can walk through buildings.
      const chapter = WN.Campaign.CHAPTERS[st.campaign.chapter - 1];
      const anchor = def => WN.Campaign.SITES.find(s => s.id === def.site) ?? def.steps[0];
      const defs = WN.Campaign.ORDER.map(id => WN.Campaign.DEFS[id]).filter(d => d.chapter === chapter.id);
      ctx.strokeStyle = chapter.color; ctx.globalAlpha = .45; ctx.lineWidth = 2;
      ctx.setLineDash([5, 5]); ctx.beginPath();
      ctx.moveTo((chapter.start[0]+500)/W*SIZE, (chapter.start[1]+500)/W*SIZE);
      for (const def of defs) { const o=anchor(def); ctx.lineTo((o.x+500)/W*SIZE,(o.z+500)/W*SIZE); }
      ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha=1;
      const routeNodes=[];
      defs.forEach((def,i)=>{
        const o=anchor(def),x=(o.x+500)/W*SIZE,y=(o.z+500)/W*SIZE;
        const near=routeNodes.find(n=>Math.hypot(n.x-x,n.y-y)<17);
        if(near){near.ids.push(i+1);near.done&&=st.missions[def.id].status==='done';}
        else routeNodes.push({x,y,ids:[i+1],done:st.missions[def.id].status==='done'});
      });
      const cp=st.campaign.checkpoint;
      ctx.fillStyle='#e8e9c8'; ctx.fillRect((cp.x+500)/W*SIZE-3,(cp.z+500)/W*SIZE-3,6,6);
      // 已发现 POI
      ctx.font = '10px monospace';
      ctx.textAlign = 'center';
      for (const poi of sim.wd.pois) {
        if (!st.intel.pois.includes(poi.id)) continue;
        const x = (poi.x + 500) / W * SIZE, y = (poi.z + 500) / W * SIZE;
        ctx.fillStyle = poi.landmark ? '#ffc46b' : '#9fb8c4';
        ctx.beginPath(); ctx.arc(x, y, 3, 0, 7); ctx.fill();
        ctx.fillText(poi.name, x, y - 6);
      }
      // Shared sites keep both mission numbers readable instead of painting
      // the later objective directly over the earlier one.
      for(const n of routeNodes){
        const label=n.ids.join('·'),w=label.length*6+8;
        ctx.fillStyle=n.done?'#526e60':chapter.color;
        ctx.fillRect(n.x-w/2,n.y-7,w,14);
        ctx.fillStyle='#12202a';ctx.font='bold 10px sans-serif';ctx.textAlign='center';
        ctx.fillText(label,n.x,n.y+3);
      }
      // 玩家
      const px = (sim.player.pos[0] + 500) / W * SIZE, py = (sim.player.pos[2] + 500) / W * SIZE;
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(-sim.player.yaw);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.moveTo(0, -6); ctx.lineTo(4, 5); ctx.lineTo(-4, 5); ctx.closePath(); ctx.fill();
      ctx.restore();
      // R9.4：补给点标记（琥珀色圆点——与任务标记的青色菱形明确区分）；
      // 仅显示已探索区域内的未拾取补给（信息不完全原则）
      for (const it of sim.wd.inters) {
        if (!['pickup', 'ammocache'].includes(it.type) || it.consumed || st.looted?.[it.id]) continue;
        const gx = (it.x + 500) / W * G | 0, gz = (it.z + 500) / W * G | 0;
        if (!exp[gz * G + gx]) continue;
        const x = (it.x + 500) / W * SIZE, y = (it.z + 500) / W * SIZE;
        ctx.fillStyle = '#ffb84d';
        ctx.beginPath(); ctx.arc(x, y, 2.6, 0, 7); ctx.fill();
        ctx.strokeStyle = 'rgba(255,184,77,0.4)';
        ctx.beginPath(); ctx.arc(x, y, 4.5, 0, 7); ctx.stroke();
      }
      // R8+：任务目标（青色菱形 + 虚线导航线 + 距离）
      // 任务情报不受迷雾限制（任务面板告知了方向）；其余 POI 仍需探索发现
      const tgt = WN.Missions.objectiveTarget && WN.Missions.objectiveTarget(st, sim);
      if (tgt) {
        const tx = (tgt.x + 500) / W * SIZE, ty = (tgt.z + 500) / W * SIZE;
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = 'rgba(127,216,255,0.55)';
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(tx, ty); ctx.stroke();
        ctx.setLineDash([]);
        ctx.save();
        ctx.translate(tx, ty);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = '#7fd8ff';
        ctx.fillRect(-4, -4, 8, 8);
        ctx.restore();
        const dd = Math.hypot(tgt.x - sim.player.pos[0], tgt.z - sim.player.pos[2]) | 0;
        ctx.fillStyle = '#9fd8ff';
        ctx.fillText(dd + 'm', tx, ty - 8);
      }
      ctx.textAlign='left'; ctx.fillStyle=chapter.color; ctx.font='bold 14px sans-serif';
      ctx.fillText(`第 ${chapter.id} 章 · ${chapter.title}`, 16, 24);
      ctx.fillStyle='#b6c8d1'; ctx.font='11px sans-serif';
      ctx.fillText('N ↑   编号：本章路线   □：最近检查点   ●：补给', 16, SIZE-16);
      const journal=document.getElementById('campaign-journal');
      if (journal) {
        const current=WN.Missions.current(st);
        const completed=WN.Campaign.ORDER.filter(id=>st.missions[id].status==='done');
        const html=`<small>战役 ${completed.length}/30 · J / M 关闭</small><h2>${chapter.title}</h2><small>${chapter.region}</small><p>${chapter.intro}</p><h3>本章路线</h3>${defs.map((d,i)=>`<div>${st.missions[d.id].status==='done'?'✓':i+1} · ${d.title}${st.missions[d.id].status==='active'?' ← 当前':''}</div>`).join('')}<p><small>虚线为区域行程示意；建筑入口以现场标识为准。离开防守范围会暂停进度。死亡返回最近检查点。</small></p>${current?`<h3>${current.def.title}</h3>${current.def.steps.map(o=>`<div>${st.campaign.steps[o.key]?.done?'✓':'·'} ${o.text}</div>`).join('')}`:''}<h3>已取得的调查记录</h3>${completed.slice(-5).reverse().map(id=>`<b>${WN.Campaign.DEFS[id].title}</b><p>${WN.Campaign.DEFS[id].story}</p>`).join('') || '<p>先阅读营地简报。</p>'}`;
        if(journal.innerHTML!==html) journal.innerHTML=html;
      }
      ctx.strokeStyle = 'rgba(255,255,255,0.25)';
      ctx.strokeRect(0.5, 0.5, SIZE - 1, SIZE - 1);
    }

    return { draw };
  }

  WNR.minimap = { create };
})();
