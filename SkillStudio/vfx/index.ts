import * as T from 'three'
import type {Skill,Shot,Frame,Entity,Status,Point} from '../sdk/model.js'
import {Batch, Ink, type Part} from './material.js'
import {Emission} from './light.js'
export {EffectLights} from './light.js'
import {V, TAU, arc, axes, band, body, clamp, fract, from, gem, noise, seal, smooth, up, type Surface} from './forms.js'

function charge(dst:Surface,s:Skill,p:T.Vector3,aim:Point,time:number){
  const u=clamp(time/Math.max(s.release,.001))
  const visible=smooth(time/.2)*(1-smooth((time-s.release)/.19))
  if(visible<.001)return
  const r=(.125+s.size*.73)*(.35+.65*smooth(u))
  const {x,y,z}=axes(from(aim).sub(p))
  const spin=time*3.7+u**4*1.25
  const core=r*.27*visible
  gem(dst.solid,p.clone().addScaledVector(y,-core),p.clone().addScaledVector(y,core),core*.61,.6,spin,1.45)
  dst.sparks.emit(p,r*1.65,0,.63*visible,Ink.Halo)
  dst.sparks.emit(p,r*.94,.71,visible)
  for(let i=0;i<3;i++){
    const a=spin+i*TAU/3
    const radial=x.clone().multiplyScalar(Math.cos(a)).addScaledVector(y,Math.sin(a))
    const normal=V().crossVectors(radial,z)
    const axis=normal.clone().applyAxisAngle(radial,.75+.26*Math.sin(spin))
    arc(dst.ribbons,p,radial,axis,r*.83,r*.065,spin,4.48,i*.25,visible)
    band(dst.ribbons,24,i*.38,visible,(v,c,h)=>{
      const r0=1-v, d=r0*(2.62-.78*u)
      c.copy(p).addScaledVector(radial,Math.cos(v*2.3)*d*r)
        .addScaledVector(normal,Math.sin(v*2.3)*d*r).addScaledVector(z,-d*.2*r)
      h.copy(normal).multiplyScalar(r*(.018+Math.sin(v*Math.PI)*.061))
      return v
    })
  }
  for(let i=0;i<46*s.density;i++){
    const progress=fract(noise(i+24)+time*(.74+.81*noise(i+75)))
    const radius=r*(1-progress)*2.69
    const a=noise(i+41)*TAU+progress*2.75
    const point=p.clone().addScaledVector(x,radius*Math.cos(a)).addScaledVector(y,radius*Math.sin(a))
      .addScaledVector(z,radius*(noise(i+7)-.5))
    dst.sparks.emit(point,r*(.037+.11*noise(i+9)),noise(i+2),visible*Math.sin(progress*Math.PI),i%3===0?Ink.Star:Ink.Dust)
  }
}

function trail(dst:Surface,s:Skill,shot:Shot,time:number,tail:boolean){
  const raw=shot.trail
  if(raw.length<2||s.trail<=0)return
  const points=raw.map(from)
  const path=new T.CatmullRomCurve3(points,false,'centripetal')
  path.arcLengthDivisions=Math.max(28,points.length*2)
  const length=path.getLength()
  if(length<.003)return
  const n=Math.round(T.MathUtils.clamp(length*13,22,58))
  const curve=path.getSpacedPoints(n)
  const {normals,binormals,tangents}=path.computeFrenetFrames(n,false)
  // Three 按初始切线最小分量选法线，历史窗口滑动时该分量可能切换。
  // 在末端按飞行体的横轴校正整个标架，保持与飞行体接缝朝向一致。
  const atTip=axes(tangents[n]).x
  const align=Math.atan2(atTip.dot(binormals[n]),atTip.dot(normals[n]))
  const width=s.size*(s.expression?.shade==='ink'?.405:.325)*smooth(length/(s.size*1.4))
  const fade=tail?smooth(length/Math.max(.02,s.speed*s.trail)):1
  for(let strand=0;strand<4;strand++){
    const wide=strand<2
    const twist=align+time*3.7+shot.id*2.92+(wide?strand*.5:strand)*Math.PI
    // 两根边丝各有一对正交横截面。视线平行其中一面时，另一面仍有可见宽度。
    for(let side=0;side<(wide?1:2);side++){
      band(dst.ribbons,n,strand===0?.16:strand===1?0:.71,(wide?.78:.83)*fade,(u,c,h)=>{
        const index=Math.round(n*u), a=twist-u*5.7
        h.copy(normals[index]).multiplyScalar(Math.cos(a)).addScaledVector(binormals[index],Math.sin(a))
        c.copy(curve[index])
        if(!wide)c.addScaledVector(h,width*1.03*Math.sin(u*Math.PI))
        if(side)h.cross(tangents[index])
        h.multiplyScalar(width*(wide?1:.17)*Math.pow(u,.62))
        return Math.pow(u,.74)*(tail?1-smooth((u-.7)/.3):1)
      })
    }
  }
  const count=Math.min(68,Math.ceil((length*10+7)*s.density))
  for(let i=0;i<count;i++){
    const seed=i+shot.id*75
    const v=fract(noise(seed+1)+time*(.12+noise(seed+5)*.16))
    const a=align+noise(seed+12)*TAU+time*2.4
    const index=Math.round(n*v)
    const radius=width*(.32+noise(seed+977)*1.7)*(1-v*.65)
    const point=path.getPointAt(v).addScaledVector(normals[index],radius*Math.cos(a)).addScaledVector(binormals[index],radius*Math.sin(a))
    dst.sparks.emit(point,s.size*(.055+.12*noise(seed+9)),noise(seed),fade*Math.sin(v*Math.PI),i%3===0?Ink.Star:Ink.Dust)
  }
}

