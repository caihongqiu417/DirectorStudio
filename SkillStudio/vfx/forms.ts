import * as T from 'three'
import { Batch, Ink } from './material.js'
import type { Form, Point, Skill } from '../sdk/model.js'
import { createForm } from './generator.js'

export const TAU=Math.PI*2
export const V=(x=0,y=0,z=0)=>new T.Vector3(x,y,z)
export const from=(p:Point)=>V(p.x,p.y,p.z)
export const up=V(0,1,0)
const X=V(1), Z=V(0,0,1)
export const clamp=(x:number)=>T.MathUtils.clamp(x,0,1)
export const smooth=(x:number)=>T.MathUtils.smoothstep(x,0,1)
export const fract=(x:number)=>x-Math.floor(x)
export function noise(id:number){return fract(Math.sin(id*45.721+18.47)*28573.4821)}
export interface Surface { solid:Batch; ribbons:Batch; sparks:Batch }

/** 沿运动方向构建局部坐标，给原地和垂直运动留出明确的参考方向。 */
export function axes(dir:T.Vector3){
  const z=dir.lengthSq()<1e-9?Z.clone():dir.clone().normalize()
  const x=V().crossVectors(Math.abs(z.y)>.999?Z:up,z).normalize()
  return {x,y:V().crossVectors(z,x),z}
}

/** 细腰双尖晶面，base/tip 为两个端点，width 为最粗处半径。 */
export function gem(batch:Batch,base:T.Vector3,tip:T.Vector3,width:number,hue:number,spin=0,energy=1,sides=6){
  const {x,y}=axes(V().subVectors(tip,base))
  const waist=base.clone().lerp(tip,.43)
  const onRing=(a:number)=>waist.clone().addScaledVector(x,width*Math.cos(a)).addScaledVector(y,width*Math.sin(a))
  let prev=onRing(spin)
  for(let i=1;i<=sides;i++){
    const next=onRing(spin+i*TAU/sides)
    const j=batch.vertex(base,.5,0,Ink.Gem,hue,energy*.64,1)
    batch.vertex(prev,0,.48,Ink.Gem,hue,energy,1)
    batch.vertex(next,1,.48,Ink.Gem,hue,energy,1)
    batch.vertex(tip,.5,1,Ink.Gem,hue,energy*1.3,1)
    batch.connect(j+2)
    prev=next
  }
}

/** 带状参数曲面，可自由改变形状、宽度、朝向和透明度。 */
export function band(batch:Batch,segments:number,hue:number,alpha:number,
  evaluate:(u:number,center:T.Vector3,half:T.Vector3)=>number){
  const center=V(),half=V(),p=V()
  for(let i=0;i<=segments;i++){
    const u=i/segments, a=evaluate(u,center,half)*alpha
    const j=batch.vertex(p.subVectors(center,half),u,0,Ink.Ribbon,hue,1,a)
    batch.vertex(p.addVectors(center,half),u,1,Ink.Ribbon,hue,1,a)
    if(i>0)batch.connect(j)
  }
}

export function arc(batch:Batch,p:T.Vector3,a:T.Vector3,b:T.Vector3,r:number,
  width:number,from:number,length:number,hue:number,alpha:number){
  const open=Math.abs(length)<TAU-.0001
  band(batch,Math.max(7,Math.ceil(Math.abs(length)*9)),hue,alpha,(u,center,half)=>{
    const angle=from+length*u
    const envelope=open?Math.sin(u*Math.PI)**.7:1
    half.copy(a).multiplyScalar(Math.cos(angle)).addScaledVector(b,Math.sin(angle))
    center.copy(p).addScaledVector(half,r)
    half.multiplyScalar(width*envelope)
    return envelope
  })
}

