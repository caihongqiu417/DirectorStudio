import { z } from 'zod'
import { strFromU8, strToU8 } from 'fflate'

/** One tile is two metres in the receiver's scaled local frame. Archive
 * masks are independent of the browser, camera, texture repeats and PBR. */
export const side = 256, ppm = 128, metres = side / ppm
const prefix = 'surface-play/', member = prefix + 'index.json'
const unit = z.number().min(0).max(1)
const xyz = z.tuple([z.number(), z.number(), z.number()])
const surface = z.strictObject({
  owner: z.string().min(1).max(96).nullable(), geometry: z.string().max(90),
  scale: xyz.refine(a => a.every(v => v > 0 && v <= 5000)),
  normal: xyz.refine(a => Math.abs(Math.hypot(...a)-1) < 1e-5),
  offset: z.number(), back: z.boolean()
})
const paint = z.strictObject({
  tool: z.enum(['age','dye','trim','erase']), color: z.string().regex(/^#[0-9a-f]{6}$/i),
  width: z.number().min(.08).max(3.2), hardness: unit, opacity: unit
})
const coord = z.number().int().min(-1e7).max(1e7)
const manifest = z.strictObject({
  format: z.literal('zaojing/surface-play@1'), world: z.string(), cursor: z.number().int().nonnegative(),
  strokes: z.array(z.strictObject({face:surface, brush:paint,
    tiles:z.array(z.tuple([coord,coord])).nonempty().max(1024)})).max(2048)
})
export type Brush = z.infer<typeof paint>
export type Face = z.infer<typeof surface>
export type Mask = {x:number,y:number,alpha:Uint8Array}
export type Stroke = {face:Face,brush:Brush,tiles:Mask[]}
type Ext = Map<string,Uint8Array>
export type State = {strokes:Stroke[],cursor:number}
export const tileId = (face:Face,x:number,y:number)=> JSON.stringify([face,x,y])
const filename = (i:number,j:number)=>prefix+i+'-'+j+'.a8'

function limits(strokes:Stroke[]){
  if(strokes.length>2048 || strokes.reduce((n,s)=>n+s.tiles.length,0)>1024)
    throw Error('局部笔迹达到实验版容量（64 MiB 蒙版）。请缩短笔迹或撤销后再试。')
}
export function readLayers(world:string,ext?:Ext):State {
  const data=ext?.get(member)
  if(!data){
    if(ext && [...ext.keys()].some(k=>k.startsWith(prefix)))throw Error('局部笔迹缺少目录，已停止打开。')
    return {strokes:[],cursor:0}
  }
  if(data.length>2**21)throw Error('局部笔迹目录过大。')
  const meta=manifest.parse(JSON.parse(strFromU8(data)))
  if(meta.world!==world || meta.cursor>meta.strokes.length)throw Error('局部笔迹不属于此工程或历史无效。')
  const known=new Set([member])
  const strokes=meta.strokes.map(({face,brush,tiles},i)=>{
    const seen=new Set<string>()
    return {face,brush,tiles:tiles.map(([x,y],j)=>{
      const key=filename(i,j),alpha=ext!.get(key)
      if(!alpha || alpha.length!==side*side || seen.has(x+','+y))throw Error('局部笔迹蒙版缺失、重复或尺寸错误。')
      seen.add(x+','+y);known.add(key)
      return {x,y,alpha:alpha.slice()}
    })}
  })
  limits(strokes)
  if([...ext!.keys()].some(k=>k.startsWith(prefix)&&!known.has(k)))throw Error('发现未知笔迹附件，已停止打开。')
  return {strokes,cursor:meta.cursor}
}
export function writeLayers(world:string,state:State,ext?:Ext):Ext{
  const files=new Map(ext)
  for(const key of files.keys())if(key.startsWith(prefix))files.delete(key)
  if(!state.strokes.length)return files
  const strokes=state.strokes.map(({face,brush,tiles},i)=>({face,brush,tiles:tiles.map(({x,y,alpha},j)=>{
    files.set(filename(i,j),alpha.slice())
    return [x,y]
  })}))
  files.set(member,strToU8(JSON.stringify(manifest.parse({world,strokes,cursor:state.cursor,format:'zaojing/surface-play@1'}))))
  return files
}

/** Only the committed cursor is saved. Undo/redo previews have the same
 * approval boundary as fresh paint. Redo survives discard and reopen. */
export class Journal {
  private draft?: {id:number,next:State,reason:'paint'|'undo'|'redo'}
  private serial=0
  constructor(private state:State, private writable:(face:Face)=>boolean){}
  get head(){return this.state}
  get pending(){return this.draft}
  get current(){return this.draft?.next??this.state}
  private stage(next:State,reason:NonNullable<Journal['draft']>['reason'],face:Face){
    if(!this.writable(face))throw Error('这块表面已锁定或已变化，未修改。')
    limits(next.strokes)
    return this.draft={next,id:++this.serial,reason}
  }
  propose(stroke:Stroke){
    if(this.draft&&this.draft.reason!=='paint')throw Error('请先决定是否采用历史版本。')
    if(!stroke.tiles.length)throw Error('这一笔没有改变可见范围。')
    const {cursor,strokes}=this.current
    const next={cursor:cursor+1,strokes:[...strokes.slice(0,cursor),structuredClone(stroke)]}
    return this.stage(next,'paint',stroke.face)
  }
  history(delta:1|-1){
    if(this.draft)throw Error('请先采用或放弃预览。')
    const {strokes,cursor}=this.state,face=strokes[delta===1?cursor:cursor-1]?.face
    if(!face)throw Error('没有更多笔迹。')
    return this.stage({strokes,cursor:cursor+delta},delta===1?'redo':'undo',face)
  }
  resolve(id:number,approve:boolean){
    const p=this.draft
    if(!p||p.id!==id)throw Error('预览已过期。')
    if(approve){
      const a=this.state.cursor,b=p.next.cursor
      for(const s of p.next.strokes.slice(Math.min(a,b),Math.max(a,b)))
        if(!this.writable(s.face))throw Error('表面已变化，请放弃预览。')
      this.state=p.next
    }
    this.draft=undefined
  }
}

const smooth=(x:number)=>{x=Math.min(1,Math.max(x,0));return x*x*(3-2*x)}
function hash(x:number,y:number){
  let i=Math.imul(x,1597334677)^Math.imul(y,3812015801)
  i=Math.imul(i^(i>>>16),0x7feb352d)
  return ((i^(i>>>15))>>>0)/4294967296
}
function noise(x:number,y:number){
  const a=Math.floor(x),b=Math.floor(y),u=smooth(x-a),v=smooth(y-b)
  return (hash(a,b)*(1-u)+hash(a+1,b)*u)*(1-v)+(hash(a,b+1)*(1-u)+hash(a+1,b+1)*u)*v
}
/** Distance and arc in metres. Fixed physical patina grain. Trim follows
 * accumulated path length instead of mouse-event count. */
export function pigment(b:Brush,distance:number,arc:number,x:number,y:number){
  const r=b.width/2,d=distance/r
  if(d>=1)return 0
  const edge=smooth((1-d)/Math.max(1-b.hardness,1/(ppm*r)))
  let ink=1
  if(b.tool==='age'){
    const p=noise(x*4,y*4)*.44+noise(x*18,y*18)*.32+noise(x*65,y*65)*.24
    ink=smooth((p-.22-d*.14)*3.3)*(.42+.58*noise(x*96,y*96))
  }else if(b.tool==='trim'){
    const s=arc/(1.75*r),u=Math.abs(s-Math.round(s))*1.75
    const line=(v:number,w:number)=>1-smooth((Math.abs(v)-w)*Math.min(56,r*ppm))
    const diamond=u+d
    ink=Math.max(line(d-.79,.055),line(d-.6,.014),line(diamond-.5,.046),
      line(Math.hypot(u,d),.13),line(Math.hypot(u-.875,d),.067),
      line(Math.hypot(u-.4,d-.405),.105))
  }
  return Math.round(255*ink*edge*b.opacity)
}

/** Straight-alpha source-over or destination-out, no changes to the base. */
export function blend(dst:Uint8ClampedArray,src:Uint8ClampedArray,brush:Brush,mask:Uint8Array){
  const n=parseInt(brush.color.slice(1),16),rgb=[n>>16,n>>8&255,n&255]
  let changed=false
  for(let i=0;i<mask.length;i++){
    const j=i*4,m=mask[i]/255
    if(!m)continue
    const a=brush.tool==='erase'?0:m,base=src[j+3]*(1-m)/255,out=a+base
    for(let k=0;k<3;k++)dst[j+k]=out?(rgb[k]*a+src[j+k]*base)/out:0
    dst[j+3]=out*255
    if(dst[j+3]!==src[j+3]||dst[j]!==src[j]||dst[j+1]!==src[j+1]||dst[j+2]!==src[j+2])changed=true
  }
  return changed
}
