import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
vm.runInThisContext(fs.readFileSync(new URL('../three.min.js',import.meta.url),'utf8'));
globalThis.WN={R:{}};
for(const f of ['glb','weaponParts'])vm.runInThisContext(fs.readFileSync(new URL(`../src/render/${f}.js`,import.meta.url),'utf8'));
function asset(path){const b=fs.readFileSync(new URL('../assets/models/'+path,import.meta.url));return WN.R.glb.load(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength));}
test('weapon surfaces retain their authored double-sided material flag',()=>{
  for(const name of ['wn-hero-rifle','wn-shotgun','wn-sniper']){
    let count=0;asset('weapon/'+name+'.glb').traverse(o=>{if(o.isMesh){count++;assert.equal(o.material.side,THREE.DoubleSide,name);}});
    assert.ok(count>0);
  }
});
function area(root){let sum=0;root.updateMatrixWorld(true);root.traverse(o=>{if(!o.isMesh||o.name==='magazine-cap')return;
  const p=o.geometry.attributes.position,ix=o.geometry.index?.array;if(!ix)return;
  const a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3();
  for(let i=0;i<ix.length;i+=3){a.fromBufferAttribute(p,ix[i]).applyMatrix4(o.matrixWorld);b.fromBufferAttribute(p,ix[i+1]).applyMatrix4(o.matrixWorld);c.fromBufferAttribute(p,ix[i+2]).applyMatrix4(o.matrixWorld);sum+=b.sub(a).cross(c.sub(a)).length()/2;}
});return sum;}
for(const[k,file,scale]of[['sg','wn-shotgun',.8],['sniper','wn-sniper',.98]])test(k+' split preserves the imported surface and produces finite moving parts',()=>{
  const model=asset('weapon/'+file+'.glb');model.scale.setScalar(scale);model.rotation.y=Math.PI+.13;model.updateMatrixWorld(true);
  const centre=new THREE.Box3().setFromObject(model).getCenter(new THREE.Vector3());model.position.set(.03-centre.x,-.24-centre.y,-.3-centre.z);
  const before=area(model),gun=new THREE.Group(),parts=WN.R.weaponParts.build(model,gun,k),part=parts.mag??parts.pump;
  assert.ok(part.userData.triangles>30,'selection must include a real component');
  assert.ok(Math.abs(area(model)+area(part)-before)<before*1e-5,'clipping must conserve surface area');
  part.traverse(o=>{if(o.isMesh)for(const v of o.geometry.attributes.position.array)assert.ok(Number.isFinite(v));});
});
for(const file of ['winter-glove','winter-glove-support'])test(file+' retains normalised weights and finite grasp deformation',()=>{
  const hand=asset('hands/'+file+'.glb'),clip=hand.userData.clips.find(c=>c.name.includes('Grasp'));
  assert.ok(clip);const mixer=new THREE.AnimationMixer(hand);mixer.clipAction(clip).play();
  let meshes=0;hand.traverse(o=>{if(!o.isSkinnedMesh)return;meshes++;assert.equal(o.skeleton.bones.length,16);
    const w=o.geometry.attributes.skinWeight.array;
    for(let i=0;i<w.length;i+=4){assert.ok(Math.abs(w[i]+w[i+1]+w[i+2]+w[i+3]-1)<1e-5);for(let j=0;j<4;j++)assert.ok(w[i+j]>=0&&w[i+j]<=1);}
  });assert.ok(meshes>0,'asset must contain a real skinned surface');
  for(const t of [0,.45,.92]){mixer.setTime(t);hand.updateMatrixWorld(true);const box=new THREE.Box3();
    hand.traverse(o=>{if(!o.isSkinnedMesh)return;o.skeleton.update();const p=o.geometry.attributes.position,v=new THREE.Vector3();
      for(let i=0;i<p.count;i++){v.fromBufferAttribute(p,i);o.boneTransform(i,v);v.applyMatrix4(o.matrixWorld);assert.ok(Number.isFinite(v.x+v.y+v.z));box.expandByPoint(v);}
    });const size=box.getSize(new THREE.Vector3());assert.ok(size.x<.20&&size.y<.24&&size.z<.14,'skin must stay within an anatomical hand-sized volume');
  }
});
test('authored weapons provide finite surfaces, independently moving parts and sight anchors',()=>{
  const previousDocument=globalThis.document;
  const context={fillStyle:'',fillRect(){}};
  globalThis.document={createElement:()=>({width:512,height:512,getContext:()=>context})};
  WN.Rng={stream:()=>()=>.5};
  vm.runInThisContext(fs.readFileSync(new URL('../src/render/authoredWeapons.js',import.meta.url),'utf8'));
  try{for(const kind of ['ar','sg','sniper']){
    const gun=new THREE.Group();WN.R.authoredWeapons.create(kind,gun,null);gun.updateMatrixWorld(true);
    const staticMeshes=gun.children.filter(o=>o.name==='authored-'+kind);
    assert.equal(staticMeshes.length,1);let triangles=0;
    gun.traverse(o=>{if(!o.isMesh)return;
      for(const key of ['position','normal','uv'])for(const value of o.geometry.attributes[key].array)assert.ok(Number.isFinite(value),kind+' '+key);
      const p=o.geometry.attributes.position;triangles+=(o.geometry.index?.count??p.count)/3;
    });assert.ok(triangles>10000&&triangles<65000,kind+' detail budget');
    assert.ok(gun.userData.muzzle.position.z<-.8);assert.ok(Number.isFinite(gun.userData.sight.x+gun.userData.sight.y+gun.userData.sight.z));
    const part=gun.userData.parts[kind==='sg'?'pump':'mag'];assert.ok(part?.userData.triangles>500);
    const before=new THREE.Box3().setFromObject(part),receiverBefore=new THREE.Box3().setFromObject(staticMeshes[0]);
    part.position.z+=.05;gun.updateMatrixWorld(true);
    const moved=new THREE.Box3().setFromObject(part),receiverAfter=new THREE.Box3().setFromObject(staticMeshes[0]);
    assert.ok(Math.abs(moved.min.z-before.min.z-.05)<1e-6);assert.ok(receiverBefore.equals(receiverAfter),'moving part must not deform receiver');
  }}finally{globalThis.document=previousDocument;}
});