/** 两重错时波峰，径向相位决定发光前沿以及从波峰飘出的水滴。 */
function ripple(dst:Surface,p:T.Vector3,r:number,u:number,seed:number){
  for(let i=0;i<2;i++){
    const t=clamp((u-.115*i)/(.885+.115*(1-i)))
    if(!t)continue
    const fade=1-smooth(t)
    const radius=r*(1-(1-t)**3)*(1.36-.25*i)
    const center=p.clone().addScaledVector(up,r*(i-.45)*.24)
    const x=V(1),z=V(0,0,1)
    arc(dst.ribbons,center,x,z,radius,r*.115*fade,seed,TAU,i*.65,fade)
    arc(dst.ribbons,center,x,z,radius*.91,r*.028,-seed,TAU,.78-i*.68,fade)
    for(let k=0;k<5;k++){
      const start=seed+u*(i?2:-1.27)+TAU*k/5
      band(dst.ribbons,15,i*.42,fade,(v,c,h)=>{
        const angle=start+v*TAU*.17
        const wave=Math.sin(v*Math.PI)
        const height=.21*wave*r*fade
        h.set(Math.cos(angle),0,Math.sin(angle))
        c.copy(center).addScaledVector(h,radius-.12*r*wave).addScaledVector(up,height)
        h.multiplyScalar(-.045*wave*r).addScaledVector(up,height)
        return wave
      })
    }
  }
}

/** 旋带从接触点依次展开，尖端随年龄升高，收尾时从根部消退。 */
function helix(dst:Surface,p:T.Vector3,r:number,u:number,seed:number){
  const fade=1-smooth(u)
  const life=smooth(u*3.2)
  for(let i=0;i<3;i++){
    const end=V()
    for(let strand=0;strand<2;strand++){
      band(dst.ribbons,42,strand?.77:.04,fade,(v,c,h)=>{
        const t=(v+(1-v)*u)*life
        const a=seed+i*TAU/3+u*3.74+t*4.95
        const d=r*(.12+.92*Math.sin(t*2.16))*life
        const taper=Math.sin(v*Math.PI)**.7
        h.set(Math.cos(a),.36*Math.cos(t*3.75),Math.sin(a))
        c.copy(p).addScaledVector(h,d).addScaledVector(up,r*(1.81*t-.39)*life)
        h.y=.68
        if(strand)c.addScaledVector(h,r*taper*.138)
        h.multiplyScalar(r*taper*(strand?.023:.126))
        end.copy(c)
        return taper
      })
    }
    dst.sparks.emit(end,r*.33,.68,fade)
    dst.sparks.emit(end,r*.49,.17,fade*.49,Ink.Halo)
  }
}

