// Structural/route audit, not a combat playthrough. Uses the shipping height
// field, collision world and navigation grid. Results include every objective.
import {writeFileSync, mkdirSync} from 'node:fs';
import {loadCore,makeSim} from '../test/harness.js';
const W=loadCore(), sim=makeSim();
export const result={kind:'campaign-layout-audit', missions:[], failures:[], chapters:[]};
for(const d of sim.wd.doors) if(!d.jammed) sim.st.doors[d.id]=true;
sim.st.facilities.power=true; W.Nav.unlockPoweredDoors(sim.nav);
const len=p=>p.slice(1).reduce((n,v,i)=>n+Math.hypot(v[0]-p[i][0],v[2]-p[i][2]),0);
export function approach(sim, o, from=sim.player.pos) {
  const candidates=[];
  const center=W.Nav.idx(o.x,o.z), gx=center%W.Nav.N, gz=Math.floor(center/W.Nav.N);
  const radius=o.kind==='interact'?3.1:Math.min((o.r??8)-.6,5.4);
  for(let iz=-4;iz<=4;iz++) for(let ix=-4;ix<=4;ix++) {
    const i=(gz+iz)*W.Nav.N+gx+ix, x=W.Nav.cx(i),z=W.Nav.cz(i),y=W.Terrain.height(x,z);
    if(Math.hypot(x-o.x,z-o.z)>radius || !W.Nav.walkable(sim.nav,i))continue;
    if(W.Collision.horizBlocked(sim.world,x,z,y,y+1.78,.32)) continue;
    if(o.kind==='interact' && W.Collision.losBlocked(sim.world,[x,y+1.62,z],[o.x,W.Terrain.height(o.x,o.z)+1.62,o.z]))continue;
    const path=W.Nav.findPath(sim.nav,from,[x,y,z],32000);
    if(path && W.Nav.segmentClear(sim.nav,from,path[0]))candidates.push({x,z,path,length:len([from,...path])});
  }
  return candidates.sort((a,b)=>a.length-b.length)[0]??null;
}
let prev=[-2,7,274];
for(const chapter of W.Campaign.CHAPTERS) {
  let distance=0,maxLeg=0,enemies=0,patrol=0,alarmExtra=0,seconds=0;const sites=new Set();
  for(const def of Object.values(W.Campaign.DEFS).filter(d=>d.chapter===chapter.id)) {
    const mr={id:def.id,title:def.title,chapter:chapter.id,objectives:[]};
    sites.add(def.site);
    patrol+=def.patrol?.length??0;
    for(const o of def.steps) {
      const a=approach(sim,o,prev);
      const entry={key:o.key,kind:o.kind,x:o.x,z:o.z,reachable:!!a};
      if(!a)result.failures.push(o.key);
      else {entry.approach=[a.x,a.z];entry.routeM=Math.round(a.length);distance+=a.length;maxLeg=Math.max(maxLeg,a.length);prev=[a.x,W.Terrain.height(a.x,a.z),a.z];}
      enemies+=o.encounter?.length??0; enemies+=o.waves?.reduce((n,w)=>n+w.kinds.length,0)??0;seconds+=o.seconds??0;
      alarmExtra+=o.alarmExtra?.length??0;
      mr.objectives.push(entry);
    }
    result.missions.push(mr);
  }
  result.chapters.push({chapter:chapter.id,title:chapter.title,routeM:Math.round(distance),maxLegM:Math.round(maxLeg),sites:sites.size,enemies,patrol,alarmExtra,holdSeconds:seconds});
}
mkdirSync('verify/campaign-r27',{recursive:true});writeFileSync('verify/campaign-r27/layout.json',JSON.stringify(result,null,2));
console.log(JSON.stringify({chapters:result.chapters,failures:result.failures},null,2));
process.exitCode=result.failures.length?1:0;
