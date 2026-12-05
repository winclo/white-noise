# Authored, reproducible anatomical gloves + 16-joint skin. No external asset.
# Blender -b -t 2 --python assets/models/hands/build-glove.py
# Blender -b -t 2 --python assets/models/hands/build-glove.py -- --support
import bpy, bmesh, math, os, json, sys
from mathutils import Vector, kdtree
bpy.ops.wm.read_factory_settings(use_empty=True)
ROOT=os.path.dirname(os.path.abspath(__file__))
SUPPORT='--support' in sys.argv
def palm_y(y):
 t=max(0,min(1,y/.07));return y+.023*t*t*(3-2*t)
def B(p):return Vector((p[0],-p[2],palm_y(p[1])))
def mat(name,c,r):
 m=bpy.data.materials.new(name);m.diffuse_color=(*c,1);m.use_nodes=True
 n=m.node_tree.nodes.get('Principled BSDF');n.inputs['Base Color'].default_value=(*c,1);n.inputs['Roughness'].default_value=r
 return m
cloth=mat('Glove_Woven',(.15,.18,.145),.92)
leather=mat('Glove_Leather',(.065,.082,.063),.85)
parts=[]
def mesh(name,verts,faces,material=cloth):
 m=bpy.data.meshes.new(name);m.from_pydata([B(p) for p in verts],[],faces);m.update()
 o=bpy.data.objects.new(name,m);bpy.context.collection.objects.link(o);o.data.materials.append(material)
 for p in m.polygons:p.use_smooth=True
 return o
def loft(name,sections,n=32):
 verts=[];faces=[]
 for y,w,d,zc in sections:
  for j in range(n):
   a=2*math.pi*j/n
   verts.append((w*math.cos(a),y,zc+d*math.sin(a)))
 for i in range(len(sections)-1):
  for j in range(n):faces.append((i*n+j,i*n+(j+1)%n,(i+1)*n+(j+1)%n,(i+1)*n+j))
 faces.extend([tuple(range(n-1,-1,-1)),tuple((len(sections)-1)*n+j for j in range(n))])
 o=mesh(name,verts,[tuple(reversed(f)) for f in faces]);parts.append(o);return o
loft('Palm', [(-.023,.025,.016,0),(-.015,.026,.017,0),
 (0,.028,.018,.001),(.02,.033,.0185,.002),(.042,.038,.018,.001),
 (.057,.0375,.016,0),(.066,.034,.0135,.001),(.074,.021,.008,.002),(.079,.009,.003,.002)])
# Index, middle, ring and little fingers have separate, measured proportions.
fingers=[('index',.032,.059,[.042,.024,.020],.0110,.002),('middle',.010,.070,[.042,.026,.020],.0107,.0015),
 ('ring',-.013,.066,[.039,.025,.019],.0098,-.003),('little',-.034,.057,[.032,.020,.017],.0088,-.007)]
segments=[]
for name,x,y,lens,r,fan in fingers:
 length=sum(lens);sec=[]
 for i in range(49):
  t=i/48;yy=y-.010+t*(length+.017)
  cap=min(1,(i/4)**.5,((48-i)/4)**.5)
  rr=r*(1-.20*t)*max(.08,cap)
  # The MCP has a broad knuckle and a gradual web into the palm. A narrow
  # tube rooted beyond the palm gave the extended index a broken L silhouette.
  rr*=1+.24*math.exp(-((yy-(y+.002))/.013)**2)
  # Rounded knuckles and a narrow flexion crease, rather than uniform tubes.
  for joint in [y+lens[0],y+lens[0]+lens[1]]:
   rr*=1+.07*math.exp(-((yy-joint)/.006)**2)-.055*math.exp(-((yy-joint-.003)/.0018)**2)
  sec.append((yy,rr,rr*.86,.002))
 o=loft(name,sec,24)
 for vert in o.data.vertices:vert.co.x+=x+fan*max(0,(vert.co.z-palm_y(y))/length)
 start=y
 for j,L in enumerate(lens):
  segments.append((name+'_'+str(j+1),(x+fan*(y-start)/length,y,.002),(x+fan*(y+L-start)/length,y+L,.002),'hand' if j==0 else name+'_'+str(j)));y+=L
# Thumb with a real saddle root and two phalanges, rather than a loop on a palm.
# Rest thumb is already abducted at the saddle. Baking a natural radial web
# avoids pulling a diagonal, flat fin out of the palm with a 45-degree runtime
# rotation. Opposition can then be a small, smooth movement around the grip.
thumb=([(.019,.021,.004),(.052,.026,.004),(.080,.030,.004),(.099,.032,.003)] if SUPPORT else
       [(.019,.021,.004),(.037,.047,.025),(.027,.065,.050),(.017,.073,.061)])
