import {z} from 'zod'
import {fxSchema,kind,identifier,key,channel,tint,unit,materialSchema,point,type FxDocument,
  type FxEmitter,type FxKey,type FxLayer,type FxKind} from './document.js'

export const labels:Record<FxKind,string>={arc:'光弧',ring:'光环',shard:'晶片',spark:'光点',trail:'拖尾',disc:'亮面',trace:'轮廓'}
const parameters=z.strictObject({
  color:tint.optional(),edge:tint.optional(),blend:materialSchema.shape.blend.optional(),
  emission:materialSchema.shape.emission.optional(),surface:materialSchema.shape.surface.optional(),
  visible:z.boolean().optional(),anchor:identifier.optional(),space:z.enum(['birth','follow']).optional(),
  start:z.int().min(0).max(14400).optional(),offset:point.optional(),
  profile:z.array(point).min(2).max(192).optional(),
  order:z.int().min(-1024).max(1024).optional(),priority:z.int().min(0).max(100).optional(),
  count:z.int().min(1).max(512).optional(),life:z.int().min(2).max(14400).optional(),
  stagger:z.int().min(0).max(14400).optional(),spread:unit.optional(),
  sweep:z.number().min(.01).max(2*Math.PI).optional(),tilt:z.number().min(-Math.PI).max(Math.PI).optional(),
  radius:z.number().min(0).max(100).optional(),height:z.number().min(-100).max(100).optional(),
  width:z.number().min(.001).max(10).optional(),turns:z.number().min(-100).max(100).optional(),
  motion:z.enum(['expand','gather','orbit']).optional(),
  keys:z.array(z.strictObject({channel,key})).max(128).optional()
})
export type FxParams=z.infer<typeof parameters>
const protect=z.enum(['all','color','timing','shape','anchor','material'])
export const fxPlanSchema=z.strictObject({
  operations:z.array(z.discriminatedUnion('op',[
    z.strictObject({op:z.literal('add'),kind,params:parameters}),
    z.strictObject({op:z.literal('reuse'),source:identifier,params:parameters}),
    z.strictObject({op:z.literal('edit'),id:identifier,params:parameters}),
    z.strictObject({op:z.literal('keep'),id:identifier,part:protect})
  ])).max(256),
  unresolved:z.array(z.string().max(512)).max(128)
})
export type FxPlan=z.infer<typeof fxPlanSchema>
export type FxOp=FxPlan['operations'][number]
export type FxKeep=Extract<FxOp,{op:'keep'}>
export interface FxRevision {document:FxDocument;changed:string[];unresolved:string[];plan:FxPlan}

const tau=Math.PI*2
const curve=(life:number,from:number,to=from):FxKey[]=>[
  {frame:0,value:from,ease:'smooth'},{frame:life,value:to,ease:'smooth'}
]
function fresh(d:FxDocument,k:FxKind,id:string,eid:string):[FxLayer,FxEmitter]{
  const life=Math.max(3,Math.round(.8*d.fps))
  const fine=k==='spark'||k==='shard'
  const body=k==='ring'||k==='arc'
  const l:FxLayer={id,emitter:eid,visible:true,anchor:'world',space:'follow',start:0,label:labels[k],
    offset:{x:0,y:0,z:0},order:body?1:0,priority:fine?25:body?90:60,
    material:{color:'#61e5d1',edge:'#fff5c6',blend:k==='spark'?'add':'alpha',depthTest:true,depthWrite:false,
      emission:1,surface:k==='shard'?'crystal':k==='spark'?'light':'silk'}}
  const e:FxEmitter={id:eid,kind:k,life,stagger:0,seed:37,count:fine?12:k==='arc'?3:1,
    spread:fine?.85:0,tilt:k==='arc'?.65:0,sweep:k==='arc'?2.4:tau,
    curves:{radius:curve(life,k==='trail'?0:.1,k==='trail'?0:fine?.8:.6),
      height:curve(life,0,fine?.25:0),angle:curve(life,0,body?2.2:.5),
      width:curve(life,k==='spark'?.035:.085),
      alpha:[{frame:0,value:0,ease:'linear'},{frame:Math.max(1,Math.round(life*.12)),value:1,ease:'smooth'},
        {frame:Math.ceil(life*.55),value:.86,ease:'smooth'},{frame:life,value:0,ease:'smooth'}]}}
  return [l,e]
}

function unique(list:{id:string}[],prefix:string){
  let i=list.length+1
  while(list.some(v=>v.id===prefix+i))i++
  return prefix+i
}
function setKey(keys:FxKey[],k:FxKey){
  const j=keys.findIndex(x=>x.frame===k.frame)
  if(j>=0)keys[j]=k
  else keys.push(k)
  keys.sort((a,b)=>a.frame-b.frame)
}

