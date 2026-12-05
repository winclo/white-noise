import os
# White Noise R10 — Hero Weapon: AR-style Tactical Rifle
# Blender 5.2 headless script → GLB export
# Usage: blender --background --python wn-weapon.py
import bpy, bmesh, math, os
from mathutils import Vector, Euler

# ---- 清场 ----
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

# ---- helpers ----
def new_box(name, sx, sy, sz, x=0, y=0, z=0, rx=0, ry=0, rz=0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x, y, z),
                                     rotation=(rx, ry, rz))
    o = bpy.context.active_object
    o.name = name
    o.scale = (sx, sy, sz)
    bpy.ops.object.transform_apply(scale=True)
    return o

def new_cyl(name, r, h, x=0, y=0, z=0, rx=0, ry=0, rz=0, verts=16):
    bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=h, vertices=verts,
                                         location=(x, y, z), rotation=(rx, ry, rz))
    o = bpy.context.active_object
    o.name = name
    return o

def bevel(obj, width=0.003, segments=2):
    mod = obj.modifiers.new('Bevel', 'BEVEL')
    mod.width = width
    mod.segments = segments
    mod.limit_method = 'ANGLE'
    mod.angle_limit = math.radians(40)

def shade_smooth(obj):
    for p in obj.data.polygons: p.use_smooth = True

# ---- materials ----
def mk_mat(name, color, metallic, roughness):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value = (*color, 1)
    bsdf.inputs['Metallic'].default_value = metallic
    bsdf.inputs['Roughness'].default_value = roughness
    return m

MAT_METAL   = mk_mat('Metal_Dark',   (0.08, 0.085, 0.09), 0.85, 0.38)
MAT_METAL_B = mk_mat('Metal_Bare',   (0.35, 0.36, 0.38),  0.90, 0.28)
MAT_POLYMER = mk_mat('Polymer_Black',(0.045, 0.048, 0.05),0.0, 0.68)
MAT_POLYMER_T=(mk_mat('Polymer_Tan', (0.42, 0.38, 0.30),  0.0, 0.75))
MAT_RUBBER  = mk_mat('Rubber',       (0.03, 0.03, 0.032), 0.0, 0.92)
MAT_GLASS   = mk_mat('Glass',        (0.6, 0.75, 0.85),   0.0, 0.15)

# ---- dimensions (meters, -Z forward = muzzle direction) ----
# origin at pistol grip center
RX, RY, RZ = 0.032, 0.075, 0.22       # upper receiver

parts = []

# ===== Upper Receiver =====
ur = new_box('upper_receiver', RX*2, 0.035, RZ, 0, 0.035, -0.02)
bevel(ur, 0.004); parts.append(ur)

# top rail (picatinny base)
rail = new_box('top_rail', 0.028, 0.008, RZ*0.9, 0, 0.058, -0.02)
bevel(rail, 0.001); parts.append(rail)
# rail slots (simplified: small notches)
for i in range(9):
    sz = -0.02 - RZ*0.38 + i * (RZ*0.76/8)
    slot = new_box(f'rail_slot_{i}', 0.030, 0.003, 0.008, 0, 0.059, sz)
    parts.append(slot)

# ===== Lower Receiver =====
lr = new_box('lower_receiver', RX*1.8, 0.065, 0.14, 0, -0.025, 0.03)
bevel(lr, 0.005); parts.append(lr)

# mag well
magwell = new_box('magwell', RX*1.6, 0.038, 0.055, 0, -0.035, 0.055)
bevel(magwell, 0.003); parts.append(magwell)

# trigger guard (torus segment approximation via thin box frame)
tg = new_box('trigger_guard', 0.012, 0.008, 0.075, 0, -0.035, 0.075)
bevel(tg, 0.002); parts.append(tg)

# trigger
trig = new_box('trigger', 0.008, 0.006, 0.03, 0, -0.028, 0.062)
parts.append(trig)

# ===== Pistol Grip =====
grip = new_box('pistol_grip', 0.028, 0.035, 0.11, 0, -0.038, 0.12,
                rx=0.32)
