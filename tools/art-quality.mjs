// Repeatable art review contact sheet + isolated biped motion capture.
// This validates rendering, not an automatic art-quality score.
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { Cdp, findTab, PORT, sleep } from './cdp.mjs';
import { evidenceEnvelope } from './buildhash.mjs';

const out = 'verify/shots', motion = 'verify/motion/r25-gait';
mkdirSync(out, {recursive:true}); mkdirSync(motion, {recursive:true});
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  `--remote-debugging-port=${PORT}`, `--user-data-dir=/private/tmp/wn-art-quality-${Date.now()}`,
  '--no-first-run', '--no-default-browser-check', '--window-size=1600,900', '--use-angle=metal', 'http://127.0.0.1:8812/',
], {stdio:'ignore'});
const report = {...evidenceEnvelope('node tools/art-quality.mjs'), errors:[], shots:[], manualReviewRequired:true};
let cdp;
try {
  let tab;
  for(let i=0;i<40;i++) { try {tab=await findTab('8812');break;} catch {await sleep(300);} }
  if(!tab) throw new Error('Chrome game tab unavailable');
  cdp=await Cdp.connect(tab.webSocketDebuggerUrl);
  await cdp.send('Runtime.enable');
  cdp.on('Runtime.consoleAPICalled', e => { if(e.type==='error') report.errors.push(e.args.map(a=>a.value??a.description).join(' ')); });
  await cdp.send('Page.bringToFront').catch(()=>{});
  await cdp.send('Emulation.setFocusEmulationEnabled',{enabled:true}).catch(()=>{});
  await sleep(3500);
  await cdp.eval(`WN_DEBUG.setRunning(true); WN_DEBUG.sim.st.flags.intro=true; WN_DEBUG.sim.st.flags.introCine=true;
    WN_DEBUG.sim.enemies.forEach(e=>e.alive=false); WN_DEBUG.teleport(0,301,0,.02);`);
  await sleep(600);
  for(const wid of ['ar','sg','sniper']) {
    await cdp.eval(`WN_DEBUG.sim.st.player.weapon='${wid}'`); await sleep(800);
    await cdp.eval("document.getElementById('toasts').innerHTML=''");
    const path=`${out}/r25-${wid}.png`;await cdp.screenshot(path); report.shots.push(path);
    const detail=await cdp.send('Page.captureScreenshot',{format:'png',clip:{x:760,y:500,width:840,height:312,scale:1}});
    writeFileSync(`${out}/r25-${wid}-detail.png`,Buffer.from(detail.data,'base64'));
  }
  const scenes=[['camp',0,301,0,.02],['radar',-248,-151,0,.08],['k7',300,0,0,.10],
    ['hall',300,-28.6,0,.12],['hall-core',300,-31,0,.1],['hall-west',300,-31,Math.PI/2,0],
    ['trees',-258.8,173.7,0,.452],['snow',80,220,0,.04]];
  await cdp.eval("WN_DEBUG.sim.st.player.weapon='ar'; WN_DEBUG.sim.st.facilities.power=true");
  for(const [name,x,z,yaw,pitch] of scenes) {
    await cdp.eval(`WN_DEBUG.teleport(${x},${z},${yaw},${pitch})`); await sleep(1100);
    await cdp.eval("document.getElementById('toasts').innerHTML=''; WN_DEBUG.sim.events.length=0");
    const path=`${out}/r25-${name}.png`;await cdp.screenshot(path);report.shots.push(path);
  }
  report.foliage=await cdp.eval('WN.R.foliageStatus');
  report.renderer=await cdp.eval('({revision:THREE.REVISION,encoding:WN_DEBUG.rendererRef.outputEncoding,legacy:THREE.ColorManagement.legacyMode,info:WN_DEBUG.renderInfo()})');
  // Controlled visual gait fixture, with simulation paused. AI path following
  // and combat remain covered by the separate core/integration tests.
  await cdp.eval('WN_DEBUG.teleport(0,301,0,-.10)'); await sleep(400);
  await cdp.eval(`(() => {
    WN_DEBUG.setRunning(false);document.getElementById('start').style.display='none';
    const sim=WN_DEBUG.sim;
    sim.enemies=[];
    const e=WN.AI.makeEnemy({id:'art_gait',zone:'tundra',x:-3,z:294,yaw:-Math.PI/2,patrol:null});
    sim.enemies.push(e);window.__gaitSamples=[];
    const begin=performance.now();let last=begin;let xpos=-3;
    function tick(now) {
      const t=Math.max(0,(now-begin)/1000),dt=Math.max(0,Math.min(.05,(now-last)/1000));last=now;
      const speed=t<.5?3.4*t/.5:t<2?3.4:t<2.5?3.4*(2.5-t)/.5:0;
      xpos+=speed*dt;e.pos=[xpos,WN.Terrain.height(xpos,294),294];e.moving=speed;
      sim.time+=dt;WN_DEBUG.enemiesViewRef.sync(sim,dt);
      const pose=WN_DEBUG.enemiesViewRef.inspect(e.id);
      window.__gaitSamples.push({t,speed,...pose});
      if(t<4.5)requestAnimationFrame(tick);else window.__gaitDone=true;
    }
    requestAnimationFrame(tick);
  })()`);
  const frames=[];
  cdp.on('Page.screencastFrame',e=>{
    const file=`${motion}/${String(frames.length).padStart(5,'0')}.jpg`;
    writeFileSync(file,Buffer.from(e.data,'base64'));frames.push({file,t:e.metadata.timestamp});
    cdp.send('Page.screencastFrameAck',{sessionId:e.sessionId}).catch(()=>{});
  });
  await cdp.send('Page.startScreencast',{format:'jpeg',quality:85,maxWidth:1280,maxHeight:720,everyNthFrame:2});
  await sleep(4700);await cdp.send('Page.stopScreencast');
  report.gait=await cdp.eval('window.__gaitSamples');
  if(frames.length>1) {
    const concat=frames.map((f,i)=>`file '${f.file.split('/').pop()}'\nduration ${i+1<frames.length?Math.max(.008,frames[i+1].t-f.t):.04}`).join('\n');
    writeFileSync(`${motion}/frames.txt`,concat);
    const result=spawnSync('ffmpeg',['-y','-v','error','-f','concat','-safe','0','-i',`${motion}/frames.txt`,'-an','-vf','pad=ceil(iw/2)*2:ceil(ih/2)*2','-c:v','libx264','-pix_fmt','yuv420p','-movflags','+faststart','verify/motion/r25-gait.mp4'],{encoding:'utf8'});
    report.motionVideo=result.status===0?'verify/motion/r25-gait.mp4':null;
    if(result.status!==0)report.motionEncodingError=result.stderr;
    // Keep three contact frames for review; remove only intermediates created here.
    const keep=new Set([0,Math.floor(frames.length/2),frames.length-1]);
    frames.forEach((f,i)=>{if(!keep.has(i))rmSync(f.file);});
  }
  report.errors.push(...await cdp.eval('window.__errs ?? []'));
  report.gaitSummary={samples:report.gait.length,plantedFrames:report.gait.filter(s=>s.contacts>0).length,
    maxCorrection:Math.max(0,...report.gait.map(s=>s.correction??0)),finite:report.gait.every(s=>(s.feet??[]).every(f=>Number.isFinite(f.x+f.y+f.z)))};
  report.automatedChecks=report.errors.length===0&&report.foliage==='loaded'&&report.gaitSummary.finite&&report.gaitSummary.plantedFrames>0;
  writeFileSync('verify/evidence/art-quality.json',JSON.stringify(report,null,2));
  console.log(JSON.stringify({errors:report.errors,shots:report.shots.length,foliage:report.foliage,gait:report.gaitSummary,motion:report.motionVideo}));
  if(!report.automatedChecks)process.exitCode=1;
} catch(e) {console.error(e);process.exitCode=1;}
finally {cdp?.close();chrome.kill('SIGKILL');}