/** 地面阵纹：相对尺寸由作用半径确定。中心侧留白，外沿提供范围线索。 */
export function seal(dst:Surface,base:T.Vector3,r:number,spin:number,amount:number,sectors=6){
  if(amount<.001||r<.004)return
  const p=base.clone().addScaledVector(up,.028)
  const step=TAU/sectors
  arc(dst.ribbons,p,X,Z,r,.026*r,spin,TAU,0,.84*amount)
  arc(dst.ribbons,p,X,Z,.675*r,.018*r,-spin,TAU,.28,.67*amount)
  for(let i=0;i<sectors;i++){
    const a=spin+i*step
    const x=V(Math.cos(a),0,Math.sin(a)),z=V(-x.z,0,x.x)
    const tip=p.clone().addScaledVector(x,r*.975)
    arc(dst.ribbons,p,X,Z,.874*r,.038*r,a+.08*step,.84*step,.65,amount)
    // 两侧的弯折线朝外聚拢。
    for(const side of [-1,1]){
      band(dst.ribbons,9,.3,amount,(u,center,half)=>{
        const d=u<.52?u/.52:(1-u)/.48
        center.copy(p).addScaledVector(x,r*(.37+u*.606)).addScaledVector(z,side*r*.134*d)
        half.copy(z).multiplyScalar(r*(.014+.032*u))
        return .2+.8*u
      })
    }
    dst.sparks.emit(tip,r*.117,.65,amount*.85)
    dst.sparks.emit(tip,r*.26,.12,amount*.32,Ink.Halo)
  }
}

// 静态基础曲面直接使用 Three.js 的球体和环面纽结。每帧只变换缓存的表面顶点。
const pearl=new T.SphereGeometry(1,24,12)
const knot=new T.TorusKnotGeometry(.64,.047,84,5,2,3)
function stamp(batch:Batch,g:T.BufferGeometry,p:T.Vector3,size:number,rotation:T.Quaternion,hue:number,energy:number){
  const pos=g.getAttribute('position'),uv=g.getAttribute('uv'),idx=g.index!
  const temp=V()
  let base=0
  for(let i=0;i<pos.count;i++){
    temp.fromBufferAttribute(pos,i).multiplyScalar(size).applyQuaternion(rotation).add(p)
    const n=batch.vertex(temp,uv.getX(i),uv.getY(i),Ink.Pearl,hue,energy,1)
    if(i===0)base=n
  }
  for(let i=0;i<idx.count;i+=3)batch.tri(base+idx.getX(i),base+idx.getX(i+1),base+idx.getX(i+2))
}

// 翅的前后缘分别用三次贝塞尔曲线描述。预采样翅脉位置，振翅时按根到尖的距离产生滞后和弯曲。
const vane=(a:T.CubicBezierCurve3,b:T.CubicBezierCurve3)=>a.getPoints(19).map((p,i)=>[p,b.getPoint(i/19)])
const mainWing=vane(
  new T.CubicBezierCurve3(V(.028,0,.105),V(.175,0,.568),V(.786,0,.825),V(.995,0,.632)),
  new T.CubicBezierCurve3(V(.036,0,.01),V(.46,0,-.116),V(.947,0,-.124),V(.995,0,.632)))
const hindWing=vane(
  new T.CubicBezierCurve3(V(.03,0,-.008),V(.54,0,.055),V(.928,0,-.298),V(.399,0,-.692)),
  new T.CubicBezierCurve3(V(.03,0,-.093),V(.055,0,-.494),V(.28,0,-.433),V(.399,0,-.692)))

function butterfly(dst:Surface,p:T.Vector3,dir:T.Vector3,size:number,phase:number){
  const {x,y,z}=axes(dir)
  const local=(lateral:number,vertical:number,forward:number)=>{
    return p.clone().addScaledVector(x,lateral*size).addScaledVector(y,vertical*size).addScaledVector(z,forward*size)
  }
  gem(dst.solid,local(0,0,-.46),local(0,.025,.253),size*.075,.73,phase*.1)
  gem(dst.solid,local(0,.03,.16),local(0,.065,.365),size*.092,.9)
  for(const side of [-1,1]){
    const flap=(span:number,rz:number)=>{
      const angle=.48+.62*Math.sin(phase-span*.84+rz*.42)+.16*rz
      return local(side*span*Math.cos(angle),span*Math.sin(angle),rz)
    }
    for(const [k,surface] of [mainWing,hindWing].entries()){
      const across=4
      for(let i=0;i<surface.length;i++){
        const [a,b]=surface[i],u=i/(surface.length-1)
        for(let j=0;j<=across;j++){
          const v=j/across
          const span=a.x+(b.x-a.x)*v
          const rz=a.z+(b.z-a.z)*v
          const point=flap(span,rz).addScaledVector(y,size*.063*Math.sin(v*Math.PI)*Math.sin(u*Math.PI))
          const index=dst.solid.vertex(point,u,v,Ink.Wing,.14*k,1,1)
          if(i>0&&j>0){
            const a=index-across-2
            dst.solid.tri(a,a+1,index)
            dst.solid.tri(a,index,index-1)
          }
        }
      }
      const tip=surface.at(-1)![0]
      const glint=flap(tip.x,tip.z)
      dst.sparks.emit(glint,.24*size,.54,.76)
      dst.sparks.emit(glint,.34*size,.2,.32,Ink.Halo)
      if(k===1){
        band(dst.ribbons,14,.54,.97,(u,c,h)=>{
          c.copy(flap(tip.x+u*.084,tip.z)).addScaledVector(z,-u*size*.86)
            .addScaledVector(y,u*size*.23*Math.cos(phase-u*2.35))
          h.copy(x).multiplyScalar(size*(1-u)*.047)
          return 1-u
        })
      }
    }
    band(dst.ribbons,9,.79,.98,(u,c,h)=>{
      c.copy(local(side*(.01+u*u*.195),.038+u*.15,.295+u*.28))
      h.copy(x).multiplyScalar(size*.024)
      return .94
    })
    dst.sparks.emit(local(side*.205,.188,.575),size*.088,.83,.89)
  }
}

