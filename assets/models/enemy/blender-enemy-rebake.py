# R14.4 动画重烘焙：resmooth 往返把动画压成 2 帧静态（尸体不倒地/走路滑步根因）。
# 对现有 rigged GLB 清掉死动作，按 rig 脚本原始定义在真实骨骼名上重新烘焙。
# 用法：Blender --background --python blender-enemy-rebake.py -- <rigged.glb> <out.glb> <type>
# type: soldier | mech | hound | drone
import bpy, sys, math, os
from mathutils import Vector, Euler

argv = sys.argv[sys.argv.index('--') + 1:]
SRC, DST, TYPE = argv[0], argv[1], argv[2]
FPS = 24

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
scene = bpy.context.scene
aobj = next(o for o in scene.objects if o.type == 'ARMATURE')
obj = next(o for o in scene.objects if o.type == 'MESH')

# 清掉往返产生的静态动作/NLA——必须连 bpy.data.actions 一起清：
# 否则导出器把导入的静态动作一并导出，同名覆盖新烘焙（R14.4 实锤）
aobj.animation_data_clear()
for a in list(bpy.data.actions):
    bpy.data.actions.remove(a)

# ---------- 动画（24fps，与 rig 管线同源定义；骨骼名=R11 21骨真实名） ----------
def setrot(name, x, y, z, frame, dz=None):
    # R17.2 回退 euler+XYZ：四元数键入导出的旋转轨道恒为 identity（death 不倒地
    # 实锤）。euler 版在 R14.4 验证过 death 前倒成立
    pb = aobj.pose.bones.get(name)
    if pb is None:
        print(f'REBAKE WARN missing bone {name}')
        return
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

# ---- idle 2s 循环 ----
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
        setrot('spine1', 1.5 * math.sin(t), 0, 0, f)
        setrot('head', -3 * math.sin(t * 0.5), 0, 0, f)
        setrot('upperArmL', 0, 0, 0, f)
        setrot('upperArmR', 0, 0, 0, f)
        setrot('root', 0, 0, 0, f, dz=0.008 * math.sin(t))
loop_keys(idle_f, 8)

# ---- walk 1s 循环 ----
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
        setrot('thighL', AMP * math.sin(t), 0, 0, f)
        setrot('thighR', -AMP * math.sin(t), 0, 0, f)
        setrot('upperArmL', 0, 0, 0, f)
        setrot('upperArmR', 0, 0, 0, f)
        setrot('spine1', 2, 6 * math.sin(t), 0, f)
        setrot('root', 0, 0, 0, f, dz=0.015 * math.sin(2 * t))
    loop_keys(walk_f, 6)

# ---- combatWalk 0.6s 循环 ----
new_act('combatWalk')
if TYPE == 'drone':
    def cwalk_f(i, f):
        t = i / 5 * 2 * math.pi
        setrot('root', 6 * math.cos(t), 0, 0, f, dz=0.05 * math.sin(t))
        setrot('rotFL', 0, 16 * math.sin(t), 0, f)
        setrot('rotFR', 0, -16 * math.sin(t), 0, f)
        setrot('rotBL', 0, -16 * math.sin(t), 0, f)
        setrot('rotBR', 0, 16 * math.sin(t), 0, f)
    loop_keys(cwalk_f, 5)
elif TYPE == 'hound':
    def cwalk_f(i, f):
        t = i / 5 * 2 * math.pi
        setrot('legFL', 20 * math.sin(t), 0, 0, f)
        setrot('legBR', 20 * math.sin(t), 0, 0, f)
        setrot('legFR', -20 * math.sin(t), 0, 0, f)
        setrot('legBL', -20 * math.sin(t), 0, 0, f)
        setrot('spineF', 4, 3 * math.sin(t), 0, f)
        setrot('root', 0, 0, 0, f, dz=0.015 * math.sin(2 * t))
    loop_keys(cwalk_f, 5)
else:
    AMP2 = 20 if TYPE == 'mech' else 30
    def cwalk_f(i, f):
        t = i / 5 * 2 * math.pi
        setrot('thighL', AMP2 * math.sin(t), 0, 0, f)
        setrot('thighR', -AMP2 * math.sin(t), 0, 0, f)
        setrot('upperArmL', 0, 0, 0, f)
        setrot('upperArmR', 0, 0, 0, f)
        setrot('spine1', 4, 3 * math.sin(t), 0, f)
        setrot('root', 0, 0, 0, f, dz=0.012 * math.sin(2 * t))
    loop_keys(cwalk_f, 5)

# ---- aim 0.5s：胸部微扭 + 头部微调（静态双键保持） ----
new_act('aim')
if TYPE == 'drone':
    setrot('root', 0, 0, 0, 1); setrot('root', 0, 0, 0, 12)
elif TYPE == 'hound':
    setrot('spineF', -10, 0, 0, 1); setrot('spineF', -10, 0, 0, 12)
    setrot('head', -6, 0, 0, 1); setrot('head', -6, 0, 0, 12)
else:
    setrot('spine1', 0, -8, 0, 1)
    setrot('head', -5, -5, 0, 1)
    for fr in [1, 12]:
        setrot('spine1', 0, -8, 0, fr)
        setrot('head', -5, -5, 0, fr)

# ---- fire 0.4s：后坐脉冲 ----
new_act('fire')
if TYPE == 'hound':
    setrot('spineF', -8, 0, 0, 1); setrot('spineF', -4, 0, 0, 10)
else:
    setrot('chest', 0, 0, 0, 1)
    setrot('chest', -5, 0, 0, 4)
    setrot('chest', 0, 0, 0, 10)
    setrot('head', 2, 0, 0, 4); setrot('head', 0, 0, 0, 10)

# ---- hitReaction 0.75s：受击闪避 ----
new_act('hitReaction')
if TYPE != 'drone':
    setrot('spine1', 6, 10, 5, 1)
    setrot('spine1', 12, 14, 8, 6)
    setrot('spine1', 4, 8, 3, 18)
    setrot('head', 5, 8, 0, 6); setrot('head', 0, 0, 0, 18)

# ---- attack 0.75s ----
new_act('attack')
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
    setrot('upperArmR', 0, 0, 0, 1); setrot('upperArmR', 0, 0, 0, 5)
    setrot('upperArmR', 0, 0, 0, 11); setrot('upperArmR', 0, 0, 0, 18)

# ---- death 1.5s：前倒 + 下沉 ----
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

# ---------- 导出（关键帧为真实 pose bone 关键帧） ----------
scene.frame_start = 1
scene.frame_end = 36
scene.render.fps = FPS
bpy.ops.object.select_all(action='DESELECT')
aobj.select_set(True)
obj.select_set(True)
bpy.context.view_layer.objects.active = aobj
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
print(f'REBAKE_DONE {TYPE}: bones={len(aobj.data.bones)} actions=8 size={os.path.getsize(DST)//1024}KB')
