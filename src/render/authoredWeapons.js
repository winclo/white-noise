// Original viewmodel assemblies in metres. Closed bevelled surfaces and real
// component boundaries replace the welded image-derived meshes in first person.
(function(){
  'use strict';
  const R=WN.R;
  let finish;
  function finishMaps(){
    if(finish)return finish;
    const c=document.createElement('canvas'),b=document.createElement('canvas');c.width=c.height=b.width=b.height=512;
    const cx=c.getContext('2d'),bx=b.getContext('2d'),rnd=WN.Rng.stream(2901,'weapon-coating');
    cx.fillStyle='#858a8d';cx.fillRect(0,0,512,512);bx.fillStyle='#808080';bx.fillRect(0,0,512,512);
    for(let i=0;i<20000;i++){
      const x=rnd()*512,y=rnd()*512,v=115+rnd()*26;
      cx.fillStyle=`rgba(${v},${v+2},${v+3},.22)`;cx.fillRect(x,y,.7,.7);
      bx.fillStyle=`rgb(${v},${v},${v})`;bx.fillRect(x,y,1,1);
    }
    const map=new THREE.CanvasTexture(c);map.encoding=THREE.sRGBEncoding;map.anisotropy=8;
    const bumpMap=new THREE.CanvasTexture(b);bumpMap.anisotropy=8;
    map.wrapS=map.wrapT=bumpMap.wrapS=bumpMap.wrapT=THREE.RepeatWrapping;
    finish={map,bumpMap};return finish;
  }
  function materials(env){
    const surface=(color,roughness,metalness,bumpScale=.00006)=>new THREE.MeshStandardMaterial({
      color,roughness,metalness,...finishMaps(),bumpScale,envMap:env,envMapIntensity:.5
    });
    return {coat:surface(0x6c7880,.64,.42),steel:surface(0x83929a,.48,.7),
      polymer:surface(0x454d4b,.91,.02,.00013),rubber:surface(0x262c2d,.98,0),
      recess:new THREE.MeshStandardMaterial({color:0x11191e,roughness:.94}),
      marking:new THREE.MeshStandardMaterial({color:0xadb5af,roughness:.86}),
      brass:surface(0x9e8752,.43,.65),shell:surface(0x884630,.83,0)};
  }
  function rounded(w,h,r){
    const s=new THREE.Shape(),x=w/2,y=h/2;
    s.moveTo(-x+r,-y);s.lineTo(x-r,-y);s.quadraticCurveTo(x,-y,x,-y+r);
    s.lineTo(x,y-r);s.quadraticCurveTo(x,y,x-r,y);s.lineTo(-x+r,y);
    s.quadraticCurveTo(-x,y,-x,y-r);s.lineTo(-x,-y+r);s.quadraticCurveTo(-x,-y,-x+r,-y);return s;
  }
  function create(kind,gun,env){
    // Dispose the old fallback geometry. Shared imported scene assets are never
    // mutated; world pickups can continue to use their original asset.
    for(const child of [...gun.children]){
      gun.remove(child);child.traverse(o=>{if(o.isMesh)o.geometry?.dispose();});
    }
    const M=materials(env),cant=kind==='ar'?.21:.13,cos=Math.cos(cant),parts={};
    const basis=new THREE.Matrix4().compose(new THREE.Vector3(.03,-.205,-.30),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),cant),new THREE.Vector3(1,1,1));
    const z=wz=>(wz+.30)/cos,y=wy=>wy+.205;
    const staticPart=new THREE.Group();staticPart.name='authored-'+kind;gun.add(staticPart);
    const buckets=new Map(),component=(name)=>{const p=new THREE.Group();p.name=name;gun.add(p);return p;};
    function add(geo,mat,x0,y0,z0,rot=[0,0,0],part=staticPart){
      const local=new THREE.Matrix4().compose(new THREE.Vector3(x0,y0,z0),new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)),new THREE.Vector3(1,1,1));
      geo.applyMatrix4(basis.clone().multiply(local));
      if(!buckets.has(part))buckets.set(part,new Map());const b=buckets.get(part);if(!b.has(mat))b.set(mat,[]);b.get(mat).push(geo);
    }
    function box(w,h,d,x0,wy,wz,mat=M.coat,bevel=.0015,part=staticPart,rot=[0,0,0]){
      const radius=Math.min(bevel*2,w*.2,h*.2),s=rounded(w-bevel*2,h-bevel*2,radius);
      const g=new THREE.ExtrudeGeometry(s,{depth:d-bevel*2,bevelEnabled:true,bevelSize:bevel,bevelThickness:bevel,bevelSegments:3,curveSegments:6,steps:1});
      g.translate(0,0,-(d-bevel*2)/2);add(g,mat,x0,y(wy),z(wz),rot,part);
    }
    function profile(points,width,mat,part=staticPart,bevel=.002,holes=[]){
      const s=new THREE.Shape();points.forEach(([wz,wy],i)=>i?s.lineTo(-z(wz),y(wy)):s.moveTo(-z(wz),y(wy)));s.closePath();
      for(const polygon of holes){const h=new THREE.Path();polygon.forEach(([wz,wy],i)=>i?h.lineTo(-z(wz),y(wy)):h.moveTo(-z(wz),y(wy)));h.closePath();s.holes.push(h);}
      const g=new THREE.ExtrudeGeometry(s,{depth:width-bevel*2,bevelEnabled:true,bevelThickness:bevel,bevelSize:bevel,bevelSegments:3,curveSegments:6,steps:1});
      g.translate(0,0,-(width-bevel*2)/2);g.rotateY(Math.PI/2);add(g,mat,0,0,0,[0,0,0],part);
    }
    function barrel(r,len,wy,wz,mat=M.steel,part=staticPart,x0=0){
      add(new THREE.CylinderGeometry(r,r,len,32),mat,x0,y(wy),z(wz),[Math.PI/2,0,0],part);
    }
    function bore(r,len,wy,wz,mat=M.coat,part=staticPart){
      const inner=r*.66,pts=[new THREE.Vector2(inner,-len/2),new THREE.Vector2(r-.001,-len/2),new THREE.Vector2(r,-len/2+.001),
        new THREE.Vector2(r,len/2-.001),new THREE.Vector2(r-.001,len/2),new THREE.Vector2(inner,len/2),new THREE.Vector2(inner,-len/2)];
      add(new THREE.LatheGeometry(pts,40),mat,0,y(wy),z(wz),[Math.PI/2,0,0],part);
    }
    function screw(x0,wy,wz,part=staticPart){
      const g=new THREE.CylinderGeometry(.004,.004,.002,12);add(g,M.steel,x0,y(wy),z(wz),[0,0,Math.PI/2],part);
      box(.0008,.001,.004,x0+Math.sign(x0)*.0013,wy,wz,M.recess,.0002,part);
    }
    function rail(wz0,wz1,wy){
      box(.042,.008,wz1-wz0,0,wy,(wz0+wz1)/2,M.coat,.001);
      for(let wz=wz0+.008;wz<wz1-.003;wz+=.011)box(.046,.007,.005,0,wy+.006,wz,M.coat,.0007);
    }
    function grip(wzTop,wzBottom,wyTop=-.248){
      profile([[wzTop-.027,wyTop],[wzTop+.022,wyTop],[wzBottom+.025,-.383],[wzBottom+.017,-.390],[wzBottom-.023,-.390],[wzTop-.041,-.285]],.041,M.polymer);
      for(const side of [-1,1]){
        box(.002,.065,.034,side*.021,-.324,(wzTop+wzBottom)/2,M.rubber,.0005,staticPart,[.40,0,0]);
        screw(side*.022,-.354,wzBottom-.011);
      }
    }
    function guard(wz0,wz1){
      // Open trigger guard, built as a side-profile ring with a real hole.
      const s=rounded(wz1-wz0,.057,.012),hole=rounded(wz1-wz0-.009,.046,.008);s.holes.push(new THREE.Path(hole.getPoints(10)));
      const g=new THREE.ExtrudeGeometry(s,{depth:.015,bevelEnabled:true,bevelThickness:.001,bevelSize:.001,bevelSegments:2,curveSegments:10});
      g.translate(0,0,-.0075);g.rotateY(Math.PI/2);add(g,M.coat,0,y(-.268),z((wz0+wz1)/2));
      box(.008,.025,.009,0,-.258,wz1-.025,M.steel,.001,staticPart,[-.27,0,0]);
      gun.userData.trigger=new THREE.Vector3(0,y(-.258),z(wz1-.025)).applyMatrix4(basis);
      gun.userData.triggerSide=new THREE.Vector3(1,0,0).transformDirection(basis);
      gun.userData.triggerForward=new THREE.Vector3(0,0,-1).transformDirection(basis);
    }
    function stock(wz0,wz1){
      // Iron-sight eye relief puts the shotgun stock behind the eye. Keep it
      // separate so its near-plane cut cannot fill ADS with open triangles.
      const part=kind==='sg'?(parts.stock=component('shoulder-stock')):staticPart;
      barrel(.019,wz1-wz0,-.207,(wz0+wz1)/2,M.coat,part);
      profile([[wz0+.015,-.191],[wz1-.021,-.190],[wz1,-.205],[wz1,-.307],[wz1-.038,-.313],[wz0+.058,-.274],[wz0+.015,-.232]],.046,M.polymer,part,.002,
        [[[wz0+.066,-.239],[wz1-.028,-.237],[wz1-.028,-.285],[wz0+.075,-.261]]]);
      box(.054,.119,.012,0,-.251,wz1+.004,M.rubber,.002,part);
      box(.048,.017,wz1-wz0-.04,0,-.190,(wz0+wz1)/2+.005,M.rubber,.002,part);
      for(const side of [-1,1])for(const wy of [-.223,-.266])screw(side*.024,wy,wz1-.039,part);
      for(const wy of [-.211,-.229,-.247,-.265,-.283])box(.056,.0015,.0015,0,wy,wz1+.010,M.polymer,.0003,part);
    }
    const ar=kind==='ar',sg=kind==='sg';
    if(ar){
      // Distinct upper/lower receiver; the bevels have no baked highlights.
      box(.057,.048,.271,0,-.187,-.213,M.coat,.003);
      profile([[-.353,-.217],[-.08,-.217],[-.078,-.236],[-.111,-.250],[-.197,-.247],[-.214,-.265],[-.343,-.265]],.059,M.coat);
      guard(-.202,-.107);grip(-.140,-.064);
      // Genuine openings in both side walls of the handguard.
      box(.058,.014,.259,0,-.164,-.495,M.coat,.002);
      box(.059,.014,.259,0,-.223,-.495,M.coat,.002);
      for(const side of [-1,1]){
        const s=rounded(.257,.065,.012);
        for(const h of [-.018,.015])for(const dz of [-.082,-.030,.022,.074]){
          const points=rounded(.035,.012,.005).getPoints(7).map(p=>p.add(new THREE.Vector2(dz,h)));s.holes.push(new THREE.Path(points));
        }
        const g=new THREE.ExtrudeGeometry(s,{depth:.004,bevelEnabled:true,bevelSize:.0007,bevelThickness:.0007,bevelSegments:2,curveSegments:7});g.translate(0,0,-.002);g.rotateY(Math.PI/2);
        add(g,M.coat,side*.031,y(-.193),z(-.495));
      }
      barrel(.011,.53,-.198,-.628);bore(.018,.047,-.198,-.906);
      for(const wz of [-.886,-.907,-.921])barrel(.019,.003,-.198,wz,M.coat);
      rail(-.612,-.078,-.145);
      // A compact angled hand stop leaves room for the reference C-clamp grip.
      profile([[-.390,-.232],[-.369,-.232],[-.372,-.249],[-.385,-.253],[-.390,-.246]],.040,M.polymer,staticPart,.002);
      stock(-.048,.116);
      box(.004,.019,.059,.031,-.185,-.175,M.recess,.001);
      box(.006,.006,.062,.034,-.198,-.175,M.steel,.0007);
      box(.044,.009,.017,0,-.163,-.062,M.coat,.001);
      for(const side of [-1,1])for(const wz of [-.105,-.31])screw(side*.031,-.232,wz);
      // Selector, magazine catch and lower-receiver reinforcement are separate
      // shallow machined shapes, with no geometry painted into the albedo.
      for(const side of [-1,1]){
        box(.003,.022,.089,side*.031,-.224,-.275,M.coat,.001);
        screw(side*.033,-.238,-.142);
        box(.004,.008,.025,side*.036,-.237,-.132,M.coat,.001,staticPart,[0,.12,.1]);
        box(.004,.010,.016,side*.033,-.243,-.228,M.steel,.001);
      }
      parts.mag=component('detachable-magazine');
      profile([[-.341,-.253],[-.242,-.253],[-.233,-.313],[-.200,-.414],[-.212,-.430],[-.301,-.430],[-.328,-.340]],.050,M.polymer,parts.mag,.002);
      for(const side of [-1,1])for(const wz of [-.304,-.278,-.252])box(.002,.107,.011,side*.025,-.350,wz+.01,M.rubber,.0005,parts.mag,[-.15,0,0]);
      box(.055,.014,.095,0,-.428,-.254,M.rubber,.001,parts.mag);
    }else if(sg){
      profile([[-.355,-.162],[-.086,-.162],[-.065,-.177],[-.070,-.241],[-.111,-.256],[-.337,-.256]],.057,M.coat,staticPart,.003);
      grip(-.101,-.036,-.254);guard(-.187,-.078);stock(-.035,.135);
      barrel(.014,.67,-.184,-.674);barrel(.012,.49,-.228,-.60,M.coat);
      bore(.017,.028,-.184,-1.011);
      parts.pump=component('pump-fore-end');
      profile([[-.594,-.205],[-.371,-.205],[-.356,-.221],[-.378,-.263],[-.572,-.263],[-.594,-.248]],.061,M.polymer,parts.pump,.003);
      for(const side of [-1,1])for(let wz=-.572;wz<-.38;wz+=.015)box(.004,.030,.004,side*.030,-.236,wz,M.rubber,.0007,parts.pump);
      for(const wz of [-.371,-.755])box(.039,.071,.010,0,-.207,wz,M.coat,.001);
      box(.004,.017,.012,.031,-.183,-.212,M.recess,.001);
      box(.004,.010,.056,.032,-.202,-.174,M.steel,.001);
      box(.009,.015,.009,0,-.148,-.985,M.brass,.0007);
      box(.031,.008,.030,0,-.158,-.135,M.coat,.001);
      for(const side of [-1,1])for(const wz of [-.104,-.324])screw(side*.030,-.226,wz);
      parts.shell=component('reload-shell');
      barrel(.009,.051,-.205,-.30,M.shell,parts.shell);
      barrel(.0095,.009,-.205,-.273,M.brass,parts.shell);parts.shell.visible=false;
    }else{
      barrel(.033,.278,-.194,-.215,M.coat);
      profile([[-.373,-.219],[-.073,-.219],[-.06,-.244],[-.15,-.257],[-.307,-.266],[-.371,-.251]],.062,M.polymer);
      grip(-.078,-.014,-.255);guard(-.165,-.058);stock(-.045,.152);
      profile([[-.666,-.204],[-.340,-.208],[-.342,-.237],[-.432,-.254],[-.633,-.246],[-.666,-.231]],.059,M.polymer);
      barrel(.012,.71,-.193,-.703);bore(.021,.074,-.193,-1.075);
      for(const wz of [-.375,-.41,-.448])box(.053,.006,.003,0,-.244,wz,M.rubber,.0006);
      box(.004,.019,.075,.034,-.188,-.191,M.recess,.001);
      // Bolt handle stem and a rounded, machined knob.
      box(.041,.009,.013,.049,-.194,-.119,M.steel,.001,staticPart,[0,0,-.23]);
      add(new THREE.SphereGeometry(.010,20,12),M.polymer,.075,y(-.203),z(-.119));
      rail(-.329,-.092,-.148);
      for(const wz of [-.295,-.167]){
        box(.041,.030,.020,0,-.128,wz,M.coat,.002);
        bore(.032,.014,-.105,wz,M.coat);
      }
      // Hollow scope tube with shaped objective and eyepiece collars.
      bore(.025,.265,-.105,-.242,M.coat);bore(.038,.054,-.105,-.397,M.coat);bore(.030,.048,-.105,-.086,M.rubber);
      barrel(.013,.027,-.070,-.249,M.coat);
      add(new THREE.CylinderGeometry(.013,.013,.021,28),M.coat,.033,y(-.105),z(-.249),[0,0,Math.PI/2]);
      const glass=new THREE.MeshBasicMaterial({color:0x517d83,transparent:true,opacity:.30,depthWrite:false,side:THREE.DoubleSide});
      add(new THREE.CircleGeometry(.019,40),glass,0,y(-.105),z(-.061));
      parts.mag=component('detachable-magazine');
      profile([[-.288,-.264],[-.162,-.264],[-.166,-.350],[-.282,-.350]],.050,M.polymer,parts.mag);
      for(const side of [-1,1])for(const wz of [-.263,-.217,-.178])box(.002,.058,.010,side*.025,-.306,wz,M.rubber,.0005,parts.mag);
      box(.055,.009,.12,0,-.354,-.225,M.rubber,.001,parts.mag);
    }
    // Merge by component/material. Moving parts remain separate groups with
    // identity rest transforms, matching the existing hand-driven animations.
    for(const [part,byMaterial]of buckets){
      let triangles=0;
      for(const[mat,geos]of byMaterial){
        const arrays={position:[],normal:[],uv:[]};
        for(const geo of geos){const g=geo.index?geo.toNonIndexed():geo;
          for(const name of Object.keys(arrays))for(const value of g.attributes[name].array)arrays[name].push(value);
          triangles+=g.attributes.position.count/3;if(g!==geo)g.dispose();geo.dispose();
        }
        const merged=new THREE.BufferGeometry();for(const[name,values]of Object.entries(arrays))merged.setAttribute(name,new THREE.Float32BufferAttribute(values,name==='uv'?2:3));
        merged.computeBoundingSphere();const mesh=new THREE.Mesh(merged,mat);mesh.name=part.name+'-'+Object.keys(M).find(k=>M[k]===mat);mesh.frustumCulled=false;part.add(mesh);
      }
      part.userData.triangles=triangles;
    }
    gun.userData.parts=parts;gun.userData.cant=cant;gun.userData.authoredModel=true;
    gun.userData.sight=new THREE.Vector3(0,y(sg?-.148:-.105),z(sg?-.135:-.061)).applyMatrix4(basis);
    const muzzle=new THREE.Object3D();muzzle.position.set(0,y(ar?-.198:sg?-.184:-.193),z(ar?-.934:sg?-1.032:-1.117)).applyMatrix4(basis);gun.add(muzzle);gun.userData.muzzle=muzzle;
    if(ar)R.weaponParts.reflex(gun);
    return gun;
  }
  R.authoredWeapons={create};
})();
