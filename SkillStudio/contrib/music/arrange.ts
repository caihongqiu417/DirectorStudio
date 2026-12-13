import {type MusicRecipe,type Note,type Section,type Part,type Instrument} from './types.js'
import {voiceOpening,connectPhrases} from './intro.js'
import {phraseEmotion} from './inflection.js'

// 词义只选音乐参数。节奏型以拍为单位，在相同的和声、速度与演奏种子上重新编配。
const styles={
  swing:/爵士|摇摆乐|jazz|swing/i, shuffle:/蓝调|布鲁斯|blues/i,
  picked:/民谣|乡村|folk|acoustic/i, chamber:/古典|室内乐|巴洛克|classical|chamber/i,
  backbeat:/摇滚|rock/i, pulse:/电子|舞曲|electronic|techno|edm/i
}
const feelings={
  easy:/悠闲|闲适|自在|慵懒|惬意|放松|随性|松弛|laid.back/i,
  soft:/舒缓|平静|宁静|安静|安宁|悠扬|calm/i,
  taut:/紧张|紧迫|紧绷|焦急|急促|tense/i,
  bright:/开心|欢乐|欢快|愉快|喜悦|快乐|雀跃|高兴|happy/i,
  lone:/孤独|孤单|寂寞|孤寂|落寞|孤零零|lonely/i,
  rise:/期待|希望感|盼望|憧憬|向往|hopeful/i,
  uneasy:/不安|忐忑|忐忐忑忑|忧虑|悬疑|惴惴|疑虑|uneasy/i,
  warm:/温暖|暖和|暖意|温馨|温柔|暖一点|warm/i
}
const activities={
  speech:/聊天|谈话|交谈|对话|说话|对白|讲话|台词|闲聊|dialogue|conversation/i,
  climax:/关键|决胜|决赛|激战|交锋|高潮|决战|climax/i,
  story:/回忆|往事|叙述|叙事|讲述|旁白|讲故事|追忆|narrat/i,
  explore:/陌生|探索|探险|初次|初入|初到|发现|探路|探寻|探访|初见|explor/i,
  wait:/等候|等待|等人|等[^，。]{0,8}(?:来|回|到)|守候|守望|静候|盼归|wait/i,
  chase:/追赶|追逐|奔跑|追上|赶路|疾驰|急奔|逃离|逃跑|追击|chase/i
}
function find<K extends string>(map:Record<K,RegExp>,text:string){
  return (Object.keys(map) as K[]).find(k=>map[k].test(text))
}
export function readBrief(raw:string){
  // 否定和保留不进入重编；明确提出的新要求仍可由下一分句处理。
  const text=raw.split(/不要|别|不用|不想|不需要|保持|保留|照旧|不变|不改|还是/)[0]
  return {style:find(styles,text),feel:find(feelings,text),use:find(activities,text)}
}
type Style=keyof typeof styles
type Feeling=keyof typeof feelings
type Use=keyof typeof activities

