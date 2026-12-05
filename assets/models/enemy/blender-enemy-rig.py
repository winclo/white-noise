# 敌兵 GLB 生产管线 R10.3：减面 + 贴图降尺寸 + 绑骨骼 + 烘焙 4 段动画 → 游戏用 GLB
# 用法：Blender --background --python blender-enemy-rig.py -- <raw.glb> <out.glb> <type>
# type: soldier | mech | hound | drone
import bpy, sys, math, os
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:]
SRC, DST, TYPE = argv[0], argv[1], argv[2]

# ---------- 场景清空 ----------
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

# ---------- 导入 ----------
bpy.ops.import_scene.gltf(filepath=SRC)
meshes = [o for o in scene.objects if o.type == 'MESH']
assert meshes, 'no mesh imported'
if len(meshes) > 1:
    bpy.context.view_layer.objects.active = meshes[0]
    for o in meshes:
        o.select_set(True)
    bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
else:
    obj = meshes[0]
for o in scene.objects:
    o.select_set(o == obj)
bpy.context.view_layer.objects.active = obj
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

# ---------- 尺寸归一（Blender Z-up）----------
bb = obj.bound_box
zs = [v[2] for v in bb]
height = max(zs) - min(zs)
TARGET_H = {'soldier': 1.75, 'mech': 2.1, 'hound': 0.95, 'drone': 0.8}[TYPE]
s = TARGET_H / height
obj.scale = (s, s, s)
bpy.ops.object.transform_apply(scale=True)

# ---------- 减面到 ~20K ----------
tris = sum(len(p.vertices) - 2 for p in obj.data.polygons)
RATIO = min(1.0, 20000 / max(1, tris))
if RATIO < 0.999:
    m = obj.modifiers.new('dec', 'DECIMATE')
    m.ratio = RATIO
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier='dec')

# ---------- 贴图降尺寸 + JPEG ----------
for img in bpy.data.images:
    if img.size[0] > 1024:
        img.scale(1024, 1024)
    if img.size[0] > 0:
        img.file_format = 'JPEG'

# ---------- 骨骼模板（Blender Z-up，单位米）----------
def build_armature(name, defs):
    arm = bpy.data.armatures.new(name + '_arm')
    aobj = bpy.data.objects.new(name, arm)
    scene.collection.objects.link(aobj)
    bpy.context.view_layer.objects.active = aobj
    bpy.ops.object.mode_set(mode='EDIT')
    made = {}
    for d in defs:
        e = arm.edit_bones.new(d[0])
        e.head = Vector(d[1])
        e.tail = Vector(d[2])
        if d[3]:
            e.parent = made[d[3]]
        made[d[0]] = e
    bpy.ops.object.mode_set(mode='OBJECT')
    return aobj

