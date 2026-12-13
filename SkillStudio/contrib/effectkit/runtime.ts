import {fxSchema,valueAt,type FxMaterial,type FxPoint,type FxKind,type FxDocument} from './document.js'

export interface FxTransform {pos:FxPoint; yaw?:number}
export interface FxAnchor extends FxTransform {
  /** 同一挂点的多个实例使用各自的稳定 ID。startFrame 是相对整招起势的帧。 */
  id?:number|string
  startFrame?:number
  trail?:readonly FxPoint[]
  /** 绑定出生帧的移动挂点由宿主提供历史。未提供时视作固定变换。 */
  at?:(frame:number)=>FxTransform|undefined
}
export type FxAnchors=Readonly<Record<string,FxAnchor|readonly FxAnchor[]|undefined>>
export interface FxCommand {
  id:string;layerId:string;emitterId:string;kind:FxKind;order:number
  material:FxMaterial;opacity:number
  /** 世界空间中心线和每点全宽。facet 沿首尾轴构造，strip 可由宿主挤出。 */
  primitive:'strip'|'facet'|'disc'
  points:FxPoint[]; widths:number[]
}
export interface FxFrame {
  frame:number; commands:FxCommand[]
  stats:{points:number;dropped:number;missing:string[];truncated:boolean}
}
const tau=2*Math.PI
const origin={pos:{x:0,y:0,z:0}}
function hash(seed:number,key:string){
  let h=seed|0
  for(let i=0;i<key.length;i++)h=Math.imul(h^key.charCodeAt(i),16777619)
  h=Math.imul(h^(h>>>16),0x7feb352d)
  h=Math.imul(h^(h>>>15),0x846ca68b)
  return ((h^(h>>>16))>>>0)/4294967296
}
function freeze<T>(value:T):T{
  if(value&&typeof value==='object'){
    for(const v of Object.values(value))freeze(v)
    Object.freeze(value)
  }
  return value
}
export function compileFx(document:FxDocument){
  const d=fxSchema.parse(document)
  const byId=new Map(d.emitters.map(e=>[e.id,e]))
  const tracks=d.layers.filter(l=>l.visible).map((layer,index)=>({
    layer,index,e:byId.get(layer.emitter)!
  })).sort((a,b)=>b.layer.priority-a.layer.priority||a.index-b.index)
  const durationFrames=tracks.reduce((n,{layer,e})=>Math.max(n,layer.start+e.life+(e.count-1)*e.stagger),0)
  return freeze({fps:d.fps,seed:d.seed,budget:d.budget,tracks,durationFrames})
}
export type CompiledFx=ReturnType<typeof compileFx>

function valid(p:FxPoint){
  return [p.x,p.y,p.z].every(x=>Number.isFinite(x)&&Math.abs(x)<=1e7)
}

