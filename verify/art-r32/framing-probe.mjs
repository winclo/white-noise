import {spawn} from 'node:child_process';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {Cdp,findTab,setPort,sleep} from '../../tools/cdp.mjs';
import {evidenceEnvelope} from '../../tools/buildhash.mjs';
const out=process.argv[2]??'verify/art-r32/framing';mkdirSync(out,{recursive:true});setPort(9334);
const chrome=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',[
  '--remote-debugging-port=9334',`--user-data-dir=/private/tmp/wn-framing-${Date.now()}`,
  '--no-first-run','--window-size=1600,1000','--use-angle=metal','http://localhost:8812/'
],{stdio:'ignore'});let cdp;
const variants=[
  {name:'before',upper:.285,fore:.245,arms:readFileSync('verify/art-r32/source-before/firstPersonArms.js','utf8'),view:readFileSync('verify/art-r32/source-before/weaponsView.js','utf8')},
  {name:'after',upper:.255,fore:.245,arms:readFileSync('src/render/firstPersonArms.js','utf8'),view:readFileSync('src/render/weaponsView.js','utf8')}
];
const records={...evidenceEnvelope('node verify/art-r32/framing-probe.mjs'),method:'white arm pixels after weapon depth occlusion; 800×450, 75° FOV; identical settled runtime poses',samples:{}};
try{
  let tab;for(let i=0;i<50;i++){try{tab=await findTab();break;}catch{await sleep(250);}}
  cdp=await Cdp.connect(tab.webSocketDebuggerUrl);await cdp.send('Runtime.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride',{width:1600,height:900,deviceScaleFactor:1,mobile:false});
  await cdp.send('Emulation.setFocusEmulationEnabled',{enabled:true});
  for(let i=0;i<100;i++){if(await cdp.eval("!!window.WN_DEBUG&&['ar','sg','sniper'].every(k=>WN_DEBUG.weaponsViewRef.guns[k].userData.armsReady)").catch(()=>false))break;await sleep(250);}
  await cdp.eval(`WN_DEBUG.setRunning(true);WN_DEBUG.sim.st.flags.intro=true;WN_DEBUG.sim.st.flags.introCine=true;
    WN_DEBUG.sim.enemies.forEach(e=>e.alive=false);WN_DEBUG.teleport(0,301,0,.02);0;`);
  await sleep(700);
  await cdp.eval(`(async()=>{WN_DEBUG.setRunning(false);document.getElementById('start').style.display='none';
    document.getElementById('toasts').innerHTML='';WN_DEBUG.cameraRef.remove(WN_DEBUG.weaponsViewRef.rig);
    window.__maskRenderer=new THREE.WebGLRenderer({antialias:false});__maskRenderer.setSize(800,450);__maskRenderer.toneMapping=THREE.NoToneMapping;
    window.__maskTarget=new THREE.WebGLRenderTarget(800,450);window.__maskPixels=new Uint8Array(800*450*4);
    window.__maskScene=new THREE.Scene();__maskScene.background=new THREE.Color(0);
    window.__maskCamera=new THREE.PerspectiveCamera(75,800/450,.08,10);__maskScene.add(__maskCamera);
    window.__white=new THREE.MeshBasicMaterial({color:0xffffff});window.__black=new THREE.MeshBasicMaterial({color:0});return 0;})()`,true);
  for(const v of variants){
    await cdp.eval(`(()=>{
      if(window.__framingView)WN_DEBUG.cameraRef.remove(__framingView.rig);
      (0,eval)(${JSON.stringify(v.arms)});(0,eval)(${JSON.stringify(v.view)}.replace('const t = performance.now() / 1000;','const t = 0;'));
      window.__framingView=WN.R.weaponsView.create(WN_DEBUG.cameraRef,{renderer:WN_DEBUG.rendererRef});0;
    })()`);
    for(let i=0;i<80;i++){if(await cdp.eval("['ar','sg','sniper'].every(k=>__framingView.guns[k].userData.armsReady)"))break;await sleep(100);}
    records.samples[v.name]={upper:v.upper,fore:v.fore,poses:{}};
    for(const wid of ['ar','sg','sniper'])for(const ads of [false,true]){
      if(wid==='sniper'&&ads)continue;
      const metrics=await cdp.eval(`(()=>{
        const sim=WN_DEBUG.sim;sim.st.player.weapon='${wid}';sim.player.vel=[0,0,0];sim.player.sprinting=false;sim.player.crouchAmt=0;sim.player.onGround=true;
        sim.weapons['${wid}'].reloading=sim.weapons['${wid}'].pump=0;
        for(let i=0;i<180;i++)__framingView.update(sim,{ads:${ads}},1/60,0);
        const gun=__framingView.guns['${wid}'];WN_DEBUG.sceneRef.updateMatrixWorld(true);WN_DEBUG.rendererRef.render(WN_DEBUG.sceneRef,WN_DEBUG.cameraRef);
        const poses=WN.R.firstPersonArms.inspect(gun);
        const saved=[];gun.traverse(o=>{if(o.isMesh){saved.push([o,o.material]);o.material=__black;}});
        __maskCamera.add(__framingView.rig);__maskScene.updateMatrixWorld(true);
        const count=()=>{__maskRenderer.setRenderTarget(__maskTarget);__maskRenderer.render(__maskScene,__maskCamera);__maskRenderer.readRenderTargetPixels(__maskTarget,0,0,800,450,__maskPixels);
          let area=0,centre=0;for(let y=0;y<450;y++)for(let x=0;x<800;x++){if(__maskPixels[(y*800+x)*4]>127){area++;if(x>280&&x<520&&y>135&&y<300)centre++;}}
          return {percent:area/(800*450)*100,centrePercent:centre/(240*165)*100};};
        for(const a of gun.userData.armRig.arms)a.group.traverse(o=>{if(o.isMesh)o.material=__white;});
        const all=count();__maskRenderer.setRenderTarget(null);__maskRenderer.render(__maskScene,__maskCamera);
        const mask=__maskRenderer.domElement.toDataURL('image/png').split(',')[1];
        for(const a of gun.userData.armRig.arms)a.group.traverse(o=>{if(o.isMesh)o.material=__black;});
        for(const a of gun.userData.armRig.arms){a.sl.mesh.material=__white;a.sl.mesh.geometry.setDrawRange(0,Math.floor(${v.upper}/(${v.upper}+${v.fore})*60)*24*6);}
        const upper=count();for(const a of gun.userData.armRig.arms)a.sl.mesh.geometry.setDrawRange(0,Infinity);
        for(const[o,m]of saved)o.material=m;WN_DEBUG.cameraRef.add(__framingView.rig);__maskRenderer.setRenderTarget(null);
        return {all,upper,arms:poses,mask};
      })()`);
      const label=v.name+'-'+wid+(ads?'-ads':'-hip');writeFileSync(out+'/'+label+'-mask.png',Buffer.from(metrics.mask,'base64'));delete metrics.mask;
      records.samples[v.name].poses[wid+(ads?'-ads':'-hip')]=metrics;
    }
  }
  writeFileSync(out+'/measurements.json',JSON.stringify(records,null,2));
  console.log(JSON.stringify(Object.fromEntries(Object.entries(records.samples).map(([k,v])=>[k,Object.fromEntries(Object.entries(v.poses).map(([p,m])=>[p,{all:m.all.percent,upper:m.upper.percent,wrist:m.arms.map(a=>a.wristBendDeg)}]))])),null,2));
}catch(e){console.error(e);process.exitCode=1;}finally{cdp?.close();chrome.kill('SIGKILL');}
