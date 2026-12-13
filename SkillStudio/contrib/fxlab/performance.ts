import * as T from 'three'
import type {Point,Shot} from '../../sdk/model.js'
import type {ArtLayer} from './index.js'
import {Brush,Glaze,woven} from './brush.js'

const pi=Math.PI,tau=pi*2,sin=Math.sin,cos=Math.cos
const unit=(x:number)=>Math.max(0,Math.min(1,x))
const ease=(x:number)=>T.MathUtils.smoothstep(x,0,1)
const out=(x:number)=>1-(1-unit(x))**3
const swell=(u:number)=>Math.pow(Math.max(0,sin(u*pi)),.68)
const vec=(p:Point)=>new T.Vector3(p.x,p.y,p.z)
const up=new T.Vector3(0,1,0)
const heading=(a:number)=>new T.Vector3(sin(a),0,cos(a))
const hash=(i:number)=>{const k=sin(i*147.74+35.7)*4389.26;return k-Math.floor(k)}
const halfArc=pi*4/9

// A narrow pinched tip and a broad heel, pitched in space, give each fleck a
// direction. Unlike an emitter these are stable even if playback skips a frame.
function leaf(dst:Brush,o:Point,tangent:T.Vector3,size:number,seed:number,alpha:number,gold:number,loss=0){
  const side=heading(seed*7).cross(tangent).normalize()
  dst.stroke(6,seed,alpha,gold,loss,(u,p,h)=>{
    p.copy(o).addScaledVector(tangent,size*(u-.5)).addScaledVector(side,size*.11*sin(u*pi))
    h.copy(side).multiplyScalar(size*(.12+.13*hash(seed))*swell(u)*(1.27-u))
  },1)
}
function jewel(dst:Brush,o:Point,r:number,alpha:number,angle:number,silk:boolean){
  dst.spark(Glaze.aura,o,r*2.1,.88*alpha)
  dst.spark(silk?Glaze.shuttle:Glaze.moon,o,r,alpha,.2,angle)
  dst.spark(Glaze.glint,vec(o).addScaledVector(up,r*.58),r*.57,alpha,.91,angle*.3)
}

export function charge(layer:ArtLayer,dst:Brush){
  const {time:t,skill:s,hand,yaw}=layer,silk=woven(s)
  const age=t-s.release,progress=unit(t/s.release),fade=ease(age/.16)
  const amount=ease(progress/.36)*(1-fade)
  if(amount<=.001)return
  const phase=silk?.37*progress+1.71*ease((progress-.82)/.18):progress*(3+progress*2.6)
  // Opposed folds draw inward and pause just before release. The open spiral
  // keeps travelling throughout anticipation. Both use the authored socket.
  const r=s.size*(silk?1.08-.63*ease(progress/.84)+.32*ease((progress-.89)/.11):
    .43+.42*progress+.28*sin(pi*progress)-.27*ease((progress-.78)/.22))
  const origin=vec(hand)
  dst.spark(Glaze.aura,origin,r*1.6,amount)
  for(let i=0;i<3;i++){
    dst.stroke(36,i,.88*amount,i===2?.67:0,fade,(u,p,h)=>{
      const a=yaw+phase+(silk?i*pi+u*2.84:i*2.39+u*3.36)
      const k=r*(silk?.89-.18*sin(u*tau):1.45-.88*u)*(1+(i-1)*.16)
      p.set(k*sin(a),r*(silk?1.25*(u-.5)+.24*(i-1):.65*(u-.62)+.36*sin(a*1.3+i)),k*cos(a)).add(origin)
      h.set(sin(a)*.71,1,cos(a)*.71).multiplyScalar(r*swell(u)*(i===2?.073:.16))
    })
  }
  for(let i=0;i<13*s.density;i++){
    const v=(progress*1.44+hash(42+i))%1,a=yaw+i*2.4+2*v
    const p=heading(a).multiplyScalar(r*(2.1-1.7*v)).add(origin)
    p.y+=r*(hash(i)*2-1)*(1-v)
    leaf(dst,p,vec(origin).sub(p).normalize(),r*(.16+.28*hash(i+88)),i,amount*swell(v),i%2)
  }
  jewel(dst,origin,r*(.43+.28*progress),amount,.33*sin(phase),silk)
  if(age>-.085)dst.spark(Glaze.glint,origin,r*1.04,.69*ease((age+.085)/.094)*(1-fade),.75,.18)
}

