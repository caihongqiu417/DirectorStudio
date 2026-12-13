// MapStudio stores bark and foliage in separate InstancedMeshes. The per-object
// ID is the join key. No writes to prototype buffers, transforms or materials.
const vertexMotion=`
#ifdef USE_INSTANCING
  ivec2 entry=ivec2((gl_InstanceID % 128)*4,gl_InstanceID / 128);
  vec4 mainBend=texelFetch(canopyMotion,entry,0);
  if(mainBend.z>0.0){
    vec4 twig=texelFetch(canopyMotion,entry+ivec2(1,0),0);
    vec4 locus=texelFetch(canopyMotion,entry+ivec2(2,0),0);
    vec2 shape=texelFetch(canopyMotion,entry+ivec2(3,0),0).xy;
    // The native pigment pass also adds a fixed +X sway. Keep its colour,
    // replace only the selected instances' animation by the spatial field.
    #ifdef LEAF_PIGMENT
      transformed=position;
    #endif
    mat3 basis=mat3(modelMatrix)*mat3(instanceMatrix);
    vec3 rel=basis*transformed;
    float h=clamp(transformed.y/shape.y,0.,1.);
    float arm=clamp(length(rel.xz)/mainBend.w,0.,1.);
    float tip=arm*min(1.,h*5.);
    vec3 offset=(rel-locus.xyz)/locus.w;
    float localBend=(.19*h*h+tip)*exp(-dot(offset,offset));
    float wave=tip*sin(canopyTime*3.7+shape.x+dot(rel,vec3(.86,1.15,.6)));
    vec3 shift=twig.xyz*localBend;
    shift.xz+=mainBend.xy*(h*h+tip*.32+wave*.16);
    shift.y-=dot(mainBend.xy,rel.xz)*h/mainBend.z;
    shift.y+=twig.w*(wave*.55+tip*.35*sin(canopyTime*9.+shape.x+rel.z*3.+rel.x*4.));
    transformed+=inverse(basis)*shift;
  }
#endif
#include <project_vertex>
`

function batchPass(T,mesh,slots,clock){
  const rows=Math.ceil(slots.length/128),data=new Float32Array(512*rows*4)
  const texture=new T.DataTexture(data,512,rows,T.RGBAFormat,T.FloatType)
  const originals={material:mesh.material,customDepthMaterial:mesh.customDepthMaterial,
    customDistanceMaterial:mesh.customDistanceMaterial}
  function wrap(original){
    const m=original.clone()
    if(original.defines)m.defines={...original.defines}
    const key=original.customProgramCacheKey()
    m.customProgramCacheKey=()=>key+'|canopy-v1'
    m.onBeforeCompile=(shader,renderer)=>{
      original.onBeforeCompile(shader,renderer)
      shader.uniforms.canopyMotion={value:texture}
      shader.uniforms.canopyTime=clock
      shader.vertexShader='uniform highp sampler2D canopyMotion; uniform float canopyTime;\n'+
        shader.vertexShader.replace('#include <project_vertex>',vertexMotion)
    }
    return m
  }
  const owned={material:wrap(mesh.material),
    customDepthMaterial:wrap(mesh.customDepthMaterial??new T.MeshDepthMaterial({depthPacking:T.RGBADepthPacking})),
    customDistanceMaterial:wrap(mesh.customDistanceMaterial??new T.MeshDistanceMaterial())}
  Object.assign(mesh,owned)
  const bounds=mesh.boundingSphere
  if(bounds){
    mesh.boundingSphere=bounds.clone()
    let margin=0
    for(const t of slots)if(t)margin=Math.max(margin,.28*t.height+.18*t.radius+.7)
    mesh.boundingSphere.radius+=margin
  }
  function update(){
    for(let i=0;i<slots.length;i++){
      const t=slots[i]
      if(!t)continue
      const k=i*16
      data[k]=t.dx;data[k+1]=t.dz;data[k+2]=t.height;data[k+3]=t.radius
      data[k+4]=t.bx;data[k+5]=t.by;data[k+6]=t.bz;data[k+7]=t.flutter
      data[k+8]=t.cx;data[k+9]=t.cy;data[k+10]=t.cz;data[k+11]=t.reach
      data[k+12]=t.phase;data[k+13]=t.localHeight
    }
    texture.needsUpdate=true
  }
  function dispose(){
    for(const key of Object.keys(owned)){
      if(mesh[key]===owned[key])mesh[key]=originals[key]
      owned[key].dispose()
    }
    if(bounds)mesh.boundingSphere=bounds
    texture.dispose()
  }
  return {update,dispose}
}

function foliage(m){
  return m.material.userData?.deciduous!==undefined||!!m.material.defines?.LEAF_PIGMENT||
    (m.material.alphaTest>0&&!!m.material.map)
}

