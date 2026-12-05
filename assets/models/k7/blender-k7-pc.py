import os
# White Noise R10 — K-7 Entrance + Power Core
# Blender 5.2 headless → 2 separate GLBs
import bpy, math, os

def clear(): bpy.ops.wm.read_factory_settings(use_empty=True)

def box(name, sx, sy, sz, x=0, y=0, z=0, rx=0, ry=0, rz=0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x,y,z), rotation=(rx,ry,rz))
    o = bpy.context.active_object; o.name=name; o.scale=(sx,sy,sz)
    bpy.ops.object.transform_apply(scale=True); return o

def cyl(name, r, h, x=0, y=0, z=0, rx=0, verts=12, rz=0):
    bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=h, vertices=verts, location=(x,y,z), rotation=(rx,0,rz))
    o = bpy.context.active_object; o.name=name; return o

def bev(o, w=0.008, seg=2):
    m = o.modifiers.new('BVL','BEVEL'); m.width=w; m.segments=seg; m.limit_method='ANGLE'; m.angle_limit=math.radians(45)

def mk(name, c, met, rgh):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value = (*c,1)
    b.inputs['Metallic'].default_value = met
    b.inputs['Roughness'].default_value = rgh
    return m

# ==========================================
# PART 1: K-7 Main Entrance
# ==========================================
clear()
M_CONC = mk('Concrete', (0.50,0.49,0.47), 0.0, 0.90)
M_STEEL = mk('PaintedSteel', (0.20,0.22,0.25), 0.6, 0.50)
M_DOOR = mk('DoorSteel', (0.15,0.16,0.18), 0.7, 0.45)
M_DARK = mk('DarkSteel', (0.08,0.09,0.10), 0.7, 0.40)
M_HAZ = mk('Hazard_Y', (0.75,0.62,0.15), 0.0, 0.60)
M_SNOW = mk('Snow_Acc', (0.85,0.86,0.88), 0.0, 0.92)

parts = []
def add(o): parts.append(o); return o

# main structural frame (three-sided U)
add(box('frame_left', 0.8, 1.2, 5.5, -2.4, 0, 2.75))
add(box('frame_right', 0.8, 1.2, 5.5, 2.4, 0, 2.75))
add(box('frame_top', 5.6, 1.2, 0.8, 0, 0, 5.1))
# recessed walls
add(box('wall_left', 0.5, 0.8, 4.5, -3.0, -0.2, 2.25))
add(box('wall_right', 0.5, 0.8, 4.5, 3.0, -0.2, 2.25))
# blast doors (two panels, center split)
for sx in [-1, 1]:
    door = add(box(f'blast_door_{sx}', 1.7, 0.25, 4.2, sx*0.9, -0.1, 2.1))
    bev(door, 0.015)
    # door stiffeners
    for i in range(3):
        stiff = add(box(f'door_stiff_{sx}_{i}', 0.06, 0.32, 0.15, sx*0.9, -0.1, 0.8 + i*1.3))
# door rail/track
add(box('door_rail', 5.2, 0.4, 0.15, 0, -0.28, 4.3))
# door actuator (top center hydraulic)
act = add(box('actuator', 0.4, 0.5, 0.5, 0, -0.15, 4.7)); bev(act, 0.01)
add(cyl('actuator_arm', 0.05, 0.7, 0, -0.15, 4.35, rx=math.pi/2))
# locking mechanisms
for sx in [-1, 1]:
    lock = add(cyl(f'lock_{sx}', 0.06, 0.35, sx*1.7, -0.28, 2.1, rx=0))
# warning stripes on frame edges
for sx in [-1, 1]:
    stripe = add(box(f'hazard_{sx}', 0.1, 1.25, 5.4, sx*2.4, 0.62, 2.7))
# service panels
for i in range(2):
    add(box(f'service_{i}', 0.08, 0.6, 0.8, -2.9 + i*0.3, 0.4, 0.9))
# conduit (top)
for cz in [4.8, 4.95]:
    add(cyl(f'conduit_{cz}', 0.04, 5.2, 0, 0.5, cz, rx=0, verts=8))