/** 将主晶簇和次级飞屑错层排布，退场时晶面宽度与长度一并回缩。 */
function fracture(dst:Surface,p:T.Vector3,r:number,u:number,seed:number,count:number){
  const fade=1-smooth(u),reach=1-(1-u)**4
  for(let i=0;i<count;i++){
    const n=i+seed
    const angle=i*2.4+seed
    const dir=V(Math.cos(angle),.22+noise(n)*1.24,Math.sin(angle)).normalize()
    const dist=(.78+noise(n+11)*.74)*r*reach
    const size=(.21+noise(n+31)*.48)*r*fade*smooth(u*10)
    const tip=p.clone().addScaledVector(dir,dist).addScaledVector(up,-.52*r*u*u)
    const base=tip.clone().addScaledVector(dir,-size)
    if(size>.0001)gem(dst.solid,base,tip,size*(.105+.102*noise(n+41)),i%3?.05:.57,seed+u*3,1.38,5)
    dst.sparks.emit(tip,size*.45,.6,fade*.86)
    dst.sparks.emit(base,size*.71,.04,fade*.54,Ink.Halo)
    band(dst.ribbons,8,i%3?.08:.68,fade,(v,c,h)=>{
      c.copy(p).lerp(base,v).addScaledVector(up,.14*r*reach*Math.sin(v*Math.PI))
      h.set(dir.z,0,-dir.x).multiplyScalar(r*.055*Math.sin(Math.PI*v))
      return v
    })
  }
}

/** 从接触点向外扫出弧形墨痕。笔触沿地面展开，中央与外侧范围线留白。 */
function wash(dst:Surface,ground:T.Vector3,r:number,u:number,seed:number){
  if(r<.004)return
  const spread=1-(1-u)**5
  const pressure=smooth(u*19)*(1-smooth((u-.19)/.74))
  if(pressure<.001)return
  const size=r*spread
  for(let i=0;i<4;i++){
    const angle=seed+i*TAU/4+u*.37
    const lean=noise(71+i+seed)
    band(dst.ribbons,29,.015,.98*pressure,(v,c,w)=>{
      const arc=angle+v*(1.73+.47*lean)
      const x=Math.cos(arc),z=Math.sin(arc)
      const ragged=.04*Math.sin(arc*9.+i)+.021*Math.sin(arc*14.)
      const radius=size*(.19+.55*v+ragged)
      const taper=Math.sin(v*Math.PI)**.61
      w.set(x,0,z)
      c.copy(ground).addScaledVector(w,radius).addScaledVector(up,.014)
      w.multiplyScalar(size*taper*(.31-.1*v+ragged)*(.66+.34*pressure))
      return smooth(v*6)*smooth((1-v)*8)
    })
    // 分锋从主笔两侧甩出，短笔和长笔的尾端依次收细。
    for(let j=0;j<3;j++){
      const k=seed+i*13+j
      const reach=.61+.34*noise(k+59)
      const at=angle+.25+j*.43
      band(dst.ribbons,12,j===0?.46:.09,pressure*.91,(v,c,w)=>{
        const a=at+v*(.51+lean*.33)
        const radius=size*(.31+v*(reach-.31))
        const taper=Math.sin(v*Math.PI)**.62
        c.copy(ground).addScaledVector(up,.018)
        c.x+=radius*Math.cos(a)
        c.z+=radius*Math.sin(a)
        w.set(-Math.sin(a),0,Math.cos(a)).multiplyScalar(size*(.014+.042*noise(k))*taper)
        return taper
      })
    }
  }
}

