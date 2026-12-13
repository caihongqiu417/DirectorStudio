import {Euler,MathUtils,Quaternion,type Group,type Object3D} from 'three'
import {chain,rot,setRotation,v,world} from '../contrib/performance/chain.js'
import type {Pose} from './index.js'

const rise=MathUtils.smoothstep
// 高档仍能展开，但额外转动趋缓，留足关节活动余量。
function control(n=1){
  const d=Number.isFinite(n)?MathUtils.clamp(n,.4,1.8)-1:0
  return 1+d/(1+3*Math.max(0,d))
}

// 横向展开、竖向展开和载重比例。由动作本身选方向，与角色和调用入口无关。
const arcs={
  basic:     [.94,-.32,.75],
  empowered: [.86,-.65,1.06],
  heavy:     [.32,-1,1.20],
  rising:    [.38,1,1.11],
  sweep:     [1.05,.06,.90]
} as const

/** 在已采样的人形姿势上叠加分段转动。输入为绝对姿势秒，保留原片的出手和动作首尾。 */
export function bindDrive(model:Group){
  const joint=(name:string)=>model.getObjectByName(name)
  const standard=!!joint('pelvis')
  const hip=joint(standard?'pelvis':'hips')
  const spine=(standard?['spine_01','spine_02','spine_03']:['spine','chest'])
    .map(joint).filter((b):b is Object3D=>!!b)
  const neck=joint(standard?'neck_01':'neck')
  const arms=['l','r'].map(side=>joint('upperarm_'+side))
  const legs=['l','r'].map(side=>{
    const top=joint((standard?'thigh_':'upperleg_')+side)
    const mid=joint((standard?'calf_':'lowerleg_')+side)
    const foot=joint('foot_'+side)
    return top&&mid&&foot?chain(top,mid,foot):undefined
  })
  return (p:Pose)=>{
    if(!hip||!spine.length||p.motion||p.pivot)return
    const response=p.action==='hit'?p.response:undefined
    const casting=p.action==='cast'||p.action==='gather'
    const footwork=!standard&&p.action==='sweep'&&p.melee?p.footwork:undefined
    if(!response&&(!(casting||p.action==='sweep')||p.time<=0||p.time>=p.duration))return
    // Cast clips already have a neutral windup. Only add the requested change.
    const neutral=casting?1:0
    const amp=control(p.amplitude)-neutral,weight=control(p.weight)-neutral
    if(!response&&!amp&&!weight)return
    const basis=rot(model),inverse=basis.clone().invert()
    // 沿模型的前向和上向分配旋转，不依赖具体骨骼的绑定位姿。
    const turn=(bone:Object3D,yaw:number,pitch=0)=>{
      const q=new Quaternion().setFromEuler(new Euler(pitch,yaw,0,'YXZ'))
      setRotation(bone,basis.clone().multiply(q).multiply(inverse).multiply(rot(bone)))
    }
    const transfer=(shift:ReturnType<typeof v>,yaw:number,swing?:typeof footwork)=>{
      if(!legs[0]||!legs[1])return
      // 从本帧原姿势读取两只脚，保留原来的跨步、触地位置和足底方向。
      const feet=[legs[0],legs[1]].map(l=>({l,point:world(l.end),q:rot(l.end),pole:l.bend()}))
      const pos=model.worldToLocal(world(hip)).add(shift)
      hip.position.copy(hip.parent!.worldToLocal(model.localToWorld(pos)))
      if(yaw)turn(hip,yaw)
      for(const [i,{l,point,q,pole}] of feet.entries()){
        if(swing){
          const u=i?swing.right:swing.left
          const length=world(l.top).distanceTo(world(l.mid))+world(l.mid).distanceTo(world(l.end))
          const forward=v(0,0,1).applyQuaternion(basis)
          const stride=(i?swing.transfer?.right:swing.transfer?.left)??swing.stride??1
          point.addScaledVector(forward,length*.72*u*stride)
          point.y+=length*.22*Math.sqrt(stride)*Math.sin(Math.PI*u)
          pole.lerp(forward,.8*Math.max(swing.left,swing.right))
        }
        l.solve(point,pole)
        setRotation(l.end,q)
      }
    }
    if(response){
      if(p.time<=0||p.time>=p.duration)return
      const {crouch,leanBack,twist}=response
      if(crouch>0&&!p.launch)transfer(v(0,-crouch/model.getWorldScale(v()).y,0),0)
      for(const bone of spine)turn(bone,twist/spine.length,-leanBack/spine.length)
      return
    }
    // Short-legged rigs use clip poses with their legs in idle. Scale the
    // planned stride and pelvis drop to their own leg length.
    if(footwork&&legs[0]){
      const {left,right,transfer:pass}=footwork
      const l=left*(pass?.left??footwork.stride??1),r=right*(pass?.right??footwork.stride??1)
      const leg=legs[0]
      const length=(world(leg.top).distanceTo(world(leg.mid))+world(leg.mid).distanceTo(world(leg.end)))/model.getWorldScale(v()).y
      if(l||r)transfer(v(.06*(l-r),-.16*Math.max(l,r),.35*(l+r)).multiplyScalar(length),0,footwork)
    }
    if(Math.abs(p.time-p.release)<1e-8)return
    const u=p.time/Math.max(.001,p.release)
    const a=(p.time-p.release)/Math.max(.001,p.duration-p.release)
    const [width,height,load]=arcs[p.melee?.kind??'sweep']
    const lead=p.hand==='left'?1:-1
    const swing=p.hand==='center'?.56:1
    // 髋先换重心，胸廓和肘随后展开。主拍两侧回到原位且增量速度为零。
    const wind=(peak:number)=>rise(u,.275,peak)*(1-rise(u,peak,1))
    const follow=(peak:number)=>rise(a,0,peak)*(1-rise(a,peak,.62))
    const hips=wind(.49),land=follow(.25)
    const torso=wind(.52)-.8*follow(.32)
    const reach=wind(.55)-.94*follow(.38)
    const pivot=lead*swing*width*weight*.056*(hips-.38*land)
    if(hips||land)transfer(v(lead*.004*(hips-land),-.024*load*(hips+.58*land),-.021*hips+.012*land)
      .multiplyScalar(weight),pivot)
    const twist=lead*swing*width*torso*(.12*amp+.084*weight)
    const pitch=torso*(height*.055*amp-.045*weight)
    for(const bone of spine)turn(bone,twist/spine.length,pitch/spine.length)
    if(neck)turn(neck,-.73*(twist+pivot),-.7*pitch)
    arms.forEach((arm,i)=>{
      if(!arm)return
      const side=i===0?1:-1
      const active=p.hand==='center'||side===lead
      if(active)turn(arm,side*width*.215*amp*reach,height*.25*amp*reach)
      else turn(arm,-side*width*.14*amp*reach,-height*.11*amp*reach)
    })
  }
}
