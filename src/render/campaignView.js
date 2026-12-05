// Regional detail geometry is instanced by shape/material. All chapter signs
// share one atlas and one mesh rather than adding a draw call per sign.
(function () {
  'use strict';
  const R = WN.R = WN.R || {};
  function windowTexture(){
    const c=document.createElement('canvas');c.width=256;c.height=256;const ctx=c.getContext('2d');
    const g=ctx.createLinearGradient(0,0,60,256);g.addColorStop(0,'#516c73');g.addColorStop(.48,'#89978d');g.addColorStop(1,'#aea486');
    ctx.fillStyle=g;ctx.fillRect(0,0,256,256);
    ctx.fillStyle='rgba(32,43,42,.28)';ctx.fillRect(0,172,256,45);ctx.fillRect(46,108,8,130);ctx.fillRect(166,94,7,150);
    const rnd=WN.Rng.stream(2819,'frosted-window');
    for(let i=0;i<3500;i++){
      const x=rnd()*256,y=rnd()*256,edge=Math.min(x,256-x,y,256-y);
      if(rnd()<Math.exp(-edge/12)){ctx.fillStyle=`rgba(195,215,211,${.09+rnd()*.22})`;ctx.fillRect(x,y,1+rnd()*4,1+rnd()*5);}
    }
    ctx.strokeStyle='rgba(184,211,211,.23)';ctx.lineWidth=12;ctx.beginPath();ctx.moveTo(180,0);ctx.lineTo(80,256);ctx.stroke();
    const tex=new THREE.CanvasTexture(c);tex.encoding=THREE.sRGBEncoding;tex.anisotropy=4;return tex;
  }
  function create(group, wd, materials) {
    const mats = { ...materials,
      warmglass: new THREE.MeshStandardMaterial({ map:windowTexture(), color: 0xd8d6b6, emissive: 0x8d7448, emissiveIntensity: .16, roughness: .46 }),
      snowcap:new THREE.MeshStandardMaterial({color:0xd8e2e5,roughness:.98}),
      amberlamp:new THREE.MeshStandardMaterial({color:0xe1c796,emissive:0xffc273,emissiveIntensity:.8,roughness:.55}),
      coreglow:new THREE.MeshStandardMaterial({color:0x6b9697,emissive:0x6abfc1,emissiveIntensity:.16,roughness:.55,metalness:.2}),
      bluepipe: new THREE.MeshStandardMaterial({ color: 0x436d80, metalness: .5, roughness: .62 }),
      medwhite: new THREE.MeshStandardMaterial({ color: 0xe5d5ba, roughness: .85 }),
    };
    const buckets = {}, dummy = new THREE.Object3D();
    function add(v) { (buckets[`${v.shape}:${v.mat}`] ??= []).push(v); }
    wd.visuals.filter(v => v.kind === 'campaignDetail').forEach(add);
    const box=(x,y,z,scale,mat='metal',rotation)=>add({shape:'box',x,y,z,scale,mat,rotation});
    const cylinder=(x,y,z,scale,mat='metal',rotation)=>add({shape:'cylinder',x,y,z,scale,mat,rotation});
    // Dimensions come from the same building assembly as its doors/collision.
    // Architectural dressing sits on walls/roofs and keeps both routes clear.
    for(const {x,y,z,w,d,h,chapter}of wd.visuals.filter(v=>v.kind==='campaignBuilding')){
      const rise=.85,a=Math.atan2(rise,w/2),panel=Math.hypot(w/2,rise)+.4;
      for(const side of [-1,1]){
        const xx=x+side*(w/2+.22);
        cylinder(xx,y+h*.5,z-d/2+.7,[.055,h,.055],'metal');
        for(const yy of [.65,h-1])box(xx,y+yy,z-d/2+.7,[.18,.055,.18],'console');
        // Snow follows the two pitched roof planes with a tapered uneven edge.
        add({shape:'snowroof',mat:'snowcap',x:x+side*w/4,y:y+h+rise/2+.225,z,scale:[panel,.11,d+.85],rotation:[0,0,-side*a]});
        for(let dz=-d/2+2.3;dz<d/2-1.8;dz+=4){
          const wx=x+side*(w/2+.31),wz=z+dz;
          box(wx,y+2,wz,[.12,1.25,1.7],'console');
          box(wx+side*.08,y+2,wz,[.035,1.03,1.47],'warmglass');
          box(wx+side*.11,y+2,wz,[.055,1.08,.055],'metal');
          box(wx+side*.11,y+2,wz,[.055,.055,1.53],'metal');
          box(wx+side*.11,y+1.35,wz,[.24,.075,1.87],'metal');
        }
        for(let xx2=-w/2+.35;xx2<w/2;xx2+=.5){
          if(Math.abs(xx2)>1.7)box(x+xx2,y+h*.5,z+side*(d/2+.28),[.027,h,.045],chapter===1?'pine':'metal');
        }
      }
      // A 3 m clear entry, small warm light, rain hood and exposed brackets.
      box(x,y+2.94,z+d/2+.58,[3.65,.12,1.12],'metalroof',[.07,0,0]);
      for(const dx of [-1.64,1.64]){
        box(x+dx,y+1.33,z+d/2+.36,[.12,2.66,.13],'metal');
        box(x+dx,y+2.72,z+d/2+.61,[.08,.44,.08],'metal',[.6,0,0]);
      }
      box(x,y+2.68,z+d/2+.41,[3.36,.13,.14],'metal');
      box(x,y+2.82,z+d/2+.73,[.42,.09,.16],'console');
      box(x,y+2.775,z+d/2+.73,[.32,.022,.11],'amberlamp');
      // Local service equipment, anchored to the rear wall above walking space.
      box(x-w*.29,y+1.0,z-d/2-.30,[1.25,1.15,.42],'console');
      for(let n=0;n<7;n++)box(x-w*.29,y+.58+n*.13,z-d/2-.525,[1.05,.024,.04],'metal');
      cylinder(x-w*.38,y+h*.57,z-d/2-.34,[.045,h*.86,.045],'metal');
    }
    const facility=wd.visuals.find(v=>v.kind==='k7interior');
    if(facility){
      const {x,y,z,h}=facility;
      // Side windows and facade ribs establish an occupied two-level scale.
      for(const side of [-1,1]){
        for(let dz=-8;dz<5;dz+=3.2){
          const xx=x+side*10.58;
          box(xx,y+5.45,z+dz,[.16,1.22,2.48],'console');
          box(xx+side*.10,y+5.45,z+dz,[.045,1.02,2.22],'warmglass');
          for(const offset of [-.72,0,.72])box(xx+side*.135,y+5.45,z+dz+offset,[.05,1.12,.055],'k7steel');
        }
        // Align with the service-hall bays. The existing louvres end at
        // y + 5.89; glazing above them must also clear the exterior panel.
        for(const dx of [4.0,5.65,7.3]){
          box(x+side*dx,y+6.35,z+7.14,[1.45,.70,.12],'console');
          box(x+side*dx,y+6.35,z+7.23,[1.25,.52,.04],'warmglass');
          box(x+side*dx,y+6.35,z+7.27,[.055,.62,.05],'k7steel');
        }
        for(let dx=3.2;dx<10;dx+=.48)box(x+side*dx,y+3.9,z+7.06,[.045,6.7,.08],'k7steel');
        box(x+side*6.5,y+h+.28,z-1.5,[7.1,.11,17.3],'snowcap');
        cylinder(x+side*9.9,y+3.5,z+7.1,[.065,6.9,.065],'k7steel');
        for(const dz of [-8,-3,2])box(x+side*10.62,y+3.6,z+dz,[.22,7.15,.16],'k7steel');
      }
      box(x,y+3.37,z+9,[3.7,.035,.24],'amberlamp');
    }
    const signs = wd.visuals.filter(v => v.kind === 'campaignSign');
    const rows = Math.ceil(signs.length / 4), cellW = 512, cellH = 128;
    const canvas = document.createElement('canvas'); canvas.width = cellW * 4; canvas.height = cellH * rows;
    const ctx = canvas.getContext('2d'), positions = [], normals = [], uvs = [], indices = [];
    signs.forEach((v, i) => {
      const col = i % 4, row = Math.floor(i / 4), xx = col * cellW, yy = row * cellH;
      ctx.fillStyle = '#263239'; ctx.fillRect(xx, yy, cellW, cellH);
      ctx.fillStyle = WN.Campaign.CHAPTERS[(v.chapter ?? 1) - 1].color; ctx.fillRect(xx + 8, yy + 8, 8, cellH - 16);
      ctx.strokeStyle = '#7b898e'; ctx.lineWidth = 3; ctx.strokeRect(xx + 4, yy + 4, cellW - 8, cellH - 8);
      ctx.fillStyle = '#d3d6cd'; ctx.font = 'bold 29px sans-serif'; ctx.textAlign = 'left';
      ctx.fillText(v.text, xx + 30, yy + 58, cellW - 55);
      ctx.font = '19px monospace'; ctx.fillStyle = '#9baeb3'; ctx.fillText(`WHITE NOISE  /  SECTOR 0${v.chapter ?? 1}`, xx + 30, yy + 95);
      const w = 2.35, h = .59, y = v.y + 1.8, base = positions.length / 3;
      positions.push(v.x - w/2, y - h/2, v.z, v.x + w/2, y - h/2, v.z, v.x + w/2, y + h/2, v.z, v.x - w/2, y + h/2, v.z);
      normals.push(0,0,1,0,0,1,0,0,1,0,0,1);
      const u0 = col/4, u1 = (col+1)/4, v0 = 1-(row+1)/rows, v1 = 1-row/rows;
      uvs.push(u0,v0,u1,v0,u1,v1,u0,v1); indices.push(base,base+1,base+2,base,base+2,base+3);
      for (const dx of [-.85, .85]) add({ shape:'box', mat:'metal', x:v.x+dx, y:v.y+.96, z:v.z-.07, scale:[.055,1.92,.07] });
    });
    if (signs.length) {
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(positions,3));
      geo.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3)); geo.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2)); geo.setIndex(indices);
      const tex = new THREE.CanvasTexture(canvas); tex.encoding = THREE.sRGBEncoding;
      const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex, side: THREE.DoubleSide, roughness: .87 })); mesh.receiveShadow = true; group.add(mesh);
    }
    const snowRoof=new THREE.PlaneGeometry(1,1,6,12);snowRoof.rotateX(-Math.PI/2);
    const sp=snowRoof.attributes.position;
    for(let i=0;i<sp.count;i++){
      const xx=sp.getX(i),zz=sp.getZ(i),edge=Math.max(Math.abs(xx),Math.abs(zz))*2;
      sp.setXYZ(i,xx*(.98+.018*Math.sin(zz*74)),(1-edge*edge)*.45,zz*(.98+.017*Math.cos(xx*95)));
    }snowRoof.computeVertexNormals();
    const geometries = { box: new THREE.BoxGeometry(1,1,1), snowroof:snowRoof, cylinder: new THREE.CylinderGeometry(1,1,1,12), sphere: new THREE.SphereGeometry(1,16,10), torus: new THREE.TorusGeometry(1,.045,5,18) };
    for (const [key, list] of Object.entries(buckets)) {
      const [shape, mat] = key.split(':');
      const mesh = new THREE.InstancedMesh(geometries[shape], mats[mat] ?? mats.metal, list.length);
      list.forEach((v,i) => { dummy.position.set(v.x,v.y,v.z); dummy.rotation.set(...(v.rotation ?? [0,0,0])); dummy.scale.set(...v.scale); dummy.updateMatrix(); mesh.setMatrixAt(i,dummy.matrix); });
      mesh.instanceMatrix.needsUpdate = true; mesh.castShadow = true; mesh.receiveShadow = true; group.add(mesh);
    }
    const terminals = wd.visuals.filter(v => v.kind === 'campaignTerminal');
    const screens = new THREE.InstancedMesh(new THREE.BoxGeometry(.64,.29,.04), new THREE.MeshBasicMaterial({color:0xffffff}), terminals.length);
    terminals.forEach((v,i) => { dummy.position.set(v.x,v.y+.82,v.z+.13); dummy.rotation.set(0,0,0); dummy.scale.set(1,1,1); dummy.updateMatrix(); screens.setMatrixAt(i,dummy.matrix); });
    group.add(screens);
    let lastKey = '', lastCount = -1;
    function update(st) {
      mats.coreglow.emissiveIntensity=st.flags.silenceBroadcast?.03:st.flags.coreLinked?.75:.16;
      const current = WN.Missions.current(st)?.step.key ?? '', count = Object.values(st.missions).filter(m=>m.status==='done').length;
      if (current === lastKey && count === lastCount) return;
      lastKey=current; lastCount=count;
      terminals.forEach((v,i) => screens.setColorAt(i,new THREE.Color(v.key===current ? 0x75d8cc : st.campaign.steps[v.key]?.done ? 0x546b4c : 0x172229)));
      if (screens.instanceColor) screens.instanceColor.needsUpdate = true;
    }
    return { update };
  }
  R.campaignView = { create };
})();
