import os
# White Noise R10 — Hero Enemy: Cold-Weather Tactical Hostile
# Blender 5.2 headless → GLB
import bpy, math, os

bpy.ops.wm.read_factory_settings(use_empty=True)

def new_box(name, sx, sy, sz, x=0, y=0, z=0, rx=0, ry=0, rz=0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x,y,z), rotation=(rx,ry,rz))
    o = bpy.context.active_object; o.name = name; o.scale = (sx,sy,sz)
    bpy.ops.object.transform_apply(scale=True)
    return o

def new_sph(name, r, x=0, y=0, z=0, sx=1, sy=1, sz=1, seg=12, ring=8):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=r, segments=seg, ring_count=ring, location=(x,y,z))
    o = bpy.context.active_object; o.name = name; o.scale = (sx,sy,sz)
    bpy.ops.object.transform_apply(scale=True)
    return o

def new_cyl(name, r1, r2, h, x=0, y=0, z=0, rx=0, verts=10):
    bpy.ops.mesh.primitive_cylinder_add(radius=r1, depth=h, vertices=verts, location=(x,y,z), rotation=(rx,0,0))
    o = bpy.context.active_object; o.name = name
    return o

def bev(obj, w=0.008, seg=2):
    mod = obj.modifiers.new('BVL','BEVEL'); mod.width=w; mod.segments=seg; mod.limit_method='ANGLE'; mod.angle_limit=math.radians(45)

def smooth(obj):
    for p in obj.data.polygons: p.use_smooth = True

def mk_mat(name, c, met, rgh):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value = (*c, 1)
    b.inputs['Metallic'].default_value = met
    b.inputs['Roughness'].default_value = rgh
    return m

# --- materials ---
M_SNOW   = mk_mat('Snow_Camo',    (0.62, 0.63, 0.60), 0.0, 0.85)
M_SNOW_D = mk_mat('Snow_Camo_D',  (0.30, 0.31, 0.30), 0.0, 0.85)
M_ARMOR  = mk_mat('Armor_Black',  (0.06, 0.06, 0.065),0.3, 0.45)
M_GEAR   = mk_mat('Gear_Tan',     (0.28, 0.26, 0.22), 0.0, 0.80)
M_SKIN   = mk_mat('Skin',         (0.45, 0.35, 0.28), 0.0, 0.60)
M_METAL  = mk_mat('Gunmetal',     (0.08, 0.08, 0.09), 0.85, 0.35)
M_VISOR  = mk_mat('Visor',        (0.15, 0.20, 0.25), 0.8, 0.15)
M_FLEECE = mk_mat('Fleece_White', (0.70, 0.70, 0.68), 0.0, 0.92)
M_BOOT   = mk_mat('Boot',         (0.05, 0.05, 0.05), 0.0, 0.70)
M_ACCENT = mk_mat('Accent_Red',   (0.65, 0.10, 0.08), 0.0, 0.50)

parts = []
def add(o): parts.append(o); return o

# ===== SCALE: ~1.85m tall, origin at feet =====

# --- boots ---
for sx in [-1, 1]:
    boot = add(new_box(f'boot_{sx}', 0.11, 0.28, 0.12, sx*0.11, 0, 0.06))
    bev(boot, 0.02)
    sole = add(new_box(f'sole_{sx}', 0.12, 0.29, 0.03, sx*0.11, 0, 0.015))
# --- shin guards ---
for sx in [-1, 1]:
    shin = add(new_box(f'shin_{sx}', 0.09, 0.24, 0.30, sx*0.11, 0, 0.27))
    bev(shin, 0.015)
# --- combat pants (upper legs) ---
for sx in [-1, 1]:
    pant = add(new_box(f'pant_{sx}', 0.12, 0.14, 0.28, sx*0.10, 0, 0.56))
    bev(pant, 0.02)
# --- knee pads ---
for sx in [-1, 1]:
    knee = add(new_box(f'knee_{sx}', 0.10, 0.05, 0.11, sx*0.11, 0, 0.44))
    bev(knee, 0.015)

# --- belt ---
belt = add(new_box('belt', 0.28, 0.18, 0.05, 0, 0, 0.72))
bev(belt, 0.01)
# belt pouches
for px in [-0.14, 0.14]:
    pouch = add(new_box(f'belt_pouch_{px}', 0.06, 0.10, 0.07, px, -0.08, 0.72))
    bev(pouch, 0.008)

# --- torso: snow camo jacket ---
torso = add(new_box('torso', 0.36, 0.22, 0.38, 0, 0, 0.96))
bev(torso, 0.03)
smooth(torso)
# jacket hood/collar
collar = add(new_box('collar', 0.18, 0.16, 0.07, 0, -0.02, 1.17))
bev(collar, 0.015)

# --- body armor plate carrier ---
carrier = add(new_box('carrier', 0.30, 0.10, 0.30, 0, -0.04, 0.98))
bev(carrier, 0.012)
# K-7 ID plate
id_plate = add(new_box('id_plate', 0.10, 0.01, 0.07, 0, -0.095, 1.02))
# chest rig pouches ×3
for i, px in enumerate([-0.09, 0, 0.09]):
    pouch = add(new_box(f'chest_pouch_{i}', 0.075, 0.05, 0.10, px, -0.08, 0.90))
    bev(pouch, 0.008)