def capsule(a,b,ra,rb):
 a,b=Vector(a),Vector(b);axis=(b-a).normalized();u=axis.cross(Vector((0,0,1))).normalized();w=axis.cross(u)
 vs=[];fs=[];N=28
 # Hemispherical ends merge into the thenar pad and round the thumb tip.
 # Flat cylinder caps caused the visibly cut-off tab at the thumb root.
 rings=[]
 for i in range(6):
  phi=-math.pi/2+(i+.02)/6*math.pi/2;rings.append((a+axis*(math.sin(phi)*ra),ra*math.cos(phi)))
 for i in range(13):
  t=i/12;rings.append((a.lerp(b,t),ra*(1-t)+rb*t))
 for i in range(1,7):
  phi=(i-.02)/6*math.pi/2;rings.append((b+axis*(math.sin(phi)*rb),rb*math.cos(phi)))
 for p,r in rings:
  for j in range(N):q=p+(u*math.cos(2*math.pi*j/N)+w*math.sin(2*math.pi*j/N)*.87)*r;vs.append(q)
 for i in range(len(rings)-1):
  for j in range(N):fs.append((i*N+j,i*N+(j+1)%N,(i+1)*N+(j+1)%N,(i+1)*N+j))
 fs.extend([tuple(range(N-1,-1,-1)),tuple((len(rings)-1)*N+j for j in range(N))])
 o=mesh('ThumbSegment',vs,fs);parts.append(o)
for j in range(3):
 capsule(thumb[j],thumb[j+1],[.0145,.0120,.0098][j],[.0120,.0098,.0078][j])
 segments.append(('thumb_'+str(j+1),thumb[j],thumb[j+1],'hand' if j==0 else 'thumb_'+str(j)))
# Rounded metacarpal pads bridge the palm into each knuckle, especially the
# thumb/index web. These are part of the remeshed skin, not floating overlays.
def pad(name,centre,radii):
 vs=[];fs=[];rings=16;sides=28
 for i in range(rings+1):
  phi=-math.pi/2+math.pi*(i+.02)/(rings+.04)
  for j in range(sides):
   a=2*math.pi*j/sides
   vs.append((centre[0]+radii[0]*math.cos(phi)*math.cos(a),centre[1]+radii[1]*math.sin(phi),centre[2]+radii[2]*math.cos(phi)*math.sin(a)))
 for i in range(rings):
  for j in range(sides):fs.append((i*sides+j,i*sides+(j+1)%sides,(i+1)*sides+(j+1)%sides,(i+1)*sides+j))
 fs.extend([tuple(range(sides-1,-1,-1)),tuple(rings*sides+j for j in range(sides))])
 o=mesh(name,vs,fs);parts.append(o)
pad('IndexMCP',(.027,.056,-.002),(.017,.018,.016))
pad('MiddleMCP',(.008,.064,-.002),(.015,.015,.015))
pad('ThenarWeb',(.026,.032,.005),(.015,.020,.017))
bpy.ops.object.select_all(action='DESELECT')
for o in parts:o.select_set(True)
bpy.context.view_layer.objects.active=parts[0];bpy.ops.object.join();skin=bpy.context.object;skin.name='ContinuousGlove'
rem=skin.modifiers.new('SculptUnion','REMESH');rem.mode='VOXEL';rem.voxel_size=.00125;rem.use_smooth_shade=True
bpy.ops.object.modifier_apply(modifier=rem.name)
smo=skin.modifiers.new('RelaxSculpt','SMOOTH');smo.factor=.65;smo.iterations=4;bpy.ops.object.modifier_apply(modifier=smo.name)
dec=skin.modifiers.new('RuntimeTopology','DECIMATE');dec.ratio=.48;bpy.ops.object.modifier_apply(modifier=dec.name)
bm=bmesh.new();bm.from_mesh(skin.data);bmesh.ops.recalc_face_normals(bm,faces=bm.faces)
if bm.calc_volume(signed=True)<0:bmesh.ops.reverse_faces(bm,faces=bm.faces)
bm.to_mesh(skin.data);bm.free();skin.data.update()
# A subtle anatomical palm pad is integrated by material, with continuous skin.
skin.data.materials.clear();skin.data.materials.append(cloth);skin.data.materials.append(leather)
for p in skin.data.polygons:
 p.use_smooth=True
 c=p.center
 # Canonical palmar +Z is Blender -Y.
 if c.y<-.012:p.material_index=1
# Planar fabric UVs; high frequency is a low contrast woven material, not geometry noise.
uv=skin.data.uv_layers.new(name='GloveUV')
for polygon in skin.data.polygons:
 for li in polygon.loop_indices:
  co=skin.data.vertices[skin.data.loops[li].vertex_index].co
  uv.data[li].uv=((co.x+.095)/.19,(co.z+.025)/.215)
