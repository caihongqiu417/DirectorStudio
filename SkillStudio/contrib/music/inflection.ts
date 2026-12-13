import type { readBrief } from './arrange.js'
import type { MusicRecipe, Note, Section } from './types.js'

type Feeling=NonNullable<ReturnType<typeof readBrief>['feel']>
type Inflection=Exclude<Feeling,'easy'>
type Shape={
  center:number
  // 每句的起音、中途转向、落音。3 代表当前和弦三度，2 和 5 用作悬留。
  call:number[],reply:number[],turn:number[],close:number[]
  hold:number
}
const lines:Record<Inflection,Shape>={
  warm:   {center:63,call:[3,7,3,0], reply:[7,5,3],  turn:[3,7,12,7], close:[5,3,0],  hold:1.17},
  soft:   {center:61,call:[3,2,0],   reply:[7,3,0],  turn:[0,2,3],    close:[3,2,0],  hold:1.33},
  lone:   {center:67,call:[12,7,3],  reply:[7,3,2],  turn:[7,12,7],   close:[12,7],   hold:1.24},
  taut:   {center:56,call:[7,7,3],   reply:[3,2,3],  turn:[0,0,3,2],  close:[3,2,0],  hold:.84},
  bright: {center:72,call:[3,7,12],  reply:[12,7,3], turn:[7,12,14,12],close:[3,7,12],hold:1.03},
  rise:   {center:66,call:[0,3,7,12],reply:[3,7,12], turn:[7,12,14,15],close:[7,14,12],hold:1.1},
  uneasy: {center:66,call:[2,7,5,0], reply:[7,3,2],  turn:[5,3,7,2],  close:[2,3,2],  hold:.79}
}
const pc=(n:number)=>(n%12+12)%12
const clamp=(n:number,min:number,max:number)=>Math.min(max,Math.max(min,n))

// 编配和用途过滤后，小节可能从五度低音开始、只剩转位、或完全无低音。
// 用伴奏共同支持的音级定根音，不把首个低音直接当作根音。
function harmony(s:Section,at:number,beats:number){
  const evidence=new Float64Array(12)
  for(const lane of ['bass','bow','pluck','answer','lead'] as const){
    let first=true
    for(const [t,m,,v] of s.notes[lane]){
      if(t<at||t>=at+beats)continue
      const w=lane==='bass'?(first&&t-at<beats/3?3:1):lane==='answer'?.34:lane==='bow'?1.5:lane==='lead'?.42:1
      evidence[pc(m)]+=w*v
      first=false
    }
  }
  let best=0,root=-1,third=3
  for(let i=0;i<12;i++){
    const minor=evidence[pc(i+3)],major=evidence[pc(i+4)]
    const score=evidence[i]*1.15+evidence[pc(i+7)]+Math.max(minor,major)
    if(score>best){
      root=i;best=score
      // 空五度伴奏不强行为它添加未经支持的三度。
      third=minor+major===0?7:major>minor?4:3
    }
  }
  return {root,third}
}

// 只在已经演奏的拍点选音，不把摇摆拉直，不填回对白或等候留下的整段空白。
function breath(feel:Inflection,pos:number,call:boolean){
  switch(feel){
    case 'warm':return !call&&pos>.32&&pos<.65
    case 'soft':return call?pos<.69:pos>.42&&pos<.8
    case 'lone':return call?pos<.54:pos>.39
    case 'taut':return call?pos>.57&&pos<.68:pos>.33&&pos<.46
    case 'bright':return !call&&pos>.61&&pos<.71
    case 'rise':return !call&&pos>.41&&pos<.5
    case 'uneasy':return call?(pos>.22&&pos<.36)||(pos>.51&&pos<.6):pos>.17&&pos<.38
  }
}

// 短倚音随它指向的正音一起移动或一起休止，保留蓝调上滑等原有音程。
function attacks(notes:Note[],beats:number){
  const groups:Note[][]=[]
  for(const n of notes){
    const last=groups.at(-1),prev=last?.at(-1)
    if(last&&prev&&n[0]-prev[0]<.058*beats&&Math.abs(pc(n[1]-prev[1]+6)-6)<=2)last.push(n)
    else groups.push([n])
  }
  return groups
}

