// Navigation/integration fixture: walks every objective with PlayerSim and the
// shipping collision world, opens real doors and uses the selected E prompt.
// Guards are neutralized explicitly; this is not a combat difficulty benchmark.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {makeSim,idleInput} from './harness.js';
const layout=JSON.parse(readFileSync(new URL('../verify/campaign-r27/layout.json',import.meta.url)));

test('six-chapter navigation: physical walking through every objective, door and exit',()=>{
  const s=makeSim(),W=globalThis.WN,rows=[];
  let ticks=0;
  function step(inp){
    for(const dr of s.wd.doors){
      const x=(dr.min[0]+dr.max[0])/2,z=(dr.min[2]+dr.max[2])/2;
      if(!dr.jammed&&!s.st.doors[dr.id]&&Math.hypot(s.player.pos[0]-x,s.player.pos[2]-z)<2.2&&(!dr.locked||s.st.facilities.power))W.Interact.use(s,{type:'door',doorRef:dr});
    }
    s.player.yaw=inp.yaw??s.player.yaw;
    W.PlayerSim.tick(s,s.player,inp,1/60);W.Missions.tick(s,1/60,inp);
    for(const e of s.enemies)if(e.alive)s.killEnemy(e,'navigation-fixture');
    s.events.push(...W.Missions.update(s));ticks++;
    assert.equal(s.player.dead,false,'authored terrain should not cause fatal falls');
  }
  for(const d of Object.values(W.Campaign.DEFS)){
    for(const o of d.steps){
      const entry=layout.missions.find(m=>m.id===d.id).objectives.find(e=>e.key===o.key);
      assert.ok(entry.approach,`${o.key} has a route`);
      const [x,z]=entry.approach, goal=[x,W.Terrain.height(x,z),z];
      const path=W.Nav.findPath(s.nav,s.player.pos,goal,32000);
      assert.ok(path,`${o.key} runtime route`);path.push(goal);
      let totalDistance=0;
      for(const wp of path){
        let reached=false;
        for(let t=0;t<2400;t++){
          const dx=wp[0]-s.player.pos[0],dz=wp[2]-s.player.pos[2],dd=Math.hypot(dx,dz);
          if(dd<.23){reached=true;break;}
          const before=s.player.pos.slice();
          step(idleInput({mz:Math.min(.75,Math.max(.10,dd/3)),yaw:Math.atan2(-dx,-dz)}));
          totalDistance+=Math.hypot(s.player.pos[0]-before[0],s.player.pos[2]-before[2]);
        }
        assert.ok(reached,`${o.key} collision stuck ${s.player.pos.map(x=>x.toFixed(2))} -> ${wp}`);
      }
      if(o.kind==='interact'){
        s.player.yaw=Math.atan2(-(o.x-s.player.pos[0]),-(o.z-s.player.pos[2]));
        const it=W.Interact.find(s);
        assert.equal(it?.campaignKey,o.key,`${o.key} must be selectable with E (got ${it?.id})`);
        assert.ok(W.Interact.use(s,it),o.key);
      }
      for(let i=0;i<4200&&!s.st.campaign.steps[o.key]?.done;i++)step(idleInput({yaw:s.player.yaw}));
      assert.equal(s.st.campaign.steps[o.key]?.done,true,`${o.key} pos ${s.player.pos} d ${Math.hypot(s.player.pos[0]-o.x,s.player.pos[2]-o.z)}`);
      s.events.push(...W.Missions.update(s));
      rows.push({key:o.key,walkedM:+totalDistance.toFixed(1),position:s.player.pos.slice(),passed:true});
      console.error('WALK',o.key,totalDistance.toFixed(1));
    }
  }
  assert.ok(s.st.flags.silence);assert.equal(s.st.missions.M30.status,'done');
  writeFileSync('verify/campaign-r27/walkthrough.json',JSON.stringify({kind:'physical-navigation-with-combat-fixture',objectives:rows,ticks,simulationSeconds:ticks/60},null,2));
});
