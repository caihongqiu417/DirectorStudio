// The animation owns actor roots and timing. This pass changes only local bone
// transforms between the sampled clip and the canopy/prop reactions.
function bind(root,T){
  const bones=new Map(),meshes=[]
  root.traverse(n=>{
    if(n.isBone)bones.set(n.name.toLowerCase().replace(/^mixamorig[:_]?/,'').replace(/[^a-z0-9]/g,''),n)
    if(n.isSkinnedMesh&&n.visible&&n.skeleton)meshes.push(n)
  })
  const pick=(...keys)=>keys.map(key=>bones.get(key)).find(Boolean)
  const hips=pick('pelvis','hips','root')
  const spine=pick('spine03','spine01','spine1','spine','chest')
  const legs=[['l','left'],['r','right']].map(([s,side])=>({
    upper:pick('thigh'+s,'upperleg01'+s,'upperleg'+s,side+'upleg'),
    knee:pick('calf'+s,'lowerleg01'+s,'lowerleg'+s,side+'leg'),
    ankle:pick('foot'+s,side+'foot'),
    arm:pick('upperarm01'+s,'upperarm'+s,side+'arm'),
    sole:[]
  }))
  if(!hips||legs.some(l=>!l.upper||!l.knee||!l.ankle))return null

  // Find contact vertices once by skin weights, independent of the artist's
  // mesh names and bind axes. Keep the lowest vertex in each ~4 cm cell.
  const sides=new Map(),bins=[new Map(),new Map()]
  legs.forEach((l,i)=>l.ankle.traverse(n=>{if(n.isBone)sides.set(n,i)}))
  const v=new T.Vector3()
  for(const mesh of meshes){
    const {skinIndex,skinWeight}=mesh.geometry.attributes
    if(!skinIndex||!skinWeight)continue
    const side=mesh.skeleton.bones.map(b=>sides.get(b))
    if(!side.some(s=>s!=null))continue
    for(let j=0;j<skinIndex.count;j++){
      let i
      for(let k=0;k<4;k++){
        const index=side[skinIndex.getComponent(j,k)]
        if(index!=null&&skinWeight.getComponent(j,k)>.22){i=index;break}
      }
      if(i==null)continue
      mesh.getVertexPosition(j,v).applyMatrix4(mesh.matrixWorld)
      const key=Math.floor(v.x/.04)+','+Math.floor(v.z/.04)
      if((bins[i].get(key)?.y??Infinity)>v.y)bins[i].set(key,{mesh,j,y:v.y})
    }
  }
  legs.forEach((l,i)=>{
    const points=[...bins[i].values()]
    const min=Math.min(...points.map(p=>p.y))
    l.sole=points.filter(p=>p.y<min+.1)
  })
  return {hips,spine,legs}
}

