import * as T from 'three'
import type {Point,Skill} from '../sdk/model.js'
import {V,clamp,smooth,up} from './forms.js'

/** 按能量计算重心。强度取峰值，避免联动和多弹把同一个角色照成白片。 */
class Pulse {
  readonly point=V()
  readonly color=new T.Color(0)
  weight=0
  peak=0
  clear(){
    this.weight=this.peak=0
    this.point.setScalar(0)
    this.color.setScalar(0)
  }
  include(p:Point,tint:T.Color,strength:number,weight=strength){
    if(weight<=0)return
    this.weight+=weight
    this.peak=Math.max(this.peak,strength)
    this.point.lerp(p,weight/this.weight)
    this.color.lerp(tint,weight/this.weight)
  }
  merge(other:Pulse){
    this.include(other.point,other.color,other.peak,other.weight)
  }
}

/** 仅保存本帧的三个发光中心。导出几何无需创建任何灯光节点。 */
export class Emission {
  readonly charge=new Pulse()
  readonly flight=new Pulse()
  readonly impact=new Pulse()
  private readonly tint=new T.Color()
  private readonly temp=V()
  private energy=0
  begin(s:Skill,time:number,origin:Point,aim:Point){
    this.charge.clear()
    this.flight.clear()
    this.impact.clear()
    this.energy=s.glow*(.48+Math.min(s.size,1)*1.24)*(s.expression?.shade==='ink'?.21:1)
    if(!s.charge||!this.energy||time<=0||time>=s.release+.19)return
    const u=clamp(time/s.release)
    const amount=smooth(time/.2)*(.21+.79*u*u)*(1-smooth((time-s.release)/.19))
    // 灯略前于掌垫，避免位置落在蒙皮内部。
    this.temp.subVectors(aim,origin).normalize().multiplyScalar(.17+.12*s.size).add(origin).addScaledVector(up,.11)
    this.charge.include(this.temp,this.tint.set(s.look?.charge??s.color),this.energy*amount*.82)
  }
  travel(s:Skill,pos:Point,progress:number){
    if(!this.energy||!s.body&&!s.tail)return
    this.tint.set(s.body?s.color:s.look?.trail??s.color)
    const amount=smooth(progress*8)*(1-.48*smooth((progress-.85)/.15))
    this.flight.include(pos,this.tint,this.energy*amount*(s.body?1.84:.62))
  }
  hit(s:Skill,pos:Point,origin:Point,age:number,floor:number,immune:boolean){
    const u=age/(immune?.21:.48)
    if(!this.energy||u>=1)return
    this.temp.subVectors(origin,pos).normalize().multiplyScalar(.31).add(pos)
    this.temp.y=Math.max(floor+.37,this.temp.y+.16)
    const amount=(1-smooth(u))*(immune?.49:2.22)
    this.impact.include(this.temp,this.tint.set(s.look?.impact??s.color),this.energy*amount)
  }
}

interface Layer {root:T.Group; emission:Emission}
const phases=['charge','flight','impact'] as const

/** 一整个场景共用三盏常驻灯。只更新参数，不因图层数变化触发着色器重编译。 */
export class EffectLights {
  readonly root=new T.Group()
  private readonly pulse=new Pulse()
  private readonly sources=phases.map((part,i)=>{
    const light=new T.PointLight(0xffffff,0,[2.3,3.2,3.6][i],1.46)
    light.name='SkillStudio/'+part
    this.root.add(light)
    return light
  })
  sample(base:Layer,chain:readonly Layer[]=[]){
    const pulse=this.pulse
    let total=0
    for(const [i,part] of phases.entries()){
      pulse.clear()
      if(base.root.visible)pulse.merge(base.emission[part])
      for(const layer of chain)if(layer.root.visible)pulse.merge(layer.emission[part])
      const source=this.sources[i]
      source.position.copy(pulse.point)
      source.color.copy(pulse.color)
      source.intensity=pulse.peak
      total+=pulse.peak
    }
    if(total>5.5)for(const light of this.sources)light.intensity*=5.5/total
  }
  dispose(){
    for(const source of this.sources)source.dispose()
    this.root.removeFromParent()
  }
}