# overhead structure
add(box('overhead', 6.0, 1.5, 0.3, 0, 0, 5.7))
# floor threshold
add(box('threshold', 5.0, 1.0, 0.1, 0, -0.1, 0.05))
# snow accumulation (top + ledges)
add(box('snow_top', 5.4, 1.1, 0.15, 0, 0.15, 5.55))
add(box('snow_ledge_l', 0.3, 0.7, 0.08, -2.7, 0.5, 4.35))
add(box('snow_ledge_r', 0.3, 0.7, 0.08, 2.7, 0.5, 4.35))
# K-7 sign plate (on left frame face)
add(box('k7_sign', 0.06, 1.8, 2.2, -3.02, 0, 3.8))
# ventilation grate
add(box('vent_grate', 0.8, 0.06, 0.5, 2.0, 0.65, 4.75))

for p in parts:
    n = p.name
    if 'hazard' in n: p.data.materials.append(M_HAZ)
    elif 'snow' in n: p.data.materials.append(M_SNOW)
    elif 'door' in n or 'blast' in n: p.data.materials.append(M_DOOR)
    elif 'frame' in n or 'wall' in n or 'overhead' in n or 'threshold' in n or 'k7_sign' in n: p.data.materials.append(M_CONC)
    elif 'actuator' in n or 'lock' in n or 'conduit' in n: p.data.materials.append(M_DARK)
    elif 'stiff' in n or 'rail' in n or 'service' in n or 'vent' in n: p.data.materials.append(M_STEEL)
    else: p.data.materials.append(M_STEEL)

bpy.ops.object.select_all(action='DESELECT')
for p in parts: p.select_set(True)
bpy.context.view_layer.objects.active = parts[0]
bpy.ops.object.join()
obj = bpy.context.active_object; obj.name = 'WN_K7_Entrance'

out = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'wn-k7-entrance.glb')
os.makedirs(os.path.dirname(out), exist_ok=True)
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_apply=True, export_normals=True)
print(f'EXPORTED: {out}')

# ==========================================
# PART 2: Power Core
# ==========================================
clear()
M_CORE = mk('CoreSteel', (0.30,0.32,0.35), 0.7, 0.40)
M_SEG = mk('Segment', (0.18,0.19,0.21), 0.5, 0.55)
M_PIPE = mk('Pipe_Dark', (0.10,0.11,0.12), 0.7, 0.45)
M_CABLE = mk('Cable', (0.05,0.05,0.05), 0.0, 0.80)
M_WARN = mk('Warning_Y', (0.70,0.58,0.14), 0.0, 0.60)
M_PLAT = mk('Platform', (0.35,0.36,0.38), 0.4, 0.70)
M_EMISS = mk('CoreGlow', (0.30,0.55,0.85), 0.0, 0.20)
M_FROST = mk('Frost', (0.80,0.82,0.85), 0.0, 0.90)

parts = []
# base platform (octagonal)
bpy.ops.mesh.primitive_cylinder_add(radius=2.8, depth=0.5, vertices=8, location=(0,0,0.25))
base = bpy.context.active_object; base.name='base'; parts.append(base)
bev(base, 0.02)

# main core cylinder (large, central)
core = cyl('core_main', 1.5, 3.5, 0, 0, 2.25, verts=16); parts.append(core)
bev(core, 0.03)
# core segments (rings)
for i, h in enumerate([1.2, 2.2, 3.2]):
    ring = cyl(f'seg_ring_{i}', 1.65, 0.15, 0, 0, h, verts=16)
    parts.append(ring)
# vertical pipes on core surface (6 around)
for i in range(6):
    ang = i * math.pi / 3
    px = math.cos(ang) * 1.58
    py = math.sin(ang) * 1.58
    pipe = cyl(f'core_pipe_{i}', 0.08, 3.3, px, py, 2.0)
    parts.append(pipe)
# emissive band (middle)
band = cyl('core_glow_band', 1.55, 0.18, 0, 0, 2.6, verts=16)
parts.append(band)
band.data.materials.append(M_EMISS)

# top cap
top = cyl('core_top', 1.7, 0.35, 0, 0, 4.15, verts=16); parts.append(top)
# top pipe cluster
for i in range(4):
    ang = i * math.pi / 2 + 0.4
    tp = cyl(f'top_pipe_{i}', 0.06, 0.7, math.cos(ang)*1.2, math.sin(ang)*1.2, 4.6)
    parts.append(tp)

