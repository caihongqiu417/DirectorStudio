import {z} from 'zod'
import {fxSchema,type FxKind,type FxDocument,type FxLayer} from './document.js'
import {applyFxPlan,fxPlanSchema,type FxPlan,type FxOp,type FxParams,type FxKeep} from './edit.js'

export interface FxRequest {document:FxDocument;text:string;selection?:readonly string[]}
export type FxPlanner=(input:FxRequest)=>FxPlan
export const fxTool=()=>({name:'revise_fx',description:'生成候选操作，只改选区，按图层 ID 保留指定属性。帧从 0 开始。无法处理的短语放入 unresolved。',
  parameters:z.toJSONSchema(fxPlanSchema)})

const nouns:Record<string,FxKind>={
  光弧:'arc',弧光:'arc',弧线:'arc',弧带:'arc',丝带:'arc',绸带:'arc',飘带:'arc',月弧:'arc',
  光环:'ring',圆环:'ring',涟漪:'ring',圆圈:'ring',波纹:'ring',环形:'ring',
  晶片:'shard',棱晶:'shard',碎晶:'shard',碎片:'shard',晶体:'shard',晶刺:'shard',
  光点:'spark',粒子:'spark',星点:'spark',火花:'spark',微光:'spark',星屑:'spark',
  拖尾:'trail',尾迹:'trail',轨迹:'trail'
}
const colors:Record<string,string>={青绿:'#4ce6ba',青:'#54eaff',金:'#ffcb63',琥珀:'#ffad42',橙:'#ff8a4c',
  红:'#ff5266',紫:'#ac83ff',蓝:'#468cff',白:'#ffffff',粉:'#ff88c2',绿:'#78eb94',黄:'#ffe568'}
const anchors:Record<string,string>={手心:'hand',掌心:'hand',手上:'hand',左手:'left',右手:'right',
  脚下:'feet',地面:'feet',落点:'aim',命中:'contact',接触:'contact',飞行:'shot',出手物:'shot',目标:'target',世界:'world'}