/** 对称、几何截面和动画相互独立。片体沿曲线逐段转向，中心和两翼随同一飞行坐标系移动。 */
function compound(dst:Surface,form:Form,p:T.Vector3,dir:T.Vector3,r:number,clock:number,phase:number,small:boolean){
  const {symmetry,blade,core,count,layers,width,curve,sweep,spin,flutter}=form
  const pair=symmetry==='pair', spiral=symmetry==='spiral'
  const {x,y,z}=axes(dir)
  const angle=clock*spin
  const clockPhase=clock*TAU*flutter+phase
  const plate=blade==='plate', spike=blade==='spike'
  const ink=plate?Ink.Plate:blade==='feather'?Ink.Feather:Ink.Petal
  const cost=count*layers*(pair?2:1)
  const steps=plate||small||cost>48?6:cost>24?9:14
  const rim=small?2:4
  if(core==='sphere'){
    const turn=new T.Quaternion().setFromEuler(new T.Euler(angle*.4,angle*.3,angle*.76))
    stamp(dst.solid,pearl,p,r*.235,turn,.67,1.1)
  }else if(core==='facet'){
    const axis=pair?z:y
    gem(dst.solid,p.clone().addScaledVector(axis,-r*(pair?.61:.21)),
      p.clone().addScaledVector(axis,r*(pair?.427:.31)),r*(pair?.099:.156),.75,angle,1.03)
  }
  const axis=pair?z:y
  const point=V(),base=V(),tip=V(),surface=V()
  for(let layer=0;layer<layers;layer++){
    const scale=r*(1-layer*.154)
    const level=layer/Math.max(1,layers-1)
    const hue=layer%2===0?.1:.49
    for(let i=0;i<count*(pair?2:1);i++){
      const side=i>=count?-1:1
      const n=i%count
      const position=(n+.5)/count
      const t=clockPhase-level*.55-(pair?position:spiral?n:0)*.45
      const beat=flutter===0?0:Math.sin(t)*.41
      const lift=level*.54+(pair?.185:.048)+beat
      const azimuth=pair?angle:angle+TAU*(n+layer*.5)/count
      const radial=x.clone().applyAxisAngle(axis,azimuth)
      const tangent=pair?z.clone():V().crossVectors(y,radial)
      const vertical=pair?y.clone().applyAxisAngle(axis,azimuth):y
      radial.multiplyScalar(side)
      base.copy(p).addScaledVector(radial,(core==='empty'?.17:.037)*r)
      base.addScaledVector(vertical,(layer*.085+(spiral?(position-.5)*.31:0))*r)
      if(pair)base.addScaledVector(z,r*(.5-position)*.44)
      const length=scale*(pair?1.005-.32*position:1)*(core==='empty'?.82:.97)
      const sweepAngle=pair?(.5-position)*1.04-sweep*.57:0
      const amplitude=length*width*.5
      const flap=pair?beat:beat*.36
      const compute=(u:number)=>{
        // 镜像两侧的法线都不能翻过中心线。用连续函数压缩极值，避免最高处突然停顿。
        const w=1.39*Math.tanh((lift+u*curve*.83+flap*Math.sin(u*2.1))/1.39)
        const a=1.48*Math.tanh((sweepAngle-u*sweep*.82)/1.48)
        point.copy(base)
          .addScaledVector(radial,Math.cos(w)*Math.cos(a)*u*length)
          .addScaledVector(vertical,Math.sin(w)*u*length)
          .addScaledVector(tangent,Math.cos(w)*Math.sin(a)*u*length)
        tip.copy(tangent).multiplyScalar(Math.cos(a)).addScaledVector(radial,-Math.sin(a))
      }
      if(spike){
        compute(1)
        gem(dst.solid,base,point,amplitude,hue,angle+level,.98,5)
      }else for(let j=0;j<=steps;j++){
        const u=j/steps
        compute(u)
        const span=plate?(.19+.81*smooth(u*4))*(1-.36*smooth((u-.82)*7)):
          Math.pow(Math.max(.00004,Math.sin(Math.PI*u)),blade==='petal'?.55:.62)*(blade==='petal'?.7+u*.6:1.21-u*.45)
        for(let m=0;m<=rim;m++){
          const v=m/rim, s=2*v-1
          const fold=plate?.23*(1-Math.abs(s)):blade==='petal'?.38*s*s:.16*(1-s*s)
          surface.copy(point).addScaledVector(tip,s*amplitude*span).addScaledVector(vertical,fold*amplitude*span)
          const idx=dst.solid.vertex(surface,u,v,ink,hue,.94,1)
          if(j&&m){
            const first=idx-rim-2
            dst.solid.tri(first,first+1,idx)
            dst.solid.tri(first,idx,idx-1)
          }
        }
      }
      if(layer===0){
        dst.sparks.emit(point,r*(.17-.006*count),.78,.45+.21*Math.cos(n*1.39+clock*4.36))
        if(count<7)dst.sparks.emit(point,r*.25,.12,.21,Ink.Halo)
      }
    }
  }
}