function sweep(layer:ArtLayer,body:Brush,trail:Brush,dt:number,dir:number){
  const {skill:s,center,hand,yaw}=layer,r=s.area,silk=woven(s)
  const start=s.charge?(silk?-.076:-.18):0
  if(dt<start||dt>.94)return
  // The SDK resolves the sector at release. Lead in from one flank, cross
  // the forward direction at release, then let the far flank trail off.
  const lead=s.charge?ease((dt-start)/(silk?.139:.338)):.57+.43*out(dt/(silk?.085:.18))
  const end=.045+.955*lead,begin=silk?.28*ease(dt/.42):.84*ease((dt-.035)/.56)
  const opacity=(s.charge?ease((dt-start)/(silk?.06:.114)):1)*(1-ease((dt-.075)/(silk?.31:.46)))
  const loss=ease((dt-(silk?.069:.108))/(silk?.34:.46))
  const angle=(u:number)=>yaw+dir*((begin+(end-begin)*u)*2-1)*halfArc
  const height=(u:number)=>.94+.58*(u-.5)+.18*sin(u*pi+dt*3)+(silk?-.41*ease(dt/.37):.39*dt)
  const veil=s.tail&&s.trail>0?1-ease(dt/Math.min(silk?.57:.76,s.trail+.11)):0
  if(s.body){
    body.ground(center,r,yaw,.36*opacity,true,out((dt+.04)/.34),loss)
    for(let j=0;j<(silk?3:2);j++){
      body.stroke(80,3.7*j,.93*opacity*(j?.79:1),j===2?.45:0,loss,(u,p,h)=>{
        const a=angle(u),f=swell(u)
        const width=f*r*(j===0?.137:j===1?.059:.037)*(.75+.36*u)*(.79+.21*s.power)
        const bias=silk?cos(10.8*u-dt*6+j)*.23:sin(u*5.6+dt*4)*.13
        const k=r*(1-f*(j*.143+.031*sin(7*u-dt*4)**2))-width
        p.set(k*sin(a),height(u)+f*(bias-j*.18),k*cos(a)).add(center)
        h.set(sin(a),.58+(silk?.6*sin(u*7-dt*6):.23*cos(u*4)),cos(a)).multiplyScalar(width)
      },5)
    }
    const a=angle(.96),tip=heading(a).multiplyScalar(.937*r).add(center)
    tip.y+=height(.96)
    body.spark(Glaze.aura,tip,r*.25,.73*opacity)
    body.spark(Glaze.glint,tip,r*.088,.54*opacity,.84,dir*.47)
  }
  if(veil<=.001)return
  const alpha=veil*(s.charge?ease((dt-start)/.071):1)
  // This control point belongs to the current sampled hand. Its influence
  // expires before recovery, so the wake is not pulled back with the actor.
  const ahead=heading(angle(.82)).multiplyScalar(.71*r).add(center)
  ahead.y+=height(.82)
  const control=heading(angle(.54)).multiplyScalar(.59*r).add(center)
  control.y+=1.14
  for(let j=0;j<2;j++)trail.stroke(24,j,.74*alpha*(1-ease((dt-.012)/.17)),j,0,(u,p,h)=>{
    p.copy(hand).multiplyScalar((1-u)**2).addScaledVector(control,2*u*(1-u)).addScaledVector(ahead,u*u)
    p.y+=swell(u)*.11*(j?1:-1)
    h.set(sin(yaw+1.57),.82,cos(yaw+1.57)).multiplyScalar(swell(u)*Math.min(.066,.031*r))
  })
  for(let i=0;i<5;i++){
    const a0=hash(i+21)*.19
    trail.stroke(56,i,alpha*.67,i%3===0?.86:.12,ease(1-veil),(u,p,h)=>{
      const a=angle(a0+(1-a0)*u),f=swell(u)
      const k=r*(.485+i*.091+.067*sin(u*tau+dt*4+i))
      p.set(sin(a)*k,height(u)+f*(.22*sin(u*5+dt*3+i*2)+.11*(i-3)),cos(a)*k).add(center)
      h.set(sin(a),.75+.51*sin(i),cos(a)).multiplyScalar(f*r*(i===2?.042:.013))
    })
  }
  for(let i=0;i<24*s.density;i++){
    const u=hash(i+6),a=angle(u)
    const speed=hash(i+42),k=r*(.58+.41*hash(i-5)+.14*speed*dt)
    const pos=heading(a).multiplyScalar(k).add(center)
    pos.y+=height(u)+(hash(i)-.5)*.9+(speed*(silk?1.82:2.56)-.31)*dt-(silk?3.76:1.52)*dt*dt
    const tangent=heading(a+dir*1.57)
    tangent.y=.36+speed*.4-dt
    leaf(trail,pos,tangent,r*(.033+.163*speed**3),i,alpha,i%3?.25:.95,1-veil)
    if(i%9===0)trail.spark(Glaze.glint,pos,.04+.081*speed,.71*alpha,.7,.31)
  }
}

