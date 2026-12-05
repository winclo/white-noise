// Neutral-light close-ups of the actual runtime skin and weapon contact points.
import {spawn} from 'node:child_process';
import {mkdirSync,writeFileSync} from 'node:fs';
import {Cdp,findTab,PORT,setPort,sleep} from './cdp.mjs';
import {evidenceEnvelope} from './buildhash.mjs';
const out=process.argv[2]??'verify/first-person-r26/studio';mkdirSync(out,{recursive:true});
const report={...evidenceEnvelope('node tools/viewmodel-studio.mjs'),shots:[],poses:{},errors:[]};
if(process.argv[3])setPort(Number(process.argv[3]));
const chrome=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',[
  `--remote-debugging-port=${PORT}`,`--user-data-dir=/private/tmp/wn-studio-${Date.now()}`,
  '--no-first-run','--window-size=1600,1000','--use-angle=metal','http://localhost:8812/'
],{stdio:'ignore'});let cdp;
try{
  let tab;for(let i=0;i<50;i++){try{tab=await findTab();break;}catch{await sleep(250);}}
  cdp=await Cdp.connect(tab.webSocketDebuggerUrl);await cdp.send('Runtime.enable');
  cdp.on('Runtime.exceptionThrown',e=>report.errors.push(e.exceptionDetails.exception?.description??e.exceptionDetails.text));
  await cdp.send('Emulation.setFocusEmulationEnabled',{enabled:true});
  for(let i=0;i<100;i++){if(await cdp.eval("!!window.WN_DEBUG&&['ar','sg','sniper'].every(k=>WN_DEBUG.weaponsViewRef.guns[k].userData.armsReady)").catch(()=>false))break;await sleep(250);}
  await cdp.eval(`WN_DEBUG.setRunning(false);
    window.__studio={scene:new THREE.Scene(),renderer:new THREE.WebGLRenderer({antialias:true,preserveDrawingBuffer:true})};
    __studio.scene.background=new THREE.Color(0x454e57);__studio.renderer.setSize(1000,850);__studio.renderer.outputEncoding=THREE.sRGBEncoding;
    __studio.renderer.toneMapping=THREE.ACESFilmicToneMapping;__studio.renderer.toneMappingExposure=1.15;
    __studio.scene.add(new THREE.HemisphereLight(0xe3efff,0x404b39,.95));
    const key=new THREE.DirectionalLight(0xffffff,2.2);key.position.set(-.5,1,1);__studio.scene.add(key);
    const fill=new THREE.DirectionalLight(0xaacbff,.6);fill.position.set(.7,.3,-1);__studio.scene.add(fill);0;`);
  for(const wid of ['ar','sg','sniper']){
    await cdp.eval(`{
      const gun=WN_DEBUG.weaponsViewRef.guns['${wid}'];const group=new THREE.Group();group.position.copy(WN_DEBUG.weaponsViewRef.hipPose);
      __studio.scene.add(group);group.add(gun);gun.visible=true;gun.rotation.set(0,0,0);
      WN.R.firstPersonArms.update(gun,{dt:1});
      __studio.gun=gun;__studio.group=group;0;
    }`);
    for(const shot of ['L','L-inside','L-thumb','R','R-trigger','R-thumb']){
      const side=shot.startsWith('L')?'L':'R';
      await cdp.eval(`WN.R.firstPersonArms.update(__studio.gun,{dt:1,fire:${shot==='R-trigger'}});0`);
      const png=await cdp.eval(`(()=>{
        const a=__studio.gun.userData.armRig.arms.find(a=>a.side==='${side}');
        const centre=a.W.clone().add(new THREE.Vector3(0,.06,.015).applyQuaternion(a.q)).add(__studio.group.position);
        const camera=new THREE.PerspectiveCamera(34,1000/850,.01,10);
        const offset=${JSON.stringify(shot==='L-inside'?[.28,.09,-.15]:shot==='L-thumb'?[-.25,.18,-.12]:shot==='R-thumb'?[-.28,.06,.22]:side==='L'?[-.27,.10,.24]:[.30,.07,.20])};
        camera.position.copy(centre).add(new THREE.Vector3(...offset));camera.lookAt(centre);
        __studio.renderer.render(__studio.scene,camera);return __studio.renderer.domElement.toDataURL('image/png').split(',')[1];
      })()`);
      writeFileSync(out+'/'+wid+'-'+shot+'.png',Buffer.from(png,'base64'));
      report.shots.push(out+'/'+wid+'-'+shot+'.png');
      if(shot==='R-trigger')report.poses[wid+'-trigger']=await cdp.eval('WN.R.firstPersonArms.inspect(__studio.gun)');
    }
    report.poses[wid]=await cdp.eval('WN.R.firstPersonArms.inspect(__studio.gun)');
    // The whole chain has to be visible. Palm close-ups alone missed the
    // previous overreach and the inflated elbow-to-wrist silhouette.
    for(const shot of ['overview','profile','profile-guides']){
      const png=await cdp.eval(`(()=>{
        const guides=new THREE.Group();
        if('${shot}'==='profile-guides')for(const a of __studio.gun.userData.armRig.arms){
          const color=a.side==='L'?0xffc16b:0x67dded,mat=new THREE.MeshBasicMaterial({color,depthTest:false});
          const points=[a.S,a.E,a.W].map(p=>__studio.gun.localToWorld(p.clone()));
          for(const p of points){const joint=new THREE.Mesh(new THREE.SphereGeometry(.011,12,8),mat);joint.position.copy(p);joint.renderOrder=100;guides.add(joint);}
          const line=new THREE.Line(new THREE.BufferGeometry().setFromPoints(points),new THREE.LineBasicMaterial({color,depthTest:false}));line.renderOrder=100;guides.add(line);
        }
        __studio.scene.add(guides);
        const camera=new THREE.PerspectiveCamera(34,1000/850,.01,10);
        camera.position.set(...('${shot}'==='overview'?[.85,.35,.9]:[-2.5,.06,-.57]));camera.lookAt(0,-.29,-.55);
        __studio.renderer.render(__studio.scene,camera);const data=__studio.renderer.domElement.toDataURL('image/png').split(',')[1];
        __studio.scene.remove(guides);guides.traverse(o=>{o.geometry?.dispose();o.material?.dispose();});return data;
      })()`);
      const path=out+'/'+wid+'-'+shot+'.png';writeFileSync(path,Buffer.from(png,'base64'));report.shots.push(path);
    }
    await cdp.eval('__studio.scene.remove(__studio.group);0');
  }
  report.errors.push(...await cdp.eval('window.__errs??[]'));report.passed=report.errors.length===0&&report.shots.length===27;
  console.log(JSON.stringify({passed:report.passed,shots:report.shots.length,errors:report.errors},null,2));
}catch(error){report.errors.push(String(error));report.passed=false;process.exitCode=1;
}finally{writeFileSync(out+'/evidence.json',JSON.stringify(report,null,2));cdp?.close();chrome.kill('SIGKILL');}
