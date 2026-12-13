export const kinds = ['charge','release','flight','contact','miss','shatter','shield','dash','step','field'] as const
export type SfxKind = typeof kinds[number]
export const materials = ['glass','metal','stone','wood','wind','water','pulse','cloth'] as const
export interface SfxEvent {kind:string; time:number; duration:number; seed:number}
export interface SfxParams {
  material:typeof materials[number]
  strength:number
  distanceM:number
  brightness:number
  pitch:number // 半音
  attackMs:number
  tailMs:number
  transient:number
  air:number
  resonance:number
  tension:number
  space:number
  variation:number
  gainDb:number
}
export type SfxPatch = Partial<SfxParams>
/** 默认绝对秒。relative=true 时指同类事件内以触发点为零的秒。 */
export interface SfxRange {start:number; end:number; relative?:boolean}
export interface SfxEdit {kind?:SfxKind; range?:SfxRange; patch:SfxPatch}
export interface SfxRecipe extends SfxParams {
  events:Partial<Record<SfxKind,SfxPatch>>
  windows:(SfxRange & {kind?:SfxKind; patch:SfxPatch})[]
}
const defaults:SfxParams={material:'glass',strength:.65,distanceM:1.5,brightness:.52,pitch:0,
  attackMs:2,tailMs:460,transient:.64,air:.5,resonance:.62,tension:.43,space:.36,variation:.65,gainDb:0}
export const limits:Record<Exclude<keyof SfxParams,'material'>,[number,number]>={
  strength:[0,1],distanceM:[0,100],brightness:[0,1],pitch:[-24,24],attackMs:[0,500],tailMs:[0,2500],
  transient:[0,1],air:[0,1],resonance:[0,1],tension:[0,1],space:[0,1],variation:[0,1],gainDb:[-80,6]
}

/** 供支持 JSON Schema 的模型使用。未提及的字段留空，不给模型传整份工程。 */
export const sfxEditSchema={
  type:'object',additionalProperties:false,required:['patch'],
  properties:{
    kind:{type:'string',enum:kinds,description:'仅修改这一种声音。省略时修改全局。'},
    range:{
      type:'object',additionalProperties:false,required:['start','end'],
      properties:{
        start:{type:'number',minimum:0,description:'起点秒'},
        end:{type:'number',exclusiveMinimum:0,description:'终点秒，大于起点'},
        relative:{type:'boolean',description:'仅以触发时刻为零时传 true，否则使用作品时间'}
      }
    },
    patch:{
      type:'object',additionalProperties:false,minProperties:1,
      properties:{material:{type:'string',enum:materials},
        ...Object.fromEntries(Object.entries(limits).map(([k,[minimum,maximum]])=>[k,{type:'number',minimum,maximum}]))}
    }
  }
} as const
const names:Record<SfxKind,RegExp>={
  charge:/蓄力|蓄能|聚气|起势|charge|windup/,release:/出手|脱手|离手|[抛甩扔投掷]出|释放|发射|施放|release|launch|cast/,
  flight:/飞行|飞过|飞翔|半空中|flight|projectile|trail/,contact:/命中|接触|撞击|击中|[碰撞](?:上|到|在|了?一?下)|impact|contact|collision|hit/,
  miss:/落空|打空|擦过|miss/,shatter:/碎裂|破碎|碎开|shatter|break|shards/,
  shield:/护盾|护罩|格挡|挡[住下开]|架住|shield|block|barrier/,dash:/位移|冲刺|冲[出向过]|闪现|突进|瞬移|dash|blink|move/,
  step:/脚步|落脚|走路|踏步|迈步|脚下(?:踩|放轻)|[这那几]步|step|footfall/,
  field:/法阵|光阵|阵法|(?:脚下|地面)(?:亮|发光|冒光)|field|zone|circle|sigil/
}
const surfaces:Record<SfxParams['material'],RegExp>={
  glass:/水晶|玻璃|晶体|晶音|冰|琉璃|glass|crystal/,metal:/金属|铜|银|钢|铁|metal|bronze/,
  stone:/石|岩|stone|rock/,wood:/木|竹|wood/,wind:/风(?!声量)|气流|wind(?!up)/,
  water:/水(?!晶)|液体|涟漪|波浪|water/,pulse:/脉冲|雷|电|pulse/,cloth:/布|丝绸|绸缎|cloth|silk/
}
const matchKind=(text:string)=>kinds.find(k=>names[k].test(text))
export const sfxKind=(kind:string)=>matchKind(kind.toLowerCase())??'release'