function register(root:number,steps:number[],center:number,last?:number){
  const mean=steps.reduce((a,b)=>a+b,0)/steps.length
  let best=Infinity,result=root
  for(let base=root+36;base<=84;base+=12){
    const leap=last===undefined?0:Math.max(0,Math.abs(base+steps[0]-last)-7)
    const high=Math.max(0,base+Math.max(...steps)-81)
    const score=Math.abs(base+mean-center)+leap+Math.max(0,leap-4)*3+high*2
    if(score<best){best=score;result=base}
  }
  return result
}

/** 在所有编配和用途处理后调用。只重写指定范围的主旋律。 */
export function phraseEmotion(r:MusicRecipe,feel:Feeling,selected?:Section):void{
  if(feel==='easy')return // 闲适保留各风格手写的原主题。
  const b=r.beatsPerBar,line=lines[feel]
  for(const [index,s] of r.sections.entries()){
    if(selected&&selected.id!==s.id)continue
    const lead=s.notes.lead
    if(!lead.length)continue
    const out:Note[]=[]
    const original=lead.reduce((sum,n)=>sum+n[1],0)/lead.length
    const center=line.center+.4*clamp(original-65,-12,10)
    const lastBar=Math.floor(lead.at(-1)![0]/b)
    let count=0
    for(let bar=0;bar<s.bars;bar++){
      const at=bar*b,notes=lead.filter(([t])=>t>=at&&t<at+b)
      if(!notes.length)continue
      const {root,third}=harmony(s,at,b)
      if(root<0){out.push(...notes);continue}
      const call=count%2===0,ending=count>0&&bar===lastBar
      const shape=ending?line.close:!call?line.reply:(count/2+index)%2?line.turn:line.call
      count++
      const groups=attacks(notes,b)
      let chosen=groups.filter(g=>!breath(feel,(g[0][0]-at)/b,call))
      if(!chosen.length)chosen=[groups.at(-1)!]
      const steps=chosen.map((g,i)=>{
        // 短句保留头尾，中间的风格经过音仍沿用原谱。
        const pos=i*(shape.length-1)/Math.max(1,chosen.length-1)
        const degree=chosen.length===1&&!call?shape.at(-1)!:
          chosen.length===2&&i===1&&call&&feel==='rise'?shape.at(-2)!:shape[Math.round(pos)]
        const step=degree%12===3?degree+third-3:degree
        if(i>0&&i<chosen.length-1&&chosen.length>shape.length&&i%2){
          const passing=pc(g.at(-1)![1]-root)
          const expected=shape[Math.floor(pos)]+(shape[Math.ceil(pos)]-shape[Math.floor(pos)])*(pos%1)
          return passing+12*Math.round((expected-passing)/12)
        }
        return step
      })
      const previous=out.at(-1)??r.sections[index-1]?.notes.lead.at(-1)
      const base=register(root,steps,center+(feel==='rise'?5*bar/s.bars:0),previous?.[1])
      for(const [i,g] of chosen.entries()){
        const target=g.at(-1)!,prior=out.at(-1)??previous
        const distance=prior?base+steps[i]+pc(g[0][1]-target[1]+6)-6-prior[1]:0
        const pitch=base+steps[i]-(Math.abs(distance)>12?12*Math.sign(distance):0)
        for(const n of g){
          const [t,m,d,v]=n
          const grace=n!==target
          const gap=(chosen[i+1]?.[0][0]??at+b)-t
          const sustain=d*line.hold*(ending&&i===chosen.length-1?1.15:1)
          const gate=grace?d:clamp(Math.min(sustain,gap*.96),.04,8)
          out.push([t,clamp(pitch+pc(m-target[1]+6)-6,24,96),gate,v])
        }
      }
    }
    s.notes.lead=out
  }
}