function update(d:FxDocument,l:FxLayer,p:FxParams){
  for(const k of ['color','edge','surface','emission','blend'] as const)
    if(p[k]!==undefined)Object.assign(l.material,{[k]:p[k]})
  for(const k of ['visible','anchor','space','offset','start','priority','order'] as const)
    if(p[k]!==undefined)Object.assign(l,{[k]:p[k]})
  const old=d.emitters.find(e=>e.id===l.emitter)!
  const e=structuredClone(old)
  for(const k of ['count','stagger','spread','tilt','sweep','profile'] as const)
    if(p[k]!==undefined)Object.assign(e,{[k]:p[k]})
  const c=e.curves
  if(p.life!==undefined&&e.life!==p.life){
    for(const ch of channel.options){
      const scaled:FxKey[]=[]
      for(const k of c[ch])setKey(scaled,{...k,frame:Math.round(k.frame*p.life/e.life)})
      c[ch]=scaled
    }
    e.life=p.life
  }
  if(p.motion){
    const r=p.radius??Math.max(...c.radius.map(k=>k.value))
    c.radius=curve(e.life,p.motion==='expand'?r*.08:r,p.motion==='gather'?r*.06:r)
  }else if(p.radius!==undefined){
    const r=Math.max(...c.radius.map(k=>k.value))
    for(const k of c.radius)k.value=r?k.value*p.radius/r:p.radius
  }
  if(p.height!==undefined)c.height=curve(e.life,0,p.height)
  if(p.turns!==undefined)c.angle=curve(e.life,0,p.turns*tau)
  if(p.width!==undefined)c.width=curve(e.life,p.width)
  for(const {channel:ch,key} of p.keys??[])setKey(c[ch],key)
  if(JSON.stringify(old)===JSON.stringify(e))return
  // 编辑共享发射器的单个实例时，先拆分再修改，其他实例保留原引用。
  if(d.layers.some(other=>other!==l&&other.emitter===old.id)){
    l.emitter=e.id=unique(d.emitters,'e')
    d.emitters.push(e)
  }else Object.assign(old,e)
}
const protectedKeys={
  color:['color','edge'],timing:['start','life','stagger','keys'],
  shape:['radius','height','width','turns','count','spread','tilt','sweep','motion','keys','profile'],
  material:['color','edge','surface','emission','blend'],anchor:['anchor','space','offset']
}

export function applyFxPlan(document:FxDocument,input:FxPlan,selection?:readonly string[]):FxRevision{
  const d=fxSchema.parse(document),plan=fxPlanSchema.parse(input)
  const ids=new Set(d.layers.map(l=>l.id))
  if(selection?.some(id=>!ids.has(id)))throw Error('选中的图层已不存在')
  const unresolved=[...plan.unresolved]
  const keep=plan.operations.filter((op):op is FxKeep=>op.op==='keep')
  for(const op of plan.operations){
    if('id' in op&&!ids.has(op.id))throw Error('指定的图层不存在')
    if(op.op==='keep')continue
    if(selection&&(op.op!=='edit'||!selection.includes(op.id)))throw Error('候选超出选区')
    if(op.op==='add'||op.op==='reuse'){
      const id=unique(d.layers,'l')
      let l:FxLayer
      if(op.op==='reuse'){
        const base=d.layers.find(v=>v.id===op.source)
        if(!base)throw Error('找不到复用来源')
        l={...structuredClone(base),id}
      }else{
        const pair=fresh(d,op.kind,id,unique(d.emitters,'e'))
        l=pair[0];d.emitters.push(pair[1])
        const curves=pair[1].curves
        // 聚拢的终点应当是挂点本身。只有作者另指定了高度，才向上飘离。
        if(op.params.motion==='gather')curves.height=curve(pair[1].life,0)
        // 接触和出手由事件触发。事件到达的这一帧就要能读到主形。
        if(['contact','secondary','shot','miss'].includes(op.params.anchor??'')){
          curves.alpha[0].value=1
        }else if(op.params.motion==='gather'){
          curves.alpha[1].value=.46
          curves.alpha[2].frame=Math.round(pair[1].life*.86)
        }
      }
      d.layers.push(l)
      update(d,l,op.params)
    }else{
      const l=d.layers.find(v=>v.id===op.id)!
      const patch={...op.params}
      for(const {id,part} of keep){
        if(id!==l.id)continue
        for(const k of Object.keys(patch) as (keyof FxParams)[]){
          if(part==='all'||protectedKeys[part].includes(k)){
            delete patch[k];unresolved.push('按保留要求跳过 '+id+' / '+k)
          }
        }
      }
      update(d,l,patch)
    }
  }
  const result=fxSchema.parse(d)
  const signature=(doc:FxDocument,id:string)=>{
    const l=doc.layers.find(v=>v.id===id)
    return JSON.stringify([l,doc.emitters.find(e=>e.id===l?.emitter)])
  }
  return {document:result,changed:result.layers.map(l=>l.id).filter(id=>signature(result,id)!==signature(document,id)),
    unresolved,plan}
}