/** Absolute project frames. No camera, scene, clock or mutable particle pool. */
export function sampleFx(program:CompiledFx,frame:number,anchors:FxAnchors={}):FxFrame{
  if(!Number.isFinite(frame))throw Error('采样帧无效')
  const commands:FxCommand[]=[]
  const stats:FxFrame['stats']={points:0,dropped:0,missing:[],truncated:false}
  const missing=new Set<string>()
  const {commands:max,points:limit}=program.budget
  let visited=0
  tracks:for(const {layer:l,e} of program.tracks){
    const input=Object.hasOwn(anchors,l.anchor)?anchors[l.anchor]:l.anchor==='world'?origin:undefined
    const slots:readonly FxAnchor[]=input?Array.isArray(input)?input:[input]:[]
    if(!slots.length){missing.add(l.anchor);continue}
    const seen=new Set<string>()
    for(const a of slots){
      if(++visited>131072){stats.truncated=true;break tracks}
      const sid=String(a.id??0)
      if(seen.has(sid)||!/^[\w-]{1,96}$/.test(sid))throw Error('同一挂点的实例需要唯一 ID')
      seen.add(sid)
      const start=(a.startFrame??0)+l.start
      if(!Number.isFinite(start))throw Error('挂点起点无效')
      if(frame<start||frame>=start+e.life+(e.count-1)*e.stagger)continue
      const path=a.trail
      if(e.kind==='trail'&&(!path||path.length<2)){missing.add(l.anchor);continue}
      for(let i=0;i<e.count;i++){
        if(++visited>131072){stats.truncated=true;break tracks}
        const birth=start+i*e.stagger,age=frame-birth
        if(age<0||age>=e.life)continue
        const c=e.curves,opacity=valueAt(c.alpha,age),w=valueAt(c.width,age)
        if(opacity<=0||w<=0)continue
        const count=e.kind==='ring'||e.kind==='disc'?49:e.kind==='arc'?25:e.kind==='trail'?Math.min(97,path!.length):
          e.kind==='trace'?e.profile?.length??2:2
        if(commands.length>=max||stats.points+count>limit){stats.dropped++;continue}
        const tr=l.space==='birth'&&a.at?a.at(birth):a
        if(!tr){missing.add(l.anchor);continue}
        const yaw=tr.yaw??0
        if(!valid(tr.pos)||!Number.isFinite(yaw))throw Error('挂点变换无效')
        const id=l.id+':'+sid+':'+i
        const random=(k:number)=>(hash(program.seed^e.seed,id+':'+k)*2-1)*e.spread
        const radius=valueAt(c.radius,age)*(1+random(1)*.4)
        const height=valueAt(c.height,age)+random(2)*radius*.6
        const angle=valueAt(c.angle,age)+tau*(i+random(3)*.45)/e.count
        const width=w*(1+random(4)*.38)
        const tilt=e.tilt+random(5)*.45
        const sin=Math.sin(yaw),cos=Math.cos(yaw)
        const points:FxPoint[]=[],widths:number[]=[]
        function add(p:FxPoint,x:number,y:number,z:number,size:number){
          x+=l.offset.x;z+=l.offset.z
          points.push({x:p.x+x*cos+z*sin,y:p.y+y+height+l.offset.y,z:p.z+z*cos-x*sin})
          widths.push(size)
        }
        if(e.kind==='trace'){
          const shape=e.profile??[{x:0,y:0,z:0},{x:1,y:0,z:0}]
          for(const p of shape){
            const x=radius+p.x
            add(tr.pos,x*Math.cos(angle)-p.z*Math.sin(angle),p.y,x*Math.sin(angle)+p.z*Math.cos(angle),width)
          }
        }else if(e.kind==='arc'||e.kind==='ring'||e.kind==='disc'){
          const ring=e.kind!=='arc'
          for(let j=0;j<count;j++){
            const u=j/(count-1),v=(ring?tau:e.sweep)*u
            const x=radius*Math.cos(v),z=radius*Math.sin(v)
            add(tr.pos,x*Math.cos(angle)-z*Math.cos(tilt)*Math.sin(angle),z*Math.sin(tilt),
              x*Math.sin(angle)+z*Math.cos(tilt)*Math.cos(angle),width*(ring?1:Math.sin(Math.PI*u)**.72))
          }
        }else if(e.kind==='trail'){
          for(let j=0;j<count;j++){
            const u=j/(count-1),p=path![Math.round(u*(path!.length-1))]
            if(!valid(p))throw Error('轨迹点无效')
            const r=radius*Math.sin(Math.PI*u)
            add(p,r*Math.cos(angle+u*e.sweep),r*Math.sin(angle+u*e.sweep),0,width*u**.7)
          }
        }else{
          const length=width*(e.kind==='spark'?1.55:4.6)
          for(const sign of [-.5,.5]){
            const r=radius+sign*length*Math.cos(tilt)
            add(tr.pos,r*Math.cos(angle),sign*length*Math.sin(tilt),r*Math.sin(angle),width)
          }
        }
        commands.push({id,layerId:l.id,emitterId:e.id,kind:e.kind,primitive:e.kind==='disc'?'disc':e.kind==='spark'||e.kind==='shard'?'facet':'strip',
          order:l.order,material:l.material,opacity,points,widths})
        stats.points+=count
      }
    }
  }
  commands.sort((a,b)=>a.order-b.order)
  stats.missing=[...missing]
  return {frame,commands,stats}
}