bevel(grip, 0.006)
# grip texture (subdivision + displace approximation)
parts.append(grip)
grip_cap = new_box('grip_cap', 0.030, 0.038, 0.008, 0, -0.043, 0.170, rx=0.32)
parts.append(grip_cap)

# ===== Magazine (PMAG style, slight curve) =====
mag = new_box('magazine', 0.028, 0.052, 0.16, 0, -0.036, 0.135, rx=0.12)
bevel(mag, 0.008)
# mag ribs
for i in range(4):
    rib = new_box(f'mag_rib_{i}', 0.030, 0.004, 0.030, 0, -0.036, 0.085 + i*0.035, rx=0.12)
    parts.append(rib)
parts.append(mag)
mag_base = new_box('mag_base', 0.032, 0.056, 0.012, 0, -0.038, 0.208, rx=0.12)
parts.append(mag_base)

# ===== Handguard (M-LOK octagonal) =====
bpy.ops.mesh.primitive_cylinder_add(radius=0.024, depth=0.28, vertices=8,
                                     location=(0, 0.035, -0.22),
                                     rotation=(math.pi/2, 0, math.pi/8))
hg = bpy.context.active_object
hg.name = 'handguard'
bevel(hg, 0.003)
shade_smooth(hg)
parts.append(hg)

# M-LOK slots (side + bottom)
for side in [-1, 1]:
    for i in range(4):
        sz = -0.13 - i * 0.055
        slot = new_box(f'mlok_{side}_{i}', 0.004, 0.012, 0.032,
                       side * 0.023, 0.035, sz)
        parts.append(slot)
for i in range(3):
    sz = -0.14 - i * 0.055
    slot = new_box(f'mlok_b_{i}', 0.014, 0.012, 0.032, 0, 0.035 - 0.024, sz)
    parts.append(slot)

# ===== Barrel =====
barrel = new_cyl('barrel', 0.009, 0.14, 0, 0.035, -0.42,
                  rx=math.pi/2, verts=12)
parts.append(barrel)

# ===== Muzzle Device (birdcage) =====
muzzle = new_cyl('muzzle_device', 0.011, 0.055, 0, 0.035, -0.51,
                  rx=math.pi/2, verts=12)
parts.append(muzzle)
# muzzle cuts (simplified: small boxes subtracted — approximated by dark boxes)
for i in range(3):
    cut = new_box(f'muzzle_cut_{i}', 0.024, 0.004, 0.012, 0, 0.035, -0.50 + i*0.016)
    parts.append(cut)

# ===== Gas Block + Front Sight =====
gas_block = new_box('gas_block', 0.018, 0.02, 0.025, 0, 0.038, -0.35)
bevel(gas_block, 0.002); parts.append(gas_block)

# ===== Stock (Collapsible) =====
stock_tube = new_cyl('stock_tube', 0.016, 0.12, 0, 0.030, 0.15,
                      rx=math.pi/2, verts=10)
parts.append(stock_tube)
stock_body = new_box('stock_body', 0.032, 0.05, 0.10, 0, 0.030, 0.22)
bevel(stock_body, 0.006); parts.append(stock_body)
stock_pad = new_box('stock_pad', 0.036, 0.014, 0.11, 0, 0.030, 0.275)
bevel(stock_pad, 0.003); parts.append(stock_pad)
stock_cheek = new_box('stock_cheek', 0.030, 0.014, 0.06, 0, 0.058, 0.20)
parts.append(stock_cheek)

# ===== Charging Handle =====
chg = new_box('charging_handle', 0.035, 0.008, 0.03, 0, 0.052, 0.08)
parts.append(chg)

# ===== Ejection Port (dark inset on right side) =====
eject = new_box('ejection_port', 0.002, 0.025, 0.055, RX*0.96, 0.028, -0.01)
parts.append(eject)

# ===== Optic (Compact Red Dot) =====
optic_base = new_box('optic_base', 0.032, 0.024, 0.012, 0, 0.062, -0.06)
bevel(optic_base, 0.002); parts.append(optic_base)
optic_body = new_cyl('optic_body', 0.017, 0.045, 0, 0.078, -0.06,
                      rx=math.pi/2, verts=12)
