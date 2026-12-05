import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {loadCore,makeSim,idleInput} from './harness.js';
const W=loadCore();
const layout=JSON.parse(readFileSync(new URL('../verify/campaign-r27/layout.json',import.meta.url)));
const point=key=>layout.missions.flatMap(m=>m.objectives).find(o=>o.key===key)?.approach;
function place(sim,x,z){sim.player.pos=[x,W.Terrain.height(x,z),z];sim.player.vel=[0,0,0];}
function stage(sim,mid,step=0){
  const d=W.Campaign.DEFS[mid];
  sim.st.missions=W.Campaign.initialMissions(d.chapter);
  for(const id of W.Campaign.ORDER) sim.st.missions[id].status=W.Campaign.DEFS[id].order<d.order?'done':id===mid?'active':'locked';
  sim.st.campaign.chapter=d.chapter;
  for(const o of d.steps.slice(0,step))sim.st.campaign.steps[o.key]={done:true,elapsed:0};
}
function approach(sim,o){const a=point(o.key);assert.ok(a,`audited approach ${o.key}`);place(sim,...a);sim.player.yaw=Math.atan2(-(o.x-a[0]),-(o.z-a[1]));}
function clear(sim){for(const e of sim.enemies)if(e.alive)sim.killEnemy(e,'integration-fixture');}
function advance(sim,seconds=1){for(let i=0;i<seconds*10;i++){W.Missions.tick(sim,.1);sim.events.push(...W.Missions.update(sim));}}

test('six chapters: 30 missions, one active chain, all interactions share exact target coordinates',()=>{
  const s=makeSim();assert.equal(Object.keys(s.st.missions).length,30);assert.equal(Object.values(s.st.missions).filter(m=>m.status==='active').length,1);
  assert.equal(s.enemies.length,0,'future chapter armies must not spawn at new game');
  for(const c of W.Campaign.CHAPTERS)assert.equal(Object.values(W.Campaign.DEFS).filter(d=>d.chapter===c.id).length,5);
  for(const d of Object.values(W.Campaign.DEFS))for(const o of d.steps)if(o.kind==='interact'){
    const inter=s.wd.inters.filter(i=>i.campaignKey===o.key);assert.equal(inter.length,1,o.key);assert.equal(inter[0].x,o.x);assert.equal(inter[0].z,o.z);
  }
  assert.equal(s.wd.inters.filter(i=>['quest','clue','console','breaker'].includes(i.type)).length,0,'no obsolete pre-completable interactions');
});

test('interaction and clear gates reject future, remote and empty-room completion',()=>{
  const s=makeSim();const last=s.wd.inters.find(i=>i.campaignKey==='M30:s1');place(s,last.x,last.z);
  assert.equal(W.Interact.use(s,last),null);assert.equal(s.st.flags.silenceBroadcast,undefined);
  const first=s.wd.inters.find(i=>i.campaignKey==='M1:s1');assert.equal(W.Interact.use(s,first),null);
  stage(s,'M3',1);W.Missions.tick(s,1);W.Missions.update(s);assert.equal(s.st.missions.M3.status,'active');
  assert.equal(s.st.campaign.steps['M3:s2'].done,false,'zero unspawned guards cannot complete a clear objective');
});

test('defense pauses away, survives reload and cannot finish with attackers alive',()=>{
  let s=makeSim();stage(s,'M4',1);approach(s,W.Campaign.DEFS.M4.steps[1]);advance(s,7);
  const p=s.st.campaign.steps['M4:s2'];assert.ok(p.elapsed>=6.9&&p.elapsed<=7.1);assert.equal(s.enemies.length,1);
  const beforeLeave=p.elapsed;place(s,0,270);advance(s,10);assert.equal(p.elapsed,beforeLeave);
  W.Sim.syncToState(s);const encoded=W.State.encode(s.st),savedTime=p.elapsed;
  s=makeSim(s.st.seed,W.State.decode(encoded));approach(s,W.Campaign.DEFS.M4.steps[1]);advance(s,30);
  assert.equal(s.st.missions.M4.status,'active');assert.equal(s.enemies.length,2,'wave receipts prevent duplicates after reload');assert.ok(savedTime>0);
  clear(s);advance(s,1);assert.equal(s.st.missions.M4.status,'done');assert.equal(s.st.missions.M5.status,'active');
});

test('stealth has a recoverable alarm branch and changes east-wing reinforcements',()=>{
  for(const noisy of [false,true]){
    const s=makeSim();stage(s,'M16');place(s,200,-207);advance(s,.2);
    if(noisy){s.st.player.flashlight=true;advance(s,.2);}
    for(const o of W.Campaign.DEFS.M16.steps){approach(s,o);if(o.kind==='interact')W.Interact.use(s,s.wd.inters.find(i=>i.campaignKey===o.key));else advance(s,.2);}
    W.Missions.update(s);assert.equal(s.st.missions.M16.status,'done');assert.equal(!!s.st.campaign.alarms.M16,noisy);
    stage(s,'M18');place(s,325,-82);advance(s,.2);
    const rec=s.st.campaign.encounters['M18:s1'];assert.equal(rec.ids.length,noisy?4:2);
  }
});