// One representative per occupied cell. Sample leaf card centres, not the
// transparent corners of the atlas. Fill long bark edges between trunk rings.
function samplePart(T,m){
  const g=m.geometry,pos=g.attributes.position,uv=g.attributes.uv
  const leaf=foliage(m),box=new T.Box3().setFromBufferAttribute(pos)
  const cell=Math.max(.035,Math.min(.26,box.max.y/25))
  const points=[],cells=new Set(),a=new T.Vector3(),b=new T.Vector3(),v=new T.Vector3()
  function add(p){
    const key=Math.floor(p.x/cell)+','+Math.floor(p.y/cell)+','+Math.floor(p.z/cell)
    if(cells.has(key))return
    cells.add(key)
    points.push(p.clone())
  }
  const cards=leaf&&uv&&m.material.defines?.LEAF_PIGMENT&&pos.count%4===0
  if(cards){
    for(let i=0;i<pos.count;i+=4){
      a.fromBufferAttribute(pos,i);b.fromBufferAttribute(pos,i+2)
      add(a.lerp(b,.5))
    }
  }else{
    for(let i=0;i<pos.count;i++)add(a.fromBufferAttribute(pos,i))
    const index=g.index
    for(let i=0;i<(index?.count??pos.count);i+=3){
      for(let k=0;k<3;k++){
        const j=i+k,l=i+(k+1)%3
        a.fromBufferAttribute(pos,index?index.getX(j):j)
        b.fromBufferAttribute(pos,index?index.getX(l):l)
        const n=Math.min(24,Math.ceil(a.distanceTo(b)/cell))
        for(let s=1;s<n;s++)add(v.lerpVectors(a,b,s/n))
      }
    }
  }
  return {box,points,leaf,cell}
}

function inventory(T,scene,treeIds){
  const batches=[],catalog=new Map(),samples=new WeakMap(),trees=new Map()
  scene.updateMatrixWorld(true)
  scene.traverse(m=>{
    if(!m.isInstancedMesh||!m.userData.ids||!m.geometry.attributes.position||Array.isArray(m.material))return
    batches.push(m)
    if(!treeIds&&m.material.defines?.LEAF_PIGMENT)
      for(const id of m.userData.ids)catalog.set(id,true)
  })
  const allowed=treeIds??catalog
  const bindings=[]
  for(const mesh of batches){
    const ids=mesh.userData.ids.slice(0,mesh.count)
    if(!ids.some(id=>allowed.has(id)))continue
    const g=mesh.geometry
    if(!samples.has(g))samples.set(g,samplePart(T,mesh))
    const part=samples.get(g)
    for(let i=0;i<ids.length;i++){
      const id=ids[i]
      if(!allowed.has(id))continue
      let tree=trees.get(id)
      if(!tree){
        const matrix=new T.Matrix4()
        mesh.getMatrixAt(i,matrix)
        matrix.premultiply(mesh.matrixWorld)
        if(!matrix.determinant())continue
        const {x,y,z}=new T.Vector3().setFromMatrixPosition(matrix)
        matrix.setPosition(0,0,0)
        tree={id,x,y,z,matrix,parts:[],localHeight:0,radius:.01,tint:new T.Color()}
        trees.set(id,tree)
      }
      tree.parts.push(part)
      tree.localHeight=Math.max(tree.localHeight,part.box.max.y)
      const bounds=part.box.clone().applyMatrix4(tree.matrix)
      tree.radius=Math.max(tree.radius,Math.hypot(Math.max(-bounds.min.x,bounds.max.x),Math.max(-bounds.min.z,bounds.max.z)))
      if(part.leaf){
        if(mesh.instanceColor)mesh.getColorAt(i,tree.tint)
        if(mesh.material.color)tree.tint.multiply(mesh.material.color)
        tree.evergreen=mesh.material.userData?.deciduous===false
      }
    }
    bindings.push({mesh,ids})
  }
  const descriptors=[]
  for(const tree of trees.values()){
    const {id,x,y,z,matrix,localHeight,radius,evergreen,parts}=tree
    const height=localHeight*new T.Vector3().setFromMatrixColumn(matrix,1).length()
    if(!(height>0))continue
    const scale=matrix.getMaxScaleOnAxis()
    function probes(){
      const result=[],v=new T.Vector3()
      for(const part of parts)for(const p of part.points){
        v.copy(p).applyMatrix4(matrix)
        result.push({x:v.x,y:v.y,z:v.z,h:p.y/localHeight,leaf:part.leaf,
          radius:Math.min(.35,part.cell*scale*(part.leaf ? .92 : .68))})
      }
      return result
    }
    descriptors.push({id,x,y,z,height,localHeight,radius,evergreen,probes})
  }
  return {descriptors,bindings,trees}
}