function burst(dst:Surface,s:Skill,p:T.Vector3,floor:number,age:number,seed:number,immune:boolean,main:boolean){
  const u=clamp(age/(immune?.38:.79)), fade=1-smooth(u)
  const radius=immune?s.size*.8:Math.max(.35,s.size*1.85)
  const extent=1-(1-u)**3
  dst.sparks.emit(p,radius*(.92+extent),immune?.89:.08,fade*.48,Ink.Halo)
  dst.sparks.emit(p,radius*(.72+extent*.78),immune?.71:.42,1-smooth(u*2.16))
  if(immune){
    arc(dst.ribbons,p,V(1),up,radius*(.51+extent*.7),radius*.11,0,TAU,.97,fade)
    return
  }
  const ground=V(p.x,floor,p.z)
  const ring=s.area>0?s.area:Math.max(s.radius,radius*.9)
  if(main){
    if(s.expression?.shade==='ink')wash(dst,ground,ring,u,seed)
    seal(dst,ground,ring*(.9+.1*smooth(u*5)),u*.23+seed,fade)
    arc(dst.ribbons,ground.addScaledVector(up,.032),V(1),V(0,0,1),ring*extent,ring*.1,u,TAU,.36,fade)
  }
  // 以命中瞬间的位置为基准，升起的碎片随后按各自速度下落。只从事件和绝对年龄恢复。
  const rays=Math.ceil((main?9:4)*Math.sqrt(s.density))
  const style=main?s.look?.burst:undefined
  const center=p.y<floor+radius*.31?V(p.x,floor+radius*.31,p.z):p
  if(style==='wave')ripple(dst,center,radius,u,seed)
  else if(style==='spiral')helix(dst,center,radius,u,seed)
  else if(style==='shards')fracture(dst,center,radius,u,seed,Math.round(rays*1.37))
  else for(let i=0;i<rays;i++){
    const a=i*TAU/rays+seed, x=V(Math.cos(a),0,Math.sin(a))
    const y=V(-x.z,0,x.x)
    const tip=radius*(.77+noise(i+seed)*.53)
    const k=radius*.48*(.77+noise(i+seed+91)*.83)
    band(dst.ribbons,10,i%2===0?.07:.65,fade,(t,c,h)=>{
      const progress=t*.49+.51
      c.copy(p).addScaledVector(x,progress*extent*tip)
        .addScaledVector(up,Math.sin(progress*Math.PI)*extent*k+.21*extent*tip)
      h.copy(y).multiplyScalar(.092*radius*Math.sin(t*Math.PI))
      return fade
    })
    if(s.shape==='crystal'||s.shape==='wing'){
      const point=p.clone().addScaledVector(x,extent*tip)
        .addScaledVector(up,u*k*2.15-u*u*1.4)
      if(point.y>floor+.045){
        gem(dst.solid,point,point.clone().addScaledVector(x,radius*.24*fade).addScaledVector(up,(.62-u)*radius*.3*fade),radius*.046*fade,.56,u*5,1.16,4)
      }
    }
  }
  for(let i=0;i<(main?44:18)*s.density;i++){
    const k=seed*73+i
    const a=noise(k)*TAU, d=extent*(.5+noise(k+29)*1.23)*radius
    const point=p.clone().addScaledVector(V(Math.cos(a),0,Math.sin(a)),d)
      .addScaledVector(up,u*(.6+noise(k+1)*2.28)*radius-u*u*1.4)
    if(point.y>floor+.02)dst.sparks.emit(point,radius*(.039+noise(k+34)*.083),noise(k+11),fade,i%3===0?Ink.Star:Ink.Dust)
  }
}

function status(dst:Surface,state:Status,actor:Entity,time:number){
  if(state.effect==='none'||time<state.start||time>=state.end)return
  const p=from(actor.pos), h=actor.height, radius=Math.max(.16,actor.radius)
  const age=time-state.start
  const amount=smooth((state.end-time)/.24)*(.34+.66*smooth(age/.17))
  const stacks=Math.min(12,state.stacks)
  const crown=p.clone().addScaledVector(up,h+.23+Math.sin(time*4.5+actor.id)*.031)
  for(let i=0;i<stacks;i++){
    const center=crown.clone().addScaledVector(V(1),(.123*(i-(stacks-1)*.5)))
    gem(dst.solid,center.clone().addScaledVector(up,-.09*amount),center.clone().addScaledVector(up,.09*amount),.054*amount,.71,time*2,1.35,4)
    dst.sparks.emit(center,.16,.18,.35*amount,Ink.Halo)
  }
  if(!state.active)return
  const x=V(1), z=V(0,0,1)
  seal(dst,p,radius*1.55,time*.45,amount)
  if(state.effect==='freeze'||state.effect==='root'){
    const ice=state.effect==='freeze'
    const count=ice?9:5
    const phase=actor.id*12.21
    for(let i=0;i<count;i++){
      const a=i*TAU/count+phase
      const axis=V(Math.cos(a),0,Math.sin(a))
      const base=p.clone().addScaledVector(axis,radius*.74)
      const height=h*(.22+noise(i+44)*.49)*(ice?1:.41)*amount
      const tip=p.clone().addScaledVector(up,height).addScaledVector(axis,radius*(1.07+(i%2)*.33))
      const width=radius*(ice?.4:.22)*amount
      gem(dst.solid,base,tip,width,i%2*.61,a,.86,5)
      dst.sparks.emit(tip,width*2.2,.1,.38*amount,Ink.Halo)
      dst.sparks.emit(tip,width*1.4,.7,.72*amount)
    }
  }else if(state.effect==='silence'){
    const c=crown.clone().addScaledVector(up,.055)
    arc(dst.ribbons,c,x,z,radius,.046,time*4,TAU,.82,amount)
    arc(dst.ribbons,c,x,up,radius*.72,.046,time*4,TAU,.34,amount)
    band(dst.ribbons,2,.29,amount,(u,center,half)=>{
      center.copy(c).addScaledVector(x,radius*(u-.5)).addScaledVector(up,radius*(u-.5))
      half.copy(x).multiplyScalar(.056)
      return 1
    })
  }else{
    const speed=state.effect==='haste'?1:-.46
    for(let i=0;i<3;i++){
      const a=i*TAU/3
      band(dst.ribbons,28,i*.28,amount,(u,c,half)=>{
        const angle=a+speed*time*4+u*5.84
        const lift=state.effect==='haste'?u:1-u
        const d=radius*(1.26+lift*.12)
        c.copy(p).addScaledVector(x,d*Math.cos(angle)).addScaledVector(z,d*Math.sin(angle)).addScaledVector(up,h*(.055+.64*lift))
        half.copy(up).multiplyScalar(h*.058*Math.sin(u*Math.PI))
        return Math.sin(u*Math.PI)
      })
    }
  }
}

