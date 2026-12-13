// Three.js adapter for the Harbor actors. Call after dialogue posing, with the
// placement group at identity, before applying the host's world translation/yaw.
import {Vector3,Quaternion,Euler} from 'three'
import {kineticsAt} from '../sdk/kinetics.mjs'

const V=(...v)=>new Vector3(...v)
const forward=V(0,0,1),up=V(0,1,0),across=V(1,0,0)
const orient=o=>o.getWorldQuaternion(new Quaternion())
const world=o=>o.getWorldPosition(V())
const line=(a,b)=>world(b).sub(world(a)).normalize()
const turn=(x,y,z)=>new Quaternion().setFromEuler(new Euler(x,y,z,'YXZ'))
const around=(axis,angle)=>new Quaternion().setFromAxisAngle(axis,angle)
const between=(a,b)=>new Quaternion().setFromUnitVectors(a,b)
const ease=x=>(x=Math.max(0,Math.min(1,x)),x*x*(3-2*x))
const set=(o,q)=>o.quaternion.copy(orient(o.parent).invert().multiply(q))
const add=(o,q)=>set(o,q.multiply(orient(o)))
const aim=(o,end,d)=>add(o,between(line(o,end),d.normalize()))

// Align the bind forearm with +Z once. Swinging from this reference avoids a
// half-turn when the raised forearm points back along its bind direction.
function armBind({arm,elbow,wrist,middle,s,sign},bones){
  const normal=line(bones['finger5-1'+s],bones['finger2-1'+s]).cross(line(wrist,middle)).normalize()
  if(normal.x*sign>0)normal.negate()
  const curl=line(wrist,middle).cross(normal).normalize().applyQuaternion(orient(wrist).invert())
  const fingers=[]
  for(let i=2;i<=5;i++){
    for(let j=1;j<=3;j++){
      const joint=bones['finger'+i+'-'+j+s]
      fingers.push({joint,rest:joint.quaternion.clone(),curl:([0,.44,.65,.35][j])*(.78+.07*i)})
    }
  }
  return {
    sleeve:orient(arm),axis:line(arm,elbow),
    fore:between(line(elbow,wrist),forward).multiply(orient(elbow)),
    hand:between(line(wrist,middle),forward).multiply(orient(wrist)),
    fingers,curl
  }
}

function gesture(limb,bind,pose,amount,yaw,bones,pitch=0){
  const {arm,elbow,wrist,s,sign}=limb
  const upper=V(...pose.upper).applyAxisAngle(across,pitch).applyAxisAngle(up,yaw)
  const lower=V(...pose.lower).applyAxisAngle(across,pitch).applyAxisAngle(up,yaw)
  const old=[orient(arm),orient(elbow),orient(wrist)]
  // The clavicle protracts as the elbow clears the ribcage. The two arms
  // contribute independently, including the counterweight behind the torso.
  add(bones['clavicle'+s],turn(0,-sign*upper.z*.21*amount,sign*(upper.y+.75)*.16*amount))
  set(arm,old[0].slerp(between(bind.axis,upper).multiply(bind.sleeve),amount))
  const fore=between(forward,lower)
  fore.premultiply(around(lower,pose.twist))
  set(elbow,old[1].slerp(fore.clone().multiply(bind.fore),amount))
  const hand=fore.multiply(around(across,-pose.lift)).multiply(bind.hand)
  set(wrist,old[2].slerp(hand,amount))
  const axis=bind.curl.clone().applyQuaternion(orient(wrist))
  for(const {joint,rest,curl} of bind.fingers){
    joint.quaternion.slerp(rest,amount)
    add(joint,around(axis,curl*(1-pose.open)*amount))
  }
}

function plant({thigh,calf,foot,a,b,flat,sign},ankle,stance,yaw=0,pitch=0,kneel=0){
  const hip=world(thigh),axis=ankle.clone().sub(hip),d=axis.length()
  axis.normalize()
  const pole=V(sign*(.095+.23*stance),0,1)
  if(kneel)pole.lerp(V(0,-1,.16),kneel)
  pole.addScaledVector(axis,-axis.dot(pole)).normalize()
  const along=(a*a-b*b+d*d)/(2*d)
  const h=Math.sqrt(Math.max(0,a*a-along*along))
  aim(thigh,calf,pole.multiplyScalar(h).addScaledVector(axis,along))
  aim(calf,foot,ankle.clone().sub(world(calf)))
  set(foot,pitch?turn(pitch,yaw,0).multiply(flat):yaw?around(up,yaw).multiply(flat):flat)
}

// A toe plant depends on the last and sole of the fitted boot. Measure its
// Y/Z profile in the bind pose, before posing the skeleton for the first time.
function groundSupport(body,garment,ankle,ground){
  if(!garment)return null
  const profile=[],knee=[],v=V()
  // The extra mesh is never rendered. Only its geometry and binding are
  // needed to measure the current performer's leg before a costume switch.
  const fitted=garment.clone(false)
  fitted.skeleton=body.getObjectByName('FaceBody').skeleton
  fitted.bindMatrixInverse.identity()
  const {index,attributes:{position}}=fitted.geometry
  const vertices=index?new Set(index.array):Array.from({length:position.count},(_,i)=>i)
  for(const i of vertices){
    if(position.getX(i)>=0||position.getY(i)>.62)continue
    fitted.getVertexPosition(i,v)
    if(v.y>ankle.y+.10)knee.push(i)
    else if(v.z>=ankle.z)profile.push(v.y-ankle.y,v.z-ankle.z)
  }
  const heel=pitch=>{
    const c=Math.cos(pitch),s=Math.sin(pitch)
    let height=ankle.y-ground
    for(let i=0;i<profile.length;i+=2)height=Math.max(height,s*profile[i+1]-c*profile[i])
    return height+ground-ankle.y
  }
  const kneeGap=()=>{
    let y=Infinity
    for(const i of knee)y=Math.min(y,fitted.getVertexPosition(i,v).y)
    return y-ground
  }
  return {heel,kneeGap}
}

