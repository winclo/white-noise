// Recover movable components from the imported, welded weapon meshes.
// All selections and resulting parts use the same calibrated weapon space.
(function(){
  'use strict';
  const R=WN.R;
  function extract(root,name,planes,keepPart=true){
    root.updateMatrixWorld(true);const part=new THREE.Group();part.name=name;
    let triangles=0;
    root.traverse(o=>{
      if(!o.isMesh||!o.geometry?.index||o.userData.isLensPart)return;
      const g=o.geometry,a=g.attributes.position,indices=g.index.array,keep=[],take=[];
      const data=Object.fromEntries(Object.entries(g.attributes).map(([k,a])=>[k,Array.from(a.array)]));
      const vertices=Array.from({length:a.count},(_,i)=>({id:i,p:new THREE.Vector3().fromBufferAttribute(a,i).applyMatrix4(o.matrixWorld)}));
      const edges=new Map();
      function intersection(A,B,t,plane){
        const key=plane+':'+Math.min(A.id,B.id)+':'+Math.max(A.id,B.id);if(edges.has(key))return edges.get(key);
        const v={id:vertices.length,p:A.p.clone().lerp(B.p,t)};vertices.push(v);edges.set(key,v);
        for(const [k,attr]of Object.entries(g.attributes))for(let j=0;j<attr.itemSize;j++)
          data[k].push(THREE.MathUtils.lerp(data[k][A.id*attr.itemSize+j],data[k][B.id*attr.itemSize+j],t));
        return v;
      }
      const fan=(poly,out)=>{for(let j=1;j<poly.length-1;j++)out.push(poly[0].id,poly[j].id,poly[j+1].id);};
      for(let i=0;i<indices.length;i+=3){
        let poly=[vertices[indices[i]],vertices[indices[i+1]],vertices[indices[i+2]]];
        // Split at the actual boundary. Selecting whole triangle centroids left
        // long, torn spikes at the magazine well and moving pump edges.
        for(let pi=0;pi<planes.length&&poly.length;pi++){
          const [axis,sign,bound]=planes[pi],inside=[],outside=[];
          for(let j=0;j<poly.length;j++){
            const A=poly[j],B=poly[(j+1)%poly.length],da=sign*(A.p[axis]-bound),db=sign*(B.p[axis]-bound);
            (da<=0?inside:outside).push(A);
            if((da<=0)!==(db<=0)){const point=da===0?A:db===0?B:intersection(A,B,da/(da-db),pi);inside.push(point);outside.push(point);}
          }
          fan(outside,keep);poly=inside;
        }
        fan(poly,take);
      }
      if(!take.length)return;triangles+=take.length/3;
      for(const[k,values]of Object.entries(data))g.setAttribute(k,new THREE.Float32BufferAttribute(values,g.attributes[k].itemSize));g.setIndex(keep);
      if(!keepPart)return;
      const map=new Map(),attrs=Object.fromEntries(Object.keys(g.attributes).map(k=>[k,[]])),ix=[];
      for(const old of take){
        if(!map.has(old)){
          map.set(old,map.size);for(const [key,attr] of Object.entries(g.attributes))
            for(let j=0;j<attr.itemSize;j++)attrs[key].push(attr.array[old*attr.itemSize+j]);
        }
        ix.push(map.get(old));
      }
      const geo=new THREE.BufferGeometry();for(const [key,values]of Object.entries(attrs))geo.setAttribute(key,new THREE.Float32BufferAttribute(values,g.attributes[key].itemSize));
      geo.setIndex(ix);geo.applyMatrix4(o.matrixWorld);
      const mesh=new THREE.Mesh(geo,o.material);mesh.frustumCulled=false;part.add(mesh);
    });
    part.userData.triangles=triangles;return part;
  }
  function rounded(w,h,r){
    const s=new THREE.Shape();s.moveTo(-w/2+r,-h/2);s.lineTo(w/2-r,-h/2);s.quadraticCurveTo(w/2,-h/2,w/2,-h/2+r);
    s.lineTo(w/2,h/2-r);s.quadraticCurveTo(w/2,h/2,w/2-r,h/2);s.lineTo(-w/2+r,h/2);s.quadraticCurveTo(-w/2,h/2,-w/2,h/2-r);
    s.lineTo(-w/2,-h/2+r);s.quadraticCurveTo(-w/2,-h/2,-w/2+r,-h/2);return s;
  }
  function capMagazine(part,y){
    const points=[];part.traverse(o=>{if(o.isMesh){const a=o.geometry.attributes.position;for(let i=0;i<a.count;i++)if(Math.abs(a.getY(i)-y)<1e-5)points.push([a.getX(i),a.getZ(i)]);}});
    points.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
    const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
    const half=ps=>{const out=[];for(const p of ps){while(out.length>1&&cross(out.at(-2),out.at(-1),p)<=0)out.pop();out.push(p);}out.pop();return out;};
    const hull=[...half(points),...half([...points].reverse())];if(hull.length<3)return;
    const g=new THREE.BufferGeometry(),ix=[];g.setAttribute('position',new THREE.Float32BufferAttribute(hull.flatMap(([x,z])=>[x,y+.0002,z]),3));
    for(let i=1;i<hull.length-1;i++)ix.push(0,i+1,i);g.setIndex(ix);g.computeVertexNormals();
    const cap=new THREE.Mesh(g,new THREE.MeshStandardMaterial({color:0x252d32,roughness:.66,metalness:.35}));cap.name='magazine-cap';part.add(cap);
  }
  function reflex(gun){
    const optic=new THREE.Group();optic.name='open-reflex-optic';optic.position.set(.040,-.102,-.240);optic.rotation.y=.21;gun.add(optic);
    const alloy=new THREE.MeshStandardMaterial({color:0x343e42,roughness:.48,metalness:.65});
    const rubber=new THREE.MeshStandardMaterial({color:0x1d2528,roughness:.86});
    const shape=rounded(.061,.070,.010);shape.holes.push(new THREE.Path(rounded(.045,.051,.008).getPoints(8)));
    const geo=new THREE.ExtrudeGeometry(shape,{depth:.057,bevelEnabled:true,bevelThickness:.0015,bevelSize:.0013,bevelSegments:2,steps:1,curveSegments:8});geo.translate(0,0,-.0285);
    optic.add(new THREE.Mesh(geo,alloy));
    const base=new THREE.Mesh(new THREE.BoxGeometry(.064,.014,.086),rubber);base.position.y=-.044;optic.add(base);
    const rail=new THREE.Mesh(new THREE.BoxGeometry(.054,.012,.32),alloy);rail.position.set(0,-.047,.008);optic.add(rail);
    const knob=new THREE.Mesh(new THREE.CylinderGeometry(.012,.012,.014,24),alloy);knob.rotation.z=Math.PI/2;knob.position.set(.036,-.006,0);optic.add(knob);
    const glass=new THREE.Mesh(new THREE.ShapeGeometry(rounded(.044,.050,.008)),new THREE.MeshBasicMaterial({color:0x86bfb4,transparent:true,opacity:.09,depthWrite:false,side:THREE.DoubleSide,toneMapped:false}));
    glass.position.z=.019;optic.add(glass);
    const dot=new THREE.Mesh(new THREE.CircleGeometry(.00085,16),new THREE.MeshBasicMaterial({color:0xff5434,transparent:true,opacity:.9,depthWrite:false,toneMapped:false}));dot.position.z=.020;optic.add(dot);
    optic.updateMatrix();gun.userData.sight=new THREE.Vector3(0,0,.020).applyMatrix4(optic.matrix);
    gun.userData.optic=optic;
  }
  function build(root,gun,kind){
    const parts={};
    if(kind==='ar'||kind==='sniper'){
      const ar=kind==='ar',cut=ar?-.249:-.268;
      parts.mag=extract(root,'detachable-magazine',[['y',1,cut],['z',1,ar?-.212:-.151],['z',-1,ar?-.408:-.29]]);
      capMagazine(parts.mag,cut);
      gun.add(parts.mag);
    }
    if(kind==='sg'){
      parts.pump=extract(root,'pump-fore-end',[['y',1,-.231],['z',1,-.377],['z',-1,-.598]]);
      gun.add(parts.pump);
      const shell=new THREE.Group();shell.name='reload-shell';
      const body=new THREE.Mesh(new THREE.CylinderGeometry(.009,.009,.050,16),new THREE.MeshStandardMaterial({color:0x993d27,roughness:.75}));body.rotation.x=Math.PI/2;shell.add(body);
      const cap=new THREE.Mesh(new THREE.CylinderGeometry(.0095,.0095,.009,16),new THREE.MeshStandardMaterial({color:0xa99357,metalness:.65,roughness:.35}));cap.rotation.x=Math.PI/2;cap.position.z=.030;shell.add(cap);
      shell.visible=false;gun.add(shell);parts.shell=shell;
    }
    if(kind==='ar'){
      extract(root,'removed-opaque-optic',[['y',-1,-.144],['z',-1,-.375],['z',1,-.075]],false);
      reflex(gun);
    }
    gun.userData.parts=parts;
    return parts;
  }
  R.weaponParts={build,reflex};
})();
