import {compose} from './scores.js'
import {readBrief,arrange} from './arrange.js'
import {musicSchema,parts,type Part,type MusicRecipe,type Instrument} from './types.js'

const labels:Record<Part,RegExp>={
  lead:/旋律|主音|主奏|lead/i,pluck:/拨弦|琶音|分解|pluck/i,
  bow:/弦群|弦乐|长弦|提琴|strings/i,bass:/低音|贝斯|低频|bass/i,
  drum:/鼓|打击|节奏组|drum|percussion/i,answer:/应答|回答|回应|副旋律|回声|answer/i
}
const colors:[RegExp,Instrument][]=[[/笛|flute/i,'flute'],[/圆号|铜管|horn/i,'horn'],[/竖琴|harp/i,'harp'],[/钢琴|piano/i,'felt'],[/弦乐|提琴|strings/i,'strings'],[/贝斯|bass/i,'finger'],[/电吉他|electric guitar/i,'electric'],[/合成器|synth/i,'analog']]
const bound=(v:number,max=1)=>Math.max(0,Math.min(max,v))
const ordinal=(s:string)=>Number(s)||['零','一','二','三','四','五','六','七','八','九','十','十一','十二'].indexOf(s.replace('两','二'))
const heavy=/厚|沉|紧张|蓄势|肃穆|史诗|暗|压迫|磅礴|战斗|低缓|雄壮|激昂|庄严|dark|heavy|epic/i
const light=/轻盈|空灵|流动|明亮|飘逸|柔和|清新|轻快|舒缓|light|airy/i
const off=/去掉|去除|取消|静音|不要|移除|关掉|关闭|拿掉|删掉|别加|不加|没有|无鼓|mute|remove|without/i
const softer=/轻一?点|小声|小一?点|弱|轻些|降低|调低|压低|淡一?点|减小|减半|轻一?些|softer|quieter/i
const stronger=/重一?点|大一?点|突出|加强|增强|更强|加重|响一?点|调高|加大|louder/i
const restored=/加回|恢复|打开|加上|加入|添加|取消静音|unmute/i
const scope=/第\s*([一二两三四五六七八九十\d]+)\s*段|开头|开场|起句|中段|中间|展开|结尾|尾段|尾声|回旋|最后一?段|全曲|整首|全部|整体/
function sectionIndex(s:string,n:number){
  const m=s.match(scope)
  if(!m)return undefined
  if(m[1])return ordinal(m[1])-1
  if(/全曲|整首|全部|整体/.test(m[0]))return -1
  if(/开|起句/.test(m[0])&&m[0]!=='展开')return 0
  if(/中|展开/.test(m[0]))return Math.floor(n/2)
  return n-1
}
function append(r:MusicRecipe){
  if(r.sections.length>=12)return false
  const original=r.sections[r.sections.length>1?1:0],s=structuredClone(original)
  let k=r.sections.length+1
  while(r.sections.some(p=>p.id==='s'+k))k++
  s.id='s'+k;s.name='变奏 '+k
  // 旋律换给对面的乐器，收去第一次重拍，续段仍沿用原谱的和声位置。
  const melody=s.notes.lead
  s.notes.lead=s.notes.answer;s.notes.answer=melody
  s.notes.drum=s.notes.drum.filter(n=>n[0]>=1)
  s.density=.74
  r.sections.push(s)
  r.loop.endBar=r.sections.reduce((n,a)=>n+a.bars,0)
  return true
}