function field(layer:ArtLayer,body:Brush,trail:Brush,age:number,totalAge:number,dir:number){
  const {skill:s,yaw,time:t}=layer,r=s.area,silk=woven(s)
  const center=s.zone??layer.center
  const loss=ease((totalAge-(s.count-1)*s.interval-s.duration+.11)/.43)
  const fade=1-loss
  if(age<0||fade<=.001)return
  const grow=silk?ease((totalAge+.025)/.19):out((totalAge+.045)/.37)
  const wave=silk?1-ease(age/.46):sin(pi*unit(age/.67))
  const bands=silk?6:3
  if(s.body){
    body.ground(center,r,yaw,.94*fade,false,1.17*out(age/.69),loss)
    for(let i=0;i<bands;i++){
      const base=yaw+tau*i/bands+dir*(silk?.29*out(totalAge/.36)+.08*t:.49*t)
      for(let j=0;j<2;j++){
        body.stroke(44,1.83*i+j,.91*fade,j?.64:0,loss,(u,p,h)=>{
          const f=swell(u),a=base+dir*(u*1.12-.16*j)*tau/bands
          const z=r*.16*f*(j?.23:1)*grow
          const k=r*(.98-.15*j-.42*(1-grow))-z*(.65+.54*sin(5*u-t*2.1))
          const rise=(.17+wave*.51)*f*grow
          p.set(k*sin(a),.036+rise*(.84+.56*sin(u*4+t*2+i)),k*cos(a)).add(center)
          h.set(z*sin(a)*.56,Math.min(z,rise*.83),z*cos(a)*.56)
        },4)
      }
      const tip=heading(base+.17).multiplyScalar(r*.84).add(center)
      tip.y+=.33+.11*sin(i*1.7+2*t)+wave*.13
      jewel(body,tip,Math.min(.21,r*.081)*grow,fade,i*.8+t*.3,silk)
    }
  }
  if(!s.tail||s.trail<=0)return
  const count=42*s.density
  for(let i=0;i<count;i++){
    const u=(hash(i+77)+t*(.25+.66*hash(i))*(1.16-.3*s.trail))%1
    const a=i*2.39+u*dir*1.48
    const pos=heading(a).multiplyScalar(r*(.58+.37*hash(i+14))*grow).add(center)
    pos.y+=.055+u*(.33+1.08*hash(i+8)+wave*.38)
    const vel=heading(a+dir*1.57)
    vel.y=.32+.63*u
    leaf(trail,pos,vel,r*(.029+.09*hash(i+41)),i,swell(u)*fade,i%2,loss)
    if(i%4===1)trail.spark(Glaze.glint,pos,.067+.11*u,swell(u)*fade,.73,.3)
  }
}
export function rangeCue(layer:ArtLayer,dst:Brush){
  const {skill:s,center,time,yaw}=layer
  if(!s.showRange||time<0||time>=s.release||s.area<=0)return
  const field=s.pattern==='field'
  if(!field&&s.pattern!=='sweep')return
  dst.ground(field?s.zone??center:center,s.area,yaw,.87,!field,unit(time/s.release),0,true)
}
export function region(layer:ArtLayer,body:Brush,trail:Brush){
  const {skill:s,time}=layer,dt=time-s.release
  if(s.area<.001)return
  const dir=Math.sign(layer.direction||0)||(s.hand==='left'?-1:1)
  const pulse=s.interval>0?Math.min(s.count-1,Math.floor(Math.max(0,dt+1e-8)/s.interval)):0
  const age=dt-pulse*s.interval
  if(s.pattern==='field')field(layer,body,trail,age,dt,dir)
  else sweep(layer,body,trail,age,dir)
}