export function body(dst:Surface,shape:Skill['shape'],p:T.Vector3,dir:T.Vector3,r:number,clock:number,phase:number,form?:Form,small=false){
  const t=clock*2.85+phase
  const {x,y,z}=axes(dir)
  if(shape==='wing')butterfly(dst,p,dir,r,clock*15.9+phase)
  if(shape==='custom')compound(dst,form??createForm(),p,dir,r,clock,phase,small)
  if(shape==='crystal'){
    gem(dst.solid,p.clone().addScaledVector(z,-r*.88),p.clone().addScaledVector(z,r),.316*r,.16,t)
    for(let i=0;i<5;i++){
      const a=i*TAU/5+t
      const axis=x.clone().multiplyScalar(Math.cos(a)).addScaledVector(y,Math.sin(a))
      const tip=p.clone().addScaledVector(axis,.35*r).addScaledVector(z,.155*r)
      const end=p.clone().addScaledVector(axis,.56*r).addScaledVector(z,-r*(.72+.18*Math.cos(a)))
      gem(dst.solid,end,tip,.1*r,.62,t*2,.75,4)
      dst.sparks.emit(end,r*.16,.62,.92)
    }
    arc(dst.ribbons,p,x,y,.63*r,.049*r,-t,TAU,.4,.93)
  }
  if(shape==='orb'||shape==='ring'){
    const rot=new T.Quaternion().setFromEuler(new T.Euler(t*.82,t*.5,t*.21))
    const ball=shape==='orb'
    stamp(dst.solid,pearl,p,r*(ball?.58:.19),rot,.21,1.2)
    if(ball)stamp(dst.solid,knot,p,r,rot,.74,1.58)
    else{
      for(let i=0;i<3;i++){
        const normal=x.clone().applyAxisAngle(z,t+i*TAU/3)
        const other=V().crossVectors(normal,z).applyAxisAngle(normal,.45+.35*Math.sin(t))
        arc(dst.ribbons,p,normal,other,r*.91,.082*r,t,TAU,i/3,1)
        const at=p.clone().addScaledVector(normal,r*.91)
        gem(dst.solid,at.clone().addScaledVector(other,-.31*r),at.clone().addScaledVector(other,.31*r),.109*r,.57,t)
        dst.sparks.emit(at,.28*r,.82,.98)
      }
    }
  }
  dst.sparks.emit(p,r*1.24,.08,shape==='wing'?.29:.53,Ink.Halo)
  dst.sparks.emit(p,r*.45,.69,.87)
}
