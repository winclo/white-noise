// Anatomical skinned gloves + fixed-length shoulder/elbow/wrist chains.
// Hand contacts are authored in weapon space; shoulders stay in camera space.
(function(){
  'use strict';
  const R=globalThis.WN.R, V=a=>new THREE.Vector3(...a), Y=new THREE.Vector3(0,1,0);
  const UPPER=.255, FORE=.245;
  // Compact adult viewmodel proportions, reviewed at the gameplay FOV.
  // Neither segment is stretched by IK.
  // Camera sits above the cheek weld of an angled firing stance. These are
  // body anchors, not offsets derived from how far away a grip happens to be.
  const SHOULDERS={L:[-.18,-.33,-.25],R:[.16,-.25,.135]};
  // The support scapula rises and advances slightly when shouldering the gun.
  // A lowered hip elbow cannot stay fixed through ADS without folding the wrist.
  const AIM_SHOULDERS={L:[-.20,-.28,-.28],R:[.16,-.25,.135]};
  let materials;const gloveBytes={};
  function gloveMaps(palmar=false){
    const size=1024,c=document.createElement('canvas'),b=document.createElement('canvas');c.width=c.height=b.width=b.height=size;
    const ctx=c.getContext('2d'),bump=b.getContext('2d'),rnd=WN.Rng.stream(274,palmar?'glove-palm':'glove-back');
    ctx.fillStyle=palmar?'#424a43':'#5a625a';ctx.fillRect(0,0,size,size);bump.fillStyle='#808080';bump.fillRect(0,0,size,size);
    const px=x=>(x+.095)/.19*size,py=y=>{const t=THREE.MathUtils.clamp(y/.07,0,1);return (1-(y+.023*t*t*(3-2*t)+.025)/.215)*size;};
    function panel(points){
      for(const p of [ctx,bump]){p.beginPath();p.moveTo(px(points[0][0]),py(points[0][1]));
        for(let i=1;i<points.length;i++)p.lineTo(px(points[i][0]),py(points[i][1]));p.closePath();}
      ctx.fillStyle=palmar?'#363f38':'#444f45';ctx.fill();
      ctx.strokeStyle='#414c40';ctx.lineWidth=2.5;ctx.stroke();bump.fillStyle='#969696';bump.fill();
      // Fine stitches remain on the same skinned surface as the cloth.
      ctx.strokeStyle='#828975';ctx.lineWidth=1.2;ctx.setLineDash([3,3]);ctx.stroke();ctx.setLineDash([]);
      bump.strokeStyle='#606060';bump.lineWidth=1.5;bump.stroke();
    }
    if(palmar){
      panel([[-.025,.003],[-.033,.021],[-.030,.044],[-.017,.052],[.021,.052],[.030,.035],[.023,.012],[.007,.001]]);
    }else{
      panel([[-.022,.004],[-.031,.013],[-.033,.037],[-.025,.053],[.023,.056],[.031,.043],[.027,.018],[.015,.004]]);
      for(const [x,y,w]of [[.032,.066,.0077],[.010,.073,.008],[-.013,.068,.0075],[-.034,.059,.0065]])
        panel([[x-w*.7,y],[x-w,y+.004],[x-w*.9,y+.022],[x-w*.5,y+.026],[x+w*.5,y+.026],[x+w*.9,y+.022],[x+w,y+.004],[x+w*.7,y]]);
    }
    for(let y=0;y<size;y+=2)for(let x=0;x<size;x+=2){
      const light=rnd()>.5;ctx.fillStyle=light?'rgba(223,219,198,.034)':'rgba(17,29,18,.048)';ctx.fillRect(x,y,1,2);
      const h=114+rnd()*28;bump.fillStyle=`rgb(${h},${h},${h})`;bump.globalAlpha=.20;bump.fillRect(x,y,1,2);
    }
    const texture=canvas=>{const t=new THREE.CanvasTexture(canvas);t.flipY=false;t.anisotropy=8;return t;};
    const map=texture(c);map.encoding=THREE.sRGBEncoding;return {map,bumpMap:texture(b),bumpScale:.00035};
  }
  function mats(){
    if(materials)return materials;
    const c=document.createElement('canvas'),b=document.createElement('canvas');c.width=c.height=b.width=b.height=1024;
    const ctx=c.getContext('2d'),bc=b.getContext('2d'),rnd=WN.Rng.stream(821,'field-uniform');
    ctx.fillStyle='#5d655e';ctx.fillRect(0,0,1024,1024);bc.fillStyle='#808080';bc.fillRect(0,0,1024,1024);
    // Quiet, irregular dye/wear variation sits beneath the weave. The larger
    // compression folds are geometry, so lighting still describes the fabric.
    const field=Array.from({length:17*17},()=>rnd());
    for(let y=0;y<1024;y+=4)for(let x=0;x<1024;x+=4){
      const gx=x/64,gy=y/64,i=Math.floor(gx),j=Math.floor(gy),sx=smooth(gx-i),sy=smooth(gy-j);
      const v=THREE.MathUtils.lerp(THREE.MathUtils.lerp(field[j*17+i],field[j*17+i+1],sx),THREE.MathUtils.lerp(field[(j+1)*17+i],field[(j+1)*17+i+1],sx),sy);
      ctx.fillStyle=v>.5?`rgba(199,200,184,${(v-.5)*.12})`:`rgba(15,24,18,${(.5-v)*.13})`;ctx.fillRect(x,y,4,4);
    }
    for(let y=0;y<1024;y+=2)for(let x=0;x<1024;x+=2){
      const light=(x+y)%4===0;ctx.fillStyle=light?'rgba(200,202,176,.035)':'rgba(24,36,26,.055)';ctx.fillRect(x,y,1,2);
      const v=114+rnd()*28;bc.fillStyle=`rgb(${v},${v},${v})`;bc.fillRect(x,y,1,2);
    }
    // Two sewn longitudinal seams; no repeated painted rings around the arm.
    for(const x of [132,646]){
      ctx.fillStyle='#616753';ctx.fillRect(x-4,0,8,1024);bc.fillStyle='#a0a0a0';bc.fillRect(x-3,0,6,1024);
      ctx.strokeStyle='#979b81';ctx.lineWidth=1.2;ctx.setLineDash([4,5]);
      for(const dx of [-6,6]){ctx.beginPath();ctx.moveTo(x+dx,0);ctx.lineTo(x+dx,1024);ctx.stroke();}ctx.setLineDash([]);
    }
    const tex=new THREE.CanvasTexture(c);tex.encoding=THREE.sRGBEncoding;tex.anisotropy=8;
    const bump=new THREE.CanvasTexture(b);bump.anisotropy=8;
    materials={
      sleeve:new THREE.MeshStandardMaterial({color:0xe4e3d5,map:tex,bumpMap:bump,bumpScale:.00028,roughness:.94}),
      cuff:new THREE.MeshStandardMaterial({color:0x505545,map:tex,roughness:.96}),
      glove:new THREE.MeshStandardMaterial({color:0xd1d5cb,...gloveMaps(),roughness:.91}),
      leather:new THREE.MeshStandardMaterial({color:0xd0d3c9,...gloveMaps(true),roughness:.88}),
    };return materials;
  }
  // Wrist positions refer to measured fore-end / pistol-grip surfaces, not bbox centres.
  const POSES={
    // Palm normals follow the actual canted receiver. Reversed Z normals made
    // the index splay away from the gun and forced the thumb into a fist.
    ar:{L:{wrist:[-.062,-.250,-.430],normal:[.02,.99,.12],forward:[.978,.04,-.208],curl:.72,
          thumb:[[.10,.05,-.10],[.12,0,0],[.08,0,0]],fingers:[[1.05,.80,.35],[1.05,.80,.40],[1.06,.88,.44],[1.10,.90,.50]]},
        R:{wrist:[.122,-.316,-.055],normal:[-.978,0,.208],forward:[-.20,.36,-.91],curl:.90}},
    sg:{L:{wrist:[-.045,-.2801,-.4018],normal:[.02,.99,.12],forward:[.99,.04,-.13],curl:.72,
          thumb:[[.12,.05,-.10],[.14,0,0],[.08,0,0]],fingers:[[1.05,.80,.35],[1.05,.80,.40],[1.06,.88,.44],[1.10,.90,.50]]},
        R:{wrist:[.110,-.322,.001],normal:[-.992,0,.130],forward:[-.12,.36,-.93],curl:.88}},
    sniper:{L:{wrist:[-.042,-.274,-.429],normal:[.02,.99,.12],forward:[.99,.04,-.13],curl:.72,
          thumb:[[.12,.05,-.10],[.14,0,0],[.08,0,0]],fingers:[[1.10,.85,.40],[1.10,.85,.40],[1.13,.90,.45],[1.15,.95,.50]]},
        R:{wrist:[.117,-.321,.023],normal:[-.992,0,.130],forward:[-.12,.36,-.93],curl:.9}},
  };
  function orientation(p){
    const N=V(p.normal).normalize(),F=V(p.forward);F.addScaledVector(N,-F.dot(N)).normalize();
    const X=new THREE.Vector3().crossVectors(F,N).normalize();
    return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X,F,N));
  }
  function sleeve(M){
    const rows=60,sides=24,L=UPPER+FORE,positions=[],uv=[],ix=[],skinI=[],skinW=[];
    for(let i=0;i<=rows;i++){
      const t=i/rows,y=t*L;
      // Upper arm volume -> elbow -> forearm muscle -> narrow cuff.
      const stops=[[0,.057],[.22,.056],[.38,.052],[.50,.048],[.59,.052],[.70,.048],[.81,.041],[.92,.035],[1,.031]];
      let k=1;while(k<stops.length-1&&t>stops[k][0])k++;
      const f=(t-stops[k-1][0])/(stops[k][0]-stops[k-1][0]);
      const r=THREE.MathUtils.lerp(stops[k-1][1],stops[k][1],f);
      const elbowMix=THREE.MathUtils.smoothstep(y,UPPER-.052,UPPER+.052);
      const wristMix=THREE.MathUtils.smoothstep(t,.91,1);
      for(let j=0;j<=sides;j++){
        const a=j/sides*Math.PI*2;
        // Broad diagonal compression folds at the elbow, smaller gathers near
        // the cuff. Localised angular envelopes prevent a corrugated hose.
        let fold=0;
        for(const [at,angle,depth,width]of [[.24,2.1,.004,.032],[.33,1.1,.006,.027],[.43,1.5,.009,.028],[.49,3.5,.010,.030],[.55,4.2,.008,.026],[.62,5.1,.007,.028],[.70,2.2,.006,.026],[.79,4.0,.005,.022],[.86,.7,.004,.022],[.92,1.4,.003,.014]]){
          const centre=at+Math.sin(a-angle)*.035,delta=(t-centre)/width;
          fold+=depth*Math.exp(-delta*delta)*Math.pow(.5+.5*Math.cos(a-angle),2);
          fold-=depth*.48*Math.exp(-((delta-1.0)*(delta-1.0))/.6)*Math.pow(.5+.5*Math.cos(a-angle),2);
        }
        const fullness=1+.07*Math.cos(a-1.2)*Math.sin(t*Math.PI);
        positions.push(Math.cos(a)*(r+fold)*fullness,y,Math.sin(a)*(r+fold)*.91);
        uv.push(j/sides,t);skinI.push(0,1,2,0);skinW.push(1-elbowMix,elbowMix*(1-wristMix),elbowMix*wristMix,0);
        if(i<rows&&j<sides){const a0=i*(sides+1)+j,b=a0+sides+1;ix.push(a0,b,a0+1,b,b+1,a0+1);}
      }
    }
    const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
    geo.setAttribute('skinIndex',new THREE.Uint16BufferAttribute(skinI,4));geo.setAttribute('skinWeight',new THREE.Float32BufferAttribute(skinW,4));geo.setIndex(ix);geo.computeVertexNormals();
    // The UV seam duplicates a vertex; its position, weights and averaged
    // normal must agree at 0 and 2π to avoid a slit / hard stripe in the cloth.
    const normals=geo.attributes.normal,n0=new THREE.Vector3(),n1=new THREE.Vector3();
    for(let i=0;i<=rows;i++){
      const first=i*(sides+1),last=first+sides;n0.fromBufferAttribute(normals,first);n1.fromBufferAttribute(normals,last);n0.add(n1).normalize();
      normals.setXYZ(first,n0.x,n0.y,n0.z);normals.setXYZ(last,n0.x,n0.y,n0.z);
    }
    const cuffStart=56*sides*6;geo.addGroup(0,cuffStart,0);geo.addGroup(cuffStart,ix.length-cuffStart,1);
    const mesh=new THREE.SkinnedMesh(geo,[M.sleeve,M.cuff]);mesh.frustumCulled=false;
    const upper=new THREE.Bone(),fore=new THREE.Bone(),wrist=new THREE.Bone();upper.name='sleeve-shoulder';fore.name='sleeve-elbow';wrist.name='sleeve-wrist';
    fore.position.y=UPPER;wrist.position.y=FORE;upper.add(fore);fore.add(wrist);mesh.add(upper);
    mesh.bind(new THREE.Skeleton([upper,fore,wrist]));return {mesh,upper,fore,wrist};
  }
  function setupGlove(bytes,side,M){
    const model=R.glb.load(bytes);model.name='anatomical-glove-'+side;model.scale.x=side==='L'?-1:1;
    model.traverse(o=>{if(o.isMesh){o.frustumCulled=false;o.castShadow=false;
      const old=Array.isArray(o.material)?o.material:[o.material];
      const mapped=old.map(m=>/Leather/.test(m.name)?M.leather:M.glove);
      o.material=Array.isArray(o.material)?mapped:mapped[0];
    }});
    const mixer=new THREE.AnimationMixer(model),clip=model.userData.clips.find(c=>c.name.includes('Grasp'));
    if(!clip)throw new Error('Glove Grasp animation missing');
    const action=mixer.clipAction(clip);action.play();action.setLoop(THREE.LoopOnce,1);action.clampWhenFinished=true;
    const digits={index:[],middle:[],ring:[],little:[],thumb:[]};model.traverse(o=>{if(o.isBone&&/^(index|middle|ring|little|thumb)_[123]$/.test(o.name)){
      digits[o.name.split('_')[0]].push({bone:o,rest:o.quaternion.clone(),joint:Number(o.name.at(-1))-1});
    }});
    return {model,mixer,clip,...digits};
  }
  async function attach(gun,kind){
    // The support thumb is sculpted along the fore-end; the firing thumb has
    // a sculpted opposition web. A single flat rest thumb cannot represent
    // both poses without pulling a triangular fin out of the heat-weighted skin.
    for(const side of ['L','R'])if(!gloveBytes[side])gloveBytes[side]=fetch('assets/models/hands/winter-glove'+(side==='L'?'-support':'')+'.glb')
      .then(r=>{if(!r.ok)throw new Error('glove HTTP '+r.status);return r.arrayBuffer();});
    const bytes=await Promise.all([gloveBytes.L,gloveBytes.R]),M=mats(),arms=[];
    for(const side of ['L','R']){
      const p=POSES[kind][side],group=new THREE.Group();group.name='winter-arm-'+side;
      const sl=sleeve(M),glove=setupGlove(bytes[side==='L'?0:1],side,M),hand=new THREE.Group();
      hand.add(glove.model);group.add(sl.mesh,hand);gun.add(group);
      arms.push({side,p,group,sl,hand,...glove,target:V(p.wrist),q:orientation(p),curl:p.curl,triggerAmount:0,
        S:new THREE.Vector3(),E:new THREE.Vector3(),W:new THREE.Vector3(),A:new THREE.Vector3(),P:new THREE.Vector3(),D:new THREE.Vector3(),
        X:new THREE.Vector3(),Z:new THREE.Vector3(),basis:new THREE.Matrix4(),qU:new THREE.Quaternion(),qF:new THREE.Quaternion()});
    }
    gun.userData.armRig={kind,arms,inverse:new THREE.Matrix4(),matrix:new THREE.Matrix4(),bodyTurn:0};
    solveTriggerPose(gun,arms.find(a=>a.side==='R'));
    gun.userData.arms=arms.map(a=>a.group);gun.userData.armsReady=true;
  }
  function indexPose(a,angles){
    for(const {bone,rest,joint}of a.index)bone.quaternion.copy(rest).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(angles[joint],0,joint===0?angles[3]:0,'ZXY')));
  }
  function indexPad(gun,a){
    // The trigger is pressed with the distal phalanx pad. Using the very tip
    // made the solver curl the finger too far across the trigger guard.
    const pad=a.index.find(b=>b.joint===2).bone.localToWorld(new THREE.Vector3(0,.010,.007));
    return gun.worldToLocal(pad);
  }
  function solveTriggerPose(gun,a){
    // Fit one bounded articulation to the authored trigger, once on load. The
    // distal pad touches its front face; neither the palm nor finger lengths
    // are moved to compensate for a misplaced trigger contact.
    a.hand.position.copy(a.target);a.hand.quaternion.copy(a.q);gun.updateWorldMatrix(true,true);
    const target=gun.userData.trigger.clone().addScaledVector(gun.userData.triggerForward,.005).addScaledVector(gun.userData.triggerSide,.002);
    const nominal=[.30,1.20,.75,.62],bounds=[[.05,.60],[.70,1.50],[.30,1.10],[.35,.75]];
    let angles=nominal.slice(),step=.16;
    const score=p=>{indexPose(a,p);a.model.updateWorldMatrix(true,true);
      return indexPad(gun,a).distanceToSquared(target)+p.reduce((v,x,i)=>v+(x-nominal[i])**2*.000004,0);
    };
    let best=score(angles);
    for(let iteration=0;iteration<45&&step>.002;iteration++){
      let improved=false;
      for(let i=0;i<4;i++)for(const sign of [-1,1]){
        const p=angles.slice();p[i]=THREE.MathUtils.clamp(p[i]+sign*step,...bounds[i]);const cost=score(p);
        if(cost<best){angles=p;best=cost;improved=true;}
      }
      if(!improved)step*=.5;
    }
    a.firingIndex=angles;a.triggerContact=target;indexPose(a,[.02,.08,.06,.36]);
  }
  const smooth=t=>t*t*(3-2*t);
  function reloadRelease(kind,phase){
    const turnEnd=kind==='sg'?.10:.15;
    return phase<turnEnd?smooth(phase/turnEnd):phase>.84?smooth((1-phase)/.16):1;
  }
  function reloadTarget(a,kind,phase){
    const base=V(a.p.wrist);if(a.side==='R')return {pos:base,curl:a.p.curl,q:orientation(a.p),elbowRelease:0};
    const mag=kind==='sniper'?[-.011,-.332,-.170]:[-.034,-.409,-.248];
    const poses=kind==='sg'
      ?[[0,base.toArray(),a.p.curl],[.22,[-.10,-.46,-.06],.45],[.60,[.015,-.335,-.105],.67],[.82,[.015,-.313,-.105],.7],[1,base.toArray(),a.p.curl]]
      :[[0,base.toArray(),a.p.curl],[.15,mag,.90],[.32,[mag[0],mag[1]-.145,mag[2]+.035],.92],[.48,[-.17,-.54,-.025],.35],[.68,[mag[0],mag[1]-.15,mag[2]+.035],.94],[.84,mag,.90],[1,base.toArray(),a.p.curl]];
    let i=1;while(i<poses.length-1&&phase>poses[i][0])i++;
    const t=smooth(THREE.MathUtils.clamp((phase-poses[i-1][0])/(poses[i][0]-poses[i-1][0]),0,1));
    const pos=V(poses[i-1][1]).lerp(V(poses[i][1]),t),curl=THREE.MathUtils.lerp(poses[i-1][2],poses[i][2],t);
    const amount=reloadRelease(kind,phase);
    const q=orientation(a.p).slerp(orientation(kind==='sg'
      ?{normal:[.05,.96,.28],forward:[.2,.3,-.94]}
      :{normal:[.98,0,.17],forward:[.04,.27,-.96]}),amount);
    return {pos,curl,q,elbowRelease:amount};
  }
  function update(gun,{dt,aim=0,reloading=0,reloadDuration=1,pump=0,fire=false}){
    const rig=gun.userData.armRig;if(!rig)return;
    gun.parent.updateMatrix();gun.updateMatrix();rig.matrix.multiplyMatrices(gun.parent.matrix,gun.matrix);rig.inverse.copy(rig.matrix).invert();
    const phase=reloading>0?THREE.MathUtils.clamp(1-reloading/reloadDuration,0,1):1;
    rig.aim=THREE.MathUtils.clamp(aim,0,1);
    // Relax the angled firing stance while the hand works at the receiver.
    // Rotate both body anchors together: moving only the front shoulder would
    // hide an unreachable pose by changing the character's shoulder width.
    const bodyTarget=reloading>0?reloadRelease(rig.kind,phase)*.35:0;
    rig.bodyTurn+=(bodyTarget-rig.bodyTurn)*Math.min(1,dt*36);
    for(const a of rig.arms){
      const pose=reloadTarget(a,rig.kind,phase);a.target.lerp(pose.pos,Math.min(1,dt*28));
      // Turn the palm before bringing it back to the receiver; a slower wrist
      // rotation than translation forced a sideways fold during shell pickup.
      a.q.slerp(pose.q,Math.min(1,dt*(reloading>0?36:22)));a.curl=pose.curl;
      a.W.copy(a.target);if(rig.kind==='sg'&&a.side==='L'&&pump>0)a.W.z+=Math.sin((1-pump/1.15)*Math.PI)*.05;
      a.S.fromArray(SHOULDERS[a.side]).lerp(a.D.fromArray(AIM_SHOULDERS[a.side]),rig.aim);
      a.S.z-=.02;a.S.applyAxisAngle(Y,rig.bodyTurn);a.S.z+=.02;a.S.applyMatrix4(rig.inverse);
      // Choose the elbow plane nearest a neutral wrist. A downward pole bias
      // forced the underhand grip to fold sideways during ADS.
      a.P.copy(Y).applyQuaternion(a.q).multiplyScalar(-FORE).add(a.W);
      a.A.subVectors(a.W,a.S);let d=a.A.length();a.A.normalize();
      // Small scapular movement remains for recoil and transitions. The weapon
      // placement must make the normal grip reachable without moving the body.
      a.protraction=Math.max(0,d-(UPPER+FORE-(a.side==='L'?.050:.010)));
      if(a.protraction>0){a.S.addScaledVector(a.A,a.protraction);d-=a.protraction;}
      const along=(UPPER*UPPER-FORE*FORE+d*d)/(2*Math.max(.01,d));
      const height=Math.sqrt(Math.max(0,UPPER*UPPER-along*along));
      a.P.sub(a.S);a.P.addScaledVector(a.A,-a.P.dot(a.A));
      if(a.P.lengthSq()<1e-8){a.P.set(0,-1,0);a.P.addScaledVector(a.A,-a.P.dot(a.A));}
      a.P.normalize();
      // Keep the hip elbow tucked. Ease this small bias out while aiming so the
      // support palm stays in line with the forearm rather than bending sideways.
      if(a.side==='L'){
        a.Z.set(0,-1,0);a.Z.addScaledVector(a.A,-a.Z.dot(a.A)).normalize();
        a.P.lerp(a.Z,.08*(1-rig.aim)).normalize();
      }
      a.E.copy(a.S).addScaledVector(a.A,along).addScaledVector(a.P,height);
      // Carry the hand's roll back through the forearm. Independent shortest-
      // arc Y rotations put the entire roll into the last cuff rings, twisting
      // their skin into a pinched, folded seam despite correct joint positions.
      a.A.subVectors(a.W,a.E).normalize();
      a.X.set(1,0,0).applyQuaternion(a.q);a.X.addScaledVector(a.A,-a.X.dot(a.A)).normalize();
      a.Z.crossVectors(a.X,a.A).normalize();a.qF.setFromRotationMatrix(a.basis.makeBasis(a.X,a.A,a.Z));
      a.A.subVectors(a.E,a.S).normalize();a.X.addScaledVector(a.A,-a.X.dot(a.A)).normalize();
      a.Z.crossVectors(a.X,a.A).normalize();a.qU.setFromRotationMatrix(a.basis.makeBasis(a.X,a.A,a.Z));
      a.sl.upper.position.copy(a.S);a.sl.upper.quaternion.copy(a.qU);
      a.sl.fore.quaternion.copy(a.qU).invert().multiply(a.qF);
      a.sl.wrist.quaternion.copy(a.qF).invert().multiply(a.q);
      a.hand.position.copy(a.W);a.hand.quaternion.copy(a.q);
      a.mixer.setTime(a.clip.duration*THREE.MathUtils.clamp(a.curl,0,.999));
      // Separate opposition and phalange flexion: the support thumb lies along
      // the fore-end, while the firing thumb wraps the back of the pistol grip.
      // During a reload the grasp clip controls the released support hand.
      if(a.side==='R'||pose.elbowRelease<1){
        const thumbPose=a.p.thumb??[[.05,0,.05],[.10,0,0],[.08,0,0]];
        for(const {bone,rest,joint}of a.thumb){
          const q=rest.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(...thumbPose[joint],'XYZ')));
          bone.quaternion.slerp(q,a.side==='R'?1:1-pose.elbowRelease);
        }
      }
      if(a.side==='L'&&a.p.fingers){
        for(const [i,name]of ['index','middle','ring','little'].entries())for(const {bone,rest,joint}of a[name]){
          const q=rest.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1,0,0),a.p.fingers[i][joint]));
          bone.quaternion.slerp(q,1-pose.elbowRelease);
        }
      }
      // The trigger index has its own articulation instead of sharing a fist
      // pose with the three fingers wrapped around the pistol grip.
      if(a.side==='R'){
        a.triggerAmount+=((fire?1:0)-a.triggerAmount)*Math.min(1,dt*(fire?35:14));
        const rest=[.02,.08,.06,.36];indexPose(a,rest.map((v,i)=>THREE.MathUtils.lerp(v,a.firingIndex[i],a.triggerAmount)));
      }
      a.group.updateMatrixWorld(true);
    }
    const parts=gun.userData.parts??{},left=rig.arms[0];
    if(parts.mag){
      if(reloading>0&&phase>=.15&&phase<=.84){
        const grasp=reloadTarget(left,rig.kind,.15);
        parts.mag.quaternion.copy(left.q).multiply(grasp.q.clone().invert());
        parts.mag.position.copy(left.W).sub(grasp.pos.applyQuaternion(parts.mag.quaternion));
        parts.mag.visible=phase<.43||phase>.57;
      }else{parts.mag.position.set(0,0,0);parts.mag.quaternion.identity();parts.mag.visible=true;}
    }
    if(parts.pump){
      const stroke=pump>0?Math.sin(THREE.MathUtils.clamp(1-pump/1.15,0,1)*Math.PI)*.05:0;
      parts.pump.position.set(0,0,stroke);
    }
    if(parts.shell){
      parts.shell.visible=reloading>0&&phase>.28&&phase<.78;
      parts.shell.position.copy(left.W).add(new THREE.Vector3(0,.068,.026).applyQuaternion(left.q));
      parts.shell.quaternion.copy(left.q).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1,0,0),-Math.PI/2));
    }
  }
  function inspect(gun){const rig=gun?.userData.armRig;return rig?rig.arms.map(a=>({side:a.side,wrist:a.W.toArray(),elbow:a.E.toArray(),shoulder:a.S.toArray(),
    upperLength:a.S.distanceTo(a.E),forearmLength:a.E.distanceTo(a.W),protraction:a.protraction,
    bodyTurnDeg:THREE.MathUtils.radToDeg(rig.bodyTurn),aim:rig.aim,
    reach:a.S.distanceTo(a.W),elbowFlexDeg:THREE.MathUtils.radToDeg(a.E.clone().sub(a.S).angleTo(a.W.clone().sub(a.E))),
    cameraWrist:a.W.clone().applyMatrix4(rig.matrix).toArray(),cameraElbow:a.E.clone().applyMatrix4(rig.matrix).toArray(),
    cameraShoulder:a.S.clone().applyMatrix4(rig.matrix).toArray(),
    wristBendDeg:THREE.MathUtils.radToDeg(new THREE.Vector3(0,1,0).applyQuaternion(a.q).angleTo(a.W.clone().sub(a.E))),
    cuffAreaRatio:cuffAreaRatio(a.sl.mesh),sleeveSeamGap:sleeveSeamGap(a.sl.mesh),
    gripSurfaceDistance:gripSurfaceDistance(gun,a),
    triggerAmount:a.triggerAmount,indexAngles:a.side==='R'?a.firingIndex:null,
    triggerPadDistance:a.side==='R'?indexPad(gun,a).distanceTo(a.triggerContact):null,
    thumbForeEndAngle:a.side==='L'?thumbForeEndAngle(gun,a):null,
    visible:a.group.visible})):[];}
  function gripSurfaceDistance(gun,a){
    gun.updateWorldMatrix(true,true);const meshes=[];
    for(const child of gun.children)if(child.visible&&!child.name.startsWith('winter-arm'))child.traverse(o=>{if(o.isMesh)meshes.push(o);});
    const origin=new THREE.Vector3(0,.06,-.02).applyQuaternion(a.q).add(a.W);gun.localToWorld(origin);
    const direction=new THREE.Vector3(0,0,1).applyQuaternion(a.q).transformDirection(gun.matrixWorld);
    const hit=new THREE.Raycaster(origin,direction,0,.16).intersectObjects(meshes,false)[0];
    return hit?hit.distance-.02:null;
  }
  function thumbForeEndAngle(gun,a){
    const from=gun.worldToLocal(a.thumb.find(b=>b.joint===0).bone.getWorldPosition(new THREE.Vector3()));
    const to=gun.worldToLocal(a.thumb.find(b=>b.joint===2).bone.getWorldPosition(new THREE.Vector3()));
    return THREE.MathUtils.radToDeg(to.sub(from).angleTo(gun.userData.triggerForward));
  }
  function sleeveSeamGap(mesh){
    const position=mesh.geometry.attributes.position,a=new THREE.Vector3(),b=new THREE.Vector3();let gap=0;
    for(let ring=0;ring<=60;ring++){
      const start=ring*25,end=start+24;a.fromBufferAttribute(position,start);b.fromBufferAttribute(position,end);
      mesh.boneTransform(start,a);mesh.boneTransform(end,b);gap=Math.max(gap,a.distanceTo(b));
    }return gap;
  }
  // Diagnostic cross-section area catches a collapsed sleeve even when all
  // shoulder/elbow/wrist positions and bone lengths are numerically correct.
  function cuffAreaRatio(mesh){
    mesh.updateWorldMatrix(true,false);mesh.skeleton.update();const position=mesh.geometry.attributes.position;
    let ratio=1;const area=points=>{const sum=new THREE.Vector3();for(let i=0;i<points.length;i++)sum.add(new THREE.Vector3().crossVectors(points[i],points[(i+1)%points.length]));return sum.length()/2;};
    for(let ring=56;ring<=59;ring++){
      const rest=[],posed=[];for(let j=0;j<24;j++){const i=ring*25+j,p=new THREE.Vector3().fromBufferAttribute(position,i);rest.push(p);posed.push(mesh.boneTransform(i,p.clone()));}
      ratio=Math.min(ratio,area(posed)/area(rest));
    }return ratio;
  }
  R.firstPersonArms={attach,update,inspect};
})();