function travelBody(layer:ArtLayer,shot:Shot,dst:Brush,r:number,axis:T.Vector3,side:T.Vector3){
  const {skill:s,time}=layer
  const silk=woven(s),o=shot.pos
  const f=s.shape==='custom'?s.form:undefined
  const normal=axis.clone().cross(side).normalize()
  const phase=(f?.spin??(silk?2:1.3))*time+shot.id*2.4
  const paired=f?.symmetry==='pair'||s.shape==='wing'
  const count=f?f.count*(paired?2:1):s.shape==='crystal'?5:paired?4:2
  const levels=f?.layers??1
  const spread=f?f.width:silk?.215:.22
  for(let l=0;l<levels;l++)for(let i=0;i<count;i++){
    const factor=r*(1-.13*l)
    const sign=i%2?-1:1
    const a=paired?(sign*1.43+Math.floor(i/2)*.39+sin(phase)*.31):
      phase+tau*i/count+.64*l
    const flutter=sin(tau*(f?.flutter??1.42)*time+.55*i)*.11
    dst.stroke(28,i+5*l,.95,l%2?.61:0,0,(u,p,h)=>{
      const v=swell(u)
      const spin=a+flutter+(f?.symmetry==='spiral'?3*u:(f?.curve??(silk?.81:1.25))*sin(u*pi))
      const radial=f?.blade==='plate'?v**.52:f?.blade==='spike'?1-u:silk?v*(1.3-u*.74):v
      const k=factor*((paired?.84:.76)*radial+.08)
      const back=.83-(1-u)*(1.56+(f?.sweep??.32)*.91)
      h.copy(side).multiplyScalar(cos(spin)).addScaledVector(normal,sin(spin))
      p.copy(o).addScaledVector(axis,back*factor).addScaledVector(h,k)
      h.addScaledVector(axis,.39).multiplyScalar(factor*spread*v)
    },3)
  }
  if(f?.core!=='empty')jewel(dst,o,r*(s.shape==='orb'?.86:.62),1,phase*.31,f?f.core==='facet':silk)
}
export function flight(layer:ArtLayer,shot:Shot,tail:Brush,body?:Brush){
  const {skill:s,time,yaw}=layer,pts=shot.trail
  const axis=new T.Vector3()
  // A repeated terminal point can occur on the WASM sampling grid.
  for(let i=pts.length-2;i>=0&&axis.lengthSq()<1e-10;i--)axis.subVectors(shot.pos,pts[i])
  if(axis.lengthSq()<1e-10)axis.copy(heading(yaw))
  axis.normalize()
  const side=heading(yaw+pi/2)
  side.addScaledVector(axis,-side.dot(axis))
  if(side.lengthSq()<1e-6)side.crossVectors(up,axis)
  side.normalize()
  const r=s.size*(.27+.73*ease(shot.progress*7))
  if(body&&s.body)travelBody(layer,shot,body,r,axis,side)
  if(!s.tail||s.trail<=0||pts.length<2)return
  const n=pts.length-1
  const last=body||s.path==='return'||s.path==='orbit'?undefined:layer.frame.contacts.findLast(h=>h.shot===shot.id&&!h.secondary)
  let length=0
  for(let i=1;i<=n;i++)length+=Math.hypot(pts[i].x-pts[i-1].x,pts[i].y-pts[i-1].y,pts[i].z-pts[i-1].z)
  const fade=body?1:last?1-ease((time-last.time)/s.trail):ease(length/Math.max(.1,s.speed*s.trail))
  const loss=1-fade
  const silk=woven(s)
  for(let i=0;i<4;i++){
    tail.stroke(n,i,.89*fade*(i?.74:1),i%2?.68:0,loss,(u,p,h)=>{
      const a=(u-1)*Math.min(1,length/2.1)*(silk?8.8:4.8)-time*(silk?2.7:4.4)+i*2.4
      const width=r*(i===0?.39:i===2?.18:.055)
      const weight=swell(u)*Math.min(1,length/(s.size*2))
      const offset=(i===0?.29:silk?.53:.37)*r*weight
      p.copy(pts[Math.round(n*u)]).addScaledVector(up,offset*sin(a)).addScaledVector(side,offset*cos(a))
      h.copy(up).multiplyScalar(.86+.35*cos(a)).addScaledVector(side,.62*sin(a))
        .multiplyScalar(width*(.95*weight+.18*u))
    },i===0?4:2)
  }
  for(let i=0;i<24*s.density;i++){
    const u=(hash(i+97)+time*.64)%1
    const j=Math.min(n-1,Math.floor(u*n))
    const pos=vec(pts[j]).lerp(pts[j+1],u*n-j)
    pos.addScaledVector(side,r*(hash(i)-.5)*2.07).addScaledVector(up,r*(hash(i+37)-.6)*2.05)
    const alpha=fade*swell(u)*ease(length/.68)
    leaf(tail,pos,axis,r*(.08+.42*hash(i+54)),i,alpha,i%2,loss)
    if(i%7===0)tail.spark(Glaze.glint,pos,.09,alpha,.68,.32)
  }
}

