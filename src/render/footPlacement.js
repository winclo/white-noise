// Bounded foot planting for nearby bipeds. Animation remains authoritative for
// swing timing; CCD only corrects the lower limbs during ground contact.
(function () {
  'use strict';
  const R = globalThis.WN.R;
  const p = new THREE.Vector3(), ankle = new THREE.Vector3(), from = new THREE.Vector3(), to = new THREE.Vector3();
  const delta = new THREE.Quaternion(), parentQ = new THREE.Quaternion(), worldQ = new THREE.Quaternion();
  const identity = new THREE.Quaternion();
  function create(root) {
    const legs = [];
    for (const side of ['L', 'R']) {
      const thigh = root.getObjectByName('thigh' + side), shin = root.getObjectByName('shin' + side), foot = root.getObjectByName('foot' + side);
      if (thigh && shin && foot) legs.push({ thigh, shin, foot, target: new THREE.Vector3(), locked: false, lastY: null, ankleQ: new THREE.Quaternion() });
    }
    return { root, legs, contacts: 0, maxCorrection: 0 };
  }
  function reset(rig) {
    for (const l of rig?.legs ?? []) { l.locked = false; l.lastY = null; }
  }
  function update(rig, dt, speed) {
    if (!rig?.legs.length) return;
    rig.root.updateWorldMatrix(true, true);
    rig.contacts = 0; rig.maxCorrection = 0;
    for (const l of rig.legs) {
      l.foot.getWorldPosition(ankle);
      const ground = WN.Terrain.height(ankle.x, ankle.z), height = ankle.y - ground;
      const rising = l.lastY != null && ankle.y - l.lastY > .008;
      l.lastY = ankle.y;
      const stretch = l.locked ? Math.hypot(ankle.x - l.target.x, ankle.z - l.target.z) : 0;
      if (l.locked && ((height > .19 && rising) || stretch > .28 || height < -.24)) l.locked = false;
      if (!l.locked && height < .135 && !rising) {
        l.locked = true; l.target.set(ankle.x, ground + .087, ankle.z);
      }
      if (!l.locked) continue;
      // Avoid freezing a running foot in the air after a sudden height change.
      l.target.y = WN.Terrain.height(l.target.x, l.target.z) + .087;
      const correction = ankle.distanceTo(l.target);
      if (correction > .34) { l.locked = false; continue; }
      l.foot.getWorldQuaternion(l.ankleQ);
      rig.contacts++; rig.maxCorrection = Math.max(rig.maxCorrection, correction);
      const weight = Math.min(1, dt * 24) * (speed > 5 ? .7 : 1);
      // Three small passes prevent knee snaps when crossing uneven snow.
      for (let pass = 0; pass < 3; pass++) for (const joint of [l.shin, l.thigh]) {
        joint.getWorldPosition(p); l.foot.getWorldPosition(ankle);
        from.copy(ankle).sub(p).normalize(); to.copy(l.target).sub(p).normalize();
        delta.setFromUnitVectors(from, to);
        const angle = 2 * Math.acos(Math.min(1, Math.abs(delta.w)));
        delta.slerp(identity, 1 - weight * Math.min(1, .16 / Math.max(angle, .0001)));
        joint.getWorldQuaternion(worldQ); joint.parent.getWorldQuaternion(parentQ);
        joint.quaternion.copy(parentQ.invert().multiply(delta).multiply(worldQ));
        joint.updateWorldMatrix(false, true);
      }
      // Keep the animated sole orientation while changing ankle position.
      l.foot.parent.getWorldQuaternion(parentQ);
      l.foot.quaternion.copy(parentQ.invert().multiply(l.ankleQ));
      l.foot.updateWorldMatrix(false, true);
    }
  }
  R.footPlacement = { create, update, reset };
})();
