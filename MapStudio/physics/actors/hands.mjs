import {add,sub,unit,len,dot,cross,rotate,compose,axisAngle} from './math.mjs'

const valid=(p,n=3)=>Array.isArray(p)&&p.length===n&&p.every(Number.isFinite)
const identity=[0,0,0,1]
const attached=/^(Wrist|Palm|(?:Hand)?(?:Thumb|Index|Middle|Ring|Little|Pinky).*)$/

// The two forearm directions determine swing only. Keep the captured twist.
function swing(from,to) {
  if(len(from)<1e-7||len(to)<1e-7)return identity
  const a=unit(from),b=unit(to),axis=cross(a,b)
  if(len(axis)<1e-7){
    if(dot(a,b)>0)return identity
    // At a half turn the cross product loses its axis. Choose the same
    // perpendicular on both sides of a noisy, nearly opposite direction.
    return [...unit(cross(a,Math.abs(a[1])<.9?[0,1,0]:[1,0,0])),0]
  }
  return axisAngle(unit(axis),Math.atan2(len(axis),dot(a,b)))
}

// joints is the private solved dictionary. Always read attached points from
// the source so pelvis and shoulder corrections are not applied twice.
export function adaptHands(actor,joints) {
  const source=actor.joints,patch={}
  if(!source||source===joints)return patch
  for(const side of ['Left','Right']){
    const name=side.toLowerCase(),hand=actor.hands?.[name]
    const available=k=>valid(source[k])&&valid(joints[k])
    const wrist=[side+'Hand',side+'Wrist'].find(available)
    const elbow=[side+'Forearm',side+'Elbow'].find(available)
    const anchor=wrist??[side+'Palm',elbow,side+'UpperArm','Chest','Pelvis'].find(available)
    if(!anchor)continue
    const q=wrist&&elbow?swing(sub(source[wrist],source[elbow]),sub(joints[wrist],joints[elbow])):identity
    if(q===identity&&len(sub(joints[anchor],source[anchor]))===0)continue
    const point=(p,key=anchor)=>valid(p)?add(joints[key],rotate(q,sub(p,source[key]))):p
    const orientation=v=>{
      if(!valid(v,4)||q===identity||len(v)<1e-9)return v
      const rotated=compose(q,v)
      const norm=len(rotated)
      return rotated.map(x=>x/norm)
    }
    const follows=k=>k.startsWith(side)&&attached.test(k.slice(side.length))
    for(const k of Object.keys(source)){
      if(k!==anchor&&follows(k))joints[k]=point(source[k])
    }
    if(elbow===side+'Forearm'&&valid(source[side+'Elbow']))
      joints[side+'Elbow']=point(source[side+'Elbow'],elbow)
    if(actor.rotations&&q!==identity){
      patch.rotations??={...actor.rotations}
      for(const [k,v] of Object.entries(actor.rotations)){
        if(k===side+'Hand'||k===side+'Forearm'||k===side+'Elbow'||follows(k))patch.rotations[k]=orientation(v)
      }
    }
    if(!hand)continue
    patch.hands??={...actor.hands}
    const out=patch.hands[name]={...hand}
    for(const key of ['palm','wrist','elbow']){
      if(valid(hand[key]))out[key]=point(hand[key],key==='elbow'?elbow:anchor)
    }
    if(valid(hand.normal))out.normal=rotate(q,hand.normal)
    for(const key of ['rotation','forearmRotation'])if(hand[key])out[key]=orientation(hand[key])
    if(hand.pads)out.pads=Object.fromEntries(Object.entries(hand.pads).map(([id,p])=>[id,point(p)]))
    if(hand.fingers)out.fingers=Object.fromEntries(Object.entries(hand.fingers).map(([id,chain])=>
      [id,Array.isArray(chain)?chain.map(p=>point(p)):chain]))
  }
  return patch
}