H = TARGET_H
def hx(v):
    return v * H

    # R11 P0 完整人形骨架：pelvis→spine→chest→neck→head + 双臂(上臂/前臂/手) + 双腿(大腿/小腿/脚)
    'biped': [
        ('root',       (0, 0, hx(0.50)), (0, 0, hx(0.60)), None),
        ('pelvis',     (0, 0, hx(0.52)), (0, 0, hx(0.58)), 'root'),
        ('spine1',     (0, 0, hx(0.58)), (0, 0, hx(0.66)), 'pelvis'),
        ('spine2',     (0, 0, hx(0.66)), (0, 0, hx(0.74)), 'spine1'),
        ('chest',      (0, 0, hx(0.74)), (0, 0, hx(0.86)), 'spine2'),
        ('neck',       (0, 0, hx(0.86)), (0, 0, hx(0.91)), 'chest'),
        ('head',       (0, 0, hx(0.91)), (0, 0, hx(1.05)), 'neck'),
        ('clavicleL',  (-hx(0.04), 0, hx(0.85)), (-hx(0.12), 0, hx(0.84)), 'chest'),
        ('upperArmL',  (-hx(0.12), 0, hx(0.84)), (-hx(0.26), 0, hx(0.72)), 'clavicleL'),
        ('forearmL',   (-hx(0.26), 0, hx(0.72)), (-hx(0.36), 0, hx(0.58)), 'upperArmL'),
        ('handL',      (-hx(0.36), 0, hx(0.58)), (-hx(0.40), 0, hx(0.52)), 'forearmL'),
        ('clavicleR',  (hx(0.04), 0, hx(0.85)), (hx(0.12), 0, hx(0.84)), 'chest'),
        ('upperArmR',  (hx(0.12), 0, hx(0.84)), (hx(0.26), 0, hx(0.72)), 'clavicleR'),
        ('forearmR',   (hx(0.26), 0, hx(0.72)), (hx(0.36), 0, hx(0.58)), 'upperArmR'),
        ('handR',      (hx(0.36), 0, hx(0.58)), (hx(0.40), 0, hx(0.52)), 'forearmR'),
        ('thighL',     (-hx(0.06), 0, hx(0.48)), (-hx(0.065), 0, hx(0.26)), 'root'),
        ('shinL',      (-hx(0.065), 0, hx(0.26)), (-hx(0.07), 0, hx(0.05)), 'thighL'),
        ('footL',      (-hx(0.07), 0, hx(0.05)), (-hx(0.07), -hx(0.04), 0.01), 'shinL'),
        ('thighR',     (hx(0.06), 0, hx(0.48)), (hx(0.065), 0, hx(0.26)), 'root'),
        ('shinR',      (hx(0.065), 0, hx(0.26)), (hx(0.07), 0, hx(0.05)), 'thighR'),
        ('footR',      (hx(0.07), 0, hx(0.05)), (hx(0.07), -hx(0.04), 0.01), 'shinR'),
    ],
    'quad': [
        ('root',   (0, 0, hx(0.62)), (0, 0, hx(0.75)), None),
        ('spineF', (0, -hx(0.22), hx(0.60)), (0, -hx(0.34), hx(0.62)), 'root'),
        ('spineB', (0, hx(0.22), hx(0.60)), (0, hx(0.34), hx(0.62)), 'root'),
        ('head',   (0, -hx(0.36), hx(0.66)), (0, -hx(0.50), hx(0.72)), 'spineF'),
        ('legFL',  (-hx(0.10), -hx(0.26), hx(0.55)), (-hx(0.12), -hx(0.30), 0.02), 'spineF'),
        ('legFR',  (hx(0.10), -hx(0.26), hx(0.55)), (hx(0.12), -hx(0.30), 0.02), 'spineF'),
        ('legBL',  (-hx(0.10), hx(0.26), hx(0.55)), (-hx(0.12), hx(0.30), 0.02), 'spineB'),
        ('legBR',  (hx(0.10), hx(0.26), hx(0.55)), (hx(0.12), hx(0.30), 0.02), 'spineB'),
    ],
    'copter': [
        ('root',   (0, 0, hx(0.50)), (0, 0, hx(0.65)), None),
        ('rotFL',  (-hx(0.30), -hx(0.30), hx(0.60)), (-hx(0.45), -hx(0.42), hx(0.66)), 'root'),
        ('rotFR',  (hx(0.30), -hx(0.30), hx(0.60)), (hx(0.45), -hx(0.42), hx(0.66)), 'root'),
        ('rotBL',  (-hx(0.30), hx(0.30), hx(0.60)), (-hx(0.45), hx(0.42), hx(0.66)), 'root'),
        ('rotBR',  (hx(0.30), hx(0.30), hx(0.60)), (hx(0.45), hx(0.42), hx(0.66)), 'root'),
    ],
}
tmpl = {'soldier': 'biped', 'mech': 'biped', 'hound': 'quad', 'drone': 'copter'}[TYPE]

# 模型底部贴地
minz = min((obj.matrix_world @ Vector(c))[2] for c in obj.bound_box)
obj.location.z -= minz
bpy.context.view_layer.objects.active = obj
bpy.ops.object.transform_apply(location=True)

aobj = build_armature(TYPE, TEMPLATES[tmpl])

# ---------- 蒙皮：自动权重 → 失败退回包络 ----------
bpy.ops.object.select_all(action='DESELECT')
obj.select_set(True)
aobj.select_set(True)
bpy.context.view_layer.objects.active = aobj
weights_mode = 'ARMATURE_AUTO'
try:
    bpy.ops.object.parent_set(type=weights_mode)
except RuntimeError:
    weights_mode = 'ARMATURE'

def nearest_bone_fill(only_unassigned):
    """热权重静默失败兜底：逐顶点找最近骨骼段（头→尾线段），权重 1.0"""
    segs = [(b.name, Vector(b.head_local), Vector(b.tail_local)) for b in aobj.data.bones]
    vgs = {n: obj.vertex_groups.get(n) or obj.vertex_groups.new(name=n) for n, _, _ in segs}
    mw = obj.matrix_world
    filled = 0
    for v in obj.data.vertices:
        if only_unassigned and v.groups:
            continue
        p = mw @ v.co
        best, bd = None, 1e9
        for name, ha, ta in segs:
            d = ta - ha
            dd = d.length_squared
            t = max(0.0, min(1.0, (p - ha).dot(d) / dd)) if dd > 0 else 0.0
            dist = (p - (ha + d * t)).length
            if dist < bd:
                bd, best = dist, name
        vgs[best].add([v.index], 1.0, 'REPLACE')
        filled += 1
    return filled