function check(value:unknown,keys:string[]){
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!keys.includes(k)))
    throw TypeError('声音参数有未知字段或格式错误')
}
function validatePatch(p:SfxPatch){
  check(p,Object.keys(defaults))
  for(const [name,v] of Object.entries(p)){
    if(name==='material'){
      if(!materials.includes(v as SfxParams['material']))throw TypeError('不支持的声音材质')
    }else{
      const [lo,hi]=limits[name as keyof typeof limits]
      if(typeof v!=='number'||!Number.isFinite(v)||v<lo||v>hi)throw RangeError(name+' 超出范围 '+lo+'～'+hi)
    }
  }
}
function checkRange(r:SfxRange){
  if(!Number.isFinite(r.start)||!Number.isFinite(r.end)||r.start<0||r.start>=r.end||
    (r.relative!==undefined&&typeof r.relative!=='boolean'))throw RangeError('请指定有效的编辑起止时间')
}
function checkKind(k?:SfxKind){
  if(k!==undefined&&!kinds.includes(k))throw TypeError('未知声音事件')
}

/** 导入 JSON 时拒绝错误字段。不会默默修复模型给出的非法数据。 */
export function validateSfx(value:unknown):asserts value is SfxRecipe{
  check(value,[...Object.keys(defaults),'events','windows'])
  const {events,windows,...p}=value as SfxRecipe
  validatePatch(p)
  if(Object.keys(p).length!==Object.keys(defaults).length)throw TypeError('声音配方缺少参数')
  check(events,[...kinds])
  for(const patch of Object.values(events))validatePatch(patch)
  if(!Array.isArray(windows)||windows.length>32)throw RangeError('一份配方最多允许 32 处时间编辑')
  for(const w of windows){
    check(w,['kind','start','end','relative','patch'])
    checkKind(w.kind);checkRange(w);validatePatch(w.patch)
  }
}

/** 模型和面板都只提交变更字段。相同范围的后续指令保留先前的细调。 */
export function editSfx(base:SfxRecipe,edit:SfxEdit):SfxRecipe{
  validateSfx(base)
  check(edit,['kind','patch','range'])
  const {kind,range,patch}=edit
  checkKind(kind);validatePatch(patch)
  if(!Object.keys(patch).length)throw TypeError('请指定要改的声音参数')
  const result=structuredClone(base)
  if(range!==undefined){
    check(range,['start','end','relative']);checkRange(range)
    const i=result.windows.findIndex(w=>w.kind===kind&&!!w.relative===!!range.relative&&w.start===range.start&&w.end===range.end)
    const prior=i===-1?{}:result.windows.splice(i,1)[0].patch
    result.windows.push({...range,...(kind?{kind}:{}),patch:{...prior,...patch}})
  }else if(kind)result.events[kind]={...result.events[kind],...patch}
  else Object.assign(result,patch)
  validateSfx(result)
  return result
}
const seconds=(n:string,unit:string)=>Number(n)*(/^(毫秒|ms)$/.test(unit)?.001:1)
function extractRange(line:string):SfxRange|undefined{
  const span=line.match(/(\d*\.?\d+)\s*(秒|毫秒|ms|s)?\s*(?:到|至|~|—|–|-|\.\.)\s*(\d*\.?\d+)\s*(秒|毫秒|ms|s)/)
  if(span)return {start:seconds(span[1],span[2]||span[4]),end:seconds(span[3],span[4]),...(/局部|触发后|开始后/.test(line)?{relative:true}:{})}
  const onset=line.match(/(?:最初|开头|前)\s*(\d*\.?\d+)\s*(毫秒|秒|ms|s)/)
  if(onset)return {start:0,end:seconds(onset[1],onset[2]),relative:true}
  const point=line.match(/(?:第|在|只改|从)\s*(\d*\.?\d+)\s*(毫秒|秒|ms|s)/)
  if(point){
    const start=seconds(point[1],point[2])
    return {start,end:start+.1}
  }
}

