import { z } from 'zod'

export const MAX_FRAME = 86400
export const MAX_WORK = 65536
const id = z.string().trim().min(1).max(96)
const frames = z.int().min(0).max(MAX_FRAME)
const span = frames.positive()
const entity = z.int().positive().max(100000)
const base = {id, label:id.optional()}
const channel = z.enum(['action','trajectory','vfx','audio'])
const scalar = z.union([z.string().max(256),z.number(),z.boolean()])
const axis = z.number().min(-1e6).max(1e6)
const point = z.strictObject({x:axis,y:axis,z:axis})
const subject = z.union([entity,z.enum(['caster','target'])])
const signal = z.enum(['key','message','collision','enter','leave','tick','release','finish','active','miss'])
const match = {kind:signal,name:id,filter:subject.optional()}
const route = z.strictObject({port:id,label:id,value:scalar})
const pin = z.strictObject({key:id,label:id,type:z.enum(['number','string','boolean']),unit:id.optional(),
  min:z.number().optional(),max:z.number().optional()})
const tag = {name:id,subject:subject.optional()}
const threshold = z.int().min(1).max(999)
const node = z.discriminatedUnion('op',[
  z.strictObject({...base,op:z.literal('cue'),channel,...tag,frames,
    params:z.record(id,scalar).optional(),pins:z.array(pin).max(32).optional()}),
  z.strictObject({...base,op:z.literal('sequence')}),
  z.strictObject({...base,op:z.literal('parallel')}),
  z.strictObject({...base,op:z.literal('delay'),frames}),
  z.strictObject({...base,op:z.literal('repeat'),count:z.int().min(1).max(128),interval:frames}),
  z.strictObject({...base,op:z.literal('subgraph'),entry:id}),
  z.strictObject({...base,op:z.literal('wait'),...match,frames:span,routes:z.array(route).max(32).optional()}),
  z.strictObject({...base,op:z.literal('interrupt'),...match}),
  z.strictObject({...base,op:z.literal('message'),...tag,value:scalar.optional()}),
  z.strictObject({...base,op:z.literal('mark'),...tag,frames:span,add:threshold.optional()}),
  z.strictObject({...base,op:z.literal('if'),...tag,min:threshold.optional()}),
  z.strictObject({...base,op:z.literal('detonate'),...tag,min:threshold.optional()}),
  z.strictObject({...base,op:z.literal('recall'),...tag,frames:span}),
  z.strictObject({...base,op:z.literal('zone'),name:id,frames:span,radius:z.number().positive().max(1000).optional(),
    outline:z.array(z.tuple([axis,axis])).min(3).max(384).optional(),excludeImmune:z.boolean().optional(),
    center:z.union([subject,z.literal('aim'),point]),every:span.optional(),
    include:z.enum(['all','allies','opponents','others']).optional()})
])
export const scoreSchema = z.strictObject({
  version:z.literal(1), fps:z.union([z.literal(24),z.literal(30),z.literal(60)]),
  entry:id, nodes:z.array(node).min(1).max(2048),
  edges:z.array(z.strictObject({from:id,port:id,to:id})).max(4096)
})
export const optionsSchema = z.strictObject({
  inputs:z.array(z.strictObject({frame:frames,kind:signal,name:id,target:entity.optional(),
    value:scalar.optional(),point:point.optional()})).max(8192).optional(),
  actors:z.array(z.object({id:entity,team:z.int(),pos:point,velocity:point.optional(),immune:z.boolean().optional()})).min(1).max(64).optional(),
  aim:point.optional(),
  tracks:z.array(z.strictObject({id:entity,keys:z.array(z.strictObject({frame:frames,pos:point})).min(1).max(8192)})).max(64).optional()
})
export type Score = z.infer<typeof scoreSchema>
export type ScoreOptions = z.infer<typeof optionsSchema>
export type Input = NonNullable<ScoreOptions['inputs']>[number]
export type ScoreNode = Score['nodes'][number]
export type Cue = Extract<ScoreNode,{op:'cue'}>
export type Subject = NonNullable<Cue['subject']>
export interface Diagnostic {
  severity:'error'|'warning'
  code:string
  message:string
  node?:string
  edge?:number
  frame?:number
}
export interface ScoreEvent {
  id:number
  frame:number
  until:number
  node:string
  target:number
  channel:Cue['channel']|'zone'|'signal'|'mark'|'detonate'|'recall'|'interrupt'
  name:string
  point?:Input['point']
  kind?:Input['kind']
  value?:Input['value']
  params?:Cue['params']
  ref?:number
  plannedUntil?:number
}
export interface Port {
  key:string
  label:string
  direction:'in'|'out'
  type:'flow'|'number'|'boolean'|'string'
  unit?:string
  min?:number
  max?:number
}
const outputs:Record<ScoreNode['op'],Record<string,string>>={
  sequence:{step:'下一段'},parallel:{branch:'同时演'},repeat:{each:'每一轮'},
  wait:{hit:'等到了',timeout:'没等到'},interrupt:{body:'进行中',interrupted:'打断后',complete:'自然结束'},
  if:{yes:'满足',no:'不满足'},detonate:{yes:'已绽放',no:'印记不足'},
  zone:{enter:'刚进入',tick:'范围内',leave:'已离开'},recall:{found:'收回后',empty:'没有可收回的'},
  cue:{},delay:{},subgraph:{},message:{},mark:{}
}
export function describePorts(n:ScoreNode):Port[]{
  const out=(key:string,label:string):Port=>({key,label,direction:'out',type:'flow'})
  return [
    {key:'in',label:'开始',direction:'in',type:'flow'},
    ...(n.op==='cue'?(n.pins??[]).map(p=>({...p,direction:'in' as const})):[]),
    out('done','演完后'),
    ...Object.entries(outputs[n.op]).map(([key,label])=>out(key,label)),
    ...(n.op==='wait'?(n.routes??[]).map(r=>out(r.port,r.label)):[]),
    ...(n.op==='cue'&&n.channel==='trajectory'?[out('arrived','自然结束'),out('recalled','召回时')]:[])
  ]
}
export const portsOf=(n:ScoreNode)=>describePorts(n).filter(p=>p.direction==='out').map(p=>p.key)
