import os
# White Noise R10 — Hunyuan GLB 优化管线
# 1.5M tris AI 原始输出 → 减面 + PBR 材质 → 游戏 GLB (~5MB)
import bpy, math, os

bpy.ops.wm.read_factory_settings(use_empty=True)

# ===== 导入原始混元 GLB =====
src = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'hunyuan-raw.glb')
bpy.ops.import_scene.gltf(filepath=src)

# 找到导入的 mesh 对象
mesh_objs = [o for o in bpy.context.scene.objects if o.type == 'MESH']
print(f'Imported {len(mesh_objs)} mesh objects')
total_tris = sum(sum(len(p.vertices)-2 for p in o.data.polygons) for o in mesh_objs)
print(f'Total tris before: {total_tris}')

# ===== 1. 合并所有 mesh 为一个 =====
bpy.ops.object.select_all(action='DESELECT')
for o in mesh_objs: o.select_set(True)
bpy.context.view_layer.objects.active = mesh_objs[0]
bpy.ops.object.join()
merged = bpy.context.active_object
merged.name = 'WN_Rifle_Hero'

# ===== 2. 清理重复顶点 =====
bpy.ops.object.editmode_toggle()
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.mesh.remove_doubles(threshold=0.0001)
bpy.ops.mesh.normals_make_consistent()
bpy.ops.object.editmode_toggle()

# ===== 3. Decimate 减面到 ~50k =====
cur = sum(len(p.vertices)-2 for p in merged.data.polygons)
target = 50000
ratio = min(1.0, target / max(1, cur))
print(f'Decimate ratio: {ratio:.3f} ({cur} → ~{int(cur*ratio)})')

dec = merged.modifiers.new('Decimate', 'DECIMATE')
dec.ratio = ratio
dec.use_collapse_triangulate = True
bpy.ops.object.modifier_apply(modifier='Decimate')
after = sum(len(p.vertices)-2 for p in merged.data.polygons)
print(f'Tris after decimate: {after}')

# ===== 4. PBR 材质 =====
# 清除旧材质
merged.data.materials.clear()

# 主材质：深灰金属（枪身）
m_main = bpy.data.materials.new('GunMetal')
m_main.use_nodes = True
bsdf = m_main.node_tree.nodes.get('Principled BSDF')
bsdf.inputs['Base Color'].default_value = (0.12, 0.13, 0.14, 1)
bsdf.inputs['Metallic'].default_value = 0.75
bsdf.inputs['Roughness'].default_value = 0.38

# 辅材质：聚合物（握把/护木区域）
m_poly = bpy.data.materials.new('Polymer_Grip')
m_poly.use_nodes = True
bsdf2 = m_poly.node_tree.nodes.get('Principled BSDF')
bsdf2.inputs['Base Color'].default_value = (0.04, 0.042, 0.045, 1)
bsdf2.inputs['Metallic'].default_value = 0.0
bsdf2.inputs['Roughness'].default_value = 0.68

merged.data.materials.append(m_main)
merged.data.materials.append(m_poly)

# 按顶点高度分配材质：下半部分（握把/弹匣区）用 polymer，上半部分用 metal
for p in merged.data.polygons:
    z_center = sum(merged.data.vertices[v].co.z for v in p.vertices) / len(p.vertices)
    if z_center < -0.05:
        p.material_index = 1  # polymer
    else:
        p.material_index = 0  # metal

# ===== 5. 旋转（Blender Z-up → GLTF Y-up 已由导出器处理，但确认朝向）=====
# 混元输出可能没有正确的朝向——检查 bounding box
bbox = [merged.matrix_world @ __import__('mathutils').Vector(c) for c in merged.bound_box]
xs = [v.x for v in bbox]; ys = [v.y for v in bbox]; zs = [v.z for v in bbox]
dx = max(xs) - min(xs); dy = max(ys) - min(ys); dz = max(zs) - min(zs)
print(f'BBox: {dx:.3f} × {dy:.3f} × {dz:.3f}')
# 最长轴应该是枪管方向。如果最长轴是 Z（垂直），旋转使枪水平
if dz > dx and dz > dy:
    print('Weapon is vertical — rotating to horizontal')
    merged.rotation_euler.x = math.pi / 2
    bpy.ops.object.transform_apply(rotation=True)
elif dy > dx and dy > dz:
    print('Weapon along Y — rotating to X')
    merged.rotation_euler.z = math.pi / 2
    bpy.ops.object.transform_apply(rotation=True)

# ===== 6. 设原点到握把区（枪身后方 1/4 处）=====
bbox2 = [merged.matrix_world @ __import__('mathutils').Vector(c) for c in merged.bound_box]
xs2 = [v.x for v in bbox2]; zs2 = [v.z for v in bbox2]
min_x, max_x = min(xs2), max(xs2)
origin_x = min_x + (max_x - min_x) * 0.25  # 25% 从后方
merged.data.transform(
    __import__('mathutils').Matrix.Translation((-origin_x, 0, 0))
)

# ===== 7. 导出优化 GLB =====
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'wn-hero-rifle.glb')
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB',
                           export_apply=True, export_normals=True)
file_size = os.path.getsize(out)
print(f'EXPORTED: {out} ({file_size / 1024 / 1024:.1f} MB)')
print(f'Final tris: {after}')