function numeric(line:string,p:SfxPatch){
  const meters=line.match(/(\d*\.?\d+)\s*(?:米|m\b)/)
  if(meters)p.distanceM=Number(meters[1])
  for(const [,part,n,unit] of line.matchAll(/(起音|起声|渐入|攻击时间|尾音?|收尾|余音|拖尾|衰减|渐出)\D{0,5}(\d*\.?\d+)\s*(毫秒|ms|秒|s)/g))
    p[/起|入|攻击/.test(part)?'attackMs':'tailMs']=seconds(n,unit)*1000
  const controls:Partial<Record<keyof typeof limits,string>>={
    strength:'力度|强度',brightness:'明度|亮度',air:'气声|风声量',transient:'瞬态|音头',resonance:'共鸣|余振',
    space:'混响|空间感',variation:'变化量|随机度',tension:'张力|蓄势感'
  }
  for(const [field,label] of Object.entries(controls)){
    const m=line.match(new RegExp('(?:'+label+')\\s*(?:调到|设为|改到|为|=|:)?\\s*(\\d*\\.?\\d+)\\s*(%?)'))
    if(m)p[field as keyof typeof limits]=Number(m[1])/(m[2]||Number(m[1])>1?100:1)
  }
  const pitch=line.match(/(降低|低|降|升|提高|高|音高)?\s*([+-]?\d*\.?\d+)\s*(?:个)?半音/)
  if(pitch)p.pitch=Number(pitch[2])*(/降|低/.test(pitch[1])?-1:1)
  const gain=line.match(/(压低|降低|小|减|降|增|加|大)?\s*([+-]?\d*\.?\d+)\s*(?:分贝|db)/)
  if(gain)p.gainDb=Number(gain[2])*(/降|低|小|减/.test(gain[1])?-1:1)
  for(const k of Object.keys(limits) as (keyof typeof limits)[]){
    const v=p[k]
    if(v!==undefined)p[k]=Math.max(limits[k][0],Math.min(v,limits[k][1]))
  }
}

export type SfxSelection={kind:SfxKind;range?:SfxRange}
export interface SfxPlan {recipe:SfxRecipe; edits:SfxEdit[]; unresolved:string[]}

// “太长”评价现状，“长一些”描述目标。没有方向的“换个收尾”留给玩家确认。
function ending(line:string){
  const tail=/尾|收声|收音|结束|散[开去掉]|消[失散]|余音|回声|响声|安静|停下|收住|收掉|拖|声音|响得/
  const quicker=/收住|收紧|收掉|短促|缩短|利[落索]|干净些|拖沓|太长|过长|没完|[快早]点?.{0,5}(?:停|消|收|散|静|结束)|(?:收|结束|消失).{0,4}(?:快|早)|尾.{0,4}短[点些一]/
  const longer=/延长|拉长|拖长|悠长|多[留响]|久一|慢[慢些点]|渐渐|太短|过短|不够长|(?:留|听|带|有).{0,6}(?:尾巴|余音|尾音)|(?:消失|结束|收|停).{0,4}太[早快]|尾.{0,4}长[点些一]/
  const short=quicker.test(line)&&(tail.test(line)||/短促|利[落索]|没完/.test(line))
  const long=longer.test(line)&&(tail.test(line)||/多[留响]|悠长/.test(line))
  if(tail.test(line)&&/(?:收|结束|停|消失).{0,3}太[早快]|太短|过短|不够长/.test(line))return 'long'
  if(/没完|拖沓/.test(line))return 'short'
  return short&&long?'unclear':short?'short':long?'long':undefined
}