# 检查顶点组覆盖：未分配顶点 > 5% 即视为热权重失败（Blender 只发 warning 不抛异常）
total_v = len(obj.data.vertices)
unassigned = sum(1 for v in obj.data.vertices if not v.groups)
if unassigned > total_v * 0.05:
    partial = unassigned < total_v * 0.5
    weights_mode = 'NEAREST_FILL_' + ('partial' if partial else 'full')
    nearest_bone_fill(only_unassigned=partial)

# ---------- 动画（24fps）----------
FPS = 24

def setrot(name, x, y, z, frame, dz=None):
    pb = aobj.pose.bones[name]
    pb.rotation_mode = 'XYZ'
    pb.rotation_euler = (math.radians(x), math.radians(y), math.radians(z))
    pb.keyframe_insert('rotation_euler', frame=frame)
    if dz is not None:
        pb.location = (0, 0, dz)
        pb.keyframe_insert('location', frame=frame)

def new_act(name):
    act = bpy.data.actions.new(name)
    aobj.animation_data_create()
    aobj.animation_data.action = act
    return act

def loop_keys(fn, n):
    for i in range(n + 1):
        fn(i, i * FPS / n)

# idle 2s 循环
new_act('idle')
def idle_f(i, f):
    t = i / 8 * 2 * math.pi
    if TYPE == 'drone':
        setrot('root', 2 * math.sin(t * 0.5), 0, 2 * math.cos(t * 0.7), f, dz=0.03 * math.sin(t))
    elif TYPE == 'hound':
        setrot('head', 4 * math.sin(t), 0, 0, f)
        setrot('spineB', 1.5 * math.sin(t * 0.5), 0, 0, f)
        setrot('root', 0, 0, 0, f, dz=0.01 * math.sin(t))
    else:
        setrot('spine', 1.5 * math.sin(t), 0, 0, f)
        setrot('head', -3 * math.sin(t * 0.5), 0, 0, f)
        # R10.14 手臂零摆动：持枪行走时枪管随摆臂弯折（用户实测）——双臂刚性持枪
        setrot('armL', 0, 0, 0, f)
        setrot('armR', 0, 0, 0, f)
        setrot('root', 0, 0, 0, f, dz=0.008 * math.sin(t))
loop_keys(idle_f, 8)

# walk 1s 循环
new_act('walk')
if TYPE == 'drone':
    def walk_f(i, f):
        t = i / 6 * 2 * math.pi
        setrot('root', 6 * math.cos(t), 0, 0, f, dz=0.05 * math.sin(t))
        setrot('rotFL', 0, 14 * math.sin(t), 0, f)
        setrot('rotFR', 0, -14 * math.sin(t), 0, f)
        setrot('rotBL', 0, -14 * math.sin(t), 0, f)
        setrot('rotBR', 0, 14 * math.sin(t), 0, f)
    loop_keys(walk_f, 6)
elif TYPE == 'hound':
    def walk_f(i, f):
        t = i / 6 * 2 * math.pi
        setrot('legFL', 24 * math.sin(t), 0, 0, f)
        setrot('legBR', 24 * math.sin(t), 0, 0, f)
        setrot('legFR', -24 * math.sin(t), 0, 0, f)
        setrot('legBL', -24 * math.sin(t), 0, 0, f)
        setrot('head', 3 * math.sin(2 * t), 0, 0, f)
        setrot('root', 0, 0, 0, f, dz=0.02 * abs(math.sin(t)))
    loop_keys(walk_f, 6)
else:
    AMP = 24 if TYPE == 'mech' else 32
    def walk_f(i, f):
        t = i / 6 * 2 * math.pi
        setrot('legL', AMP * math.sin(t), 0, 0, f)
        setrot('legR', -AMP * math.sin(t), 0, 0, f)
        # R10.14 持枪行进：双臂锁定（不摆臂），枪口不弯
        setrot('armL', 0, 0, 0, f)
        setrot('armR', 0, 0, 0, f)
        setrot('spine', 2, 6 * math.sin(t), 0, f)
        setrot('root', 0, 0, 0, f, dz=0.015 * math.sin(2 * t))
    loop_keys(walk_f, 6)

