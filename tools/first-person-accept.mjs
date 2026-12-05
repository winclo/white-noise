// Focused viewmodel evidence. Images require a human visual review; checks do
// not assign an art score. Core ADS/reload input uses trusted browser events.
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { Cdp, findTab, PORT, setPort, sleep } from './cdp.mjs';
import { evidenceEnvelope } from './buildhash.mjs';
const out=process.argv[2]??'verify/first-person-r26';mkdirSync(out,{recursive:true});
if(process.argv[3])setPort(Number(process.argv[3]));
const report={...evidenceEnvelope('node tools/first-person-accept.mjs'),errors:[],shots:[],poses:{},checks:[]};
const chrome=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',[
  `--remote-debugging-port=${PORT}`,`--user-data-dir=/private/tmp/wn-fp-${Date.now()}`,
  '--no-first-run','--no-default-browser-check','--window-size=1600,1000','--use-angle=metal','http://localhost:8812/'
],{stdio:'ignore'});
let cdp;
let recording=null;const movies=[];
async function startMovie(wid){
  const dir=`${out}/frames-${wid}`;mkdirSync(dir,{recursive:true});recording={wid,dir,frames:[]};
  await cdp.send('Page.startScreencast',{format:'jpeg',quality:82,maxWidth:1280,maxHeight:720,everyNthFrame:2});
}
async function stopMovie(){
  await cdp.send('Page.stopScreencast');const r=recording;recording=null;if(r.frames.length<2)return;
  writeFileSync(r.dir+'/frames.txt',r.frames.map((f,i)=>`file '${f.file}'\nduration ${i+1<r.frames.length?Math.max(.008,r.frames[i+1].t-f.t):.04}`).join('\n'));
  const movie=`${out}/${r.wid}-reload.mp4`;
  const encoded=spawnSync('ffmpeg',['-y','-v','error','-f','concat','-safe','0','-i',r.dir+'/frames.txt','-an','-vf','pad=ceil(iw/2)*2:ceil(ih/2)*2','-c:v','libx264','-pix_fmt','yuv420p','-movflags','+faststart',movie],{encoding:'utf8'});
  if(encoded.status===0){movies.push(movie);for(const f of r.frames)rmSync(r.dir+'/'+f.file);rmSync(r.dir+'/frames.txt');rmSync(r.dir,{recursive:true});}
  else report.errors.push('Motion encoding: '+encoded.stderr);
}
async function mouse(type,button='right') {await cdp.send('Input.dispatchMouseEvent',{type,x:800,y:400,button,clickCount:1});}
async function capture(name) {
  await cdp.eval("document.getElementById('toasts').innerHTML=''");
  const path=`${out}/${name}.png`;await cdp.screenshot(path);report.shots.push(path);
  report.poses[name]=await cdp.eval(`({arms:WN.R.firstPersonArms.inspect(WN_DEBUG.weaponsViewRef.guns[WN_DEBUG.sim.st.player.weapon]),ads:WN_DEBUG.adsState(),
    rigVisible:WN_DEBUG.weaponsViewRef.rig.visible,weapon:WN_DEBUG.sim.st.player.weapon,reloading:WN_DEBUG.sim.weapons[WN_DEBUG.sim.st.player.weapon].reloading,
    parts:Object.fromEntries(Object.entries(WN_DEBUG.weaponsViewRef.guns[WN_DEBUG.sim.st.player.weapon].userData.parts).map(([k,p])=>[k,{position:p.position.toArray(),visible:p.visible,triangles:p.userData.triangles}]))})`);
}
try {
  let tab;for(let i=0;i<50;i++){try{tab=await findTab('8812');break;}catch{await sleep(250);}}
  if(!tab)throw new Error('Browser not available');cdp=await Cdp.connect(tab.webSocketDebuggerUrl);
  await cdp.send('Runtime.enable');
  cdp.on('Runtime.consoleAPICalled',e=>{if(e.type==='error')report.errors.push(e.args.map(a=>a.value??a.description).join(' '));});
  cdp.on('Runtime.exceptionThrown',e=>report.errors.push(e.exceptionDetails.exception?.description??e.exceptionDetails.text));
  cdp.on('Page.screencastFrame',e=>{
    if(recording){const file=String(recording.frames.length).padStart(5,'0')+'.jpg';writeFileSync(recording.dir+'/'+file,Buffer.from(e.data,'base64'));recording.frames.push({file,t:e.metadata.timestamp});}
    cdp.send('Page.screencastFrameAck',{sessionId:e.sessionId}).catch(()=>{});
  });
  await cdp.send('Emulation.setDeviceMetricsOverride',{width:1600,height:900,deviceScaleFactor:1,mobile:false});
  await cdp.send('Emulation.setFocusEmulationEnabled',{enabled:true});await cdp.send('Page.bringToFront');
  let ready=false;
  for(let i=0;i<80;i++){
    ready=await cdp.eval("!!window.WN_DEBUG&&['ar','sg','sniper'].every(k=>WN_DEBUG.weaponsViewRef.guns[k].userData.armsReady)").catch(()=>false);
    if(ready)break;await sleep(250);
  }
  report.checks.push({name:'three skinned hand pairs loaded',pass:ready});
  if(!ready)throw new Error('Hands unavailable: '+await cdp.eval('window.__armsErr'));
  await cdp.eval(`WN_DEBUG.setRunning(true);WN_DEBUG.sim.st.flags.intro=true;WN_DEBUG.sim.st.flags.introCine=true;
    WN_DEBUG.sim.enemies.forEach(e=>e.alive=false);WN_DEBUG.teleport(0,301,0,.02);`);
  // GLB loading can finish before the first GPU frame on a cold browser. Wait
  // for a solved, settled gameplay pose before issuing the first trusted input.
  let poseReady=false;
  for(let i=0;i<80;i++){
    poseReady=await cdp.eval(`(()=>{const view=WN_DEBUG.weaponsViewRef,a=WN.R.firstPersonArms.inspect(view.guns.ar);
      return view.rig.visible&&Math.abs(view.rig.position.y+.025)<.01&&a.length===2&&a.every(p=>Math.abs(p.upperLength-.255)<.001);})()`);
    if(poseReady)break;await sleep(250);
  }
  report.checks.push({name:'first gameplay viewmodel has settled before input',pass:poseReady});
  if(!poseReady)throw new Error('First gameplay frame did not settle');
  for(const [i,wid] of ['ar','sg','sniper'].entries()) {
    await cdp.tap('Digit'+(i+1));
    // Recoil from the previous weapon can change the camera's resting angle.
    // Each baseline must use the same real camera pose for a fair art comparison.
    await cdp.eval('WN_DEBUG.teleport(0,301,0,.02)');await sleep(650);await capture(wid+'-hip');
    await mouse('mousePressed');await sleep(800);await capture(wid+'-ads');await mouse('mouseReleased');
    if(wid==='sniper'&&await cdp.eval('WN_DEBUG.adsState().latched')){
      await cdp.send('Input.dispatchKeyEvent',{type:'keyDown',key:'q',code:'KeyQ',windowsVirtualKeyCode:81});
      await cdp.send('Input.dispatchKeyEvent',{type:'keyUp',key:'q',code:'KeyQ',windowsVirtualKeyCode:81});
    }
    await cdp.eval('WN_DEBUG.teleport(0,301,0,.02)');await sleep(700);
    await cdp.eval(`WN_DEBUG.sim.st.player.mag['${wid}']=1`);await startMovie(wid);await cdp.tap('KeyR');
    const duration=await cdp.eval(`WN.Weapons.DEFS['${wid}'].reload`);
    await sleep(duration*310);await capture(wid+'-reload-out');
    await sleep(duration*320);await capture(wid+'-reload-in');
    await sleep(duration*(wid==='sg'?5000:600));await stopMovie();await capture(wid+'-restored');
    report.checks.push({name:wid+' reload completes',pass:await cdp.eval(`WN_DEBUG.sim.weapons['${wid}'].reloading===0&&WN_DEBUG.sim.st.player.mag['${wid}']>1`)});
    const mag=await cdp.eval(`WN_DEBUG.sim.st.player.mag['${wid}']`);
    await mouse('mousePressed','left');await sleep(50);await mouse('mouseReleased','left');await sleep(wid==='sg'?450:70);await capture(wid+'-fire');
    report.checks.push({name:wid+' trusted fire consumes ammunition',pass:await cdp.eval(`WN_DEBUG.sim.st.player.mag['${wid}']<${mag}`)});
    if(wid==='sg')report.checks.push({name:'pump and support hand move together',pass:Math.abs(report.poses['sg-fire'].arms[0].wrist[2]-report.poses['sg-hip'].arms[0].wrist[2]-report.poses['sg-fire'].parts.pump.position[2])<.001&&report.poses['sg-fire'].parts.pump.position[2]>.01});
    await sleep(1200);
  }
  // Mac secondary-click latch must survive releasing the trackpad and firing.
  await mouse('mousePressed');await sleep(60);await mouse('mouseReleased');await sleep(650);
  await mouse('mousePressed','left');await sleep(60);await mouse('mouseReleased','left');await sleep(200);
  report.checks.push({name:'sniper scope remains latched after a separate click to fire',pass:await cdp.eval('WN_DEBUG.adsState().latched&&WN_DEBUG.adsState().scoped&&WN_DEBUG.adsState().fov<30')});
  for(const [name,p] of Object.entries(report.poses)) {
    report.checks.push({name:name+' finite, fixed arm lengths',pass:p.arms.length===2&&p.arms.every(a=>[...a.wrist,...a.elbow,...a.shoulder].every(Number.isFinite)&&Math.abs(a.upperLength-.255)<.001&&Math.abs(a.forearmLength-.245)<.001)});
  }
  report.checks.push({name:'captured poses need no more than 3.5 cm of shoulder advance',pass:Object.values(report.poses)
    .every(p=>p.arms.every(a=>Number.isFinite(a.protraction)&&a.protraction<=.035))});
  report.checks.push({name:'ordinary grips keep wrists below 35 degrees of bend',pass:Object.entries(report.poses)
    .filter(([name])=>/-hip$|-ads$/.test(name)).every(([,p])=>p.arms.every(a=>a.wristBendDeg<35))});
  report.checks.push({name:'ordinary grips retain a bent elbow instead of a fully extended arm',pass:Object.entries(report.poses)
    .filter(([name])=>/-hip$|-ads$/.test(name)).every(([,p])=>p.arms.every(a=>a.elbowFlexDeg>35&&a.elbowFlexDeg<130))});
  report.checks.push({name:'reload and firing poses keep wrists below 60 degrees of bend',pass:Object.values(report.poses)
    .every(p=>p.arms.every(a=>a.wristBendDeg<60))});
  for(const wid of ['ar','sg']) {
    const hip=report.poses[wid+'-hip'],ads=report.poses[wid+'-ads'];
    report.checks.push({name:wid+' keeps both grip contacts during ADS',pass:ads.ads.ads&&ads.rigVisible&&ads.arms.every((a,i)=>a.visible&&a.wrist.every((v,j)=>Math.abs(v-hip.arms[i].wrist[j])<.001))});
  }
  report.checks.push({name:'hip and ADS sleeve cuffs retain their cross-section',pass:Object.entries(report.poses)
    .filter(([name])=>/-hip$|-ads$/.test(name)).every(([,p])=>p.arms.every(a=>Number.isFinite(a.cuffAreaRatio)&&a.cuffAreaRatio>.72))});
  report.checks.push({name:'sleeve seam stays closed in every captured pose',pass:Object.values(report.poses)
    .every(p=>p.arms.every(a=>Number.isFinite(a.sleeveSeamGap)&&a.sleeveSeamGap<.00001))});
  report.checks.push({name:'both palms meet a real grip surface on all three weapons',pass:['ar','sg','sniper']
    .every(k=>report.poses[k+'-hip'].arms.every(a=>a.gripSurfaceDistance!==null&&a.gripSurfaceDistance>.01&&a.gripSurfaceDistance<.031))});
  for(const wid of ['ar','sniper'])report.checks.push({name:wid+' magazine leaves well and returns',pass:Math.hypot(...report.poses[wid+'-reload-out'].parts.mag.position)>.055&&Math.hypot(...report.poses[wid+'-restored'].parts.mag.position)<.001});
  report.optic=await cdp.eval(`(()=>{
    const o=WN_DEBUG.weaponsViewRef.guns.ar.userData.optic;o.updateWorldMatrix(true,true);
    const origin=o.localToWorld(new THREE.Vector3(0,0,.2)),direction=new THREE.Vector3(0,0,-1).transformDirection(o.matrixWorld);
    const ray=new THREE.Raycaster(origin,direction,0,.3),opaque=ray.intersectObject(o,true).filter(h=>!h.object.material.transparent);
    return {opaqueHits:opaque.length};
  })()`);
  report.checks.push({name:'reflex optic centre has an unobstructed sight line',pass:report.optic.opaqueHits===0});
  // Reproduce the previous accumulated-breathing/reload bug at different dt.
  report.poseStability=await cdp.eval(`(()=>{
    WN_DEBUG.setRunning(false);const sim=WN_DEBUG.sim,view=WN_DEBUG.weaponsViewRef;
    sim.st.player.weapon='ar';sim.player.vel=[0,0,0];sim.player.crouchAmt=0;sim.player.sprinting=false;sim.player.onGround=true;sim.player.yaw=sim.player.pitch=0;
    sim.weapons.ar.reloading=sim.weapons.ar.pump=0;
    const sample=(fps,ads)=>{for(let i=0;i<fps*5;i++)view.update(sim,{ads},1/fps,0);return view.rig.position.toArray();};
    const hip30=sample(30,false),hip144=sample(144,false);sim.weapons.ar.reloading=1.15;
    const reload30=sample(30,false),reload144=sample(144,false);sim.weapons.ar.reloading=0;
    return {hip30,hip144,reload30,reload144,ads30:sample(30,true),ads144:sample(144,true)};
  })()`);
  const s=report.poseStability;
  const distance=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
  // Reload roll rotates around the firing wrist, so its rig origin includes a
  // pivot correction. Compare converged poses at both rates instead of testing
  // the unrotated origin; only the authored breathing/sway may differ.
  report.checks.push({name:'30/144 Hz pose has no accumulated drift',pass:Math.abs(s.hip30[1]+.025)<.012&&Math.abs(s.hip144[1]+.025)<.012
    &&distance(s.hip30,s.hip144)<.006&&distance(s.reload30,s.reload144)<.006
    &&s.hip30[1]-s.reload30[1]>.01&&s.hip30[1]-s.reload30[1]<.055&&distance(s.ads30,s.ads144)<.003});
  report.errors.push(...await cdp.eval('window.__errs??[]'));
  report.renderer=await cdp.eval('WN_DEBUG.renderInfo()');
  report.movies=movies;
  report.passed=report.errors.length===0&&report.checks.every(c=>c.pass);
}catch(e){report.errors.push(String(e));report.passed=false;}
finally{
  writeFileSync(`${out}/evidence.json`,JSON.stringify(report,null,2));
  console.log(JSON.stringify({passed:report.passed,errors:report.errors,checks:report.checks,shots:report.shots.length,movies:movies.length},null,2));
  cdp?.close();chrome.kill('SIGKILL');if(!report.passed)process.exitCode=1;
}
