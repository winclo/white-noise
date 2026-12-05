// Headed Chrome/Metal capture. Fixed FPS gates, verified camera and combat.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { loadavg, cpus } from 'node:os';
import { Cdp, PORT, sleep } from './cdp.mjs';
import { evidenceEnvelope } from './buildhash.mjs';
import { assessPerfSample } from './perf-gates.mjs';

const OUT='verify', URL_='http://localhost:8812/', SAMPLE_SEC=10;
mkdirSync(`${OUT}/shots`,{recursive:true});mkdirSync(`${OUT}/evidence`,{recursive:true});
const chrome=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',[
  `--remote-debugging-port=${PORT}`,`--user-data-dir=/private/tmp/wn-perf-${Date.now()}`,
  '--no-first-run','--no-default-browser-check','--window-size=1280,720','--use-angle=metal','about:blank',
],{stdio:'ignore'});
const evidence={...evidenceEnvelope('npm run perf'),scenes:{},gates:{},
  protocol:'R25 fixed FPS thresholds; alive/location/combat fixture validation',
  sampleSeconds:SAMPLE_SEC,systemLoad:{load1:loadavg()[0],cpuN:cpus().length}};
let cdp;
function summarize(deltas){
  const counts={'<9':0,'9-12':0,'12-18':0,'18-25':0,'>25':0};
  for(const d of deltas)counts[d<9?'<9':d<12?'9-12':d<18?'12-18':d<=25?'18-25':'>25']++;
  const n=deltas.length;
  const hist={counts,pct:Object.fromEntries(Object.entries(counts).map(([k,v])=>[k,+(v/n*100).toFixed(3)])),n};
  const sorted=deltas.slice().sort((a,b)=>a-b);
  return {avgFps:+(1000*n/deltas.reduce((a,b)=>a+b,0)).toFixed(1),
    p1Fps:+(1000/sorted[Math.min(n-1,Math.floor(n*.99))]).toFixed(1),
    medianMs:sorted[Math.floor(n*.5)],hist,over25Pct:hist.pct['>25']};
}
async function waitFor(expression,message,attempts=60){
  for(let i=0;i<attempts;i++){
    if(await cdp.eval(expression).catch(()=>false))return;await sleep(250);
  }
  throw new Error(message);
}
async function blankProbe(){
  await cdp.send('Page.navigate',{url:'about:blank'});
  await waitFor("location.href === 'about:blank'",'blank navigation failed');
  await cdp.send('Page.bringToFront');await sleep(500);
  return cdp.eval(`new Promise(resolve=>{
    const deltas=[];let last=null;const start=performance.now();
    function tick(now){if(last!==null)deltas.push(now-last);last=now;
      if(now-start<1600)requestAnimationFrame(tick);else finish();}
    function finish(){clearTimeout(timeout);const n=deltas.length;
      resolve({url:location.href,visibility:document.visibilityState,n,
        avgFps:n?1000*n/deltas.reduce((a,b)=>a+b,0):0,
        stable60Pct:n?100*deltas.filter(d=>d>=15.5&&d<=18).length/n:0,
        over25Pct:n?100*deltas.filter(d=>d>25).length/n:100});}
    const timeout=setTimeout(finish,3500);requestAnimationFrame(tick);
  })`,true);
}
const fixtureExpression=`(()=>{const s=WN_DEBUG.sim,p=s.player;
  return {pos:p.pos.slice(),hp:p.hp,dead:!!p.dead,shots:s.st.stats.shots,
    visibility:document.visibilityState,simTime:s.time,
    nearbyEnemies:s.enemies.filter(e=>e.alive&&Math.hypot(e.pos[0]-p.pos[0],e.pos[2]-p.pos[2])<30).map(e=>({id:e.id,state:e.state})),
    enemyShots:window.__perfEnemyShots||0};})()`;