# cooling pipes (external, large)
for i in range(2):
    sx = [-1, 1][i]
    cp = cyl(f'cool_pipe_{i}', 0.14, 3.5, sx*2.2, 0, 1.75)
    parts.append(cp)
    # pipe bends (elbow approximation)
    elbow = cyl(f'cool_elbow_{i}', 0.14, 0.8, sx*2.2, 0, 0.4, verts=10)
    parts.append(elbow)

# heavy cables (arc to sides)
for i in range(3):
    cz = 1.5 + i * 0.7
    cable = cyl(f'cable_{i}', 0.06, 4.0, 2.4, 0, cz, rx=0, rz=i*0.3)
    cable.rotation_euler.x = math.pi / 2
    parts.append(cable)

# maintenance ring (walkway)
ring = cyl('maint_ring', 2.5, 0.08, 0, 0, 1.0, verts=16)
parts.append(ring)
# ring railing posts
for i in range(8):
    ang = i * math.pi / 4
    rp = cyl(f'rail_post_{i}', 0.02, 0.7, math.cos(ang)*2.5, math.sin(ang)*2.5, 1.4)
    parts.append(rp)
# ring railing rail
for i in range(8):
    ang1 = i * math.pi / 4
    ang2 = (i+1) * math.pi / 4
    mid_x = math.cos((ang1+ang2)/2) * 2.5
    mid_z = math.sin((ang1+ang2)/2) * 2.5
    mx = math.cos((ang1+ang2)/2) * 2.5
    mz = math.sin((ang1+ang2)/2) * 2.5
    seg = add(box(f'rail_seg_{i}', 0.03, 1.9, 0.03, mx, mz, 1.75, rz=-(ang1+ang2)/2))

# service ladders (two, opposite sides)
for sx in [-1, 1]:
    ladder = add(box(f'ladder_{sx}', 0.5, 0.06, 2.5, sx*2.4, 0, 1.25))
    for i in range(6):
        rung = add(box(f'ladder_rung_{sx}_{i}', 0.42, 0.03, 0.03, sx*2.4, 0, 0.3 + i*0.42))

# pressure valves
for sx in [-1, 1]:
    valve_body = cyl(f'valve_{sx}', 0.12, 0.2, sx*1.9, 0, 3.0, verts=10)
    parts.append(valve_body)
    valve_wheel = cyl(f'valve_wheel_{sx}', 0.10, 0.03, sx*2.05, 0, 3.0, rx=math.pi/2, verts=10)
    parts.append(valve_wheel)
    valve_wheel.data.materials.append(M_WARN)

# junction units (electrical boxes on sides)
for sx in [-1, 1]:
    junc = add(box(f'junction_{sx}', 0.3, 0.35, 0.5, sx*1.95, 0, 0.55))
    bev(junc, 0.01)

# floor anchoring (corner brackets)
for i in range(4):
    ang = i * math.pi / 2 + math.pi / 4
    anchor = add(box(f'anchor_{i}', 0.3, 0.4, 0.6, math.cos(ang)*2.2, math.sin(ang)*2.2, 0.3, rz=ang))

# frost/snow accumulation
add(box('frost_base', 4.5, 4.5, 0.06, 0, 0, 0.51))
add(box('frost_top', 3.2, 3.2, 0.06, 0, 0, 4.35))

for p in parts:
    n = p.name
    if 'frost' in n: p.data.materials.append(M_FROST)
    elif 'glow' in n: p.data.materials.append(M_EMISS)
    elif 'WARN' in str(p.data.materials[0].name if p.data.materials else '') or 'valve_wheel' in n: p.data.materials.append(M_WARN)
    elif 'core' in n or 'seg' in n: p.data.materials.append(M_CORE)
    elif 'pipe' in n or 'cable' in n or 'cool' in n: p.data.materials.append(M_PIPE)
    elif 'rail' in n or 'base' in n or 'top' in n: p.data.materials.append(M_SEG)
    elif 'ladder' in n or 'anchor' in n or 'junction' in n or 'maint' in n: p.data.materials.append(M_PLAT)
    else: p.data.materials.append(M_SEG)

bpy.ops.object.select_all(action='DESELECT')
for p in parts: p.select_set(True)
bpy.context.view_layer.objects.active = parts[0]
bpy.ops.object.join()
obj = bpy.context.active_object; obj.name = 'WN_PowerCore'

out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..', 'assets/models/powercore/wn-power-core.glb')
os.makedirs(os.path.dirname(out), exist_ok=True)
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_apply=True, export_normals=True)
print(f'EXPORTED: {out}')