const number=String.raw`(-?(?:\d+(?:\.\d+)?|\.\d+))`
const kinds=new RegExp(Object.keys(nouns).join('|'),'g')
function numeric(s:string){
  const cn='零一二三四五六七八九'
  return s.replace(/[一二三四五六七八九十两零]+(?=层|米|秒|帧|圈|道|个|条|颗|片|枚|束|粒|段)/g,v=>{
    const t=v.replace(/两/g,'二')
    const [a,b]=t.split('十')
    return String(b===undefined?Number([...a].map(c=>cn.indexOf(c)).join('')):(a?cn.indexOf(a):1)*10+(b?cn.indexOf(b):0))
  })
}
function parse(s:string,fps:number){
  const p:FxParams={}
  const read=(prefix:string,suffix='')=>{
    const m=s.match(new RegExp(prefix+number+suffix))
    if(m)return Number(m[1])
  }
  const col=s.match(new RegExp('#[0-9a-fA-F]{6}|(?:'+Object.keys(colors).join('|')+')(?=色|的|光|环|晶|弧|$)'))?.[0]
  if(col)p[/边缘|描边/.test(s)?'edge':'color']=colors[col]??col
  const anchor=Object.keys(anchors).find(a=>s.includes(a))
  if(anchor)p.anchor=anchors[anchor]
  if(/拖尾|尾迹/.test(s)&&!anchor)p.anchor='trail'
  if(/跟随/.test(s))p.space='follow'
  if(/固定在出生|留在原地/.test(s))p.space='birth'
  const count=read('','(?:道|个|条|颗|片|枚|束|粒)')??read('数量(?:为|改成|改为)?')
  if(count!==undefined)p.count=count
  const start=read('(?:从第?|第|延迟|开始于)','帧(?:开始|出现|起)?')
  if(start!==undefined)p.start=start
  const life=read('(?:持续|时长|保持|寿命|维持|共)(?:为|改成|改为)?','帧')
  const sec=read('(?:持续|时长|保持|寿命|维持|共)(?:为|改成|改为)?','秒')
  if(life!==undefined)p.life=life
  if(sec!==undefined)p.life=Math.round(sec*fps)
  const stagger=read('(?:相隔|间隔|每隔)','帧')
  if(stagger!==undefined)p.stagger=stagger
  const params={radius:'(?:半径|扩到|扩散到)',width:'(?:粗细|宽度|宽)',height:'(?:上升|升高|抬高|高度)',turns:'(?:旋转|转)',tilt:'(?:倾斜|仰角)',sweep:'(?:弧长|弧度|张角)',emission:'(?:亮度|发光)',spread:'(?:散度|随机度)'}
  for(const [k,expr] of Object.entries(params)){
    const v=read(expr+'(?:为|改成|改为|到)?')
    if(v!==undefined)Object.assign(p,{[k]:k==='tilt'||k==='sweep'?v*Math.PI/180:v})
  }
  if(/向外|扩散|散开|绽开/.test(s))p.motion='expand'
  if(/聚拢|收拢|内收|汇聚/.test(s))p.motion='gather'
  if(/环绕|绕转|围绕/.test(s))p.motion='orbit'
  if(/叠加|相加/.test(s))p.blend='add'
  if(/透明混合|正常混合/.test(s))p.blend='alpha'
  if(/显示|恢复|打开/.test(s))p.visible=true
  return p
}
function relative(raw:string,l:FxLayer,e:FxDocument['emitters'][number]):FxParams{
  const p:FxParams={}
  const w=Math.max(...e.curves.width.map(k=>k.value))
  const r=Math.max(...e.curves.radius.map(k=>k.value))
  if(/加粗|粗一?点|更粗|更宽/.test(raw))p.width=w*1.25
  if(/变细|细一?点|更细|更窄/.test(raw))p.width=w*.8
  if(/放大|更大|大一点/.test(raw))p.radius=r*1.25
  if(/缩小|更小|小一点/.test(raw))p.radius=r*.8
  if(/更亮|亮一?点|提亮/.test(raw))p.emission=l.material.emission*1.25
  if(/更暗|暗一?点|调暗/.test(raw))p.emission=l.material.emission*.8
  if(/减半|少一半/.test(raw))p.count=Math.max(1,Math.round(e.count*.5))
  if(/加倍|翻倍/.test(raw))p.count=e.count*2
  const delay=raw.match(/(推迟|延后|提前|晚|早)(\d+)帧/)
  if(delay)p.start=l.start+Number(delay[2])*(/提前|早/.test(delay[1])?-1:1)
  return p
}
function keepPart(s:string):FxKeep['part']{
  if(/颜色|配色|色彩|色调|主色/.test(s))return 'color'
  if(/时间|节奏|时长|时机/.test(s))return 'timing'
  if(/位置|锚点|挂点/.test(s))return 'anchor'
  if(/形状|造型|大小/.test(s))return 'shape'
  if(/材质/.test(s))return 'material'
  return 'all'
}
function local({document:d,text,selection}:FxRequest):FxPlan{
  const operations:FxOp[]=[],unresolved:string[]=[]
  const scope=d.layers.filter(l=>!selection||selection.includes(l.id))
  const emitter=(l:FxLayer)=>d.emitters.find(e=>e.id===l.emitter)!
  let focus:FxLayer[]=scope
  let addition:Extract<FxOp,{op:'add'}>|undefined
  let end=d.layers.reduce((n,l)=>Math.max(n,l.start+emitter(l).life+(emitter(l).count-1)*emitter(l).stagger),0)
  const chunks=numeric(text.replace(/[ \t]+/g,''))
    .replace(/(不要[^，,。；;\n]*?色)(换成|改成|换为|改为)/g,'$1，$2')
    .replace(/(色)(不要|别用)/g,'$1，$2')
    .split(/[,，。；;、\n]|(?=然后|再加|再接|接着|同时)|以及/).filter(Boolean)
  for(const raw of chunks){
    const words=raw.match(kinds)??[]
    const named=words.map(w=>nouns[w])
    const ordinal=raw.match(/第(\d+)(?:层|段)/)
    const socket=Object.keys(anchors).find(a=>raw.includes(a))
    const moving=/移到|移至|换到|挂到|改到|跟随/.test(raw)
    const bySocket=socket&&!moving&&!ordinal&&(!selection||named.length>0)
    const targeted=!!ordinal||named.length>0||!!bySocket
    let targets=ordinal?scope.filter(l=>l===d.layers[Number(ordinal[1])-1])
      :named.length?scope.filter(l=>named.includes(emitter(l).kind)):/全部|所有/.test(raw)||bySocket?scope:focus
    if(bySocket)targets=targets.filter(l=>l.anchor===anchors[socket])
    const others=/其[他它]|其余|剩下/.test(raw)
    if(others)targets=scope.filter(l=>!focus.includes(l))
    const adding=/添加|新增|再加|加上|追加|再接|接着|然后|同时加/.test(raw)
    const negative=/不要|别用|去掉|移除|关掉|隐藏|删除|取消/.test(raw)
    const preserve=/保留|不变|别动|不改|不要改|别改|保持原|不动|不要动/.test(raw)
    const params=parse(raw,d.fps)
    if(preserve||negative&&/颜色|色调/.test(raw)){
      if(!targets.length&&!others){unresolved.push(raw);continue}
      for(const l of targets)operations.push({op:'keep',id:l.id,part:keepPart(raw)})
      if(targeted)focus=scope.filter(l=>targets.includes(l))
      continue
    }
    if(negative){
      if(params.color){
        if(!chunks.some(t=>!/(不要|别用)/.test(t)&&parse(t,d.fps).color))unresolved.push(raw+'，请指定替代色')
        if(targeted)focus=targets
        continue
      }
      if(!targets.length||(!targeted&&!/它|这层|选中|隐藏|去掉|关掉|删除|移除/.test(raw))||
        Object.keys(params).some(k=>k!=='anchor')||targets.some(l=>Object.keys(relative(raw,l,emitter(l))).length)){
        unresolved.push(raw);continue
      }
      for(const l of targets)operations.push({op:'edit',id:l.id,params:{visible:false}})
      focus=targets;continue
    }
    if(!selection&&named.length&&!ordinal&&(adding||!d.layers.length||!targets.length&&!/改|换|只|恢复|调/.test(raw))){
      if(/再接|接着|然后/.test(raw)&&params.start===undefined)params.start=end
      for(const k of named){
        addition={op:'add',kind:k,params:{...params}}
        operations.push(addition)
        end=Math.max(end,(params.start??0)+(params.life??Math.max(3,Math.round(.8*d.fps)))+
          ((params.count??(k==='arc'?3:k==='ring'||k==='trail'?1:12))-1)*(params.stagger??0))
      }
      continue
    }
    if(addition&&!targeted&&!/全部|所有/.test(raw)&&Object.keys(params).length){
      Object.assign(addition.params,params)
      continue
    }
    addition=undefined
    if(!targets.length||adding){unresolved.push(raw);continue}
    // “掌心光点”用于定位，只有明确要求移动或选中图层时才重新绑定。
    if(!socket||bySocket)delete params.anchor
    let edited=false
    for(const l of targets){
      const values={...relative(raw,l,emitter(l)),...params}
      if(!Object.keys(values).length)continue
      operations.push({op:'edit',id:l.id,params:values})
      edited=true
    }
    if(!edited)unresolved.push(raw)
    focus=targets
  }
  if(!chunks.length)unresolved.push('请输入特效描述')
  return {operations,unresolved}
}
export const localFxPlanner:FxPlanner=local

function request(document:FxDocument,text:string,selection?:readonly string[]):FxRequest{
  if(text.length>2048)throw Error('请分段编辑，每次不超过 2048 字')
  return {document:fxSchema.parse(document),text,selection:selection?.slice()}
}
function guarded(req:FxRequest,plan:FxPlan){
  const localPlan=local(req)
  const constraints=localPlan.operations.filter(o=>o.op==='keep')
  return applyFxPlan(req.document,{...plan,operations:[...constraints,...plan.operations]},req.selection)
}
export function reviseFx(document:FxDocument,text:string,selection?:readonly string[],planner:FxPlanner=local){
  const req=request(document,text,selection)
  if(planner===local)return applyFxPlan(document,local(req),selection)
  return guarded(req,planner(structuredClone(req)))
}
export async function reviseFxAsync(document:FxDocument,text:string,selection:readonly string[]|undefined,
  planner:(input:FxRequest)=>Promise<FxPlan>){
  const req=request(document,text,selection)
  return guarded(req,await planner(structuredClone(req)))
}