function leafBatch(T,scene,trees,capacity){
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute([
    -.56,0,0,-.22,.04,-.19,.12,.07,-.23,.55,.01,0,.18,.06,.2,-.18,.05,.16,-.05,-.04,0
  ],3))
  g.setIndex([0,6,1,1,6,2,2,6,3,3,6,4,4,6,5,5,6,0])
  g.computeVertexNormals()
  const mesh=new T.InstancedMesh(g,new T.MeshLambertMaterial({side:T.DoubleSide}),capacity)
  mesh.name='canopy.shed'
  mesh.frustumCulled=false;mesh.receiveShadow=true;mesh.count=0
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  scene.add(mesh)
  const temp=new T.Object3D(),color=new T.Color(),up=new T.Vector3(0,1,0),normal=new T.Vector3()
  function draw(leaves){
    mesh.count=leaves.length;mesh.visible=mesh.count>0
    for(let i=0;i<mesh.count;i++){
      const p=leaves[i],size=p.size*Math.min(1,p.life*2.8)
      temp.position.set(p.x,p.y,p.z)
      temp.scale.set(size,size,p.needle ? size*.32 : size)
      if(p.settled){
        if(p.normal)normal.copy(p.normal).normalize()
        else normal.copy(up)
        temp.quaternion.setFromUnitVectors(up,normal)
        temp.rotateY(p.phase)
      }else{
        temp.rotation.set(.46*Math.sin(p.phase+p.age*6),p.phase+p.age*1.8,1.1*Math.sin(p.age*4+p.phase))
      }
      temp.updateMatrix()
      mesh.setMatrixAt(i,temp.matrix)
      color.copy(trees.get(p.treeId).tint).multiplyScalar(.98+.24*Math.cos(p.phase))
      mesh.setColorAt(i,color)
    }
    if(mesh.count){mesh.instanceMatrix.needsUpdate=true;mesh.instanceColor.needsUpdate=true}
  }
  return {draw,dispose(){scene.remove(mesh);mesh.dispose();g.dispose();mesh.material.dispose()}}
}