/** 有选区时所有改动必须落在选区内。口语中没法确定的部分原文返回。 */
export function planSfx(text:string,base?:SfxRecipe,selection?:SfxSelection):SfxPlan{
  let recipe:SfxRecipe=base?structuredClone(base):{...defaults,events:{},windows:[]}
  validateSfx(recipe)
  checkKind(selection?.kind)
  if(selection?.range)checkRange(selection.range)
  const edits:SfxEdit[]=[],unresolved:string[]=[]
  const endings=new Map<string,string>()
  const emit=(kind:SfxKind|undefined,range:SfxRange|undefined,patch:SfxPatch)=>{
    if(!Object.keys(patch).length)return
    const edit={...(kind?{kind}:{}),...(range?{range}:{}),patch}
    recipe=editSfx(recipe,edit)
    edits.push(edit)
  }
  let targets:(SfxKind|undefined)[]=[selection?.kind],range=selection?.range
  const grouped=text.normalize('NFKC').toLowerCase().split(/([。;\n])|,|然后|接着|但是|而是/).filter(Boolean)
  for(const clause of grouped){
    if(/^[。;\n]$/.test(clause)){targets=[selection?.kind];range=selection?.range;continue}
    const line=clause.replace(/不要刺耳|别太尖|别刺耳|不要太尖/g,'不刺耳')
    const focus=kinds.filter(k=>names[k].test(line))
    const global=/整体|全程|全部|全局/.test(line)
    if(/不变|照旧|原样|留着|保持|保留|沿用|刚刚好|还挺好|挺喜欢|不是嫌/.test(line)||
      /(?<![特分])(?:别|不要|不用|不许|先不)(?!静音|混响|尾音)/.test(line)){
      if(focus.length&&!selection)targets=[]
      continue
    }
    if(selection&&focus.some(k=>k!==selection.kind)){
      targets=[];unresolved.push(clause);continue
    }
    if(global){targets=[selection?.kind];range=selection?.range}
    else if(focus.length){
      if(!targets.some(t=>t&&focus.includes(t))&&targets.some(Boolean))range=selection?.range
      targets=focus
    }
    const explicit=extractRange(line)
    if(explicit&&selection?.range){
      const bound=selection.range
      const start=Math.max(explicit.start,bound.start),end=Math.min(explicit.end,bound.end)
      if(!!explicit.relative!==!!bound.relative||start>=end){unresolved.push(clause);targets=[];continue}
      range={...bound,start,end}
    }else if(explicit)range=explicit
    if(!targets.length||(!global&&!targets[0]&&/(?:这|那|上一|刚才).{0,2}(声|一下|段)/.test(line))){
      unresolved.push(clause);continue
    }
    const p:SfxPatch={}
    const sound=line.split(/换成|换为|改为|改成|替换成/).at(-1)!
    for(const m of materials){
      const match=surfaces[m].exec(sound)
      if(match&&!/(?:不要|去掉|别用|不用)$/.test(sound.slice(0,match.index)))p.material=m
    }
    if(/轻盈|轻柔|轻快|流动|飘逸/.test(line))Object.assign(p,{strength:.44,air:.71,pitch:3,brightness:.52,transient:.34,tension:.12})
    if(/沉稳|厚重|沉重|浑厚|蓄势/.test(line))Object.assign(p,{strength:.91,air:.31,pitch:-5,brightness:.32,transient:.64,tension:.93})
    if(/用力|有力|重一点|重些|更重/.test(line))p.strength=.94
    if(/轻一点|轻些|更轻/.test(line))p.strength=.35
    if(/远|遥远/.test(line))p.distanceM=12
    if(/贴耳|近/.test(line))p.distanceM=.5
    if(/清脆|明亮|通透|清亮|亮一点|亮些/.test(line))p.brightness=.85
    if(/低沉|暗|闷|柔和|不刺耳|温暖/.test(line))p.brightness=.25
    if(/低沉|低频|低一点|低些/.test(line))p.pitch=-5
    if(/高亢|高一点|高些/.test(line))p.pitch=4
    if(/音头.{0,4}硬|瞬态.{0,4}强|锐利/.test(line))p.transient=.94
    if(/音头.{0,4}软|瞬态.{0,4}弱|软一点/.test(line))p.transient=.18
    if(/空灵|空旷|回响|混响多/.test(line))p.space=.8
    if(/干声|不要混响|去掉混响/.test(line))p.space=0
    if(/无尾音|不要尾音|去掉尾音/.test(line))p.tailMs=0
    const quiet=/小声|小一?点|更小|放轻|柔声|轻些|太响|太吵|减弱|轻点|小些/.test(line)
    const loud=/大声|响亮|[响大]一?点|更响|响些|大些|太轻|太小|听不清/.test(line)
    if(/慢起|渐强|渐入/.test(line))p.attackMs=85
    if(/瞬发|快起|干脆/.test(line))p.attackMs=1
    const direction=ending(line)
    if(!direction&&/尾.{0,4}短|短尾|干脆/.test(line))p.tailMs=140
    if(!direction&&/尾.{0,4}长|长尾/.test(line))p.tailMs=900
    if(/取消静音|解除静音|恢复声音|不要静音/.test(line))p.gainDb=0
    else if(/静音|无声|不要响|别响|^off$/.test(line))p.gainDb=-80
    numeric(line,p)
    if(direction==='unclear'||quiet&&loud||/要么|或者|拿不准|说不准/.test(line)){
      unresolved.push(clause);continue
    }
    if(!Object.keys(p).length&&!direction&&!quiet&&!loud){
      if(!explicit&&!global&&!/^(方便|为了)/.test(line))unresolved.push(clause)
      continue
    }
    for(const kind of targets){
      const prior=recipe.windows.find(w=>range&&w.kind===kind&&!!w.relative===!!range.relative&&w.start===range.start&&w.end===range.end)
      const values={...recipe,...(kind&&recipe.events[kind]),...prior?.patch}
      const patch={...p}
      if((quiet||loud)&&patch.gainDb===undefined)
        patch.gainDb=Math.max(-80,Math.min(6,values.gainDb+(quiet?-6:3)))
      emit(kind,range,patch)
      if(direction&&patch.tailMs===undefined){
        // 只动余音时，让起音、敲击细节保持原样。显式选区优先。
        const tailRange=range??{start:Math.max(.12,values.attackMs/1000),end:120,relative:true}
        const key=JSON.stringify([kind,tailRange])
        if(endings.has(key)){
          if(endings.get(key)!==direction)unresolved.push(clause)
          continue
        }
        endings.set(key,direction)
        const old=recipe.windows.find(w=>w.kind===kind&&!!w.relative===!!tailRange.relative&&w.start===tailRange.start&&w.end===tailRange.end)
        const {tailMs,space}={...values,...old?.patch}
        const longer=direction==='long'
        const tail=Math.min(2500,Math.round(longer?Math.max(240,tailMs*1.85):tailMs*.4))
        emit(kind,tailRange,{tailMs:tail,space:longer?space+(1-space)*.55:space*.6})
      }
    }
  }
  return {recipe,edits,unresolved}
}

export function designSfx(text:string,base?:SfxRecipe):SfxRecipe{
  return planSfx(text,base).recipe
}