test('v1 save migration retains equipment, advances to same chapter and keeps original snapshot',()=>{
  for(const [mid,chapter]of [['M1',1],['M6',2],['M10',3],['M14',4],['M17',5],['M20',6]]){
    const old=W.State.create();delete old.campaign;old.v=1;old.missions=Object.fromEntries(Array.from({length:22},(_,i)=>[`M${i+1}`,{status:`M${i+1}`===mid?'active':'locked'}]));old.player.ammo.ammo556=77;
    const text=JSON.stringify(old),st=W.State.decode(text);assert.equal(st.campaign.chapter,chapter);assert.equal(st.player.ammo.ammo556,77);assert.equal(st.campaign.legacySave,text);assert.equal(st.missions[`M${(chapter-1)*5+1}`].status,'active');assert.equal(st.flags.silence,undefined);
    assert.deepEqual(W.State.decode(W.State.encode(st)).campaign,st.campaign);
  }
});
test('regional defense uses live AI movement with finite state and bounded spawns',()=>{
  const s=makeSim();stage(s,'M7',1);approach(s,W.Campaign.DEFS.M7.steps[1]);
  W.Sim.tick(s,idleInput());
  assert.equal(s.enemies.length,1);
  const e=s.enemies[0],start=e.pos.slice();
  for(let i=0;i<600;i++)W.Sim.tick(s,idleInput());
  assert.ok(Math.hypot(e.pos[0]-start[0],e.pos[2]-start[2])>1,'reinforcement should actually advance');
  assert.ok(e.pos.every(Number.isFinite));assert.ok(Number.isFinite(s.player.hp));
  assert.ok(s.enemies.every(e=>Math.abs(e.pos[0])<W.Terrain.BOUNDS&&Math.abs(e.pos[2])<W.Terrain.BOUNDS));
  assert.equal(s.st.missions.M7.status,'active','elapsed real simulation cannot skip a defense');
});

test('all 30 mission transitions: actual interaction API, finite encounters, saved defense clocks and only one finale',()=>{
  let s=makeSim();for(const d of s.wd.doors)if(!d.jammed)s.st.doors[d.id]=true;
  const evidence=[];let finales=0;const chapterEvents=[];
  for(const mid of W.Campaign.ORDER){
    assert.equal(s.st.missions[mid].status,'active',mid);
    const d=W.Campaign.DEFS[mid]; console.error('FLOW',mid);
    for(const o of d.steps){
      approach(s,o);
      if(o.kind==='interact'){
        const it=s.wd.inters.find(i=>i.campaignKey===o.key);
        assert.ok(W.Missions.available(s.st,it),o.key+' available');
        assert.ok(W.Interact.use(s,it),o.key+' use');
      } else {
        for(let i=0;i<650&&!s.st.campaign.steps[o.key]?.done;i++){
          W.Missions.tick(s,.1);clear(s); // explicit integration fixture, not difficulty evidence
          if(i===35&&o.kind==='defend'){
            W.Sim.syncToState(s);const before=s.st.campaign.steps[o.key].elapsed;
            s=makeSim(s.st.seed,W.State.decode(W.State.encode(s.st)));
            assert.equal(s.st.campaign.steps[o.key].elapsed,before,o.key+' reload clock');
          }
        }
      }
      assert.equal(s.st.campaign.steps[o.key]?.done,true,o.key+' cannot softlock');
      evidence.push({key:o.key,kind:o.kind,passed:true});
      s.events.push(...W.Missions.update(s));
      finales+=s.events.filter(e=>e.type==='ending6').length;
      chapterEvents.push(...s.events.filter(e=>e.type==='chapterStarted').map(e=>e.chapter));s.events.length=0;
    }
    assert.equal(s.st.missions[mid].status,'done',mid);
    if(d.chapter<6)assert.equal(s.st.flags.silence,undefined,'no early ending');
  }
  assert.equal(finales,1);assert.deepEqual(chapterEvents,[2,3,4,5,6]);assert.ok(s.st.flags.silence);assert.ok(s.st.facilities.radar&&s.st.facilities.power);
  assert.equal(s.st.intel.clues.length,6);assert.equal(Object.keys(s.st.campaign.encounters).length>20,true);
  writeFileSync('verify/campaign-r27/flow.json',JSON.stringify({kind:'integration-fixture-not-combat-skill',objectives:evidence,chapterEvents,finales,enemies:s.enemies.length},null,2));
});
