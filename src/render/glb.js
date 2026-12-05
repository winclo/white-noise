// ============================================================
// WN.R.glb — 最小 GLB 二进制解析器（零依赖，r147 global THREE 兼容）
// 支持：POSITION/NORMAL/TEXCOORD_0/indices、材质 PBR（贴图+因子）、
//       节点层级 TRS、蒙皮（skin/JOINTS_0/WEIGHTS_0→SkinnedMesh+Skeleton）、
//       动画（animations→AnimationClip，LINEAR/STEP）
// 注意：r147 用 texture.encoding = THREE.sRGBEncoding（非 colorSpace）
// ============================================================
(function () {
  'use strict';
  const WN = globalThis.WN = globalThis.WN || {};

  function parseGLB(buffer) {
    const dv = new DataView(buffer);
    const magic = dv.getUint32(0, true);
    if (magic !== 0x46546C67) throw new Error('Not GLB');
    const version = dv.getUint32(4, true);
    if (version !== 2) throw new Error('Unsupported GLB version');
    const totalLen = dv.getUint32(8, true);

    // chunks
    let offset = 12, jsonData = null, binData = null;
    while (offset < totalLen) {
      const cl = dv.getUint32(offset, true);
      const ct = dv.getUint32(offset + 4, true);
      const data = new Uint8Array(buffer, offset + 8, cl);
      if (ct === 0x4E4F534A) jsonData = JSON.parse(new TextDecoder().decode(data));
      else if (ct === 0x004E4942) binData = data;
      offset += 8 + cl;
      if (cl % 4) offset += 4 - (cl % 4);
    }
    if (!jsonData) throw new Error('No JSON chunk');

    return { json: jsonData, bin: binData };
  }

  function getAccessor(gltf, idx) {
    const acc = gltf.json.accessors[idx];
    const bv = gltf.json.bufferViews[acc.bufferView];
    const start = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
    const numComp = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[acc.type];
    const compSize = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 }[acc.componentType];
    return { acc, bv, start, numComp, compSize, count: acc.count };
  }

  function readAccessor(gltf, idx) {
    const { start, numComp, compSize, count, acc } = getAccessor(gltf, idx);
    const bin = gltf.bin;
    const out = new Float32Array(count * numComp);
    const dv = new DataView(bin.buffer, bin.byteOffset + start, count * numComp * compSize);
    const isInt = acc.componentType === 5123 || acc.componentType === 5121 || acc.componentType === 5125;
    for (let i = 0; i < count; i++) {
      for (let c = 0; c < numComp; c++) {
        const off = i * numComp * compSize + c * compSize;
        if (acc.componentType === 5126) out[i * numComp + c] = dv.getFloat32(off, true);
        else if (acc.componentType === 5125) out[i * numComp + c] = dv.getUint32(off, true);
        else if (acc.componentType === 5123) out[i * numComp + c] = dv.getUint16(off, true);
        else out[i * numComp + c] = dv.getUint8(off, true);
      }
    }
    return out;
  }

  function readIndices(gltf, idx) {
    const { start, compSize, count, acc } = getAccessor(gltf, idx);
    const bin = gltf.bin;
    const dv = new DataView(bin.buffer, bin.byteOffset + start, count * compSize);
    const out = new Uint32Array(count);
    for (let i = 0; i < count; i++) {
      if (compSize === 4) out[i] = dv.getUint32(i * 4, true);
      else if (compSize === 2) out[i] = dv.getUint16(i * 2, true);
      else out[i] = dv.getUint8(i);
    }
    return out;
  }

  // ---- 贴图（异步解码，就绪后自动挂上材质并 needsUpdate）----
  function loadTexture(gltf, texIdx, srgb) {
    const tex = gltf.json.textures[texIdx];
    if (!tex || tex.source == null) return null;
    const img = gltf.json.images[tex.source];
    if (!img || img.bufferView == null) return null;
    const bv = gltf.json.bufferViews[img.bufferView];
    const start = gltf.bin.byteOffset + (bv.byteOffset ?? 0);
    const slice = gltf.bin.buffer.slice(start, start + bv.byteLength);
    const blob = new Blob([slice], { type: img.mimeType ?? 'image/png' });
    const t = new THREE.Texture();
    t.name = img.name ?? `tex_${texIdx}`;
    t.flipY = false;                                   // glTF UV 原点在左上
    t.wrapS = t.wrapT = THREE.RepeatWrapping;          // glTF 默认 REPEAT
    if (typeof createImageBitmap === 'function') {
      createImageBitmap(blob).then(bitmap => {
        t.image = bitmap;
        if (srgb) t.encoding = THREE.sRGBEncoding;     // r147：encoding 而非 colorSpace
        t.needsUpdate = true;
      }).catch(() => {});
    }
    return t;
  }

  // 加载 GLB → THREE.Group（userData.clips = AnimationClip[]）
  function load(buffer) {
    const gltf = parseGLB(buffer);
    const json = gltf.json;
    const group = new THREE.Group();

    // materials（贴图异步挂载）
    const mats = (json.materials ?? []).map(m => {
      const pbr = m.pbrMetallicRoughness ?? {};
      const bc = pbr.baseColorFactor ?? [1, 1, 1, 1];
      const mat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(bc[0], bc[1], bc[2]),
        metalness: pbr.metallicFactor ?? 1,
        roughness: pbr.roughnessFactor ?? 0.5,
        side: m.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
      });
      mat.name = m.name ?? '';  // 材质名下游分道依赖（武器聚合物/钢件、敌人部件）
      if (pbr.baseColorTexture) mat.map = loadTexture(gltf, pbr.baseColorTexture.index, true) ?? mat.map;
      if (m.normalTexture) { mat.normalMap = loadTexture(gltf, m.normalTexture.index, false); mat.normalScale = new THREE.Vector2(1, 1); }
      if (pbr.metallicRoughnessTexture) {
        const mr = loadTexture(gltf, pbr.metallicRoughnessTexture.index, false);
        if (mr) { mat.roughnessMap = mr; mat.metalnessMap = mr; mat.roughness = pbr.roughnessFactor ?? 1; mat.metalness = pbr.metallicFactor ?? 1; }
      }
      return mat;
    });

    // 蒙皮注册表：skinIdx → { bones:[], inverses:[], skinned:[meshObj] }
    const skinsReg = (json.skins ?? []).map(sk => {
      const invAcc = readAccessor(gltf, sk.inverseBindMatrices);
      const inverses = [];
      for (let i = 0; i < sk.joints.length; i++) {
        inverses.push(new THREE.Matrix4().fromArray(invAcc, i * 16));
      }
      return { joints: sk.joints, inverses, skeleton: null };
    });
    const jointNodeSet = new Set();
    for (const sk of skinsReg) for (const j of sk.joints) jointNodeSet.add(j);
    const bindQueue = [];  // { skinned, skinIdx }

    // build meshes from primitives
    function buildMesh(meshIdx, skinIdx) {
      const mesh = json.meshes[meshIdx];
      const g = new THREE.Group();
      for (const prim of mesh.primitives ?? []) {
        const geo = new THREE.BufferGeometry();
        const pos = readAccessor(gltf, prim.attributes.POSITION);
        geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        if (prim.attributes.NORMAL != null) {
          const nor = readAccessor(gltf, prim.attributes.NORMAL);
          geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
        } else geo.computeVertexNormals();
        if (prim.attributes.TEXCOORD_0 != null) {
          const uv = readAccessor(gltf, prim.attributes.TEXCOORD_0);
          geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
        }
        if (prim.indices != null) geo.setIndex(new THREE.BufferAttribute(readIndices(gltf, prim.indices), 1));
        const matIdx = (prim.material ?? 0);
        const mat = mats[matIdx] ?? new THREE.MeshStandardMaterial({ color: 0x888888 });
        let meshObj;
        if (skinIdx != null) {
          // 蒙皮属性：JOINTS_0（uchar/ushort→float 即可）+ WEIGHTS_0（归一化）
          const joints = readAccessor(gltf, prim.attributes.JOINTS_0);
          const weights = readAccessor(gltf, prim.attributes.WEIGHTS_0);
          for (let i = 0; i < weights.length; i += 4) {
            const s = (weights[i] + weights[i + 1] + weights[i + 2] + weights[i + 3]) || 1;
            weights[i] /= s; weights[i + 1] /= s; weights[i + 2] /= s; weights[i + 3] /= s;
          }
          geo.setAttribute('skinIndex', new THREE.BufferAttribute(joints, 4));
          geo.setAttribute('skinWeight', new THREE.BufferAttribute(weights, 4));
          meshObj = new THREE.SkinnedMesh(geo, mat);
          bindQueue.push({ skinned: meshObj, skinIdx });
        } else {
          meshObj = new THREE.Mesh(geo, mat);
        }
        g.add(meshObj);
      }
      return g;
    }

    // build nodes recursively
    function buildNode(nodeIdx, parent) {
      const node = json.nodes[nodeIdx];
      let obj;
      const skinIdx = node.skin ?? null;
      if (node.mesh != null) obj = buildMesh(node.mesh, skinIdx);
      else obj = jointNodeSet.has(nodeIdx) ? new THREE.Bone() : new THREE.Group();
      obj.name = node.name ?? `node_${nodeIdx}`;
      if (node.translation) obj.position.fromArray(node.translation);
      if (node.rotation) obj.quaternion.fromArray(node.rotation);
      if (node.scale) obj.scale.fromArray(node.scale);
      if (node.matrix) obj.applyMatrix4(new THREE.Matrix4().fromArray(node.matrix));
      parent.add(obj);
      nodeObjs.set(nodeIdx, obj);  // 每个节点都注册（骨架关节可能是深层子节点）
      for (const child of node.children ?? []) buildNode(child, obj);
      return obj;
    }

    // find scene
    const nodeObjs = new Map();  // nodeIdx → 构建出的 Object3D（骨架关节查找）
    const sceneIdx = json.scene ?? 0;
    const scene = json.scenes[sceneIdx];
    for (const nodeIdx of scene.nodes ?? []) buildNode(nodeIdx, group);

    // ---- 蒙皮绑定：图建完后骨架矩阵世界就绪，逐 SkinnedMesh bind ----
    if (bindQueue.length) {
      group.updateMatrixWorld(true);
      for (const { skinned, skinIdx } of bindQueue) {
        const reg = skinsReg[skinIdx];
        if (!reg.skeleton) {
          const bones = reg.joints.map(j => nodeObjs.get(j));
          if (bones.some(b => !b)) continue;  // 关节缺失则放弃该 skin
          reg.skeleton = new THREE.Skeleton(bones, reg.inverses);
        }
        skinned.bind(reg.skeleton, skinned.matrixWorld);
      }
    }

    // ---- 动画 → AnimationClip ----
    const clips = (json.animations ?? []).map((a, ai) => {
      const tracks = [];
      for (const ch of a.channels ?? []) {
        const node = json.nodes[ch.target.node];
        if (!node) continue;
        const name = node.name ?? `node_${ch.target.node}`;
        const samp = a.samplers[ch.sampler];
        if (samp.interpolation === 'CUBICSPLINE') continue;  // 不支持；Blender 默认 LINEAR
        const times = readAccessor(gltf, samp.input);
        const values = readAccessor(gltf, samp.output);
        let track = null;
        if (ch.target.path === 'rotation') track = new THREE.QuaternionKeyframeTrack(name + '.quaternion', times, values);
        else if (ch.target.path === 'translation') track = new THREE.VectorKeyframeTrack(name + '.position', times, values);
        else if (ch.target.path === 'scale') track = new THREE.VectorKeyframeTrack(name + '.scale', times, values);
        if (track) {
          if (samp.interpolation === 'STEP') track.setInterpolation(THREE.InterpolateDiscrete);
          tracks.push(track);
        }
      }
      return new THREE.AnimationClip(a.name ?? `anim_${ai}`, -1, tracks);
    });
    group.userData.clips = clips;

    return group;
  }

  // fetch + load
  async function loadURL(url) {
    const resp = await fetch(url);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}: ${url}`);
    const buf = await resp.arrayBuffer();
    return load(buf);
  }

  WN.R.glb = { load, loadURL, parseGLB };
})();