try{
  let tab;
  for(let i=0;i<40;i++){
    try{tab=(await(await fetch(`http://localhost:${PORT}/json/list`)).json()).find(t=>t.type==='page'&&t.url==='about:blank');}catch{}
    if(tab)break;await sleep(250);
  }
  if(!tab)throw new Error('Chrome blank tab unavailable');
  cdp=await Cdp.connect(tab.webSocketDebuggerUrl);
  await cdp.send('Page.enable');await cdp.send('Runtime.enable');
  await cdp.send('Emulation.setFocusEmulationEnabled',{enabled:true});
  evidence.blankBefore=await blankProbe();
  console.log(`Actual blank page: ${evidence.blankBefore.avgFps.toFixed(1)} FPS (${evidence.blankBefore.n} frames)`);
  await cdp.send('Page.navigate',{url:URL_});
  await waitFor('!!window.WN_DEBUG','game did not initialize');await sleep(3500);
  evidence.device=await cdp.eval(`(()=>{const r=WN_DEBUG.rendererRef,g=r.getContext(),ex=g.getExtension('WEBGL_debug_renderer_info');
    return {viewport:[innerWidth,innerHeight],pixelRatio:r.getPixelRatio(),drawingBuffer:[g.drawingBufferWidth,g.drawingBufferHeight],
      gpu:ex?g.getParameter(ex.UNMASKED_RENDERER_WEBGL):g.getParameter(g.RENDERER)};})()`);
  await cdp.eval(`WN_DEBUG.setRunning(true);Object.assign(WN_DEBUG.state.flags,{intro:true,introCine:true});
    WN_DEBUG.sim.player.hp=100000;WN_DEBUG.state.player.hp=100000;
    window.__perfEnemyShots=0;const oldEmit=WN_DEBUG.sim.emitSound;
    WN_DEBUG.sim.emitSound=function(pos,type,...args){if(type==='eshot')window.__perfEnemyShots++;return oldEmit.call(this,pos,type,...args);};`);
  const stormT=await cdp.eval(`(()=>{for(let t=480;t<1440;t++){const w=WN.Weather.at(WN_DEBUG.state.seed,t);if(w.cur==='BLIZZARD'&&w.blend>.5)return t;}return null;})()`);
  const scenes=[['camp',-2,274,0,480],['tundra',0,100,0,480],['facility',300,-31,0,480]];
  if(stormT!=null)scenes.push(['storm',0,100,0,stormT]);
  scenes.push(['combat',300,-27.5,0,480]);
  for(const [name,x,z,yaw,time]of scenes){
    await cdp.eval(`(()=>{const s=WN_DEBUG.sim;s.player.hp=100000;s.player.dead=false;s.st.player.hp=100000;s.st.tMin=${time};
      WN_DEBUG.teleport(${x},${z},${yaw},0);s.st.player.weapon='ar';
      s.st.player.flashlight=${name==='combat'};s.player.flashlight=${name==='combat'};
      if(${name==='combat'}){s.st.facilities.power=false;s.st.player.mag.ar=1000;s.st.doors['S-1']=true;
        for(const sp of s.wd.spawns.filter(sp=>sp.id==='e_f1'||sp.id==='e_f2')){
          const e=s.enemies.find(e=>e.id===sp.id);if(e)Object.assign(e,WN.AI.makeEnemy(sp),{hp:100000,responseDelay:0,delayT:0});
        }}})()`);
    await sleep(2000);const before=await cdp.eval(fixtureExpression);
    await cdp.eval('WN_DEBUG.perfReset()');
    if(name==='combat'){
      // Five bursts allow the actual AI to return fire between suppression windows.
      for(let i=0;i<5;i++){
        await cdp.send('Input.dispatchMouseEvent',{type:'mousePressed',x:640,y:360,button:'left',clickCount:1});await sleep(500);
        await cdp.send('Input.dispatchMouseEvent',{type:'mouseReleased',x:640,y:360,button:'left',clickCount:1});await sleep(1500);
      }
    }else await sleep(SAMPLE_SEC*1000);
    const [raw,after,info]=await Promise.all([cdp.eval('WN_DEBUG.perfSample()'),cdp.eval(fixtureExpression),cdp.eval('WN_DEBUG.renderInfo()')]);
    const fixture={expected:[x,z],before,after};
    const positionValid=[before,after].every(s=>!s.dead&&s.hp>0&&s.visibility==='visible'&&Math.hypot(s.pos[0]-x,s.pos[2]-z)<1);
    const combatValid=name!=='combat'||(after.shots-before.shots>=20&&after.enemyShots>before.enemyShots&&after.nearbyEnemies.length>=2);
    const deltas=raw?.deltas?.filter(d=>Number.isFinite(d)&&d>0)??[];
    const valid=positionValid&&combatValid&&after.simTime-before.simTime>=SAMPLE_SEC*.8&&deltas.length>=50;
    const sample={...(deltas.length?summarize(deltas):{avgFps:0,over25Pct:100,hist:{n:0}}),valid,fixture,
      simMsPerFrame:raw?.simMsPerFrame,renderMsPerFrame:raw?.renderMsPerFrame,calls:info.calls,tris:info.tris};
    evidence.scenes[name]=sample;
    evidence.gates[name]=assessPerfSample(sample,{combat:name==='combat',blank:evidence.blankBefore});
    console.log(`${name.padEnd(9)} avg=${sample.avgFps} p1=${sample.p1Fps} >25ms=${sample.over25Pct}% fixture=${valid?'VALID':'INVALID'} gates=${JSON.stringify(evidence.gates[name])}`);
    await cdp.screenshot(`${OUT}/shots/perf-${name}.png`);
  }
  evidence.blankAfter=await blankProbe();
  evidence.note='Blank-page data are diagnostic. Product spikes do not prove external contention. FPS thresholds are never scaled by game performance.';
  const gates=Object.values(evidence.gates).flatMap(Object.values);
  evidence.verdict=gates.includes('FAIL')?'FAIL':gates.includes('BLOCKED')?'BLOCKED':'PASS';
  console.log(`PERF GATES: ${evidence.verdict}`);if(evidence.verdict==='FAIL')process.exitCode=1;
}catch(e){evidence.fatal=String(e);evidence.verdict='FAIL';console.error(e);process.exitCode=1;}
finally{writeFileSync(`${OUT}/evidence/perf.json`,JSON.stringify(evidence,null,2));cdp?.close();chrome.kill('SIGKILL');process.exit(process.exitCode??0);}