export function planMusic(text:string,base?:MusicRecipe,selectedSection?:string){
  const input=text.normalize('NFKC').trim()
  const fresh=!base||/重新作曲|另写|换一首|重新写/.test(input)
  const clauses=input.replace(/只保留/g,'只留').split(/[，,。；;！!\n]|然后|再把|但是?|不过|其[他它]|其余/).map(x=>x.trim()).filter(Boolean)
  const briefs=clauses.map(readBrief)
  const style=briefs.findLast(x=>x.style)?.style
  const feel=briefs.findLast(x=>x.feel)?.feel
  const use=briefs.findLast(x=>x.use)?.use
  const volumeOnly=!fresh&&!style&&!feel&&(softer.test(input)||stronger.test(input)||/音量|静音|响度/.test(input))
  // 同一份四拍底稿按曲风重新配器。只说轻盈或沉稳时保留原来的两首作品。
  const recipe=fresh?compose(!!style||heavy.test(input.replace(/(?:不要|别|去掉|无)[^，,。；;]*/g,''))):musicSchema.parse(base)
  if(fresh&&style)recipe.title=({swing:'摇摆爵士',shuffle:'蓝调',picked:'指弹民谣',chamber:'室内乐',backbeat:'摇滚',pulse:'电子乐'})[style]
  // 新曲为独奏音域选起调。改编已采用的乐谱不转调。
  if(fresh&&style){
    const transpose=({swing:3,shuffle:2,picked:0,chamber:5,backbeat:-2,pulse:-1})[style]
    for(const s of recipe.sections)for(const part of parts)if(part!=='drum')
      for(const note of s.notes[part])note[1]+=transpose
  }
  const unresolved:string[]=[]
  let index=selectedSection===undefined?-1:recipe.sections.findIndex(s=>s.id===selectedSection)
  if(selectedSection!==undefined&&index<0)throw Error('选段不存在')
  const scoped=index>=0||scope.test(input)
  if(!scoped&&!volumeOnly)arrange(recipe,{style,feel,use})
  for(const [ci,clause] of clauses.entries()){
    if(/还是|沿用|别换|别比.*响/.test(clause)&&!off.test(clause)){
      if(!fresh&&style&&/别比.*响/.test(clause))recipe.master*=.75
      continue
    }
    if(/保留|保持|不变|不改|不动|别动|别改|原样|照旧|(?:不要|别|不用|不必)(?:把.{0,8}?)?(?:再|给我)?(?:动|改|换|去|删|关|静音|减|加重|调|降低|拿掉|移除|变)|不静音|不关|不减/.test(clause))continue
    const which=sectionIndex(clause,recipe.sections.length)
    if(which!==undefined)index=which
    if(index>=recipe.sections.length||index< -1||/第\s*[零0]+\s*段|第.{1,5}小节/.test(clause)){unresolved.push(clause);continue}
    if(/(?:再|另|往后|后面|追加|续写|接上|接一段|加一段|接着).*(?:段|变奏)|append/i.test(clause)&&!off.test(clause)&&which===undefined){
      if(append(recipe))index=recipe.sections.length-1
      else unresolved.push(clause)
      continue
    }
    const section=index<0?undefined:recipe.sections[index]
    const brief=briefs[ci]
    const musical=!!(brief.style||brief.feel||brief.use)
    if(scoped&&musical&&!volumeOnly)arrange(recipe,brief,section)
    let handled=musical||fresh&&(heavy.test(clause)||light.test(clause)||/主奏/.test(clause)&&labels.lead.test(clause))
    const tempo=clause.match(/(\d+(?:\.\d+)?)\s*(?:bpm|拍每分钟)|(?:每分钟|速度|bpm)\s*(?:调到|改为|为|到)?\s*(\d+(?:\.\d+)?)/i)
    if(!section&&(tempo||/快一点|慢一点|加快|放慢/.test(clause))){
      const bpm=tempo?Number(tempo[1]??tempo[2]):recipe.bpm+(/慢/.test(clause)?-6:6)
      if(bpm>=48&&bpm<=180)recipe.bpm=bpm
      else unresolved.push(clause)
      handled=true
    }
    const seed=clause.match(/(?:种子|seed)\s*(?:为|=)?\s*(\d+)/i)
    if(seed&&!section){recipe.seed=Number(seed[1])>>>0;handled=true}
    const pct=clause.match(/(\d+(?:\.\d+)?)\s*%/)
    const value=(a:number,max=1)=>pct?bound(/减少|降低|减小/.test(clause)?a*(1-Number(pct[1])/100):Number(pct[1])/100,max):restored.test(clause)?1:off.test(clause)?0:
      bound(a*(softer.test(clause)?/半/.test(clause)?.5:.7:1.27),max)
    if(/混响|空间感|干声|reverb/i.test(clause)){
      if(section)unresolved.push(clause)
      else recipe.room=clause.includes('干声')?0:value(recipe.room)
      continue
    }
    if(!section&&/互动|技能响应|随技能|跟随技能/.test(clause)){
      recipe.response=value(recipe.response);continue
    }
    if(section&&/只循环|循环播放|循环这|循环第/.test(clause)){
      const startBar=recipe.sections.slice(0,index).reduce((n,s)=>n+s.bars,0)
      recipe.loop={startBar,endBar:startBar+section.bars};continue
    }
    if(!section&&/全曲循环|整首循环|恢复循环/.test(clause)){
      recipe.loop={startBar:0,endBar:recipe.sections.reduce((n,s)=>n+s.bars,0)};continue
    }
    const subject=clause.split(/换成|改用|改成|换为|用|演奏/)[0].replace(/副旋律/g,'应答')
    const roles=parts.filter(p=>labels[p].test(subject))
    const targets=roles.length?roles:parts.filter(p=>colors.some(([re,voice])=>re.test(subject)&&recipe.layers[p].instrument===voice))
    const volumeEdit=/只留/.test(clause)||off.test(clause)||softer.test(clause)||stronger.test(clause)||!!pct||restored.test(clause)
    const phase=/落空|未命中|打空/.test(clause)?'miss':/命中|接触|击中/.test(clause)?'contact':
      /出手|释放/.test(clause)?'release':/蓄力|聚气|蓄势时|蓄势中/.test(clause)?'charge':undefined
    if(phase&&(volumeEdit||/留白/.test(clause))){
      if(section||!targets.length&&!/留白|伴奏|配乐|音乐/.test(clause)){unresolved.push(clause);continue}
      const mix=recipe.eventMix??={}
      const overrides=mix[phase]??={}
      for(const p of parts){
        const take=targets.includes(p)||!targets.length
        if(!take&&!clause.includes('只留'))continue
        const old=overrides[p]??1
        overrides[p]=clause.includes('只留')?take?(old||1):0:clause.includes('留白')?.25:value(old,2)
      }
      continue
    }
    if(fresh&&/主奏|主旋律/.test(clause)){
      const color=colors.find(([re])=>re.test(clause))
      if(color){recipe.layers.lead.instrument=color[1];handled=true}
    }
    if(!section&&targets.length===1&&/换成|改用|改成|换为|用/.test(clause)){
      const inst=colors.find(([re])=>re.test(clause.slice(subject.length)))
      if(inst){recipe.layers[targets[0]].instrument=inst[1];handled=true}
    }
    if(targets.length&&volumeEdit){
      for(const p of parts){
        const selected=targets.includes(p)
        if(!selected&&!clause.includes('只留'))continue
        const old=section?section.mix[p]:recipe.layers[p].gain
        const level=clause.includes('只留')?selected?(old||1):0:value(old,2)
        if(section)section.mix[p]=level
        else recipe.layers[p].gain=level
      }
      handled=true
    }else if(!targets.length&&(/留白|稀疏|稀一点|密一点|密集|简洁|丰满|稀薄|饱满/.test(clause)||!fresh&&!musical&&(light.test(clause)||heavy.test(clause)))){
      const thin=/留白|稀疏|稀一点|简洁|稀薄/.test(clause)||light.test(clause)
      for(const s of section?[section]:recipe.sections){
        s.density=thin?.33:1
        s.mix.drum=bound(s.mix.drum*(thin?.46:1.4),2)
        s.mix.bow=bound(s.mix.bow*(thin?.72:1.22),2)
      }
      handled=true
    }else if(!targets.length&&!colors.some(([re])=>re.test(subject))&&(softer.test(clause)||stronger.test(clause)||pct||/静音/.test(clause))&&
      (which!==undefined||/音量|配乐|音乐|伴奏|响度|静音|^轻一点|^大一点|^小一点/.test(clause))){
      if(section)section.gain=value(section.gain,2)
      else recipe.master=value(recipe.master)
      handled=true
    }
    if(!handled)unresolved.push(clause)
  }
  return {recipe:musicSchema.parse(recipe),unresolved}
}
export function designMusic(text:string,base?:MusicRecipe):MusicRecipe{return planMusic(text,base).recipe}
