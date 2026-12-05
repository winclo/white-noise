// Actual Three.js/Metal browser evidence. Staged locations are composition
// checks, not a claim of a full human combat playthrough.
import {spawn} from 'node:child_process';
import {mkdirSync,writeFileSync} from 'node:fs';
import {Cdp,findTab,PORT,sleep} from './cdp.mjs';
const out='verify/campaign-r27';mkdirSync(out,{recursive:true});
const report={kind:'browser-visual-and-input-checks',errors:[],checks:[],shots:[]};
const chrome=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',[
  `--remote-debugging-port=${PORT}`,`--user-data-dir=/private/tmp/wn-campaign-${Date.now()}`,
  '--no-first-run','--no-default-browser-check','--window-size=1440,960','--use-angle=metal','http://localhost:8812/'
],{stdio:'ignore'});let cdp;
try{
  let tab;for(let i=0;i<80;i++){try{tab=await findTab();break;}catch{await sleep(250);}}
  cdp=await Cdp.connect(tab.webSocketDebuggerUrl);await cdp.send('Runtime.enable');
  cdp.on('Runtime.exceptionThrown',e=>report.errors.push(e.exceptionDetails.exception?.description??e.exceptionDetails.text));
  await cdp.send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  await cdp.send('Emulation.setFocusEmulationEnabled',{enabled:true});await cdp.send('Page.bringToFront');
  let ready=false;for(let i=0;i<100;i++){ready=await cdp.eval('!!window.WN_DEBUG').catch(()=>false);if(ready)break;await sleep(250);}
  if(!ready)throw Error('Runtime did not load');
  // Exercise the real intro completion callback rather than skipping the new game path.
  await cdp.eval("document.getElementById('btn-continue').click()");
  await sleep(12500);
  report.checks.push({name:'intro returns to gameplay',pass:await cdp.eval("!document.body.classList.contains('cine')&&document.getElementById('start').style.display==='none'&&WN_DEBUG.sim.time>0")});
  await cdp.eval("WN_DEBUG.teleport(-4,273,0,0);0");await sleep(400);await cdp.tap('KeyE');await sleep(300);
  report.checks.push({name:'trusted E reads first briefing',pass:await cdp.eval("WN_DEBUG.sim.st.campaign.steps['M1:s1']?.done===true")});
  await cdp.tap('KeyM');await sleep(400);await cdp.screenshot(out+'/chapter1-map.png');report.shots.push('chapter1-map.png');
  report.checks.push({name:'chapter route and journal visible',pass:await cdp.eval("document.getElementById('campaign-journal').textContent.includes('失联的补给线')&&document.getElementById('map-wrap').style.display!=='none'")});await cdp.tap('KeyM');
  const views=[
    ['convoy',-70,242,-78,228,1],['forestry',-285,61,-295,35,1],
    ['sawmill',-287,-9,-326,-38,2],['weather',-301,-92,-328,-119,2],
    ['railyard',-129,-254,-136,-278,3],['glacier',138,-254,131,-275,3],
    ['housing',310,-126,301,-156,4],['listening',234,-200,224,-218,4],
    ['drillfield',328,53,350,35,5],['quarry',291,167,306,142,5],['pumping',190,112,178,92,5],
    ['frequency',105,-122,92,-140,6],['isolation',6,-335,0,-352,6],['extraction',-62,-321,-72,-339,6]
  ];
  for(const [name,x,z,tx,tz,ch]of views){
    await cdp.eval(`{
      const s=WN_DEBUG.sim;
      s.st.campaign.chapter=${ch};
      for(const m of Object.values(s.st.missions))m.status='locked';
      s.st.missions['M${(ch-1)*5+1}'].status='active';
      s.enemies.forEach(e=>e.alive=false);s.player.hp=100;
      WN_DEBUG.teleport(${x},${z},${Math.atan2(-(tx-x),-(tz-z))},0);
      document.getElementById('toasts').innerHTML='';0;
    }`);await sleep(500);await cdp.screenshot(`${out}/${name}.png`);report.shots.push(name+'.png');
  }
  await cdp.tap('KeyM');await sleep(250);await cdp.screenshot(out+'/chapter6-map.png');report.shots.push('chapter6-map.png');
  await cdp.tap('KeyM');
  await cdp.eval('WN_DEBUG.sim.st.flags.silenceBroadcast=true;0');await sleep(4200);
  report.checks.push({name:'broadcast shutdown extinguishes the anomaly landmark',pass:await cdp.eval('WN.R._anomalyBeam.visible===false')});
  report.errors.push(...await cdp.eval('WN_DEBUG.errors'));report.renderer=await cdp.eval('WN_DEBUG.renderInfo()');
  report.checks.push({name:'no runtime errors during all regional views',pass:report.errors.length===0});
  await cdp.send('Page.navigate',{url:'http://localhost:8812/verify/review-r27.html'});
  for(let i=0;i<60;i++){if(await cdp.eval('!!window.REVIEW_READY').catch(()=>false))break;await sleep(100);}
  await cdp.eval("document.querySelector('#chapters [data-ch=\"6\"]').click()");await sleep(400);
  report.checks.push({name:'review chapter selector shows five final-chapter missions',pass:await cdp.eval("document.querySelectorAll('#detail > .missions > li').length===5&&document.getElementById('detail').textContent.includes('静默广播')")});
  await cdp.screenshot(out+'/review-overview.png');
}catch(e){report.errors.push(String(e));process.exitCode=1;}
finally{writeFileSync(out+'/browser.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));cdp?.close();chrome.kill('SIGKILL');}