# Reinforcement and seams are authored in this UV layout at runtime. They use
# the continuous skin itself, so there is no second surface to detach on flexion.
# Skeleton (rest: fingers extended). Blender local X is aligned with canonical X.
arm=bpy.data.armatures.new('GloveRig');rig=bpy.data.objects.new('GloveRig',arm);bpy.context.collection.objects.link(rig)
bpy.context.view_layer.objects.active=rig;bpy.ops.object.mode_set(mode='EDIT')
root=arm.edit_bones.new('hand');root.head=B((0,0,0));root.tail=B((0,.06,0));root.align_roll(B((0,0,1)))
for name,a,b,parent in segments:
 bone=arm.edit_bones.new(name);bone.head=B(a);bone.tail=B(b);bone.parent=arm.edit_bones[parent];bone.align_roll(B((0,0,1)))
bpy.ops.object.mode_set(mode='OBJECT')
# Heat diffusion follows the continuous webbing. Analytical nearest-bone regions
# create abrupt borders exactly where the thumb and index meet under flexion.
# Solve at centimetre scale for Blender's heat solver, then restore metres.
for v in skin.data.vertices:v.co*=100
bpy.context.view_layer.objects.active=rig;bpy.ops.object.mode_set(mode='EDIT')
for bone in arm.edit_bones:bone.head*=100;bone.tail*=100
bpy.ops.object.mode_set(mode='OBJECT')
bpy.ops.object.select_all(action='DESELECT');skin.select_set(True);rig.select_set(True)
bpy.context.view_layer.objects.active=rig;bpy.ops.object.parent_set(type='ARMATURE_AUTO')
for v in skin.data.vertices:v.co*=.01
bpy.ops.object.mode_set(mode='EDIT')
for bone in arm.edit_bones:bone.head*=.01;bone.tail*=.01
bpy.ops.object.mode_set(mode='OBJECT');skin.data.update()
# Heat occasionally leaves isolated remesh corners without weights. Interpolate
# only from nearby successfully solved skin; fail if the solve is broadly absent.
missing=[v for v in skin.data.vertices if sum(g.weight for g in v.groups)<1e-8]
if len(missing)>len(skin.data.vertices)*.05:raise RuntimeError('Heat solve failed over too much of the glove')
if missing:
 solved=[v for v in skin.data.vertices if v not in missing]
 tree=kdtree.KDTree(len(solved))
 for i,v in enumerate(solved):tree.insert(v.co,i)
 tree.balance()
 for vert in missing:
  nearest=tree.find_n(vert.co,4)
  if nearest[0][2]>.008:raise RuntimeError('Unweighted skin has no close solved neighbour')
  weights={}
  for co,i,d in nearest:
   for w in solved[i].groups:weights[w.group]=weights.get(w.group,0)+w.weight/max(1e-8,d*d)
  total=sum(weights.values())
  for group,value in weights.items():skin.vertex_groups[group].add([vert.index],value/total,'REPLACE')
 print('HEAT_REPAIRED_VERTICES',len(missing))
# The cuff is sewn to the wrist. Finger heat must not pull the cuff through the
# jacket when the thumb opposes; blend back to the wrist root below the palm.
for vert in skin.data.vertices:
 t=max(0,min(1,(vert.co.z-.006)/.026));t=t*t*(3-2*t)
 if t>=1:continue
 old={skin.vertex_groups[w.group].name:w.weight for w in vert.groups}
 for name in old:skin.vertex_groups[name].remove([vert.index])
 for name,value in old.items():
  if name!='hand' and value*t>0:skin.vertex_groups[name].add([vert.index],value*t,'REPLACE')
 skin.vertex_groups['hand'].add([vert.index],1-t+old.get('hand',0)*t,'REPLACE')
# One second grasp clip, sampled directly by the runtime at different curl values.
rig.animation_data_create();action=bpy.data.actions.new('Grasp');rig.animation_data.action=action
for bone in rig.pose.bones:
 bone.rotation_mode='XYZ';bone.rotation_euler=(0,0,0);bone.keyframe_insert(data_path='rotation_euler',frame=0)
 if bone.name!='hand':
  if bone.name.startswith('thumb'):
   i=int(bone.name[-1]);bone.rotation_euler=({1:(.32,.16,.72),2:(.66,0,0),3:(.50,0,0)}[i])
  else:
   i=int(bone.name[-1]);bone.rotation_euler.x=[1.02,1.35,.80][i-1]
 bone.keyframe_insert(data_path='rotation_euler',frame=24)
for fc in action.layers[0].strips[0].channelbags[0].fcurves:
 for kp in fc.keyframe_points:kp.interpolation='LINEAR'
bpy.context.scene.frame_start=0;bpy.context.scene.frame_end=24;bpy.context.scene.render.fps=24;bpy.context.scene.frame_set(0)
filename='winter-glove-support.glb' if SUPPORT else 'winter-glove.glb'
bpy.ops.export_scene.gltf(filepath=os.path.join(ROOT,filename),export_format='GLB',export_animations=True,export_frame_range=True,export_force_sampling=True,export_skins=True)
print('GLOVE_TRIS',sum(len(p.vertices)-2 for p in skin.data.polygons))
