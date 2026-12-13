import {Vector3} from 'three'
const v=(x=0,y=0,z=0)=>new Vector3(x,y,z)
const clamp=x=>Math.min(1,Math.max(0,x))
const smooth=x=>{x=clamp(x);return x*x*(3-2*x)}
const phase=(t,a,b)=>smooth((t-a)/Math.max(.01,b-a))

// Follow the opposing line of action. All dimensions are in metres and all
// offsets are measured on the work clock, including the recoil of the camera.
export function fightLens(take,beat,people,view,aspect,hand,mark,projectile){
  const {a,b,info,cue,t,duration:d,i,poses}=beat
  const {arrival:hit,release:fire,result,kind,leap,down}=info
  const left=people[a],right=people[b]
  const A=left.at,B=right.at,L=left.face,R=right.face
  const axis=B.clone().sub(A).normalize(),sign=axis.x>=0?1:-1
  const side=v(-axis.z,0,axis.x).multiplyScalar(sign)
  const center=A.clone().lerp(B,.5)
  const u=t/d
  const cam=(position,focus,fov,roll=0,close=false)=>({position,focus,fov,roll,close})
  if(view!=='auto'||cue.camera==='wide'){
    const reverse=view==='reverse'?-1:1
    // Offset the front and rear files in screen space, including during leaps.
    const radius=Math.max(13.7,22/aspect)
    return cam(v(-.29*radius*reverse,3.75,.96*radius*reverse),v(0,1.22,0),31)
  }
  const shot=(j,other,weight,portrait=false,high=false)=>{
    const subj=people[j]
    const base=subj.at,eye=subj.face
    const dir=people[other].at.clone().sub(base).normalize()
    const lateral=v(-dir.z,0,dir.x).multiplyScalar((dir.x>=0?1:-1)*(poses[j].lane<0&&poses[j].team!==poses[other].team?-1:1))
    const focus=eye.clone().lerp(base,portrait?.055:.23)
    focus.addScaledVector(dir,portrait?.105:.18)
    const dist=(portrait?1.77:2.61)-weight*(portrait?.26:.46)
    const along=portrait?.79:.41
    const p=base.clone().addScaledVector(dir,along*dist).addScaledVector(lateral,dist*(portrait?.66:.965))
    p.y=portrait?eye.y-.05-.09*weight:high?2.58-.41*weight:Math.max(.36,eye.y-1.06+.16*weight)
    // Preserve the action axis, but pull in if a bystander is in the way.
    const ray=p.clone().sub(focus),r=ray.length()
    ray.normalize()
    let distMax=r
    for(const [k,q] of people.entries())if(k!==j){
      const delta=q.at.clone().lerp(q.face,.72).sub(focus)
      const projected=delta.dot(ray)
      if(projected>0&&projected<r+.32&&delta.addScaledVector(ray,-projected).length()<.72)
        distMax=Math.min(distMax,Math.max(.8,projected-.62))
    }
    p.copy(focus).addScaledVector(ray,distMax)
    return cam(p,focus,Math.min(57,(portrait?26:35)*r/distMax),sign*(portrait?-.015:-.073)*(1-weight),portrait)
  }
  if(cue.camera==='close')return shot(a,b,smooth(u),true)
  const fixed=cue.camera==='pair'
  const casting=kind==='cast'
  const impact=result==='block'||result==='hit'
  const jolt=casting&&impact&&t>=hit?Math.exp(-12*(t-hit)):0
  const first=i===0
  if(!fixed&&kind==='talk'){
    // Establish a new focus when partners exchange a glance, then let the
    // listener read the glowing link across the arena.
    if(poses[a].team===poses[b].team&&take.cast.some(x=>x.wardBy)&&u>.53&&d>2.8){
      const ward=take.cast.findIndex(x=>x.wardBy)
      const binder=take.cast.findIndex(x=>x.id===take.cast[ward].wardBy)
      if(binder>=0){
        const p=people[ward].at,q=people[binder].at
        const m=p.clone().lerp(q,.5).setY(1.22)
        const r=p.distanceTo(q)
        return cam(m.clone().add(v(-Math.sign(m.x||1)*(2.75+r*.58-.61*phase(u,.53,1)),.22,1.08)),m,36,.045)
      }
    }
    return shot(a,b,phase(u,.02,.92),true)
  }
  if(!fixed&&kind==='drive')return shot(a,b,smooth(u),true)
  if(!fixed&&casting&&!first&&t<fire-.19){
    const k=phase(t,0,fire-.19)
    const s=shot(a,b,k,false,poses[a].lane<0&&i%2===0)
    s.focus.lerp(hand,.12)
    if(leap){s.position.y-=.18*k;s.fov+=4*k}
    return s
  }
  // Carry the moving light through the cut into the blocking hands. Only
  // cut to a reaction with enough remaining frames to read the recovery.
  if(!fixed&&casting&&impact&&!down&&d-hit>=.46&&t>=hit-.058){
    const k=phase(t,hit-.06,d)
    const s=shot(b,a,.78-.53*k,false,false)
    s.focus.lerp(mark,result==='block'?.30:.12)
    s.position.y+=.63-.39*k
    s.position.addScaledVector(side,(poses[b].lane<0?-1:1)*jolt*.132)
    s.roll=sign*((.077-.112*k)+.04*jolt*Math.sin((t-hit)*52))
    s.fov=39+4*jolt
    return s
  }
  if(!fixed&&casting&&down&&result==='hit'&&t>hit+.39){
    const k=phase(t,hit+.39,d)
    if(i===take.cues.length-1){
      const p=center.clone().addScaledVector(side,4.1+1.6*k).addScaledVector(axis,-1.04-k*.48)
      p.y=.35+k*.59
      return cam(p,center.clone().setY(.84),37,-.046*(1-k))
    }
    const s=shot(b,a,.84-k*.56)
    s.focus.y=Math.max(.76,s.focus.y)
    s.position.y=.66+k*.55
    return s
  }
  // A three-quarter view of the active lane, with a travelling camera that
  // gives the arrival room. Stay on the same side of each exchange.
  const travel=phase(t,fire-.28,hit+.36)
  const targetY=leap?1.46:1.09
  const m=center.clone().setY(targetY)
  const offset=leap?.12:.09
  m.addScaledVector(axis,(travel-.43)*offset*A.distanceTo(B))
  const room=A.distanceTo(B)
  const dist=Math.max(4.85,1.6*(room+2.45)/aspect)
  const pull=first?1-smooth(u*2):0
  const far=poses[a].lane===-1
  const p=m.clone().addScaledVector(axis,(travel-.72)*1.74*sign+.48)
    .addScaledVector(side,(dist+(first?.25:1.1)*(1-travel)+pull*1.27)*(far?-1:1))
  p.y=first?1.32+pull*3.3:far?1.65-.92*travel:leap?.52+travel*1.0:.72+.48*travel
  const fov=leap?39:37
  p.addScaledVector(side,-.18*jolt)
  p.y+=jolt*.054*Math.sin((t-hit)*71)
  const roll=(.052-.09*travel)*sign+.03*jolt*Math.sin((t-hit)*54)
  return cam(p,m,fov,roll)
}