# combatWalk 0.6s 循环（快节奏+前倾）
new_act('combatWalk')
if TYPE != 'drone':
    AMP2 = 20 if TYPE == 'mech' else 30
    def cwalk_f(i, f):
        t = i / 5 * 2 * math.pi
        setrot('legL' if TYPE != 'drone' else 'legFL', AMP2 * math.sin(t), 0, 0, f) if TYPE != 'drone' else None
        setrot('legR', -AMP2 * math.sin(t), 0, 0, f) if TYPE != 'drone' else None
        setrot('spine', 4, 3 * math.sin(t), 0, f)
        setrot('root', 0, 0, 0, f, dz=0.012 * math.sin(2 * t))
    loop_keys(cwalk_f, 5)

# aim：胸部微扭 + 右臂前伸（静态 0.5s 循环）
new_act('aim')
if TYPE not in ('drone',):
    setrot('spine', 0, -8, 0, 1)
    setrot('armR', -8, -5, 0, 1)
    setrot('head', -5, -5, 0, 1)
    for fr in [1, 12]:
        setrot('spine', 0, -8, 0, fr)
        setrot('armR', -8, -5, 0, fr)
        setrot('head', -5, -5, 0, fr)

# fire 0.4s：后坐脉冲（chest 快速后仰 + 微抬）
new_act('fire')
if TYPE != 'drone':
    setrot('chest', 0, 0, 0, 1)
    setrot('chest', -5, 0, 0, 4)
    setrot('chest', 0, 0, 0, 10)
    setrot('head', 2, 0, 0, 4); setrot('head', 0, 0, 0, 10)

# hitReaction 0.6s：受击方向闪避（朝受击侧倾斜+缩身）
new_act('hitReaction')
if TYPE != 'drone':
    setrot('spine', 6, 10, 5, 1)
    setrot('spine', 12, 14, 8, 6)
    setrot('spine', 4, 8, 3, 18)
    setrot('head', 5, 8, 0, 6); setrot('head', 0, 0, 0, 18)

# R11 attack 0.75s
if TYPE == 'drone':
    setrot('root', 18, 0, 0, 1); setrot('root', 22, 0, 0, 6)
    setrot('root', 4, 0, 0, 14); setrot('root', 0, 0, 0, 18)
elif TYPE == 'hound':
    setrot('spineF', -12, 0, 0, 1); setrot('spineF', -20, 0, 0, 6)
    setrot('spineF', 8, 0, 0, 12); setrot('spineF', 0, 0, 0, 18)
    setrot('head', -10, 0, 0, 6); setrot('head', 12, 0, 0, 12); setrot('head', 0, 0, 0, 18)
else:
    c = -8 if TYPE == 'mech' else -12
    setrot('chest', c, 0, 0, 1); setrot('chest', c * 1.6, 0, 0, 5)
    setrot('chest', 4, 0, 0, 11); setrot('chest', 0, 0, 0, 18)
    # R10.14 手臂锁定（焊接枪随臂弯折）——后坐由 chest 表达
    setrot('armR', 0, 0, 0, 1); setrot('armR', 0, 0, 0, 5)
    setrot('armR', 0, 0, 0, 11); setrot('armR', 0, 0, 0, 18)

# death 1.5s：前倒 + 下沉
new_act('death')
if TYPE == 'drone':
    setrot('root', 0, 0, 30, 1); setrot('root', 40, 0, 70, 20); setrot('root', 55, 0, 90, 36)
    setrot('root', 55, 0, 90, 20, dz=-0.1); setrot('root', 55, 0, 90, 36, dz=-0.25)
elif TYPE == 'hound':
    setrot('root', 35, 0, 0, 1); setrot('root', 75, 0, 0, 20)
    setrot('root', 75, 0, 0, 20, dz=-0.15); setrot('root', 88, 0, 0, 36, dz=-0.30)
else:
    setrot('root', 20, 0, 0, 1); setrot('root', 70, 0, 0, 20)
    setrot('root', 70, 0, 0, 20, dz=-0.1); setrot('root', 84, 0, 0, 36, dz=-0.22)

# ---------- 导出 ----------
bpy.ops.object.select_all(action='DESELECT')
aobj.select_set(True)
obj.select_set(True)
bpy.context.view_layer.objects.active = aobj
scene.render.fps = FPS
bpy.ops.export_scene.gltf(
    filepath=DST,
    export_format='GLB',
    export_animations=True,
    export_skins=True,
    export_yup=True,
    export_image_format='JPEG',
    export_optimize_animation_size=False,
    export_apply=False,
)
tris2 = sum(len(p.vertices) - 2 for p in obj.data.polygons)
print(f'ENEMY_DONE {TYPE}: bones={len(aobj.data.bones)} tris={tris2} weights={weights_mode} size={os.path.getsize(DST)//1024}KB actions=4')
