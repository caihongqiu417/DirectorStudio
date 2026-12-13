import {z} from 'zod'

export const identifier=z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/)
const axis=z.number().min(-10000).max(10000)
export const point=z.strictObject({x:axis,y:axis,z:axis})
export type FxPoint=z.infer<typeof point>
export const kind=z.enum(['arc','ring','shard','spark','trail','disc','trace'])
export type FxKind=z.infer<typeof kind>
export const tint=z.string().regex(/^#[0-9a-fA-F]{6}$/)
export const unit=z.number().min(0).max(1)
const frame=z.int().min(0).max(14400)
const seed=z.int().min(0).max(0xffffffff)
export const key=z.strictObject({
  frame,value:z.number().min(-1000).max(1000),ease:z.enum(['linear','smooth','hold'])
})
export type FxKey=z.infer<typeof key>
const curve=z.array(key).min(1).max(128).refine(keys=>
  keys.every((k,i)=>i===0?k.frame===0:k.frame>keys[i-1].frame),'关键帧从 0 开始且严格递增')
export const channel=z.enum(['radius','height','angle','width','alpha'])
export type FxChannel=z.infer<typeof channel>
export const emitterSchema=z.strictObject({
  id:identifier,kind,seed,count:z.int().min(1).max(512),life:frame.min(1),stagger:frame,
  spread:unit,tilt:z.number().min(-Math.PI).max(Math.PI),
  profile:z.array(point).min(2).max(192).optional(),
  sweep:z.number().min(.01).max(2*Math.PI),
  curves:z.strictObject({radius:curve,height:curve,angle:curve,width:curve,alpha:curve})
}).superRefine((e,c)=>{
  for(const name of channel.options){
    for(const k of e.curves[name]){
      if(k.frame>e.life||((name==='radius'||name==='width'||name==='alpha')&&k.value<0)||
         (name==='alpha'&&k.value>1))c.addIssue({code:'custom',message:'关键点超出寿命或通道范围',path:['curves',name]})
    }
  }
})
export type FxEmitter=z.infer<typeof emitterSchema>
export const materialSchema=z.strictObject({
  color:tint,edge:tint,emission:z.number().min(0).max(8),
  surface:z.enum(['silk','crystal','light']),blend:z.enum(['add','alpha']),
  depthTest:z.boolean(),depthWrite:z.literal(false)
})
export type FxMaterial=z.infer<typeof materialSchema>
export const layerSchema=z.strictObject({
  id:identifier,emitter:identifier,label:z.string().min(1).max(48),
  visible:z.boolean(),start:frame,anchor:identifier,space:z.enum(['follow','birth']),
  offset:point,order:z.int().min(-1024).max(1024),priority:z.int().min(0).max(100),
  material:materialSchema
})
export type FxLayer=z.infer<typeof layerSchema>
export const fxSchema=z.strictObject({
  format:z.literal('skillstudio/fx@1'),fps:z.int().min(1).max(240),seed,
  budget:z.strictObject({commands:z.int().min(1).max(4096),points:z.int().min(2).max(65536)}),
  emitters:z.array(emitterSchema).max(128),layers:z.array(layerSchema).max(128)
}).superRefine((d,c)=>{
  const ids=new Set(d.emitters.map(e=>e.id))
  if(ids.size!==d.emitters.length||new Set(d.layers.map(l=>l.id)).size!==d.layers.length)
    c.addIssue({code:'custom',message:'发射器或图层 ID 重复'})
  if(d.layers.some(l=>!ids.has(l.emitter)))c.addIssue({code:'custom',message:'图层缺少发射器'})
})
export type FxDocument=z.infer<typeof fxSchema>

export function emptyFx(fps=30, seed=729):FxDocument{
  return fxSchema.parse({format:'skillstudio/fx@1',fps,seed,
    budget:{commands:256,points:4096},layers:[],emitters:[]})
}
export function valueAt(keys:readonly FxKey[],age:number){
  if(age<=0)return keys[0].value
  let lo=0,hi=keys.length
  while(lo+1<hi){
    const mid=(lo+hi)>>>1
    if(keys[mid].frame<=age)lo=mid
    else hi=mid
  }
  const a=keys[lo],b=keys[hi]
  if(!b||a.ease==='hold')return a.value
  const t=(age-a.frame)/(b.frame-a.frame)
  return a.value+(b.value-a.value)*(a.ease==='smooth'?t*t*(3-2*t):t)
}
