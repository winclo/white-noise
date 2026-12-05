// Fixed cameras for concept -> before -> after comparison, using real rendering.
import {spawn} from 'node:child_process';
import {mkdirSync,writeFileSync} from 'node:fs';
import {Cdp,findTab,PORT,sleep} from './cdp.mjs';
import {evidenceEnvelope} from './buildhash.mjs';
const phase=process.argv[2]??'after';if(!['before','after'].includes(phase))throw Error('before or after');
const out=`verify/art-r28/${phase}`;mkdirSync(out,{recursive:true});
const report={...evidenceEnvelope(`node tools/art-r28-capture.mjs ${phase}`),phase,errors:[],shots:[],poses:{}};
const chrome=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',[
 `--remote-debugging-port=${PORT}`,`--user-data-dir=/private/tmp/wn-r28-${Date.now()}`,'--no-first-run','--no-default-browser-check',
 '--window-size=1600,1000','--use-angle=metal','http://localhost:8812/'
],{stdio:'ignore'});let cdp;
const views=[
 ['convoy',-70,242,-78,228,.02],['forestry',-285,56,-295,35,.02],['radar',-221,-163,-248,-193,0],
 ['sawmill',-296,-16,-326,-36,.02],['weather',-313,-99,-326,-119,.02],['railyard',-129,-254,-136,-278,.02],
 ['glacier',138,-254,131,-275,.02],['housing',310,-126,301,-156,.02],['k7',300,11,300,-31,-.06],
 ['drillfield',340,57,350,35,-.02],['quarry',291,167,306,142,.02],['pumping',190,112,178,92,.02],
 ['frequency',88,-118,92,-145,-.03],['core',0,-365,0,-400,-.10],
 ['snow',-113,191,-137,160,.52],['forest',-245,76,-266,50,-.03]
];
try{
 let tab;for(let i=0;i<80;i++){try{tab=await findTab();break;}catch{await sleep(250);}}
 cdp=await Cdp.connect(tab.webSocketDebuggerUrl);await cdp.send('Runtime.enable');
 cdp.on('Runtime.exceptionThrown',e=>report.errors.push(e.exceptionDetails.exception?.description??e.exceptionDetails.text));
 cdp.on('Runtime.consoleAPICalled',e=>{if(e.type==='error')report.errors.push(e.args.map(a=>a.value??a.description).join(' '));});
 await cdp.send('Emulation.setDeviceMetricsOverride',{width:1600,height:900,deviceScaleFactor:1,mobile:false});
 await cdp.send('Emulation.setFocusEmulationEnabled',{enabled:true});await cdp.send('Page.bringToFront');
 for(let i=0;i<120;i++){if(await cdp.eval("!!window.WN_DEBUG&&['ar','sg','sniper'].every(k=>WN_DEBUG.weaponsViewRef.guns[k].userData.armsReady)").catch(()=>false))break;await sleep(250);}
 await cdp.eval(`WN_DEBUG.sim.st.flags.intro=true;WN_DEBUG.sim.st.flags.introCine=true;WN_DEBUG.setRunning(true);
   Object.values(WN_DEBUG.sim.st.missions).forEach(m=>m.status='locked');WN_DEBUG.sim.st.facilities.power=true;
   document.getElementById('toasts').style.display='none';document.getElementById('missions').style.visibility='hidden';0`);
 for(const [name,x,z,tx,tz,pitch]of views){
   await cdp.eval(`WN_DEBUG.teleport(${x},${z},${Math.atan2(-(tx-x),-(tz-z))},${pitch});WN_DEBUG.sim.player.vel=[0,0,0];0`);await sleep(900);
   await cdp.screenshot(`${out}/${name}.png`);report.shots.push(name);
 }
 await cdp.eval('WN_DEBUG.teleport(0,301,0,.02);0');await sleep(650);
 for(const [i,k]of ['ar','sg','sniper'].entries()){
   await cdp.tap('Digit'+(i+1));await sleep(650);await cdp.screenshot(`${out}/${k}-hip.png`);report.shots.push(k+'-hip');
   report.poses[k]=await cdp.eval(`WN.R.firstPersonArms.inspect(WN_DEBUG.weaponsViewRef.guns.${k})`);
 }
 if(phase==='after'){
   // Additional material close-ups are explicitly unpaired. Preserve the
   // original nineteen cameras for an honest before/after comparison.
   for(const [name,x,z,tx,tz,pitch]of [
     ['ground-detail',-290,48,-295,39,-.62],['window-detail',-286,44,-290,41,.04],
     ['k7-detail',288,-9,300,-29,.12],['rail-detail',-130,-264,-144,-280,0],
     ['rock-detail',317,165,330,155,.08]
   ]){
     await cdp.eval(`WN_DEBUG.teleport(${x},${z},${Math.atan2(-(tx-x),-(tz-z))},${pitch});0`);await sleep(650);
     await cdp.screenshot(`${out}/${name}.png`);report.shots.push(name);
   }
 }
 report.renderer=await cdp.eval('WN_DEBUG.renderInfo()');report.errors.push(...await cdp.eval('WN_DEBUG.errors'));
 report.assets=await cdp.eval('({foliage:WN.R.foliageStatus,arms:window.__armsErr??null})');
}catch(e){report.errors.push(String(e));process.exitCode=1;}
finally{writeFileSync(out+'/evidence.json',JSON.stringify(report,null,2));console.log(JSON.stringify({phase,shots:report.shots.length,errors:report.errors}));cdp?.close();chrome.kill('SIGKILL');if(report.errors.length)process.exitCode=1;}