parts.append(optic_body)
optic_lens = new_cyl('optic_lens', 0.015, 0.003, 0, 0.078, -0.083,
                      rx=math.pi/2, verts=12)
lens_mat = MAT_GLASS
optic_lens.data.materials.append(lens_mat)
parts.append(optic_lens)

# ===== Weapon Light (side mount) =====
wlight = new_cyl('weapon_light', 0.012, 0.055, 0.028, 0.048, -0.16,
                  rx=math.pi/2, verts=10)
parts.append(wlight)
wlight_head = new_cyl('wlight_head', 0.014, 0.012, 0.028, 0.048, -0.19,
                       rx=math.pi/2, verts=10)
parts.append(wlight_head)

# ===== Front Sight (flip-up post) =====
fs_base = new_box('fs_base', 0.012, 0.012, 0.008, 0, 0.062, -0.33)
parts.append(fs_base)
fs_post = new_box('fs_post', 0.003, 0.015, 0.003, 0, 0.070, -0.33)
parts.append(fs_post)

# ===== Rear Sight (flip-up) =====
rs_base = new_box('rs_base', 0.016, 0.010, 0.008, 0, 0.062, 0.075)
parts.append(rs_base)
rs_aper = new_box('rs_aperture', 0.012, 0.008, 0.006, 0, 0.068, 0.075)
parts.append(rs_aper)

# ===== 赋材质 =====
metal_parts = ['upper_receiver', 'lower_receiver', 'top_rail', 'barrel',
               'muzzle_device', 'gas_block', 'charging_handle', 'optic_base',
               'magwell', 'stock_tube', 'ejection_port', 'fs_post', 'rs_aper']
polymer_parts = ['handguard', 'stock_body', 'stock_cheek', 'magazine',
                 'mag_base', 'pistol_grip', 'grip_cap']
rubber_parts = ['stock_pad', 'trigger', 'trigger_guard']
tan_parts = []

for p in parts:
    if not p: continue
    if p.name in metal_parts:
        p.data.materials.append(MAT_METAL)
    elif p.name in polymer_parts:
        p.data.materials.append(MAT_POLYMER)
    elif p.name in rubber_parts:
        p.data.materials.append(MAT_RUBBER)
    elif 'mlok' in p.name or 'rail_slot' in p.name:
        p.data.materials.append(MAT_POLYMER)
    elif 'mag_rib' in p.name:
        p.data.materials.append(MAT_POLYMER)
    elif 'optic' in p.name and 'lens' not in p.name:
        p.data.materials.append(MAT_METAL)
    elif 'wlight' in p.name:
        p.data.materials.append(MAT_METAL_B)
    elif 'muzzle_cut' in p.name:
        p.data.materials.append(MAT_METAL)
    elif 'fs_base' in p.name or 'rs_base' in p.name:
        p.data.materials.append(MAT_POLYMER)
    else:
        p.data.materials.append(MAT_METAL)

# ===== Bevel all (uniform quality pass) =====
for p in parts:
    if p and not any(m.type == 'BEVEL' for m in p.modifiers):
        bevel(p, 0.002, 2)

# ===== Join all into one mesh =====
bpy.ops.object.select_all(action='DESELECT')
for p in parts:
    if p: p.select_set(True)
bpy.context.view_layer.objects.active = parts[0]
bpy.ops.object.join()
rifle = bpy.context.active_object
rifle.name = 'WN_Rifle'

# ===== Smooth + Auto Smooth =====
shade_smooth(rifle)

# ===== Origin: set to grip area, weapon pointing -Z =====
rifle.location = (0, 0, 0)

# ===== Export GLB =====
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'wn-ar7-rifle.glb')
os.makedirs(os.path.dirname(out), exist_ok=True)
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB',
                           export_apply=True, export_texcoords=False,
                           export_normals=True, 
                           export_materials='EXPORT')
print(f'EXPORTED: {out}')
print(f'Objects: {len(parts)}, Triangles: ~{sum(len(p.data.polygons) * 2 for p in parts if p)}')
