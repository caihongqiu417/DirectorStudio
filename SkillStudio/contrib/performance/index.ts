import {Euler,MathUtils,Quaternion,SkinnedMesh,type Group} from 'three'
import type {Joint,Pose} from '../../motion/index'
import {rangerMotion} from '../../motion/ranger'
import {chain,rot,setRotation,v,world} from './chain'

const {smoothstep:rise,clamp}=MathUtils
const twist=(yaw:number,pitch=0,roll=0)=>new Quaternion().setFromEuler(new Euler(pitch,yaw,roll,'YXZ'))

// 两段 Hermite 曲线在出手时共享角速度，分别受手调起势和收势时长约束。
function arcPhase(t:number,release:number,end:number){
  const attack=.49*release,follow=.33*(end-release)
  const speed=Math.min(1.18/attack,.68/follow)
  if(t<release){
    const x=clamp(1+(t-release)/attack,0,1)
    return .65*rise(x,0,1)+speed*attack*x*x*(x-1)
  }
  const x=clamp((t-release)/follow,0,1)
  return .65+.35*rise(x,0,1)+speed*follow*x*(1-x)**2
}

// 方向、蓄势下沉、向前移重心、步幅和进出弧时窗。均为模型局部量。
const phrases={
  basic:     {side:.76,vertical:-.24,sink:.057,reach:.075,stride:.067,wind:.64,follow:.35},
  heavy:     {side:.23,vertical:-1.04,sink:.139,reach:.14,stride:.146,wind:.48,follow:.40},
  rising:    {side:.33,vertical:.90,sink:.18,reach:.099,stride:.131,wind:.58,follow:.52},
  empowered: {side:.89,vertical:-.66,sink:.119,reach:.16,stride:.174,wind:.59,follow:.44},
  sweep:     {side:1.1,vertical:.04,sink:.09,reach:.106,stride:.114,wind:.68,follow:.56}
}

/** 骨架和发光物沿同一条时间曲线表演，出手时相位为零，两侧角速度相等。 */
export function meleePhase(m:NonNullable<Pose['melee']>,t:number,release:number,end:number,amplitude=1){
  const profile=phrases[m.kind]
  const before=(.36+.73*profile.wind)*release,after=(.17+.94*profile.follow)*(end-release)
  // 两侧使用同一条主拍切线。较长的跟随段也保留穿过主拍的速度。
  const velocity=Math.min(1.68/before,1.5/after)
  const x=clamp(t<release?1+(t-release)/before:(t-release)/after,0,1)
  const phase=t<release?rise(x,0,1)-1+velocity*before*x*x*(x-1)
    :.72*rise(x,0,1)+velocity*after*x*(1-x)**2
  const open=rise(t/release,0,1-profile.wind*.45)*(1-rise((t-release)/(end-release),profile.follow*.41,1))
  // Change the sweep around the anchor, never the load-bearing joints.
  const scale=clamp(amplitude,.4,1.8)-1
  return {...profile,phase,open,arcWidth:Math.min(1.3,profile.side*(1.12+.67*scale)),
    arcHeight:clamp(profile.vertical*(1+.38*scale),-1.12,.98)}
}