export function bindKinetics({body,bones,limbs,ground=0,garment}){
  const arms=limbs.map(l=>armBind(l,bones))
  const support=groundSupport(body,garment,world(limbs[1].foot),ground)
  const length=limbs.reduce((total,l)=>total+l.a+l.b,0)/2
  const {root}=bones
  const homeY=world(root).y
  return (input,context={})=>{
    const p=kineticsAt(input,context)
    if(!p)return
    const ankles=limbs.map(({foot,target,j,sign})=>{
      const at=target?.clone()??world(foot)
      // Widen the base one foot at a time. The host holds stance at 1
      // between beats so neither foot has to reset at a cut.
      const u=Math.max(0,Math.min(1,2*p.stance-j))
      const stride=u*u*(3-2*u)
      at.x+=sign*length*.10*stride
      at.z+=sign*length*.125*stride
      at.y+=p.air+length*.048*Math.sin(Math.PI*u)**2
      const travel=context.step?.swing?.[j]
      if(input.knee){
        // Touch down on the front sole and the rear toes. Keep those
        // placements while the hips and shoulder girdle settle into a kneel.
        at.z+=length*(j?-.45:.21)*input.knee
        if(j&&support)at.y+=support.heel(.88*input.knee)
      }
      if(travel?.yaw){
        // Rotate only the actor-relative offset, not the scheduled displacement.
        // This keeps the support foot still when a turn overlaps the first lift.
        const shift=V(travel.x,0,travel.z).applyAxisAngle(up,-context.yaw)
        at.sub(shift).applyAxisAngle(up,travel.yaw).add(shift)
      }
      return at
    })
    const head=orient(bones.head)
    const offset=V(p.x,-p.drop,p.z).multiplyScalar(length)
    if(input.kind==='drive'&&context.step?.distance){
      const t=input.t
      // Anticipate the reach of both legs at double support, before extending
      // the lead foot. Avoid adding the walk solver's knee bend a second time.
      const span=Math.min(.83*length,.5*context.step.distance+.16*length*p.stance)
      const compression=length-Math.sqrt(length*length-span*span)
      const load=ease((t-.112)/.335)*ease((.78-t)/.31)
      const catchUp=ease((t-.54)/.255)*ease((1.14-t)/.345)
      const knee=.055*length+(compression-.055*length)*load
      const accent=p.drop*length
      // Round off the transfer from full extension to the trailing knee.
      const overlap=Math.max(0,.055-Math.abs(knee-accent))
      const loaded=Math.max(accent,knee)+overlap*overlap/.22
      const transfer=ease(t/.19)*ease((input.duration-t)/.21)
      const fall=homeY-world(root).y-loaded-.019*catchUp
      offset.y+=(fall-offset.y)*transfer
      offset.z+=.064*catchUp*transfer
    }
    offset.y+=p.air
    add(root,turn(.19*p.lean,p.hips,.23*p.roll))
    // Use the rotated hip locations and actual segment lengths. Lower the
    // pelvis only as far as needed to keep both scheduled ankles reachable.
    for(const {j,a,b,thigh} of limbs){
      const diff=ankles[j].clone().sub(world(thigh))
      const vertical=Math.sqrt(Math.max(0,(a+b-.0008)**2-(diff.x-offset.x)**2-(diff.z-offset.z)**2))
      offset.y=Math.min(offset.y,diff.y+vertical)
    }
    root.position.copy(root.parent.worldToLocal(world(root).add(offset)))
    function plantLegs(){
      for(const l of limbs){
        const shift=context.step?.swing?.[l.j]
        const toe=shift?.pitch||0
        const knee=l.j?(input.knee||0):0
        plant(l,ankles[l.j],p.stance,shift?.yaw,toe+.88*knee,knee)
      }
    }
    plantLegs()
    if(input.down>.79&&support&&p.air===0){
      // Fit the bent knee to the dressed surface, not the joint centre.
      for(let pass=0;pass<2;pass++){
        root.updateWorldMatrix(true,true)
        const gap=support.kneeGap()
        if(pass&&gap>0)break
        const dy=Math.max(-.04,Math.min(.07,.002-gap))*(gap<0?1:ease((input.down-.79)/.21))
        root.position.copy(root.parent.worldToLocal(world(root).add(V(0,dy,0))))
        plantLegs()
      }
    }
    for(const [joint,fraction] of [[bones.spine04,.25],[bones.spine03,.35],[bones.spine01,.40]]){
      add(joint,turn(.81*p.lean*fraction,(p.turn-p.hips)*fraction,.77*p.roll*fraction))
    }
    // Preserve speech, eye movement and tracking. Share counter-rotation
    // between neck and skull, letting part of the impulse reach the head.
    const goal=turn(p.chin,p.look,.38*p.roll).multiply(head)
    const correction=goal.clone().multiply(orient(bones.head).invert())
    add(bones.neck01,new Quaternion().slerp(correction,.56))
    set(bones.head,goal)
    const gaze=Math.max(-.67,Math.min(.67,context.gaze??0))
    for(const limb of limbs){
      const j=limb.j
      const aim=p.arms[j].aim||0
      const pitch=aim*Math.max(-.47,Math.min(.59,context.pitch??0))
      gesture(limb,arms[j],p.arms[j],p.amount,gaze*.82+.18*p.turn*(1-aim),bones,pitch)
    }
  }
}