export function impact(layer:ArtLayer,dst:Brush,local:boolean){
  const {skill:s,time,frame,center}=layer
  const seen=new Set<number>()
  const style=s.look?.burst??'bloom',silk=woven(s)
  for(let i=frame.contacts.length-1;i>=0;i--){
    const hit=frame.contacts[i],age=time-hit.time
    if(age<0||age>=.82||seen.has(hit.target)||local&&hit.target<0)continue
    seen.add(hit.target)
    const origin=vec(hit.pos),floor=layer.aim.y
    const ground=origin.clone();ground.y=floor
    const r=Math.max(.29,s.size)*(hit.secondary?.97:1.6)
    const u=age/.82,burst=out(age/(silk?.19:.32))
    const loss=ease((age-(silk?.079:.136))/(silk?.44:.61))
    const fade=(1-loss)*(1-.35*ease((age-.054)/.21))
    const a=Math.atan2(origin.x-center.x,origin.z-center.z)
    if(hit.immune){
      for(const dir of [-1,1])dst.stroke(22,dir,.76,1,ease(age/.32),(v,p,h)=>{
        const phi=a+pi+dir*v*1.05
        p.set(sin(phi)*.44,.54*(v-.5),cos(phi)*.44).add(origin)
        h.copy(up).multiplyScalar(.11*swell(v))
      })
      continue
    }
    if(!local&&!hit.secondary&&s.area>.001)dst.ground(ground,s.area,a,.69*fade,false,1.21*burst,loss)
    if(origin.y<floor+.24*r)origin.y=floor+.24*r
    const flash=1-ease(age/(silk?.124:.146))
    dst.spark(Glaze.aura,origin,r*1.46,.78*(1-ease(age/.27)),.16)
    dst.spark(Glaze.glint,origin,r*(1.12-.66*burst),flash,.81,silk?.59:.19)
    const blades=hit.secondary?4:style==='wave'?5:style==='spiral'?4:style==='shards'?13:8
    for(let k=0;k<blades;k++){
      const phi=a+k*tau/blades+hit.shot*2.79
      const reach=r*(.74+hash(42+k)*.62)*(.18+.82*burst)
      const height=hash(k+9)
      const rotation=style==='spiral'?4.31:style==='wave'?1.61:style==='shards'?.08:.51
      dst.stroke(24,k,.78*fade,k%3===0?.55:0,loss,(v,p,h)=>{
        const f=swell(v),theta=phi+rotation*(v+u*.62)
        const radius=reach*(.13+.49*burst+v*.64)
        const lift=style==='wave'?(.16+.45*f)*height:style==='spiral'?1.33*v-.4:
          style==='shards'?v*(2*height-.59):.42*f+v*(height-.21)
        p.set(sin(theta)*radius,reach*(lift-(silk?1.59:.44)*u*u),cos(theta)*radius).add(origin)
        h.set(cos(theta),style==='wave'?.97:.44,-sin(theta))
          .multiplyScalar(r*f*(style==='shards'?.051:.125)*(.25+.75*burst))
      })
    }
    for(let k=0;k<(hit.secondary?7:23)*s.density;k++){
      const phi=a+(hash(8+k)-.5)*(k%3===1?5.8:2.86)
      const speed=hash(k+52),vel=heading(phi)
      vel.y=hash(k+2)*1.81-.39
      const pos=vec(origin).addScaledVector(vel,r*(.23+1.24*speed)*out(age/.55))
      pos.y-=r*u*u*(silk?2.97:.73)
      if(pos.y<floor+.012)continue
      vel.y-=u*1.43
      leaf(dst,pos,vel,r*(.071+.31*speed),k,fade,k%2,loss)
      if(k%6===0)dst.spark(Glaze.glint,pos,r*.114,.75*fade,.91,.57)
    }
  }
}

