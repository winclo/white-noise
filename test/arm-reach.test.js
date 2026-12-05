// Exercise the runtime pose composer and actual glove rig. Fixed bone lengths
// alone did not catch the old 21 cm displacement of the support shoulder.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
vm.runInThisContext(fs.readFileSync(new URL('../three.min.js',import.meta.url),'utf8'));
globalThis.WN={R:{},Rng:{stream:()=>()=>.43}};
globalThis.window={};
const context=Object.fromEntries(['fillRect','beginPath','moveTo','lineTo','closePath','fill','stroke','setLineDash'].map(k=>[k,()=>{}]));
globalThis.document={createElement:()=>({width:1024,height:1024,getContext:()=>context})};
globalThis.fetch=async url=>{const bytes=fs.readFileSync(new URL('../'+url,import.meta.url));
  return {ok:true,arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)};
};
for(const file of ['core/weapons','render/glb','render/weaponParts','render/authoredWeapons','render/firstPersonArms','render/weaponsView'])
  vm.runInThisContext(fs.readFileSync(new URL('../src/'+file+'.js',import.meta.url),'utf8'));
const view=WN.R.weaponsView.create(new THREE.PerspectiveCamera(),null);
const sim={st:{player:{weapon:'ar'}},player:{dead:false,yaw:0,pitch:0,vel:[0,0,0],crouchAmt:0,sprinting:false,onGround:true},
  weapons:Object.fromEntries(['ar','sg','sniper'].map(k=>[k,{reloading:0,pump:0}]))};
const ready=new Promise((resolve,reject)=>{const start=performance.now();function poll(){
  if(window.__armsErr)return reject(new Error(window.__armsErr));
  if(['ar','sg','sniper'].every(k=>view.guns[k].userData.armsReady))return resolve();
  if(performance.now()-start>5000)return reject(new Error('arms did not load'));setTimeout(poll,5);
}poll();});
function checkChain(gun,maxShoulder){
  const rig=gun.userData.armRig;
  assert.ok(rig.bodyTurn>=0&&rig.bodyTurn<=.351,'reload must only relax the firing stance');
  for(const a of rig.arms){
    assert.ok([...a.S,...a.E,...a.W].every(Number.isFinite));
    assert.ok(Math.abs(a.S.distanceTo(a.E)-.255)<1e-6,'authored upper arm must not stretch');
    assert.ok(Math.abs(a.E.distanceTo(a.W)-.245)<1e-6,'authored forearm must not stretch');
    assert.ok(a.protraction<=maxShoulder,'weapon must remain reachable from the body');
    const wristAngle=new THREE.Vector3(0,1,0).applyQuaternion(a.q).angleTo(a.W.clone().sub(a.E));
    assert.ok(wristAngle<THREE.MathUtils.degToRad(60),`${rig.kind} ${a.side}: wrist ${THREE.MathUtils.radToDeg(wristAngle).toFixed(1)}°, reload ${sim.weapons[rig.kind].reloading.toFixed(3)}s; transitions must not force a sharply folded wrist`);
  }
}
for(const kind of ['ar','sg','sniper'])test(kind+' holds the gun within reach during aim, recoil, turning and reload',async()=>{
  await ready;sim.st.player.weapon=kind;const gun=view.guns[kind];
  // Contact is checked against the authored trigger, not a hand-sized proxy.
  // It is the finger pad which presses the front face; the fingertip can wrap
  // past it. This is independent of the palm/sleeve reach checks below.
  WN.R.firstPersonArms.update(gun,{dt:1,fire:true});
  assert.ok(WN.R.firstPersonArms.inspect(gun)[1].triggerPadDistance<.006,'distal index pad must reach the actual trigger');
  for(const ads of [false,true]){
    for(let i=0;i<180;i++){view.update(sim,{ads},1/60,0);checkChain(gun,.035);}
    assert.ok(WN.R.firstPersonArms.inspect(gun)[0].thumbForeEndAngle<30,'support thumb must lie along the fore-end instead of pointing into the grip');
    for(const a of gun.userData.armRig.arms){
      const wristAngle=new THREE.Vector3(0,1,0).applyQuaternion(a.q).angleTo(a.W.clone().sub(a.E));
      assert.ok(wristAngle<THREE.MathUtils.degToRad(35),`${kind} ${a.side} ${ads?'ADS':'hip'} wrist ${THREE.MathUtils.radToDeg(wristAngle).toFixed(1)}°: ordinary grip must not rely on a sharply bent wrist`);
    }
    // Discontinuous view changes must not fling the gun out of anatomical reach.
    for(let i=0;i<30;i++){
      sim.player.yaw+=i%2?-.7:.7;sim.player.pitch+=i%2?-.4:.4;
      if(i%8===0)view.onFire(kind,ads);
      view.update(sim,{ads,fire:true},1/60,0);checkChain(gun,.035);
    }
  }
  const duration=WN.Weapons.DEFS[kind].reload;
  for(let i=0;i<=240;i++){
    sim.weapons[kind].reloading=i===240?0:duration*(1-i/240);
    view.update(sim,{ads:false},duration/240,0);checkChain(gun,.035);
  }
  for(const fps of [30,60,144]){
    for(let i=0;i<fps;i++)view.update(sim,{ads:false},1/fps,0);
    const steps=Math.ceil(duration*fps);
    for(let i=0;i<=steps;i++){
      sim.weapons[kind].reloading=i===steps?0:duration*(1-i/steps);
      view.update(sim,{ads:false},1/fps,0);checkChain(gun,.035);
    }
  }
  sim.weapons[kind].reloading=0;
  for(let i=0;i<180;i++){
    sim.player.sprinting=i<60;sim.player.crouchAmt=i>=60&&i<120?1:0;sim.player.onGround=i>=10;
    view.update(sim,{ads:false},1/60,0);checkChain(gun,.035);
  }
  sim.player.sprinting=false;sim.player.crouchAmt=0;sim.player.onGround=true;
});