export function createStanceView(stage,{createStance,surface=stage.surface,windAt}){
  const T=stage.THREE,V=T.Vector3,Q=T.Quaternion,up=new V(0,1,0)
  const rigs=new Map(),pending=[],applied=[]
  const pos=o=>o.getWorldPosition(new V())
  const rot=o=>o.getWorldQuaternion(new Q())
  let enabled=true,disposed=false,drawn=false
  function beforePose(){
    for(const {bone,base,after} of applied.splice(0).reverse()){
      // The host might already have sampled the next animation frame.
      if(bone.position.equals(after.p))bone.position.copy(base.p)
      if(bone.quaternion.equals(after.q))bone.quaternion.copy(base.q)
    }
    if(drawn)for(const {root} of pending)root.updateMatrixWorld(true)
    drawn=false
  }
  const copy=bone=>({p:bone.position.clone(),q:bone.quaternion.clone()})
  function change(bone,fn){
    if(!bone)return
    const base=copy(bone)
    fn()
    applied.push({bone,base,after:copy(bone)})
  }
  function rotate(bone,delta){
    change(bone,()=>{
      const q=rot(bone.parent)
      bone.quaternion.premultiply(q.clone().invert().multiply(delta).multiply(q)).normalize()
    })
  }
  function aim(bone,end,target){
    const a=pos(bone),b=pos(end).sub(a),c=target.clone().sub(a)
    if(Math.min(b.lengthSq(),c.lengthSq())>1e-10)
      rotate(bone,new Q().setFromUnitVectors(b.normalize(),c.normalize()))
  }
  function readFoot(leg,y){
    const ankle=pos(leg.ankle)
    const points=leg.sole.map(({mesh,j})=>mesh.getVertexPosition(j,new V()).applyMatrix4(mesh.matrixWorld))
    if(!points.length)points.push(ankle.clone().addScaledVector(up,-.085))
    const bottom=Math.min(...points.map(v=>v.y))
    const center=new V()
    let n=0
    for(const v of points)if(v.y<=bottom+.032){center.add(v);n++}
    center.multiplyScalar(1/n)
    const sample=surface(center.x,center.z,y)??{}
    return {ankle,orientation:rot(leg.ankle),center,bottom,points,
      sample:{...sample,clearance:bottom-y}}
  }
  function solve(leg,raw,goal,forward){
    const {ankle,orientation,center,bottom,points}=raw
    const normal=new V().copy(goal.normal)
    const tilt=new Q().setFromUnitVectors(up,normal)
    const target=ankle.clone().addScaledVector(forward,-goal.back)
    // Adjust the pivot for shoe thickness and toe protrusion. Evaluate the
    // plane through this sole's centroid, keeping the source swing clearance.
    let deficit=-Infinity
    for(const p of points){
      const projected=p.clone().sub(ankle).applyQuaternion(tilt).add(ankle)
      const plane=bottom-((projected.x-center.x)*normal.x+(projected.z-center.z)*normal.z)/normal.y
      deficit=Math.max(deficit,plane-projected.y)
    }
    target.y+=goal.offset+deficit
    const a=pos(leg.upper),b=pos(leg.knee),c=pos(leg.ankle)
    const u=a.distanceTo(b),v=b.distanceTo(c)
    if(Math.min(u,v)<.015)return
    const axis=target.clone().sub(a)
    if(axis.lengthSq()<1e-9)return
    const d=T.MathUtils.clamp(axis.length(),Math.abs(u-v)+.00001,u+v-.00001)
    axis.normalize()
    const along=(d*d+u*u-v*v)/(2*d)
    // Preserve the clip's knee plane. Near extension it becomes ambiguous,
    // so use a small forward bias before normalising the pole vector.
    const pole=b.clone().sub(a).projectOnPlane(c.clone().sub(a).normalize())
    const bias=Math.max(0,.036-pole.length())
    pole.addScaledVector(forward,bias).projectOnPlane(axis).normalize()
    const knee=a.clone().addScaledVector(axis,along).addScaledVector(pole,Math.sqrt(Math.max(0,u*u-along*along)))
    aim(leg.upper,leg.knee,knee)
    aim(leg.knee,leg.ankle,a.clone().addScaledVector(axis,d))
    change(leg.ankle,()=>leg.ankle.quaternion.copy(rot(leg.ankle.parent).invert().multiply(tilt).multiply(orientation)).normalize())
    return pos(leg.ankle).distanceTo(target)
  }
  function step(dt,{actors=[],weather,wind,events=[]}={}){
    beforePose()
    pending.length=0
    if(!enabled||disposed)return
    const live=new Set()
    for(const actor of actors){
      const {root}=actor
      if(!root?.traverse)continue
      live.add(root)
      root.updateMatrixWorld(true)
      if(!rigs.has(root))rigs.set(root,{rig:bind(root,T),filter:createStance()})
      const {rig,filter}=rigs.get(root)
      if(!rig)continue
      const {x,y,z}=pos(root)
      const yaw=actor.yaw??root.rotation.y
      const feet=rig.legs.map(l=>readFoot(l,y))
      const pose=filter.step(dt,{...actor,y,yaw,feet:feet.map(f=>f.sample),weather,
        wind:windAt?.(x,y+1.25,z)??wind,events})
      pending.push({id:actor.id,root,rig,feet,yaw,pose})
    }
    for(const key of rigs.keys())if(!live.has(key))rigs.delete(key)
  }
  function draw(){
    if(disposed||!enabled||drawn)return
    drawn=true
    for(const record of pending){
      const {root,rig,feet,yaw,pose}=record
      const right=new V(Math.cos(yaw),0,-Math.sin(yaw)),forward=new V(Math.sin(yaw),0,Math.cos(yaw))
      change(rig.hips,()=>rig.hips.position.copy(rig.hips.parent.worldToLocal(pos(rig.hips).addScaledVector(up,pose.pelvis))))
      record.errors=rig.legs.map((l,i)=>solve(l,feet[i],pose.feet[i],forward))
      const delta=(pitch,roll)=>new Q().setFromAxisAngle(right,pitch).multiply(new Q().setFromAxisAngle(forward,roll))
      rotate(rig.spine,delta(pose.pitch,pose.roll))
      for(const l of rig.legs){
        if(!l.arm)continue
        const side=Math.sign(pos(l.arm).sub(pos(rig.hips)).dot(right))
        rotate(l.arm,delta(pose.armPitch,side*pose.spread))
      }
      root.updateMatrixWorld(true)
    }
  }
  function reset(){beforePose();pending.length=0;rigs.clear()}
  function dispose(){reset();disposed=true}
  function setEnabled(value){if(enabled!==!!value){reset();enabled=!!value}}
  function report(){
    return pending.map(({id,pose,feet,errors})=>({id,...structuredClone(pose),
      samples:feet.map(f=>({x:f.center.x,z:f.center.z,clearance:f.sample.clearance,
        material:f.sample.material,points:f.points.length})),errors:errors?.slice()}))
  }
  return {step,draw,beforePose,reset,dispose,setEnabled,report,get enabled(){return enabled&&!disposed}}
}