# --- backpack ---
bp = add(new_box('backpack', 0.24, 0.14, 0.32, 0, 0.12, 0.98))
bev(bp, 0.025)
# antenna
ant = add(new_cyl('antenna', 0.005, 0.005, 0.22, 0.09, 0.14, 1.22))
# --- shoulders/arms ---
for sx in [-1, 1]:
    shoulder = add(new_box(f'shoulder_{sx}', 0.11, 0.14, 0.16, sx*0.20, 0, 1.08))
    bev(shoulder, 0.02)
    upper_arm = add(new_box(f'uarm_{sx}', 0.08, 0.09, 0.16, sx*0.21, 0.01, 0.94))
    bev(upper_arm, 0.015)
    lower_arm = add(new_box(f'larm_{sx}', 0.07, 0.08, 0.16, sx*0.19, -0.04, 0.78, rx=0.3))
    bev(lower_arm, 0.015)
    glove = add(new_box(f'glove_{sx}', 0.07, 0.08, 0.09, sx*0.15, -0.08, 0.64, rx=0.3))
    bev(glove, 0.01)

# --- head + helmet ---
neck = add(new_cyl('neck', 0.045, 0.045, 0.06, 0, 0, 1.19))
head = add(new_sph('head', 0.09, 0, 0, 1.26, sx=0.88, sy=0.92, sz=1.0))
smooth(head)
# balaclava
bala = add(new_sph('balaclava', 0.085, 0, -0.005, 1.24, sx=0.85, sy=0.88, sz=0.75))
smooth(bala)
# helmet (larger sphere, slightly above)
helmet = add(new_sph('helmet', 0.105, 0, 0, 1.29, sx=0.95, sy=1.0, sz=0.82))
smooth(helmet)
# helmet brim
brim = add(new_box('helmet_brim', 0.20, 0.22, 0.02, 0, 0, 1.30))
bev(brim, 0.008)
# NVG mount (front)
nvg = add(new_box('nvg_mount', 0.04, 0.03, 0.035, 0, -0.10, 1.32))
bev(nvg, 0.005)
# visor/goggles
visor = add(new_box('visor', 0.14, 0.04, 0.05, 0, -0.085, 1.27))
bev(visor, 0.008)

# --- weapon (simplified AR held across chest) ---
wpn_body = add(new_box('wpn_body', 0.035, 0.05, 0.35, 0.08, -0.12, 0.92, rx=0.15, rz=-0.15))
wpn_barrel = add(new_cyl('wpn_barrel', 0.008, 0.20, 0.14, -0.16, 0.82, rx=math.pi/2 - 0.15))
wpn_mag = add(new_box('wpn_mag', 0.025, 0.04, 0.12, 0.06, -0.13, 0.80, rx=0.15, rz=-0.15))
wpn_stock = add(new_box('wpn_stock', 0.03, 0.04, 0.14, 0.03, -0.04, 0.98, rx=0.15, rz=-0.15))
wpn_optic = add(new_box('wpn_optic', 0.025, 0.03, 0.06, 0.08, -0.10, 1.02, rx=0.15, rz=-0.15))

# --- materials assignment ---
snow_parts = ['torso', 'collar', 'uarm_1', 'larm_1', 'pant_1', 'shoulder_1']
armor_parts = ['carrier', 'shoulder_-1', 'knee_-1', 'knee_1', 'shin_-1', 'shin_1',
               'id_plate', 'nvg_mount', 'helmet', 'helmet_brim', 'visor',
               'belt_pouch_-0.14', 'belt_pouch_0.14', 'chest_pouch_0', 'chest_pouch_1', 'chest_pouch_2']
gear_parts = ['belt', 'bp', 'backpack', 'antenna', 'glove_-1', 'glove_1',
              'uarm_-1', 'larm_-1', 'pant_-1']
metal_parts = ['wpn_body', 'wpn_barrel', 'wpn_mag', 'wpn_stock', 'wpn_optic']
boot_parts = ['boot_1', 'boot_-1', 'sole_1', 'sole_-1', 'boot'] # simplified

for p in parts:
    if not p: continue
    n = p.name
    if n in snow_parts or 'collar' in n:
        p.data.materials.append(M_SNOW)
    elif n in armor_parts or 'helmet' in n or 'visor' in n or 'balaclava' in n or 'nvg' in n or 'shin' in n or 'knee' in n or 'carrier' in n or 'id_plate' in n:
        if 'visor' in n: p.data.materials.append(M_VISOR)
        elif 'id_plate' in n: p.data.materials.append(M_ACCENT)
        else: p.data.materials.append(M_ARMOR)
    elif n in gear_parts:
        p.data.materials.append(M_GEAR)
    elif n in metal_parts:
        p.data.materials.append(M_METAL)
    elif 'boot' in n or 'sole' in n:
        p.data.materials.append(M_BOOT)
    elif 'neck' in n or 'head' in n:
        p.data.materials.append(M_SKIN)
    elif 'fleece' in n:
        p.data.materials.append(M_FLEECE)
    elif 'snow' in n or 'pant_1' in n or 'torso' in n:
        p.data.materials.append(M_SNOW)
    else:
        p.data.materials.append(M_SNOW_D)

# --- bevel all ---
for p in parts:
    if p: bev(p, 0.005, 2)

# --- join ---
bpy.ops.object.select_all(action='DESELECT')
for p in parts:
    if p: p.select_set(True)
bpy.context.view_layer.objects.active = parts[0]
bpy.ops.object.join()
char = bpy.context.active_object
char.name = 'WN_Sentinel'

# --- smooth ---
for p in char.data.polygons: p.use_smooth = True

# --- export ---
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'wn-k7-sentinel.glb')
os.makedirs(os.path.dirname(out), exist_ok=True)
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_apply=True,
                           export_normals=True, export_materials='EXPORT')
print(f'EXPORTED: {out}')
