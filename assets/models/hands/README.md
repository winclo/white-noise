# Winter glove — original project asset

`winter-glove.glb` is generated from the authored source `build-glove.py`. It contains no downloaded model, texture or motion capture. Left and right instances share the design and have separate skeletons.

## Rebuild

```sh
/Applications/Blender.app/Contents/MacOS/Blender -b -t 2 --python assets/models/hands/build-glove.py
```

Verified with Blender 5.2. The R29 export uses metres, 16 joints (wrist root plus three per digit), a one-second `Grasp` clip, 34,800 triangles per hand, and woven/leather material regions. The source defines unequal digit lengths, separated finger webs, a rounded thumb and thenar pad, thumb opposition, continuous voxel-unioned skin, heat weights and a rigid wrist cuff. R29 narrows the palm, reduces palm depth and thumb-root bulk, and models broader knuckles with shallow flexion creases. Palm length is extended by 23 mm above the wrist to avoid a short, square palm and unreachable trigger. Reinforcement and fine stitches use the skin's UVs and bump map; they cannot detach as separate meshes during flexion. The build repairs isolated missing heat weights only from nearby solved skin and rejects large missing regions; this export repaired eight vertices.

The runtime in `src/render/firstPersonArms.js` supplies the fabric material, weapon-specific contacts, independent trigger index, fixed upper/forearm lengths and reload poses. Forearm roll follows the hand, with a closed sleeve seam. `tools/viewmodel-studio.mjs` shows actual runtime meshes from both sides; `tools/first-person-accept.mjs` records in-game views and reload videos and checks sleeve seam closure and cuff cross-section area.

This is an original procedural asset with manually calibrated poses. It is not a scanned hand or a claim of AAA character-art quality; sculpt detail, fabric wear and some close-up deformation still need further art work.
