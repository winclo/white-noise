# R14 蒙皮权重平滑（关节边界走形修复）：对 rigged GLB 再加工
# 用法：Blender --background --python blender-enemy-resmooth.py -- <rigged.glb> <out.glb>
# 顶点组多轮平滑 + 归一化；几何/骨骼/动画原样保留（export_apply=False 保蒙皮）
import bpy, sys

argv = sys.argv[sys.argv.index('--') + 1:]
SRC, DST = argv[0], argv[1]

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)

meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
armatures = [o for o in bpy.context.scene.objects if o.type == 'ARMATURE']
assert meshes and armatures, f'mesh/armature missing: {len(meshes)}/{len(armatures)}'

ITERS = 8
for obj in meshes:
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    n_groups = len(obj.vertex_groups)
    bpy.ops.object.mode_set(mode='WEIGHT_PAINT')
    for _ in range(ITERS):
        bpy.ops.object.vertex_group_smooth(group_select_mode='ALL', factor=0.5,
                                           repeat=1, expand=0.0)
    bpy.ops.object.mode_set(mode='OBJECT')
    # 手动归一化（5.2 的 vertex_group_normalize_all 上下文 poll 不可靠）
    nrm = 0
    for v in obj.data.vertices:
        tot = sum(g.weight for g in v.groups)
        if tot > 1e-6 and abs(tot - 1.0) > 1e-4:
            for g in v.groups:
                g.weight /= tot
            nrm += 1
    print(f'RESNORM {obj.name}: normalized={nrm}')
    print(f'RESMOOTH {obj.name}: groups={n_groups} iters={ITERS}')

# 动画是 scene 级资源（importer 建 NLA/Action），导出时一并带出
bpy.ops.export_scene.gltf(filepath=DST, export_format='GLB',
                          export_apply=False, export_image_format='JPEG',
                          export_animations=True, export_skins=True)
print('RESMOOTH_DONE', DST)
