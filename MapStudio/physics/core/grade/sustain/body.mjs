import {add,axisAngle,clamp,compose,cross,dist,dot,flat,len,mul,rotate,sub,unit} from '../../../actors/math.mjs'

const upper=['Spine','Chest','Neck','Head',...['Left','Right'].flatMap(s=>['UpperArm','Forearm','Hand'].map(v=>s+v))]

// Small-angle damped torso response about the pelvis. The source phase
// already accounts for the slowed feet. Let the upper body keep some
// incoming speed, then release the lean after the loaded leg lets go.
export function followThrough(project,raw,{seconds=.16,lean=4,blend=.42}={}){
  if(!(seconds>0&&seconds<1&&lean>0&&lean<=10&&blend>=0&&blend<=1))
    throw Error('请检查上身跟随时间、前倾角和受力权重')
  const {id,fps,frames}=raw
  const start=frames.findIndex(f=>f.contacts.some(c=>c.impulse>1e-6))
  if(start<2)throw Error('受力前没有足够的步态')
  const source=structuredClone(project)
  const pelvis=i=>frames[i].joints.Pelvis
  const from=Math.max(0,start-Math.round(.25*fps))
  const forward=unit(flat(sub(pelvis(start-1),pelvis(from))))
  const speed=dot(sub(pelvis(start-1),pelvis(from)),forward)*fps/(start-1-from)
  if(speed<.03)throw Error('无法确定身体前进方向')
  const axis=unit(cross([0,1,0],forward))
  const omega=2/seconds,angles=[],dt=1/(fps*8)
  const limit=lean*Math.PI/180
  const load=frames.map(f=>f.contacts.reduce((sum,c)=>sum+c.impulse,0))
  const mean=load.reduce((a,b)=>a+b)/load.filter(x=>x>0).length
  let angle=0,velocity=0,peakShiftMM=0
  for(let i=0;i<frames.length;i++){
    const actual=i?dot(sub(pelvis(i),pelvis(i-1)),forward)*fps:speed
    const loss=clamp(1-actual/speed)
    const target=i>=start&&load[i]>0?limit*((1-blend)*loss+blend*clamp(load[i]/mean)):0
    for(let k=0;k<8;k++){
      velocity+=dt*(omega**2*(target-angle)-1.6*omega*velocity)
      angle+=dt*velocity
    }
    angles.push(angle*180/Math.PI)
    if(Math.abs(angle)<1e-6)continue
    const a=source.frames[i].actors.find(a=>a.id===id)
    if(a.hands)throw Error('手掌正在交互，不能单独旋转上身')
    const q=axisAngle(axis,angle)
    for(const key of upper){
      const p=a.joints[key]
      const next=add(a.joints.Pelvis,rotate(q,sub(p,a.joints.Pelvis)))
      peakShiftMM=Math.max(peakShiftMM,1000*dist(p,next))
      a.joints[key]=next
      if(a.rotations[key])a.rotations[key]=compose(q,a.rotations[key])
    }
  }
  source.metadata.sustain.body={seconds,lean,blend,angles,peakShiftMM,reference:raw.source}
  return source
}
