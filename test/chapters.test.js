import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makeSim,loadCore,idleInput} from './harness.js';
const W=loadCore();
test('chapter layout: each has 4+ regions, finite authored encounters and mandatory rest',()=>{
  for(const c of W.Campaign.CHAPTERS){
    const defs=Object.values(W.Campaign.DEFS).filter(d=>d.chapter===c.id);
    assert.ok(new Set(defs.map(d=>d.site)).size>=4);
    assert.ok(defs.some(d=>d.rest));assert.ok(defs.flatMap(d=>d.steps).some(o=>o.kind==='clear'||o.kind==='defend'));
    for(const d of defs)for(const o of d.steps){assert.ok(Number.isFinite(o.x)&&Number.isFinite(o.z));assert.ok(Math.abs(o.x)<W.Terrain.BOUNDS&&Math.abs(o.z)<W.Terrain.BOUNDS);}
  }
});
test('every checkpoint and explicit guard spawn is collision-free',()=>{
  const s=makeSim();
  for(const d of Object.values(W.Campaign.DEFS)){
    for(const [x,z]of [d.checkpoint,...d.steps.flatMap(o=>o.positions??[])].filter(Boolean)){
      const y=W.Terrain.height(x,z);assert.ok(!W.Collision.horizBlocked(s.world,x,z,y,y+1.78,.4),`${d.id}: ${x},${z}`);
    }
  }
});
test('late death returns to local checkpoint and keeps mission progress',()=>{
  const s=makeSim();s.st.campaign.checkpoint={x:178,z:107,chapter:5};
  s.player.pos=[350,W.Terrain.height(350,35),35];
  W.PlayerSim.applyDamage(s,1000,null);
  for(let i=0;i<180;i++)W.Sim.tick(s,idleInput());
  assert.equal(s.player.dead,false);assert.ok(Math.hypot(s.player.pos[0]-178,s.player.pos[2]-107)<1);assert.equal(s.st.missions.M1.status,'active');
});
test('platform skirts have no vertical discontinuity along the core approach',()=>{
  let last=W.Terrain.height(0,-320);
  for(let z=-320.1;z>-410;z-=.1){const h=W.Terrain.height(0,z);assert.ok(Math.abs(h-last)<.15,`height jump at ${z}`);last=h;}
});
test('all new regional supply caches have a reachable interaction apron',()=>{
  const s=makeSim();
  for(const site of W.Campaign.SITES){
    const it=s.wd.inters.find(i=>i.id===`supply_${site.id}`);let reachable=false;
    for(let a=0;a<Math.PI*2;a+=Math.PI/8){
      const x=it.x+Math.cos(a)*2,z=it.z+Math.sin(a)*2,y=W.Terrain.height(x,z);
      if(!W.Collision.horizBlocked(s.world,x,z,y,y+1.78,.4)&&W.Nav.findPath(s.nav,[site.x,W.Terrain.height(site.x,site.z),site.z],[x,y,z])){reachable=true;break;}
    }
    assert.ok(reachable,site.id+' supply apron');
  }
});
