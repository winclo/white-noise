// Director regressions retained under the new finite regional campaign.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makeSim} from './harness.js';
function defense(mid,idx){const s=makeSim(),W=WN;for(const m of Object.values(s.st.missions))m.status='locked';s.st.missions[mid].status='active';const d=W.Campaign.DEFS[mid];d.steps.slice(0,idx).forEach(o=>s.st.campaign.steps[o.key]={done:true,elapsed:0});const o=d.steps[idx];s.player.pos=[o.x+5,W.Terrain.height(o.x+5,o.z),o.z];return{s,W,o};}
test('finite defense waves use matching sentinel/hound/drone/heavy prototypes',()=>{
  const {s,W,o}=defense('M29',2);
  W.Missions.tick(s,1);
  assert.ok(s.enemies.some(e=>e.id.startsWith('rg_')));assert.ok(s.enemies.some(e=>e.id.startsWith('sq_')));assert.ok(s.enemies.some(e=>e.id.startsWith('e_t_')));
  for(const e of s.enemies)e.alive=false;
  W.Missions.tick(s,31);assert.ok(s.enemies.some(e=>e.id.startsWith('dfh_')));
  const ids=s.enemies.map(e=>e.id);W.Missions.tick(s,50);assert.deepEqual(s.enemies.map(e=>e.id),ids,'each wave only once');
});
test('core reinforcements remain within playable terrain and outside collision',()=>{
  const {s,W}=defense('M29',2);W.Missions.tick(s,1);
  for(const e of s.enemies){assert.ok(Math.abs(e.pos[0])<W.Terrain.BOUNDS&&Math.abs(e.pos[2])<W.Terrain.BOUNDS);assert.ok(!W.Collision.horizBlocked(s.world,e.pos[0],e.pos[2],e.pos[1],e.pos[1]+1.75,.4));assert.equal(e.lastKnown.length,3);}
});
test('simultaneous wave budget does not permit six attackers to accumulate',()=>{
  const {s,W}=defense('M29',2);W.Missions.tick(s,1);W.Missions.tick(s,40);assert.equal(s.enemies.filter(e=>e.alive).length,3);
  assert.equal(s.st.missions.M29.status,'active');
});