// Retarget onto the sampled skeleton, never onto the placement transform.
// Only rotations owned by this layer may be undone on a repeated draw.
function branchPose(T){
  const rigs=new WeakMap(),actors=new Map(),applied=[]
  const pos=o=>o.getWorldPosition(new T.Vector3())
  const orientation=o=>o.getWorldQuaternion(new T.Quaternion())
  function bind(root){
    if(rigs.has(root))return rigs.get(root)
    const bones=new Map()
    root.traverse(b=>{
      if(!b.isBone)return
      const key=b.name.toLowerCase().replace(/^mixamorig[:_]?/,'').replace(/[^a-z0-9]/g,'')
      bones.set(key,b)
    })
    const pick=(...names)=>names.map(k=>bones.get(k)).find(Boolean)
    const head=pick('head'),chest=pick('spine03','chest','spine2','spine1','spine')
    const arms=[]
    for(const [s,side] of [['l','left'],['r','right']]){
      const upper=pick('upperarm'+s,'upperarm01'+s,side+'arm')
      const lower=pick('lowerarm'+s,'lowerarm01'+s,side+'forearm')
      const hand=pick('wrist'+s,'hand'+s,side+'hand')
      if(upper&&lower&&hand)arms.push({upper,lower,hand})
    }
    const rig={head,chest,arms}
    if(head){
      const height=pos(head).y-pos(root).y
      if(height>.2)rig.height=height*1.13
    }
    rigs.set(root,rig)
    return rig
  }
  function targets(list){
    actors.clear()
    return list.map((a,i)=>{
      if(!a?.root?.traverse)return a
      const rig=bind(a.root)
      const yaw=Number.isFinite(a.yaw)?a.yaw:a.root.rotation.y
      actors.set(a.id??i,{rig,root:a.root,yaw})
      return {...a,height:a.height??rig.height,yaw}
    })
  }
  function clear(){
    for(const {bone,base,after} of applied){
      // An animation mixer may already have supplied the next frame.
      if(bone.quaternion.equals(after))bone.quaternion.copy(base)
    }
    if(applied.length)for(const {root} of actors.values())root.updateWorldMatrix(true,true)
    applied.length=0
  }
  function rotate(bone,delta){
    const base=bone.quaternion.clone(),q=orientation(bone.parent)
    bone.quaternion.premultiply(q.clone().invert().multiply(delta).multiply(q)).normalize()
    applied.push({bone,base,after:bone.quaternion.clone()})
  }
  function aim(bone,end,goal){
    const origin=pos(bone),from=pos(end).sub(origin),to=goal.clone().sub(origin)
    if(from.lengthSq()<1e-9||to.lengthSq()<1e-9)return
    rotate(bone,new T.Quaternion().setFromUnitVectors(from.normalize(),to.normalize()))
  }
  function shield({upper,lower,hand},head,right,forward,weight){
    // Solve for a wrist just in front of the cheek. Pole points out and down
    // so the elbow stays outside the ribs. Preserve the source wrist rotation.
    const a=pos(upper),b=pos(lower),c=pos(hand)
    const u=a.distanceTo(b),v=b.distanceTo(c),length=u+v
    if(Math.min(u,v)<.015)return
    const goal=pos(head).addScaledVector(right,.25*length).addScaledVector(forward,.56*length)
    goal.y+=.045*length
    const axis=goal.clone().sub(a),d=T.MathUtils.clamp(axis.length(),Math.abs(u-v)+.001,.96*length)
    if(axis.lengthSq()<1e-8)return
    axis.normalize()
    const along=(d*d+u*u-v*v)/(2*d)
    const pole=right.clone().multiplyScalar(.74)
    pole.y=-1
    pole.projectOnPlane(axis).normalize()
    const elbow=a.clone().addScaledVector(axis,along).addScaledVector(pole,Math.sqrt(Math.max(0,u*u-along*along)))
    const start=applied.length
    aim(upper,lower,elbow)
    aim(lower,hand,a.clone().addScaledVector(axis,d))
    for(let i=start;i<applied.length;i++){
      const record=applied[i]
      record.bone.quaternion.slerpQuaternions(record.base,record.after,weight)
      record.after.copy(record.bone.quaternion)
    }
  }
  function apply(reactions){
    clear()
    for(const [id,r] of reactions){
      const item=actors.get(id)
      if(!item)continue
      const {rig:{head,chest,arms},root,yaw}=item
      const right=new T.Vector3(Math.cos(yaw),0,-Math.sin(yaw))
      const forward=new T.Vector3(Math.sin(yaw),0,Math.cos(yaw))
      const tilt=(bone,x,y,z)=>{
        if(!bone)return
        const q=new T.Quaternion().setFromAxisAngle(right,x)
        q.multiply(new T.Quaternion().setFromAxisAngle(forward,z))
        q.multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),y))
        rotate(bone,q)
      }
      tilt(chest,r.duck*.62,r.turn*.63,r.lean)
      tilt(head,r.duck*.62,r.turn*.54,-r.lean*.21)
      if(head&&r.guard>.002){
        right.multiplyScalar(r.side)
        const arm=arms.find(({upper})=>pos(upper).sub(pos(root)).dot(right)>0)
        if(arm)shield(arm,head,right,forward,r.guard)
      }
      root.updateWorldMatrix(true,true)
    }
  }
  return {targets,apply,clear,reset(){clear();actors.clear()}}
}

export function createCanopyView(stage,{createCanopy,surface,windAt,rules,seed,maxLeaves=256,onContact}={}){
  const {THREE:T,scene,treeIds}=stage
  const {descriptors,bindings,trees}=inventory(T,scene,treeIds)
  maxLeaves=Number.isFinite(maxLeaves)?Math.max(0,Math.min(4096,Math.floor(maxLeaves))):256
  const engine=createCanopy({trees:descriptors,windAt,rules,seed,maxLeaves,
    surface:surface??stage.surface??((x,z)=>({height:stage.ground?.(x,z)??0}))})
  const index=new Map(engine.trees.map(t=>[t.id,t])),clock={value:0}
  const passes=bindings.map(({mesh,ids})=>batchPass(T,mesh,ids.map(id=>index.get(id)),clock))
  const litter=index.size&&maxLeaves?leafBatch(T,scene,trees,maxLeaves):null
  const posing=branchPose(T)
  let disposed=false
  function draw(){
    if(disposed)return
    posing.apply(engine.reactions)
    clock.value=engine.time
    for(const p of passes)p.update()
    litter?.draw(engine.leaves)
    return {trees:index.size,batches:passes.length,leaves:engine.leaves.length,contacts:engine.contacts.length}
  }
  function step(dt,input){
    if(disposed)return
    posing.clear()
    const actors=posing.targets(index.size?input?.actors??[]:[])
    const contacts=engine.step(dt,{...input,actors})
    if(onContact)for(const c of contacts)onContact(c)
    return contacts
  }
  function reset(){if(!disposed){posing.reset();engine.reset();draw()}}
  function dispose(){
    if(disposed)return
    disposed=true
    posing.reset()
    litter?.dispose()
    for(const p of passes)p.dispose()
    engine.reset()
  }
  draw()
  return {step,draw,reset,dispose,beforePose:posing.clear,configure:engine.configure,setRules:engine.configure,engine,get contacts(){return engine.contacts}}
}