// 从本小节已有的低音和分解和声取根音、三度和五度。允许转位，缺少三度时以旋律裁决。
function harmony(s:Section,at:number,beats:number){
  const pitches=new Float32Array(12)
  let bass:number|undefined
  for(const p of ['bass','pluck','bow','lead'] as const)for(const [t,m,d,v] of s.notes[p]){
    if(t<at||t>=at+beats)continue
    if(p==='bass')bass??=m
    pitches[m%12]+=v*(p==='lead'?.4:p==='bass'?.8:1)*Math.min(d,1.5)
  }
  let root=(bass??38)%12,score=-1
  for(let i=0;i<12;i++){
    const weight=pitches[i]+Math.max(pitches[(i+3)%12],pitches[(i+4)%12])+pitches[(i+7)%12]+(bass!==undefined&&i===bass%12?.84:0)
    if(weight>score){score=weight;root=i}
  }
  return {low:root<7?root+36:root+24,third:pitches[(root+4)%12]>pitches[(root+3)%12]?4:3}
}
const timing=(x:number)=>Math.round(x*10000)/10000
function groove(s:Section,b:number,style:Style){
  const harmonyMap=Array.from({length:s.bars},(_,bar)=>harmony(s,bar*b,b))
  const out:Record<'pluck'|'drum'|'bass',Note[]>={pluck:[],drum:[],bass:[]}
  for(let i=0;i<s.bars;i++){
    const {low,third}=harmonyMap[i], next=harmonyMap[(i+1)%s.bars].low
    const mid=low+12,late=i%2!==0
    function play(p:keyof typeof out,t:number,m:number,d:number,v:number){
      if(t<b)out[p].push([timing(i*b+t),m,d,v])
    }
    const drum=(t:number,m:number,v:number)=>play('drum',t,m,m===70?.22:.53,v)
    const bass=(t:number,delta:number,d:number,v:number)=>play('bass',t,low+delta,d,v)
    const keys=(t:number,delta:number,d:number,v:number)=>play('pluck',t,mid+delta,d,v)
    switch(style){
      case 'swing':{
        // 行走低音收向下一根音；三度与七度错开四分音符脉冲。
        for(let j=0;j<b;j++){
          const passing=next+(next>low?-1:1)
          bass(j,j===b-1?passing-low:[0,third,7][j],.86,j===0?.82:.67)
          drum(j,70,j%2?.66:.43)
          if(j%2){drum(j+2/3,70,.43);drum(j+.012,50,.34)}
        }
        for(const t of (late?[.66,2,3.66]:[0,1+2/3,3])){
          const v=t===0?.61:.51
          keys(t,third,.54,v);keys(t+.023,third===3?10:11,.51,v*.83)
          if(t>=1)keys(t+.044,14,.38,.37)
        }
        break
      }
      case 'shuffle':
        // 长短拍应和，低音交替五、六度，短倚音从小三度滑向大三度。
        for(let j=0;j<b;j++){
          bass(j,j%2?7:0,.53,.73)
          if(j<b-1||!late)bass(j+2/3,j%2?9:7,.24,.54)
          keys(j+.02,j%2?9:7,.46,.64)
          if(j%2){drum(j,50,.69);keys(j+2/3,10,.3,.54)}
          else drum(j,36,.55)
          drum(j+2/3,70,.44)
        }
        if(late){keys(b-1.35,15,.12,.58);keys(b-1.2,16,.41,.67);keys(b-.65,12,.55,.54)}
        break
      case 'picked':
        bass(0,0,1.36,.72);bass(b===3?1.5:2,7,.93,.59)
        for(let j=0;j<2*b;j++){
          const order=late?[0,7,12,third,7,12,third+12,7]:[0,third,7,12,7,third+12,12,7]
          keys(j/2,order[j],j%2?.66:.91,j%4?.54:.75)
        }
        drum(0,43,.46);drum(1.5,70,.53);drum(2.5,70,.37)
        break
      case 'chamber':
        bass(0,0,b-.41,.68)
        for(let j=0;j<b;j++){
          keys(j,late?7:third,.94,.54)
          keys(j+.46,late?third:7,.48,.42)
        }
        break
      case 'backbeat':
        for(const t of late?[0,.5,1.5,2,2.75,3.5]:[0,.75,1.5,2.5,3]){
          bass(t,t===1.5?7:0,.43,.74)
          keys(t,0,.43,.72);keys(t+.019,7,.42,.57)
        }
        for(let j=0;j<b;j++){
          drum(j,j%2?50:36,.84);drum(j+.5,70,.57)
          if(j%2)drum(j+.017,43,.52)
        }
        if(late)drum(2.75,36,.6)
        break
      case 'pulse':
        for(let j=0;j<b;j++){
          drum(j,36,.74);drum(j+.5,70,.69)
          bass(j+.49,j===b-1&&late?12:0,.38,.82)
          keys(j+.26,j%2?third+12:12,.17,.62)
          keys(j+.75,j%2?7:third,.2,.49)
        }
        break
    }
  }
  for(const p of ['bass','drum','pluck'] as const)s.notes[p]=out[p].sort((a,b)=>a[0]-b[0])
}
const colors:Record<Style,[Instrument,Instrument,number,number,number]>={
  swing:['horn','felt',.73,.54,.65],shuffle:['electric','felt',.74,.42,.75],
  picked:['flute','harp',.86,.57,.52],chamber:['strings','felt',.62,1,.33],
  backbeat:['electric','electric',.74,.43,.92],pulse:['analog','analog',.72,.57,.91]
}
function scale(s:Section,factors:Partial<Record<Part,number>>){
  for(const p of Object.keys(factors) as Part[])s.mix[p]=Math.min(2,s.mix[p]*factors[p]!)
}
function voiced(n:Note[],extra:Note[]){
  return n.concat(extra).sort((a,b)=>a[0]-b[0]).slice(0,192)
}
// 情绪通过实际发音位置与音程进入伴奏。即使对白压低主旋律，底部节奏仍能表达意图。
function inflect(s:Section,b:number,feel:Feeling){
  const n=s.notes
  const low:Note[]=[],bow:Note[]=[],keys:Note[]=[]
  for(let bar=0;bar<s.bars;bar++){
    const at=bar*b
    const chord=harmony(s,at,b),bass=chord.low,mid=bass+24
    const put=(p:Note[],beat:number,m:number,d:number,v:number)=>{
      p.push([timing(at+beat*b/4),m,timing(d*b/4),v])
    }
    switch(feel){
      case 'easy':
        // 轻松的两拍摆动，弱拍才弹和弦。
        put(low,0,bass,1.42,.74);put(low,2.04,bass+7,1.17,.57)
        break
      case 'warm':
        // 低音保持，先内声再高声，末尾下行回到三度。
        put(low,0,bass,3.57,.67)
        put(bow,0,mid-5,3.56,.6);put(bow,.32,mid+chord.third,2.67,.68)
        put(keys,.52,mid+7,1.26,.69);put(keys,2.1,mid+chord.third,1.24,.64)
        break
      case 'soft':
        put(low,.55,bass,2.89,.58);put(bow,0,mid,3.85,.69)
        break
      case 'bright':
        put(low,0,bass, .57,.78);put(low,1.51,bass+7,.35,.7);put(low,2,bass+12,.52,.68)
        put(keys,.08,mid, .48,.79);put(keys,.5,mid+chord.third,.33,.72);put(keys,.98,mid+7,.55,.79)
        break
      case 'uneasy':
        // 不安的邻音悬留在弱拍，短低音在上声部解决前打断。
        put(low,.36,bass,.31,.81);put(low,.82,bass,.28,.62);put(low,2.58,bass+7,.58,.69)
        put(bow,.02,mid+1,1.41,.8);put(bow,1.46,mid,1.75,.63)
        put(keys,.12,mid-5,1.17,.68);put(keys,1.64,mid-10,.34,.62)
        break
      case 'taut':
        for(const beat of [0,.48,1.51,2,2.48,3.5])put(low,beat,beat===2?bass+7:bass,.27,beat%1?.62:.85)
        break
      case 'lone':
        if(bar%2===0)put(low,1.91,bass,1.87,.59)
        put(keys,.04,mid+7,1.63,.63)
        break
      case 'rise':
        put(low,0,bass,1.28,.64);put(low,1.5,bass+7,.92,.7);put(low,2.5,bass+12,1.18,.73)
        put(bow,.1,mid,1.09,.57);put(bow,1.25,mid+chord.third,1.1,.66);put(bow,2.45,mid+7,1.3,.79)
        break
    }
  }
  // 在问句保留原节奏型，答句换低音走法。开场的第一件乐器不由后续情绪统一替换。
  const reply=(t:number)=>Math.floor(t/b)%2===1
  if(n.bass.length){
    const pulse:Record<Feeling,[number,number]>={easy:[.06,1.03],soft:[.34,1.25],taut:[0,.54],bright:[.08,.62],
      lone:[.5,1.3],rise:[0,.92],uneasy:[.29,.52],warm:[0,1.36]}
    const [lag,length]=pulse[feel]
    const question=n.bass.filter(([t])=>!reply(t)).filter(([t],i)=>feel==='lone'?t%b>=b/2:feel==='warm'||feel==='soft'?i%2===0:true)
      .map(([t,m,d,v]):Note=>[timing(t+Math.min(lag,(b-t%b)*.75)),m,Math.min(8,Math.max(.04,d*length)),v])
    n.bass=voiced(question,low.filter(([t])=>reply(t)))
  }
  if(bow.length&&n.bow.length){
    n.bow=voiced(n.bow.filter(([t])=>!reply(t)),bow.filter(([t])=>reply(t)||t%b<.5))
  }
  const phase=(t:number)=>t%b*4/b
  if(feel==='easy'){
    n.pluck=n.pluck.filter(([t])=>phase(t)<3.56).map(([t,m,d,v])=>[timing(t+.18*b/4),m,d,v])
    n.drum=n.drum.filter(([t])=>phase(t)>=.75)
  }else if(feel==='warm'||feel==='soft'||feel==='lone'){
    n.pluck=n.pluck.filter(([t])=>feel==='lone'?phase(t)>2.5:phase(t)<.5||phase(t)>1.25)
    n.drum=n.drum.filter(([t])=>phase(t)>=1.88)
  }else if(feel==='uneasy'||feel==='bright'){
    n.pluck=n.pluck.filter(([t])=>phase(t)>1.37)
  }else if(feel==='taut'){
    // 收紧拍内音长，把下一拍的发力提到弱位，留下断口。
    n.pluck=n.pluck.map(([t,m,d,v])=>[timing(Math.max(0,t-(phase(t)>.3?.19:0))),m,Math.min(.22,d),v])
    n.drum=n.drum.map(([t,m,d,v])=>[t,m,Math.min(d,.36),phase(t)%1<.33?v:v*.75])
    n.lead=n.lead.map(([t,m,d,v])=>[t,phase(t)>=2?Math.max(24,m-12):m,d,v])
  }else if(feel==='rise'){
    // 用原和弦的上行分解引出重拍，脉冲后半拍才进入。
    n.drum=n.drum.filter(([t])=>phase(t)>=1.42)
    n.pluck=n.pluck.filter(([t])=>phase(t)>1.55)
    for(let bar=0;bar<s.bars;bar++){
      const t=bar*b,{low,third}=harmony(s,t,b)
      keys.push([t,low+12,.72,.63],[t+.38,low+12+third,.79,.72],[t+.82,low+19,.86,.8],[t+1.23,low+24,1.03,.81])
    }
    n.lead=n.lead.map(([t,m,d,v])=>[t,phase(t)>2&&m<68?m+12:m,d,v])
    n.answer=n.answer.filter(([t])=>phase(t)>=1)
  }
  n.pluck=voiced(n.pluck,keys)
}
function expression(s:Section,b:number,feel:Feeling){
  // 连断、重音与换气不改变作品拍速和技能时刻。
  inflect(s,b,feel)
  let hold=1,accent=1
  switch(feel){
    case 'easy':hold=.8;accent=.88;scale(s,{bow:.56,bass:.93,drum:.68,answer:1.38});break
    case 'soft':hold=1.1;accent=.76;scale(s,{drum:.36,bass:.69,pluck:.69,bow:1.32});break
    case 'taut':hold=.52;scale(s,{bass:1.21,drum:1.32,answer:1.57,bow:.71});break
    case 'bright':hold=.65;scale(s,{drum:1.03,answer:1.8,bow:.53});break
    case 'lone':scale(s,{drum:.12,pluck:.49,bass:.62,bow:.33});s.notes.lead=s.notes.lead.filter(n=>n[3]>.68);break
    case 'rise':scale(s,{bow:1.36,answer:1.8});break
    case 'uneasy':hold=.79;scale(s,{lead:1.08,drum:.59,bass:.92,bow:1.25});break
    case 'warm':hold=1.06;scale(s,{drum:.49,pluck:.77,bow:1.44,bass:1.02});break
  }
  s.notes.lead=s.notes.lead.map(([t,m,d,v]):Note=>{
    const progress=t/(b*s.bars)
    const line=feel==='rise'?.65+.61*progress:feel==='uneasy'&&Math.floor(t)%2?.57:accent
    const octave=feel==='bright'&&m<65||feel==='rise'&&progress>.62&&m<62
    return [t,octave?m+12:m,Math.max(.04,Math.min(d*hold,8)),Math.min(1,v*line)]
  })
}
function staging(s:Section,b:number,use:Use,progress:number){
  const n=s.notes
  const first=harmony(s,0,b).low
  const beginning=progress===0
  const later=(t:number,delay:number)=>t>=b*delay/4
  switch(use){
    case 'speech':
      scale(s,{lead:.62,answer:.72,bow:.78,drum:.56,pluck:.87})
      // 奇数小节只保留句首，偶数小节只保留回话。给对白留出成段的中频空间。
      n.lead=n.lead.filter(([t])=>Math.floor(t/b)%2?t%b>=b*.47:t%b<b*.56)
      n.bass=n.bass.filter(([t])=>t%(b*2)<1.72*b)
      break
    case 'climax':
      scale(s,{drum:1.2,bass:1.12,bow:1.19,lead:.93+.36*progress,answer:1.6})
      if(beginning&&n.drum.length)n.drum=voiced(n.drum.filter(([t])=>later(t,1)),[[0,36,.74,.89],[.33,43,.24,.55],[.53,43,.26,.71]])
      break
    case 'story':
      scale(s,{drum:.28,lead:.93,pluck:.82,bow:1.23,answer:1.23})
      n.lead=n.lead.filter(([t])=>Math.floor(t/b)%2===0)
      if(beginning){
        n.bass=n.bass.filter(([t])=>later(t,2.4));n.drum=n.drum.filter(([t])=>later(t,4))
        n.pluck=n.pluck.filter(([t])=>later(t,2))
        n.bow=voiced(n.bow.filter(([t])=>later(t,3)),[[0,first+19,1.38,.72],[1.41,first+12,1.55,.7]])
      }
      break
    case 'explore':
      scale(s,{bow:1.12,answer:1.64,drum:.35+.6*progress})
      n.lead=n.lead.filter(([t])=>t>=b*.57)
      n.bow=n.bow.map(([t,m,d,v])=>[t,m<52?m+12:m,Math.min(d*1.21,8),v])
      n.drum=n.drum.filter(([t])=>t%(b*2)>=b*.85)
      n.bass=n.bass.filter(([t])=>t%(b*2)<b*1.5)
      if(beginning){
        n.bass=n.bass.filter(([t])=>later(t,1.35));n.drum=n.drum.filter(([t])=>later(t,3.5))
        // 将开头原有乐句向上接力，保留弓弦、拨弦和分解节奏各自的起拍。
        n.pluck=n.pluck.map(([t,m,d,v],i)=>t<b&&i%2===0?[t,Math.min(96,m+12),Math.min(8,d*1.55),v]:[t,m,d,v])
      }
      break
    case 'wait':
      scale(s,{bass:.79,lead:.7,drum:.36,bow:.69})
      for(const p of ['lead','pluck','drum','bass'] as const)n[p]=n[p].filter(x=>x[0]%(b*2)<b*1.16)
      if(beginning){
        n.lead=n.lead.filter(([t])=>later(t,1.5));n.drum=n.drum.filter(([t])=>later(t,4))
        n.pluck=n.pluck.filter(([t])=>t<b*.48||t>=b)
        n.bass=n.bass.filter(([t])=>t<b*.39||t>=b)
        n.bow=n.bow.map(([t,m,d,v])=>[t,m,t<b?Math.min(d*1.75,b):d,v])
      }
      break
    case 'chase':
      scale(s,{lead:.69,bow:.7,bass:1.08,drum:1.08,pluck:1.15})
      n.answer=n.answer.map(([t,m,d,v])=>[t,Math.max(24,m-12),Math.min(d,.3),v])
      n.pluck=n.pluck.map(([t,m,d,v])=>[timing(Math.max(0,t-(t%b>.25?.22:0))),m,Math.min(.32,d),v])
      n.bow=n.bow.filter(([t])=>t%b>=b*.4)
      // 将较长的低音分成两次推进，保持原音高与下一个重拍。
      s.notes.bass=s.notes.bass.flatMap(([t,m,d,v]):Note[]=>d>=.8&&t+d/2<b*s.bars?
        [[t,m,.4*d,v],[t+.5*d,m+12<=60?m+12:m,.39*d,v*.78]]:[[t,m,d,v]]).slice(0,192)
      if(beginning){
        n.bass=voiced(n.bass.filter(([t])=>later(t,.88)),[[0,first,.35,.82],[.43,first+7,.23,.67]])
        if(n.drum.length)n.drum=voiced(n.drum.filter(([t])=>later(t,2)),[[0,36,.42,.7],[.42,70,.17,.6],[.76,43,.39,.77],[1.27,70,.17,.63]])
      }
      break
  }
}
export function arrange(r:MusicRecipe,brief:ReturnType<typeof readBrief>,selected?:Section){
  const {style,feel,use}=brief
  if(style&&!selected){
    const [lead,pluck,pad,bow,kit]=colors[style]
    r.layers.lead.instrument=lead;r.layers.pluck.instrument=pluck
    r.layers.pluck.gain=pad;r.layers.bow.gain=bow;r.layers.drum.gain=kit
    r.humanize=style==='pulse'?.14:.72
  }
  if(style){
    for(const s of selected?[selected]:r.sections)groove(s,r.beatsPerBar,style)
    voiceOpening(r,style,selected,!!(feel||use))
  }
  for(const [index,s] of r.sections.entries()){
    if(selected&&selected!==s)continue
    if(feel)expression(s,r.beatsPerBar,feel)
    if(use)staging(s,r.beatsPerBar,use,index/Math.max(1,r.sections.length-1))
  }
  // 闲适保留各曲风的手写原句。其余情绪在换气之后再雕刻乐句。
  if(feel&&feel!=='easy')phraseEmotion(r,feel,selected)
  if(style&&(feel||use))connectPhrases(r,selected)
}
