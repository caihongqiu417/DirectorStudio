"""Build a fully clothed, skinned harbor pilot from installed MakeHuman 1.3 CC0 graphical data.
Run inside Blender 5.0.1. Outputs an intermediate glTF consumed by the shared animation baker."""
import bpy,numpy as np,json,math,re,pathlib,shutil,sys
from mathutils import Vector
from collections import defaultdict

root=pathlib.Path(__file__).parent
data=pathlib.Path('D:/ProgramFiles/makehuman1.3.0/makehuman/data')
female='HarborScholar' in sys.argv
actor='HarborScholar' if female else 'HarborPilot'
dest=root/actor;dest.mkdir(exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
def load(f):return json.loads(f.read_text(encoding='utf8'))
mesh=np.load(data/'3dobjs/base.npz');mh=mesh['coord'].astype(float)
target=np.load(data/'targets.npz')
body_targets=[('asian-female-young',.73),('asian-female-old',.20),('african-female-young',.07)] if female else [('asian-male-young',.70),('asian-male-old',.22),('african-male-young',.08),('universal-male-young-maxmuscle-averageweight',.32)]
for name,w in body_targets:
    k='targets/macrodetails/'+name;mh[target[k+'.index']]+=target[k+'.vector']*.001*w
features=[('chin/chin-width-decr',.31),('chin/chin-prominent-incr',.13),('mouth/mouth-scale-horiz-incr',.12),('cheek/l-cheek-bones-incr',.31),('cheek/r-cheek-bones-incr',.31)] if female else [('chin/chin-width-incr',.42),('chin/chin-prominent-incr',.25),('chin/chin-bones-incr',.35),('head/head-age-incr',.25),('cheek/l-cheek-bones-incr',.25),('cheek/r-cheek-bones-incr',.25)]
for name,w in features:
    k='targets/'+name;mh[target[k+'.index']]+=target[k+'.vector']*.001*w
floor=mh[np.unique(mesh['fvert'][mesh['group']==0]),1].min()
def xyz(array):
    a=np.array(array,dtype=float).reshape(-1,3)
    return np.column_stack([a[:,0],-a[:,2],a[:,1]-floor])*(.099 if female else .1)
verts=xyz(mh)
rigdata=load(data/'rigs/default.mhskel');wd=load(data/'rigs/default_weights.mhw')['weights']
bones=list(rigdata['bones']);idx={n:i for i,n in enumerate(bones)}
weights=np.zeros((len(verts),len(bones)),dtype=np.float32)
for name,rows in wd.items():
    if name in idx:
        a=np.array(rows);weights[a[:,0].astype(int),idx[name]]=a[:,1]
bonehead={};bonetail={};parents={}
for n,b in rigdata['bones'].items():
    bonehead[n]=verts[rigdata['joints'][b['head']]].mean(axis=0)
    bonetail[n]=verts[rigdata['joints'][b['tail']]].mean(axis=0);parents[n]=b.get('parent')
arm=bpy.data.armatures.new(actor+' Skeleton');rig=bpy.data.objects.new(actor+'Rig',arm)
bpy.context.collection.objects.link(rig);bpy.context.view_layer.objects.active=rig
bpy.ops.object.mode_set(mode='EDIT')
for n in bones:
    b=arm.edit_bones.new(n);b.head=bonehead[n];b.tail=bonetail[n]
    if (b.tail-b.head).length<.0003:b.tail=b.head+Vector((0,0,.003))
for n,p in parents.items():
    if p:arm.edit_bones[n].parent=arm.edit_bones[p]
bpy.ops.object.mode_set(mode='OBJECT')

# Reconstruct original facial pose units from BVH XYZ rotation channels, around the adult variant's actual joints.
bvh=(data/'poseunits/face-poseunits.bvh').read_text().split('MOTION')
channels={}; count=0; current=''
for line in bvh[0].splitlines():
    x=line.strip().split()
    if not x:continue
    if x[0] in ('ROOT','JOINT'):current=x[1]
    if x[0]=='CHANNELS':
        ch=x[2:];channels[current]=[(count+i,n) for i,n in enumerate(ch) if n.endswith('rotation')];count+=len(ch)
rows=np.loadtxt(bvh[1].strip().splitlines()[2:])
unitnames=load(data/'poseunits/face-poseunits.json')['framemapping']
units=[['MouthLeftPullUp','MouthRightPullUp'],['LeftOuterBrowUp','RightOuterBrowUp','LeftInnerBrowUp','RightInnerBrowUp'],
       ['LeftUpperLidClosed','RightUpperLidClosed','LeftLowerLidUp','RightLowerLidUp'],['JawDrop','lowerLipDown']]
from mathutils import Matrix
def deformations(names):
    angles=rows[[unitnames.index(n) for n in names]].sum(axis=0);local={}
    for n in bones:
        rot=Matrix.Identity(3)
        for i,ch in channels.get(n,[]):rot=rot@Matrix.Rotation(math.radians(angles[i]),3,ch[0])
        local[n]=np.array(rot)
    global_rot={};global_t={}
    def resolve(n):
        if n in global_rot:return
        p=parents[n];head=bonehead[n]
        if p:
            resolve(p);global_rot[n]=global_rot[p]@local[n]
            global_t[n]=global_rot[p]@(head-bonehead[p])+global_t[p]
        else:global_rot[n]=local[n];global_t[n]=head
    for n in bones:resolve(n)
    return [(global_rot[n]-np.eye(3),global_t[n]-global_rot[n]@bonehead[n]) for n in bones]
deform=[deformations(u) for u in units]
shape_names=['Fcl_MTH_Joy','Fcl_BRW_Surprised','Fcl_EYE_Close','Fcl_MTH_A']
manifest=[]
def surface(name,texture,normal=None,cut=0,color=(1,1,1,1),rough=.74,metal=0):
    if female:name=name.replace('Pilot_','Scholar_')
    b=bpy.data.materials.new(name);b.diffuse_color=tuple(color)
    tex=name+'_Base.png';nr=name+'_Normal.png' if normal else ''
    if texture:shutil.copyfile(texture,dest/tex)
    if normal:shutil.copyfile(normal,dest/nr)
    manifest.append(dict(name=name,texture=tex,normal=nr,alpha='MASK' if cut else 'OPAQUE',
        doubleSided=bool(cut),cutoff=cut,metallic=metal,roughness=rough,normalStrength=.65,color=color))
    return b
def obj(name,v,faces,uv,fuv,ww,mat,face=False):
    faces=np.asarray(faces,dtype=int);used=np.unique(faces);remap=np.empty(len(v),int);remap[used]=np.arange(len(used))
    v=v[used];ww=ww[used];local=remap[faces]
    m=bpy.data.meshes.new(name+'Geometry');m.from_pydata(v.tolist(),[],local.tolist());m.update()
    uvs=m.uv_layers.new(name='UVMap');coords=np.asarray(uv)[np.asarray(fuv).reshape(-1)]
    uvs.data.foreach_set('uv',coords.astype(np.float32).ravel())
    for poly in m.polygons:poly.use_smooth=True
    o=bpy.data.objects.new(name,m);bpy.context.collection.objects.link(o);o.data.materials.append(mat)
    o.parent=rig
    keep=np.argpartition(ww,-4,axis=1)[:,-4:];wv=np.take_along_axis(ww,keep,axis=1);sums=wv.sum(axis=1);sums[sums<.000001]=1;wv=wv/sums[:,None]
    vg={}
    for vi in range(len(v)):
        for j in range(4):
            a=float(wv[vi,j]);k=int(keep[vi,j])
            if a<.00001:continue
            if k not in vg:vg[k]=o.vertex_groups.new(name=bones[k])
            vg[k].add([vi],a,'REPLACE')
    mod=o.modifiers.new('蒙皮','ARMATURE');mod.object=rig
    if face:
        o.shape_key_add(name='Basis')
        for sh,d in zip(shape_names,deform):
            delta=np.zeros_like(v)
            for k,(r,t) in enumerate(d):
                if np.max(np.abs(r))+np.max(np.abs(t))<1e-7:continue
                delta+=((v@r.T)+t)*ww[:,k,None]
            key=o.shape_key_add(name=sh);key.data.foreach_set('co',(v+delta).astype(np.float32).ravel())
            print('UNIT',name,sh,np.max(np.linalg.norm(delta,axis=1)))
    return o
def proxy(folder):
    p=data/folder/folder.split('/')[-1];a=np.load(str(p)+'.npz');b=np.load(str(p)+'.mhpxy')
    ref=b['ref_vIdxs'].reshape(len(a['coord']),-1);ww=b['weights'].reshape(ref.shape)
    fit=(mh[ref]*ww[:,:,None]).sum(axis=1)
    if 'offsets' in b.files:
        scale=np.ones(3)
        if 'tmat_scale' in b.files:
            pairs=b['tmat_scale_idx'].reshape(3,2)
            scale=np.abs(mh[pairs[:,0],np.arange(3)]-mh[pairs[:,1],np.arange(3)])/b['tmat_scale']
        fit+=b['offsets']*scale
    return a,b,xyz(fit),(weights[ref]*ww[:,:,None]).sum(axis=1)
def proxy_obj(name,folder,mat,face=False):
    a,b,v,w=proxy(folder);o=obj(name,v,a['fvert'],a['texco'],a['fuvs'],w,mat,face)
    return b,v,w
outfit='clothes/male_casualsuit01';shoes='clothes/shoes03';hair='hair/ponytail01'
if female:outfit,shoes,hair='clothes/female_elegantsuit01','clothes/shoes01','hair/braid01'
def file(folder,filename):return data/folder/filename
cloth=surface('Pilot_IndigoWool',file(outfit,outfit.split('/')[-1]+'_diffuse.png'),file(outfit,outfit.split('/')[-1]+'_normal.png'),color=(.89,.91,.87,1))
if female:
    source,coat,cv,cw=proxy(outfit)
    cw/=cw.sum(axis=1,keepdims=True)
    center=cv[source['fvert']].mean(axis=1);s=np.abs(center[:,0]);h=center[:,2]
    sleeve=(s>.153)&((h>bonehead['spine03'][2]+.065)|(s>.210))
    neckline=h>bonehead['upperarm01.L'][2]+.053
    keep=sleeve|neckline
    # 腋窝内侧的袖片跨过胸廓和上臂。沿原衣片的缝线邻接关系平滑袖根权重。
    sleeve_weights=cw.copy()
    faces=source['fvert']
    edges=np.unique(np.sort(np.stack((faces, np.roll(faces,-1,axis=1)),axis=-1).reshape(-1,2),axis=1),axis=0)
    across=np.concatenate((edges,edges[:,::-1]))
    arms=[bonehead['upperarm01.'+s] for s in ('L','R')]
    upper_length=np.linalg.norm(arms[0]-bonehead['lowerarm01.L'])
    distance=np.minimum(*[np.linalg.norm(cv-point,axis=1) for point in arms])
    influence=np.clip(1-distance/upper_length,0,1)[:,None]
    degree=np.bincount(across[:,0],minlength=len(cv)).clip(1)
    for _ in range(6):
        neighbours=np.zeros_like(cw)
        np.add.at(neighbours,across[:,0],sleeve_weights[across[:,1]])
        sleeve_weights+=influence*(neighbours/degree[:,None]-sleeve_weights)
    obj('Body',cv,faces[keep],source['texco'],source['fuvs'][keep],sleeve_weights,cloth)
else:coat,cv,cw=proxy_obj('Body',outfit,cloth)
boot,_,_=proxy_obj('Boots',shoes,surface('Pilot_Leather',file(shoes,shoes.split('/')[-1]+'_diffuse.png'),rough=.64))
hidden=np.logical_or(coat['deleteVerts'],boot['deleteVerts'])
body_faces=(mesh['group']==0)&~hidden[mesh['fvert']].all(axis=1)
skinfile='middleage_lightskinned_female_diffuse2.png' if female else 'middleage_lightskinned_male_diffuse2.png'
skin=surface('Pilot_Skin',file('skins/textures',skinfile),rough=.65 if female else .55,color=(1,.93,.9,1) if female else (.94,.88,.81,1))
obj('FaceBody',verts,mesh['fvert'][body_faces],mesh['texco'],mesh['fuvs'][body_faces],weights,skin,True)
np.savez(root/('scholar_anatomy.npz' if female else 'pilot_anatomy.npz'),vertices=verts,faces=mesh['fvert'][body_faces],uv=mesh['texco'],fuv=mesh['fuvs'][body_faces],eye=bonehead['eye.L'])
proxy_obj('Eyes','eyes/high-poly',surface('Pilot_Iris',file('eyes/materials','brown_eye.png'),cut=.48,rough=.49))
brow='eyebrow010' if female else 'eyebrow009'
proxy_obj('Brows','eyebrows/'+brow,surface('Pilot_Brows',file('eyebrows/'+brow,brow+'.png'),cut=.04 if female else .19),True)
proxy_obj('TiedHair',hair,surface('Pilot_TiedHair',file(hair,hair.split('/')[-1]+'_diffuse.png'),cut=.24 if female else .20,color=(.77,.65,.57,1) if female else (.40,.36,.33,1),rough=.55))
proxy_obj('Teeth','teeth/teeth_shape01',surface('Pilot_Teeth',file('teeth/materials','teeth.png'),rough=.35),True)
proxy_obj('Tongue','tongue/tongue01',surface('Pilot_Tongue',file('tongue/tongue01','tongue01_diffuse.png'),rough=.47),True)

# Original jacquard shoulder strap and broad sash. Fit them over the original clothed torso in rest space.
strap=surface('Pilot_Brocade',None,rough=.72)
robe=surface('Pilot_WovenJade',None,rough=.81)
lining=surface('Pilot_TealMantle',None,rough=.71)
def accessory(name,rows,mat,torso=False):
    vv=np.array([p for row in rows for p in row]);side=len(rows[0]);uv=[];faces=[]
    for i in range(len(rows)):
        for j in range(side):uv.append([i/(len(rows)-1)*4,j/(side-1)])
    for i in range(len(rows)-1):
        for j in range(side-1):
            a=i*side+j;faces.append([a,a+side,a+side+1,a+1])
    if female:
        for n,f in enumerate(faces):
            facepoints=vv[f];normal=np.cross(facepoints[1]-facepoints[0],facepoints[2]-facepoints[0])
            if normal[:2]@facepoints.mean(axis=0)[:2]<0:faces[n]=f[::-1]
    if torso:
        # 无袖外褂和衣襟贴在胸廓，最近的衣料有时是内衫的袖子。只采样躯干区域。
        allowed=np.array([n=='root' or n.startswith(('spine','breast','clavicle','shoulder','neck','pelvis')) for n in bones])
        trunk=cw*allowed
        samples=trunk.sum(axis=1)>=.9
        coords=cv[samples]; values=trunk[samples]
        values/=values.sum(axis=1,keepdims=True)
        binding=[]
        for point in vv:
            distance2=np.sum((coords-point)**2,axis=1)
            near=np.argpartition(distance2,3)[:4]
            binding.append(np.average(values[near],axis=0,weights=1/np.maximum(distance2[near],1e-10)))
        binding=np.asarray(binding)
    else:
        near=[np.argmin(np.linalg.norm(cv-p,axis=1)) for p in vv]
        binding=cw[near]
    o=obj(name,vv,faces,np.array(uv),faces,binding,mat)
    for p in o.data.polygons:p.use_smooth=True
if female:
    exec((root/'scholar_cloth.py').read_text(encoding='utf-8'),globals())
else:
    waist=bonehead['spine03'][2];shoulder=bonehead['upperarm01.L'][2]
    # A split riding coat flares from the waist to just above the knee and moves with both thighs.
    sections=[(.48,.26,.19),(.55,.25,.18),(.68,.24,.172),(.83,.215,.161),(.95,.19,.158),
              (1.03,.183,.151),(1.13,.184,.149),(1.22,.216,.154),(1.30,.226,.145),(1.34,.175,.113),(1.369,.073,.082)]
    for half in [0,1]:
        rows=[]
        for iz,(z,rx,ry) in enumerate(sections):
            row=[]
            for j in range(37):
                t=j/36;theta=-math.pi/2+half*math.pi+t*math.pi
                opening=max(0,(.94-z)/.46);theta+=(1 if half==0 else 1)*.15*opening*(1-2*t)
                folds=(.009*np.sin(theta*14+.3*z)+.004*np.cos(theta*22-4*z))*(.23+opening)
                row.append(((rx+folds)*np.cos(theta),-.004+(ry+folds)*np.sin(theta),z+(.028*abs(np.cos(theta))+.012*np.sin(theta*5))*opening))
            rows.append(row)
        accessory('RidingCoat'+str(half),rows,robe)
        accessory('LowerHem'+str(half),[rows[0],[(np.array(a)*.71+np.array(b)*.29+np.array([.001*np.sign(a[0]),.001*np.sign(a[1]),0])).tolist() for a,b in zip(rows[0],rows[1])]],strap)
    # Cut a shoulder mantle on the bias; overlap its long edge on one side, leaving the opposite arm free.
    mantle=[]
    for i in range(16):
        t=i/15; row=[]
        for j in range(73):
            angle=-math.pi/2+j*2*math.pi/72;x=np.cos(angle);y=np.sin(angle)
            sweep=.5-.5*x
            radii=np.interp(t,[0,.35,.72,1],[.075,.206,.245,.267])
            depth=np.interp(t,[0,.35,.72,1],[.085,.13,.171,.178])
            z=1.385-.033*t-(.109+.135*sweep)*t*t
            fold=t*(.006*np.sin(angle*12+.8*t)+.004*np.cos(angle*17))
            row.append(((radii+fold)*x,-.005+(depth+fold)*y,z))
        mantle.append(row)
    accessory('HarborMantle',mantle,lining)
    accessory('ShoulderHem',[[tuple(np.array(p)+[.003*np.sign(p[0]),.003*np.sign(p[1]),.001]) for p in row] for row in mantle[-2:]],strap)
    def cross_y(x,z,back=False):
        sample=cv[(np.abs(cv[:,0]-x)<.045)&(np.abs(cv[:,2]-z)<.035),1]
        if len(sample):
            result=(sample.max()+.012) if back else (sample.min()-.012)
            for zz,rx,ry in sections:
                if abs(z-zz)<.07:
                    ext=math.sqrt(max(0,1-(x/rx)**2))*ry+.013
                    result=max(result,ext) if back else min(result,-ext)
            return result
        return (.11 if back else -.14)
    for back in [False,True]:
        ribbon=[]
        for i in range(25):
            t=i/24;z=shoulder+.075+(waist-.035-shoulder-.075)*t;x=-.145+.295*t
            row=[]
            for j in range(7):
                u=j/6-.5;xx=x+u*.078;zz=z+u*.038;yy=cross_y(xx,zz,back)
                row.append((xx,yy+(1 if back else -1)*(.006*(1-4*u*u)),zz))
            ribbon.append(row)
        accessory('CrossBelt'+('Back' if back else 'Front'),ribbon,strap)
    # Belt fitted to radial cross sections, with a narrow turned border and woven relief.
    ribbon=[]
    for i in range(65):
        x=math.cos(2*math.pi*i/64);y=math.sin(2*math.pi*i/64);row=[]
        for j in range(7):
            z=waist-.065+j*.013
            pts=cv[np.abs(cv[:,2]-z)<.045,:2]
            angle=np.arctan2(pts[:,1],pts[:,0]);a=math.atan2(y,x);diff=np.abs(np.arctan2(np.sin(angle-a),np.cos(angle-a)))
            radii=np.linalg.norm(pts,axis=1);sel=radii[(diff<.20)&(np.abs(pts[:,0])<.245)]
            rr=np.percentile(sel,90) if len(sel) else 1/np.sqrt((x/.186)**2+(y/.143)**2)
            silhouette=1/np.sqrt((x/.191)**2+(y/.16)**2)
            rr=max(rr+.013,silhouette+.008);row.append((x*rr,y*rr,z+.008*x))
        ribbon.append(row)
    accessory('WaistWrap',ribbon,strap)
slots={'hips':'root','spine':'spine03','head':'head','leftEye':'eye.L','rightEye':'eye.R'}
for side,s in [('left','L'),('right','R')]:
    for role,n in [('UpperArm','upperarm01'),('LowerArm','lowerarm01'),('Hand','wrist'),('UpperLeg','upperleg01'),('LowerLeg','lowerleg01'),('Foot','foot')]:
        slots[side+role]=n+'.'+s
(dest/'bones.json').write_text(json.dumps(slots))
(dest/'surfaces.json').write_text(json.dumps(dict(materials=manifest,head='head',leftEye='eye.L',rightEye='eye.R')))
bpy.ops.object.select_all(action='DESELECT')
for o in bpy.context.scene.objects:o.select_set(True)
bpy.ops.export_scene.gltf(filepath=str(root/(actor+'.standard.glb')),export_format='GLB',export_skins=True,export_morph=True,export_animations=False)
print('HARBOR_MESH_OK', len(bones), 'body faces',len(mesh['fvert'][body_faces]))
