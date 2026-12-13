import {MathUtils,Quaternion,type Group,type Object3D} from 'three'
import {chain,rot,setRotation,v,world} from '../contrib/performance/chain.js'
import type {Pose} from './index.js'

const {smoothstep:rise,clamp}=MathUtils

/** 在宿主给出的脚底轨迹上叠加受击动作。返回 true 时已落地，可重新对齐鞋底。 */
export function launchReaction(model:Group){
  const get=(name:string)=>model.getObjectByName(name)!
  const hips=get('pelvis'),neck=get('neck_01')
  const spine=['spine_01','spine_02','spine_03'].map(get)
  const legs=['l','r'].map((side,i)=>({
    sign:i?-1:1,arm:get('upperarm_'+side),
    ...chain(get('thigh_'+side),get('calf_'+side),get('foot_'+side))
  }))
  return ({time,duration,height}:NonNullable<Pose['launch']>)=>{
    const after=time-duration
    if(!(duration>0&&height>0&&time>0&&after<.22))return false
    const u=clamp(time/duration,0,1)
    // 与 sampleKinematics 的抛物线共用归一化时间。腿晚于起飞收起，着地前先展开。
    const size=clamp(Math.sqrt(height/1.2),0,1.12)
    const tuck=rise(u,.025,.39)*(1-rise(u,.56,.99))*size
    const float=4*u*(1-u)*size
    const land=rise(after,-Math.min(.065,duration*.1),.075)*(1-rise(after,.075,.22))*size
    const basis=rot(model),right=v(1,0,0).applyQuaternion(basis),forward=v(0,0,1).applyQuaternion(basis)
    const rotate=(b:Object3D,axis:typeof right,radians:number)=>
      setRotation(b,new Quaternion().setFromAxisAngle(axis,radians).multiply(rot(b)))
    // 先记下这一帧原片的双脚，再压低骨盆。单腿伸展有上限，膝弯朝向由原片平滑过渡。
    const feet=legs.map(l=>({
      ankle:model.worldToLocal(world(l.end)),q:rot(l.end),pole:l.bend()
    }))
    const local=model.worldToLocal(world(hips)).add(v(0,-.142*land,-.039*land))
    hips.position.copy(hips.parent!.worldToLocal(model.localToWorld(local)))
    for(const [i,l] of legs.entries()){
      const {ankle,q,pole}=feet[i]
      ankle.add(v(.037*l.sign*tuck,(i?.176:.293)*tuck,(i?-.118:.131)*tuck))
      const target=v(l.sign*.24,0,1).applyQuaternion(basis)
      l.solve(model.localToWorld(ankle),pole.lerp(target,clamp(tuck+.75*land,0,1)))
      setRotation(l.end,new Quaternion().setFromAxisAngle(right,(i?.61:.27)*tuck).multiply(q))
    }
    const pitch=(-.31+.42*rise(u,.45,.98))*float+.295*land
    for(const bone of spine)rotate(bone,right,pitch/3)
    rotate(neck,right,-.52*pitch)
    for(const l of legs)rotate(l.arm,forward,l.sign*(.47*float+.24*land))
    model.updateMatrixWorld(true)
    return after>=0
  }
}