export function status(layer:ArtLayer,dst:Brush){
  const {frame,time:t}=layer
  for(const state of frame.statuses){
    if(state.effect==='none'||t<state.start||t>=state.end)continue
    const motion=frame.motion?.find(m=>m.target===state.target)
    const hit=frame.contacts.findLast(h=>h.target===state.target&&!h.immune)
    if(!motion&&!hit)continue
    const o=motion?vec(motion.pos):vec(hit!.pos)
    if(!motion)o.y=layer.aim.y
    const age=t-state.start,loss=ease(1-(state.end-t)/.26)
    const alpha=(1-loss)*ease(age/.18)
    for(let i=0;i<Math.min(12,state.stacks);i++){
      const a=i*2.4+t
      const p=heading(a).multiplyScalar(.53).add(o)
      p.y+=.53+.076*sin(a*2)
      dst.spark(Glaze.shuttle,p,.084,alpha,.7,.17)
    }
    if(!state.active)continue
    const still=state.effect==='freeze'||state.effect==='root'
    const rise=state.effect==='haste'?1:-1
    const count=still?7:3
    for(let i=0;i<count;i++){
      const a=i*tau/count+(still?.1:1.44)*age*rise
      dst.stroke(22,i,.88*alpha,i%2?.61:0,loss,(u,p,h)=>{
        const angle=a+(still?.7:3.8)*u
        const r=.39+.12*sin(u*pi)+.021*sin(i+t)
        const lift=still?(state.effect==='freeze'?.94:.54)*u*(.76+.34*hash(i)):.61*(rise>0?u:1-u)
        p.set(sin(angle)*r,.055+lift,cos(angle)*r).add(o)
        h.set(cos(angle),still?.32:1,-sin(angle)).multiplyScalar((still?.117:.074)*swell(u))
      })
    }
  }
}