/** 输入时间已经过宿主的连发映射。只采样当前帧，不依赖上次求值顺序。 */
export function enhancedMotion(model:Group,joints:Map<string,Joint>) {
  const original=rangerMotion(model,joints)
  const get=(name:string)=>model.getObjectByName(name)!
  const pelvis=get('pelvis'),neck=get('neck_01')
  const spine=[get('spine_01'),get('spine_02'),get('spine_03')]
  const fingers=[...joints].filter(([name])=>/^(index|middle|ring|pinky|thumb)_/.test(name))
  const idle:Pose={time:0,duration:1,release:.5,action:'idle',hand:'right',power:1}
  original(idle)
  model.updateWorldMatrix(true,true)
  const inverse=rot(model).invert()
  const legs=['l','r'].map(side=>{
    const limb=chain(get('thigh_'+side),get('calf_'+side),get('foot_'+side))
    const ankle=model.worldToLocal(world(limb.end))
    const knee=limb.bend().applyQuaternion(inverse)
    const length=model.worldToLocal(world(limb.top)).distanceTo(model.worldToLocal(world(limb.mid)))+
      model.worldToLocal(world(limb.mid)).distanceTo(ankle)
    const foot=inverse.clone().multiply(rot(limb.end))
    return {side,...limb,ankle,knee,length,foot,low:Infinity,
      sole:undefined as {mesh:SkinnedMesh;index:number;point:ReturnType<typeof v>}|undefined}
  })
  // 同一待机姿势在不同鞋型上前后脚的最低点不同。只在绑定时量一次最终蒙皮。
  model.traverse(mesh=>{
    if(!(mesh instanceof SkinnedMesh)||!mesh.name.endsWith('_Feet'))return
    const attr=mesh.geometry.getAttribute('position')
    for(let i=0;i<attr.count;i++){
      const leg=legs[attr.getX(i)>0?0:1]
      const point=model.worldToLocal(mesh.getVertexPosition(i,v()).applyMatrix4(mesh.matrixWorld))
      if(point.y<leg.low){
        leg.low=point.y
        leg.sole={mesh,index:i,point}
      }
    }
  })
  for(const l of legs)if(!Number.isFinite(l.low))l.low=0
  const floor=Math.min(...legs.map(l=>l.low))
  const arms=['l','r'].map(side=>({
    side,...chain(get('upperarm_'+side),get('lowerarm_'+side),get('hand_'+side))
  }))

  return (p:Pose)=>{
    if(p.motion||!['cast','sweep','gather','leap'].includes(p.action))return original(p)
    const end=Math.max(.002,p.duration)
    const release=clamp(p.release,.001,end-.001)
    const t=clamp(p.time,0,end)
    // 逐帧采样可能得到 0.95，而 release + recovery 为 0.9500000000000001。
    if(t<=0||end-t<1e-8)return original({...p,action:'idle'})
    original({...p,action:'idle'})
    const strength=clamp(p.power,.5,1.5)
    const breadth=.5+.5*clamp(p.amplitude??1,.4,1.8)
    const scale=.75+.25*strength
    // 负值提早展开并向上延续，正值延长下沉等待和落定。首发时刻始终由工程决定。
    const weightBias=(strength-1)*2
    const u=t/release,a=(t-release)/(end-release)
    const sweep=p.action==='sweep',gather=p.action==='gather',leap=p.action==='leap'
    const phrase=p.melee&&sweep?meleePhase(p.melee,t,release,end,p.amplitude):undefined
    const gait=phrase&&!p.pivot?p.footwork:undefined
    const transfer=gait?.transfer
    const both=p.hand==='center'&&!phrase,lead=p.hand==='left'?1:-1
    const turn=both&&!sweep?0:lead
    const basis=rot(model)
    const size=model.getWorldScale(v()).y
    const weight=rise(u,0,.36)*(1-rise(a,.62,1))
    // 动作首尾的待机片本身有毫米量级的鞋面运动。让它在过渡段接管，
    // 避免最后一个动作帧到首个待机帧之间一次性解除脚锁。
    const plant=rise(u,0,.15)*(1-rise(a,.86,1))
    const releaseLock=rise(a,.91,1)**2
    if(releaseLock)model.updateMatrixWorld(true)
    const idleSoles=releaseLock?legs.map(({sole})=>sole&&
      sole.mesh.getVertexPosition(sole.index,v()).applyMatrix4(sole.mesh.matrixWorld)):undefined
    // 脚先换重心，随后髋、胸廓、手依次越过预备姿态。腕在离手后仍走弧线。
    const load=rise(u,.1,.48+.045*weightBias)*(1-rise(u,.54+.064*weightBias,.86))
    const drive=rise(u,.51+.067*weightBias,.94)*(1-rise(a,.13+.05*weightBias,.83))
    const coil=rise(u,.12,.57+.061*weightBias)*(1-rise(u,(gait?.53:.64)+.05*weightBias,.97))
    const push=rise(u,gait?.52:.64,1)*(1-rise(a,.18,.82))
    const settle=rise(a,.06,.32)*(1-rise(a,.32+.09*weightBias,.84))
    const open=phrase?.open??rise(u,.01,.51+.12*weightBias)*(1-rise(a,(leap?.17:.25)+.08*weightBias,.97))
    const extend=rise(u,(leap?.49:gather?.54:.61)+.077*weightBias,1)
    const recoil=rise(a,0,.14)*(1-rise(a,.14,.37))
    const airIn=Math.min(.35,release*.48)
    const airOut=Math.min(.35,(end-release)*.49)
    const air=leap?clamp(t<=release?.5+.5*(t-release)/airIn:.5+.5*(t-release)/airOut,0,1):0
    const flying=air>0&&air<1
    const lift=4*air*(1-air)*clamp(9.81*(airIn+airOut)**2/8,.16,.64)*scale
    const crouch=leap?rise(t,0,(release-airIn)*.61)*(1-rise(t,(release-airIn)*.61,release-airIn)):0
    const land=leap?rise(t,release+airOut,release+airOut+(end-release-airOut)*.26)*(1-rise(a,.6,.97)):0
    const tuck=Math.sin(Math.PI*air)**2
    const step=leap?0:phrase?rise(u,.18,.72)*(1-rise(a,phrase.follow,.88)):
      rise(u,.15,.46+.03*weightBias)*(1-rise(a,.4+.03*weightBias,.86))
    // A socket sample has no sequence. Only the travelling rig takes a timed step.
    const strides=gait?[gait.left,gait.right]:[0,step]
    const preload=rise(u,0,.21)*(1-rise(u,.21,.47))
    const rotation=phrase?.side??1
    const pelvisYaw=(.24*weight+turn*rotation*(.18*load-.26*drive))*scale
    const torsoYaw=turn*rotation*((sweep?.48:.31)*coil-(sweep?.54:.29)*push-.09*settle
      +(gait?.32*coil-.36*settle:0))*scale
    const tilt=leap?.25*crouch+.21*land+.08*push:phrase?
      (.15+.15*phrase.vertical)*load+(.15-.07*phrase.vertical)*push+(.09-.11*phrase.vertical)*settle+
        (gait?.12*load+.24*push+.13*settle:0):
      .13*load+.17*push+.075*settle
    const shift=v(.036*preload-.053*load+.053*drive,
      leap?-.184*crouch-.153*land-.034*weight:
        -(.098+.036*weightBias)*load-.061*drive-(.045+.034*weightBias)*settle,
      leap?-.046*crouch+.06*tuck+.027*land:-.085*load+.124*drive+.046*settle).multiplyScalar(scale)
    if(phrase){
      shift.x*=.72+.24*phrase.side
      shift.y=scale*(-(.074+phrase.sink*.86)*load-(.058-.029*phrase.vertical)*drive-(.088-.046*phrase.vertical)*settle)
      shift.z=scale*(-(.111+.48*phrase.sink)*load+phrase.reach*drive+.117*settle)
      if(gait){
        const stride=gait.stride??1
        shift.x+=.093*(gait.left-gait.right)*stride
        shift.y-=.043*load+.031*push
        shift.z+=(.199*gait.right+.044*gait.left)*stride-.068*load
        if(transfer){
          const {left,right,blend}=transfer
          // 双支撑时，重心随实际前后脚中点交接，避免每一段蓄力都退回待机髋位。
          const advance=(gait.left*left*(.54-legs[0].ankle.z)+gait.right*right*(.63-legs[1].ankle.z))*.5
          shift.z+=(advance*.61+.045-.023*load-shift.z)*blend
          shift.x+=(.088*transfer.load-shift.x)*blend
        }
      }
    }
    const pivot=sweep&&p.pivot?p.pivot.weight:0
    const beat=Math.sin(p.pivot?.angle??0)
    if(pivot)shift.lerp(v(.027,-.074+.012*beat,.038),pivot)
    const offset=model.worldToLocal(world(pelvis)).add(shift)
    const placeHip=()=>pelvis.position.copy(pelvis.parent!.worldToLocal(model.localToWorld(offset.clone())))
    placeHip()
    setRotation(pelvis,basis.clone().multiply(twist(pelvisYaw,tilt*.32))
      .multiply(basis.clone().invert()).multiply(rot(pelvis)))
    const feet=legs.map((l,i)=>{
      const left=l.side==='l'
      const target=l.ankle.clone()
      target.y+=(floor-l.low)*plant
      if(leap){
        target.z+=tuck*(left?.15:-.095)
        target.y+=tuck*(left?.295:.226)
      }else if(phrase&&gait){
        const swing=strides[i]
        const length=transfer?(left?transfer.left:transfer.right):gait.stride??1
        const travel=swing*length
        target.x+=((left?1:-1)*.235-target.x)*travel
        target.z+=((left?.54:.63)-target.z)*travel
        target.y+=(left?.115:.145)*Math.sqrt(length)*Math.sin(Math.PI*swing)
      }else if(!left){
        const stride=phrase?phrase.stride+.127:.117
        target.x-=stride*.53*step*scale
        target.z+=stride*step*scale
        target.y+=(phrase?stride*.34:.071-.022*weightBias)*Math.sin(Math.PI*step)
      }
      // 以左脚为轴，移近旋转中心，右脚随髋抬起，停转后回落。
      if(pivot){
        target.x+=( (left?.018:-.24)-target.x)*pivot
        target.z+=( (left?0:-.18+.065*beat)-target.z)*pivot
        if(!left)target.y+=(.145-.035*beat)*pivot
      }
      return target
    })
    // 根据两条腿实际长度给髋高设上界，避免脚在伸直极限被拖走。
    let sink=0
    legs.forEach((l,i)=>{
      const delta=model.worldToLocal(world(l.top)).sub(feet[i])
      const h=Math.sqrt(Math.max(0,(l.length*(.999-.009*weight))**2-delta.x**2-delta.z**2))
      sink=Math.max(sink,delta.y-h)
    })
    offset.y-=sink
    placeHip()
    // 脚跟可能同时受小腿和踝关节蒙皮权重影响。在支撑期求解同一个鞋底点，
    // 摆动时淡出约束，保留起跳和踝部转动。只重解腿，不平移整个人。
    if(legs.some(l=>l.sole)&&lift<.055)model.updateMatrixWorld(true)
    legs.forEach((l,i)=>{
      const pole=l.knee.clone().lerp(v(i?-.56:.29,0,1),.75*weight).applyQuaternion(basis)
      const anklePitch=tuck*(i?.87:.29)
      const q=basis.clone().multiply(twist(0,anklePitch)).multiply(l.foot)
      const goal=model.localToWorld(feet[i].clone())
      l.solve(goal,pole.clone())
      setRotation(l.end,q)
      const pin=(1-rise(lift,0,.055))*(1-Math.sin(Math.PI*strides[i]))
      if(l.sole&&pin>0){
        const {mesh,index,point}=l.sole
        l.end.updateWorldMatrix(true,true)
        const actual=mesh.getVertexPosition(index,v()).applyMatrix4(mesh.matrixWorld)
        const desired=model.localToWorld(feet[i].clone().sub(l.ankle).add(point))
        const back=idleSoles?.[i]
        if(back)desired.lerp(back,releaseLock)
        const delta=desired.sub(actual).setY(0).multiplyScalar(pin)
        if(delta.lengthSq()>1e-12){
          l.solve(goal.add(delta),pole)
          setRotation(l.end,q)
        }
      }
    })
    for(const [i,b] of spine.entries()){
      const k=[.32,.41,.27][i]
      b.quaternion.premultiply(twist(k*torsoYaw,k*tilt*.68,k*turn*(.11*coil-.07*push)))
    }
    neck.quaternion.premultiply(twist(-.78*(torsoYaw+pelvisYaw),-.87*tilt-.06*weight))

    for(const arm of arms){
      const sign=arm.side==='l'?1:-1
      const active=both||sign===lead
      const clavicle=arm.top.parent!
      const advance=active?.14*push-.08*coil:.12*coil-.1*push
      setRotation(clavicle,basis.clone().multiply(twist(-sign*advance))
        .multiply(basis.clone().invert()).multiply(rot(clavicle)))
      const start=world(arm.top)
      const rest=world(arm.end).sub(start).applyQuaternion(basis.clone().invert()).divideScalar(size)
      const pole=arm.bend()
      const length=(start.distanceTo(world(arm.mid))+world(arm.mid).distanceTo(world(arm.end)))/size
      let shape
      if(!active){
        shape=v(sign*.34,-.33,.48).lerp(v(sign*.76,-.44,-.31),rise(u,.55,.99))
      }else if(phrase){
        // 在角色本地空间给腕部一个连续的弧，胳膊长度和肘部弯曲仍交给同一套 IK。
        const at=model.worldToLocal(start.clone()),q=phrase.phase
        shape=v(lead*.22-at.x,-.135,.55-at.z).divideScalar(length)
        shape.x-=lead*.96*phrase.arcWidth*q
        shape.y+=1.09*phrase.arcHeight*q
        shape.z-=.88*breadth*q*q
      }else if(sweep){
        const arc=arcPhase(t,release,end)
        const yaw=lead*(1.57-2.38*arc)*breadth
        shape=v(Math.sin(yaw)*(both?.58:.97),-.23+.29*Math.sin(Math.PI*arc)-.12*arc,
          both?.33+.65*Math.cos(yaw):.99*Math.cos(yaw))
        if(both)shape.x+=sign*.11
        if(pivot&&!both)shape.lerp(v(lead*.89,-.18+.075*beat,.39),pivot)
      }else{
        const wide=(gather?.73:.48)*breadth
        shape=v(sign*(wide-.18*rise(u,.39,.68)),-.41+.17*rise(u,.17,.65),.39-.2*rise(u,.32,.68))
        const reach=v(sign*(both?-.11:.065),gather?.54:leap?.16:.04,gather?.88:1.08)
        shape.lerp(reach,extend)
        shape.z-=.086*recoil
        shape.y+=.067*recoil-.15*settle
      }
      if(active&&!phrase)shape.y-=weightBias*(.28*coil+.24*settle)
      const target=rest.lerp(shape.multiplyScalar(length*(phrase&&active?1:scale)),open)
      const elbow=v(sign*.67,-1,-.87).applyQuaternion(basis)
      arm.solve(target.multiplyScalar(size).applyQuaternion(basis).add(start),pole.lerp(elbow,open),open)
      // 待机腕已有轻微弯曲。伸展过程中渐趋中性，不累计世界转角。
      arm.end.quaternion.slerp(new Quaternion(),open*(active?.92:.43))
    }
    for(const [name,j] of fingers){
      if(!both&&!name.endsWith('_'+p.hand[0]))continue
      const right=name.endsWith('_r')
      const ref=joints.get(name.replace(/_r$/,'_l'))?.tracks.get('Spell_Simple_Shoot')?.quaternion
      if(!ref)continue
      const q=new Quaternion().fromArray(ref.evaluate(.03+.13*extend))
      if(right)q.set(q.x,-q.y,-q.z,q.w)
      j.bone.quaternion.slerp(q,open*(gather?.95:sweep?.16:.39))
    }
    return {grounded:!flying,lift:flying?lift-floor:0,mix:weight}
  }
}