/** 将 SDK 帧投影到 Three.js 世界。无隐藏积分器或随机数状态，可直接跳到任意秒。 */
export class Effects {
  readonly root=new T.Group()
  readonly emission=new Emission()
  private batches=new Map<Part, Surface>()
  private layer(part:Part){
    let result=this.batches.get(part)
    if(!result){
      result={solid:new Batch(part,'surface'), ribbons:new Batch(part,'ribbon'), sparks:new Batch(part,'spark')}
      this.batches.set(part,result)
      this.root.add(result.solid.mesh,result.ribbons.mesh,result.sparks.mesh)
    }
    return result
  }
  sample(skill:Skill,frame:Frame,entities:Entity[],time:number,origin:Point,aim:Point){
    this.emission.begin(skill,time,origin,aim)
    for(const layer of this.batches.values())for(const batch of Object.values(layer))batch.reset()
    if(skill.charge&&time<skill.release+.19)charge(this.layer('charge'),skill,from(origin),aim,time)
    for(const shot of frame.shots){
      this.emission.travel(skill,shot.pos,shot.progress)
      if(skill.tail)trail(this.layer('trail'),skill,shot,time,false)
      if(!skill.body)continue
      const prev=shot.trail.at(-2)
      const dir=prev?from(shot.pos).sub(prev):V()
      if(dir.lengthSq()<1e-9)dir.copy(aim).sub(origin)
      const r=skill.size*(.16+.84*smooth(shot.progress*8))
      body(this.layer('body'),skill.shape,from(shot.pos),dir,r,time,shot.id*2.91,skill.form,skill.count>8)
    }
    if(skill.tail)for(const shot of frame.tails??[])trail(this.layer('trail'),skill,shot,time,true)
    if(skill.impact){
      // 只压缩视觉反馈；所有命中和叠层仍由 SDK 逐条处理。密集连发时每个对象
      // 分别保留最新的直接接触和扩散反馈，避免 32 次同时扩散在同一位置累加成白片。
      const seen=new Set<number>()
      const centers=new Set<string>()
      for(let i=frame.contacts.length-1;i>=0;i--){
        const hit=frame.contacts[i]
        const age=time-hit.time
        if(age<0||age>=(hit.immune?.38:.79))continue
        const presentation=hit.target*2+Number(!!hit.secondary)
        if(seen.has(presentation))continue
        seen.add(presentation)
        const floor=entities.find(a=>a.id===hit.target)?.pos.y??aim.y
        const key=hit.shot+'@'+hit.time
        const main=!hit.secondary&&!centers.has(key)
        if(main)this.emission.hit(skill,hit.pos,origin,age,floor,hit.immune)
        burst(this.layer('impact'),skill,from(hit.pos),floor,age,hit.shot*5.72,hit.immune,main)
        if(main)centers.add(key)
      }
    }
    if(skill.status)for(const state of frame.statuses){
      const actor=entities.find(a=>a.id===state.target)
      if(actor)status(this.layer('status'),state,actor,time)
    }
    for(const [part,layer] of this.batches){
      const color=part==='charge'||part==='trail'||part==='impact'?skill.look?.[part]:undefined
      for(const batch of Object.values(layer))batch.commit(skill,time,color,aim.y)
    }
  }
  dispose(){
    for(const layer of this.batches.values())for(const batch of Object.values(layer))batch.dispose()
    this.batches.clear()
  }
}
