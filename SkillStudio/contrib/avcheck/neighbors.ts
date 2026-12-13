import {homedir as reviewHome} from 'node:os'
import { access, readFile, writeFile } from 'node:fs/promises'
import { inspectTake, differences, inspectEdit, timingBudget, type Verdict } from './index.js'

import { buildSequence } from '../../sdk/kit.js'
import { createRuntime } from '../../sdk/runtime.js'
import { newScene, renderFixture, wave } from './fixture.js'

export interface NeighborRow { module:string; probe:string; status:'pass'|'fail'|'untested'; detail:unknown }
export type Collector = (probe:string, checks:Verdict[])=>void
export type ModuleProbe = (add:Collector, missing:(probe:string,reason:string)=>void)=>Promise<void>
export async function sibling(module:string, file='index.ts') {
  const url = new URL('../'+module+'/'+file,import.meta.url)
  await access(url)
  return import(url.href)
}

async function soundfx(add:Collector,missing:(probe:string,reason:string)=>void) {
  const api = await sibling('soundfx','recipe.ts')
  const cases = [
    ['只把接触改成木头，脚步保持原来的声音','wood',180],
    ['命中收尾 240 毫秒','glass',240],
    ['命中收尾 360 毫秒，材质沿用刚才的','glass',360],
    ['接触用水晶，脚步不要变成水晶','glass',180]
  ] as const
  for (const [text,material,tailMs] of cases) {
    const base=api.designSfx('脚步用布，接触用水晶，收尾 180 毫秒')
    const expected=structuredClone(base)
    expected.events.contact={...expected.events.contact,material,tailMs}
    const actual=api.designSfx(text,structuredClone(base))
    add(text,inspectEdit(base,expected,actual))
  }
  let module
  try {module=await sibling('soundfx')} catch(e){missing('renderSfx',String(e));return}
  if(typeof module.renderSfx!=='function'){missing('renderSfx','导出入口缺失');return}
  await checkSoundRender(module,add)
  const recipe=module.designSfx('接触用水晶，脚步用布'), rate=24000
  const skill={kind:'contact',duration:0.16,time:0.625,seed:187}
  const windowed=module.designSfx('只改接触触发后 20 到 70 毫秒，降低 6 分贝',recipe)
  const before=module.renderSfx(recipe,skill,rate) as Float32Array, after=module.renderSfx(windowed,skill,rate) as Float32Array
  const expected=module.editSfx(recipe,{kind:'contact',range:{start:0.02,end:0.07,relative:true},patch:{gainDb:-6}})
  const changes=Array.from(after,(v,i)=>Object.is(v,before[i])?-1:i).filter(i=>i>=0)
  const step={...skill,kind:'step'}, oldStep=module.renderSfx(recipe,step,rate) as Float32Array
  const newStep=module.renderSfx(windowed,step,rate)
  add('只改接触后的 20 至 70 毫秒',[
    ...inspectEdit(recipe,expected,windowed),
    ok('pcm-window',changes.length>0 && changes.every(i=>i>=0.02*rate && i<0.07*rate),[changes[0],changes.at(-1)]),
    ok('preserve-step',oldStep.every((v,i)=>Object.is(v,newStep[i])),oldStep.length)
  ])
}

async function checkSoundRender(module:Record<string,any>,add:Collector) {
  const base=module.designSfx('接触用水晶，脚步用布')
  const event={kind:'contact',time:0.625,duration:0.12,seed:187}
  const elapsed=[]
  let buffer:Float32Array|undefined
  for(let i=0;i<12;i++){
    const began=performance.now()
    const result=await module.renderSfx(base,event,24000)
    elapsed.push(performance.now()-began)
    const pcm=result instanceof Float32Array ? result : result?.samples
    if(!(pcm instanceof Float32Array)) throw Error('renderSfx output shape requires adapter')
    if(!buffer)buffer=pcm.slice()
    else if(buffer.length!==pcm.length || !buffer.every((v,j)=>Object.is(v,pcm[j]))) throw Error('重复渲染 PCM 不同')
  }
  const pcm=buffer!
  let peak=0
  for(const v of pcm) peak=Math.max(peak,Math.abs(v))
  add('event PCM',[
    {id:'audible',pass:pcm.length>0&&peak>0.009,detail:{samples:pcm.length}},
    {id:'sample-peak',pass:Number.isFinite(peak)&&peak<=0.98,detail:peak},
    {id:'endpoints',pass:Math.max(Math.abs(pcm[0]),Math.abs(pcm.at(-1)!))<=0.012,detail:[pcm[0],pcm.at(-1)]},
    {id:'deterministic',pass:true,detail:'12 independent renders'}, timingBudget(elapsed,100)
  ])
}

const evidenceDir=reviewHome() + '/Documents/SkillStudioDev/contrib/avcheck/'
const ok=(id:string,pass:boolean,detail:unknown):Verdict=>({id,pass,detail})

async function effectkit(add:Collector,missing:(probe:string,reason:string)=>void){
  const docs=await sibling('effectkit','document.ts'), edit=await sibling('effectkit','edit.ts'), runtime=await sibling('effectkit','runtime.ts')
  for(const fps of [24,30,60]){
    const first=Math.ceil(0.625*fps)
    const plan={operations:[{op:'add',kind:'ring',params:{anchor:'contact',start:first,
      keys:[{channel:'alpha',key:{frame:0,value:1,ease:'hold'}}]}}],unresolved:[]}
    const d=edit.applyFxPlan(docs.emptyFx(fps),plan).document
    const rebuilt=runtime.compileFx(docs.fxSchema.parse(JSON.parse(JSON.stringify(d))))
    const program=runtime.compileFx(d), times:number[]=[]
    const ids:number[]=[]
    let same=true
    for(let f=0;f<fps*2;f++){
      const anchor={contact:{id:42,pos:{x:1,y:0.9,z:2}}}
      const start=performance.now(), got=runtime.sampleFx(program,f,anchor)
      times.push(performance.now()-start)
      if(got.commands.some((c:{opacity:number})=>c.opacity>0.05)) ids.push(f)
      same &&= !differences(got,runtime.sampleFx(rebuilt,f,anchor)).length
    }
    const hidden=edit.applyFxPlan(d,{operations:[{op:'edit',id:d.layers[0].id,params:{visible:false}}],unresolved:[]}).document
    const protectedDoc=structuredClone(d);protectedDoc.layers[0].visible=false
    add(fps+' fps / ring',[
      ok('first-active-frame',ids[0]===first,{first:ids[0],expected:first}),
      ok('missing-contact',runtime.sampleFx(program,first,{}).commands.length===0,'empty anchors'),
      ok('deterministic-reopen',same,ids.length),...inspectEdit(d,protectedDoc,hidden),timingBudget(times,1000/fps)])
  }
  try {
    const api=await sibling('effectkit')
    if(typeof api.reviseFx!=='function')missing('玩家语言','当前导出 '+Object.keys(api).join(', '))
    else await fxText(api,add)
  } catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT'||(e as NodeJS.ErrnoException).code==='ERR_MODULE_NOT_FOUND')missing('玩家语言',String(e));else throw e}
}
async function fxText(api:Record<string,any>,add:Collector) {
  const d=api.applyFxPlan(api.emptyFx(),{operations:[{op:'add',kind:'ring',params:{}},{op:'add',kind:'spark',params:{}}],unresolved:[]}).document
  const expected=structuredClone(d)
  expected.layers[0].material.color='#714bdd'
  const candidate=await api.reviseFx(d,'只把光环换成 #714bdd，光点别动')
  add('只改光环的主色',inspectEdit(d,expected,candidate.document))
}

async function mixlab(add:Collector,missing:(probe:string,reason:string)=>void){
  const mix=await sibling('mixlab')
  const r=await createRuntime(await readFile(new URL('../../public/runtime.wasm',import.meta.url)))
  const state=newScene(), rate=24000, p=state.project
  function eventsFor(x:number) {
    const q=structuredClone(p)
    q.actors[1].pos.x=x
    return mix.eventsFromSequence(buildSequence(r,q.skills,'echo',q.actors,(_,__,actors)=>({origins:[{...actors[0].pos,y:1}],aim:q.aim})))
  }
  if(typeof mix.designMix==='function'){
    const base={...mix.defaultMix,muted:['step'],gainsDb:{charge:-2}}
    const expected={...base,musicDb:base.musicDb-3}
    for(const text of ['配乐降低 3 分贝，脚步保持静音','别把接触静音，配乐降低 3 分贝','配乐降低 3 分贝但别动接触声']){
      add(text,inspectEdit(base,expected,mix.designMix(text,structuredClone(base))))
    }
  }else missing('玩家语言','没有 designMix 导出')
  const events=eventsFor(0.4), hit=events.filter((e:{kind:string})=>e.kind==='contact'), miss=eventsFor(8)
  add('内核到混音事件',[
    ok('hit',hit.length===1&&hit[0].target===42&&hit[0].time===0.625,hit),
    ok('miss',miss.some((e:{kind:string})=>e.kind==='miss')&&!miss.some((e:{kind:string})=>e.kind==='contact'),miss.map((e:{kind:string})=>e.kind))])
  let sfx
  try{sfx=await sibling('soundfx')}catch(e){missing('双模块 PCM',String(e));return}
  const clip=sfx.renderSfx(sfx.designSfx('接触用水晶'),hit[0],rate)
  const fixture=renderFixture(r,state)
  const music={left:fixture.take.backing,right:fixture.take.backing}
  const input={sampleRate:rate,duration:3,events:hit,sfx:[clip],music,mix:{ducking:false,musicDb:0}}
  const full=mix.mixTimeline(input), fx=mix.mixTimeline({...input,music:undefined}), bed=mix.mixTimeline({...input,events:[],sfx:[]})
  for(const side of ['left','right']){
    const take={...fixture.take,mix:full[side],backing:bed[side],foreground:fx[side]}
    const checks=inspectTake(take,fixture.expected)
    const seek=mix.mixTimeline({...input,start:0.6,length:0.3})[side] as Float32Array
    checks.push(ok('seek',seek.every((v,i)=>Object.is(v,take.mix[Math.round(0.6*rate)+i])),seek.length))
    add('真实接触音、混音、校准伴奏 / '+side,checks)
  }
  await writeFile(evidenceDir+'soundfx-mix-left.wav',wave(full.left,rate))
  await combinedMix(input,hit[0],state,fixture.expected,add,missing)
  const stacked={...input,events:Array.from({length:10},()=>hit[0]),sfx:Array.from({length:10},()=>clip),mix:{masterDb:12}}
  const stressed=mix.mixTimeline(stacked), muted=mix.mixTimeline({...stacked,mix:{muted:['master']}})
  let peak=0
  for(const lane of [stressed.left,stressed.right])for(const v of lane)peak=Math.max(peak,Math.abs(v))
  add('十层同时和总线静音',[ok('sample-peak',peak>0.01&&peak<=0.98,peak),ok('master-muted',muted.left.every((v:number)=>v===0)&&muted.right.every((v:number)=>v===0),'stereo')])
}

async function combinedMix(input:Record<string,any>,cue:{time:number;seed:number;duration:number;kind:string},state:ReturnType<typeof newScene>,
  expected:Parameters<typeof inspectTake>[1],add:Collector,missing:(probe:string,reason:string)=>void){
  let render,compose,fx
  try {
    render=(await sibling('music','render.ts')).renderMusic
    compose=(await sibling('music','scores.ts')).compose
    fx=await sibling('effectkit')
  }catch(e){missing('四模块联播',String(e));return}
  const {mixTimeline,mixStems,wav}=await sibling('mixlab')
  const fps=state.project.fps, rate=input.sampleRate
  const d=fx.applyFxPlan(fx.emptyFx(fps),{operations:[{op:'add',kind:'ring',params:{anchor:'contact',start:0,
    keys:[{channel:'alpha',key:{frame:0,value:1,ease:'hold'}}]}}],unresolved:[]}).document
  const program=fx.compileFx(d)
  const actor=state.project.actors[1], startFrame=Math.ceil(cue.time*fps)
  const visual=Float32Array.from({length:fps*input.duration},(_,f)=>{
    const commands=fx.sampleFx(program,f,{contact:{id:actor.id,pos:actor.pos,startFrame}}).commands
    return Math.max(0,...commands.map((c:{opacity:number})=>c.opacity))
  })
  for(const grounded of [false,true]){
    const recipe=compose(grounded)
    const music=render(recipe,[cue],input.duration,rate)
    const cfg={...input,music,mix:{ducking:true,musicDb:-9}}
    const mixed=mixStems(cfg),solo=mixed.sfx,bed=mixed.music
    const stereoChecks=[]
    for(const side of ['left','right']){
      const checks=inspectTake({rate,fps,visual,mix:mixed[side],foreground:solo[side],backing:bed[side]},
        {...expected,loop:undefined})
      // This excerpt cuts a continuously looping score. One-shot boundaries are evaluated separately.
      stereoChecks.push(...checks.filter(c=>!['endpoints','boundary-step'].includes(c.id)).map(c=>({...c,id:side+'/'+c.id})))
    }
    const sfx=await sibling('soundfx')
    const name=grounded?'ensemble-weight':'ensemble-flow'
    await writeFile(evidenceDir+name+'.skillproject',JSON.stringify(state.project,null,2))
    const bundle={sfx:sfx.designSfx('接触用水晶'),music:recipe,fx:d,mix:cfg.mix}
    await writeFile(evidenceDir+name+'.json',JSON.stringify(bundle,null,2))
    const saved=JSON.parse(await readFile(evidenceDir+name+'.json','utf8'))
    const project=(await import('../../sdk/document.js')).projectSchema.parse(JSON.parse(await readFile(evidenceDir+name+'.skillproject','utf8')))
    const kernel=await createRuntime(await readFile(new URL('../../public/runtime.wasm',import.meta.url)))
    const events=(await sibling('mixlab')).eventsFromSequence(buildSequence(kernel,project.skills,'echo',project.actors,
      (_,__,actors)=>({origins:[{...actors[0].pos,y:1}],aim:project.aim}))).filter((e:{kind:string})=>e.kind==='contact')
    const again=mixTimeline({...input,sfx:events.map((e:unknown)=>sfx.renderSfx(saved.sfx,e,rate)),events,
      mix:saved.mix,music:render(saved.music,events,input.duration,rate)})
    const fxAgain=fx.compileFx(saved.fx)
    const stableFx=visual.every((v,f)=>Object.is(v,Math.fround(Math.max(0,...fx.sampleFx(fxAgain,f,{contact:{id:events[0].target,
      pos:project.actors[1].pos,startFrame:Math.ceil(events[0].time*fps)}}).commands.map((c:{opacity:number})=>c.opacity)))))
    stereoChecks.push(ok('disk-reopen',stableFx && ['left','right'].every(side=>mixed[side].every((v:number,i:number)=>Object.is(v,again[side][i]))),{samples:mixed.left.length,frames:visual.length}))
    add('四模块联播 / '+(grounded?'沉稳':'轻盈'),stereoChecks)
    await writeFile(evidenceDir+(grounded?'ensemble-weight':'ensemble-flow')+'.wav',wav(mixed,rate))
  }
}

async function music(add:Collector,missing:(probe:string,reason:string)=>void){
  const types=await sibling('music','types.ts'), scores=await sibling('music','scores.ts')
  for(const grounded of [false,true]){
    const base=scores.compose(grounded)
    const reopen=types.musicSchema.parse(JSON.parse(JSON.stringify(base)))
    const notes=base.sections.reduce((n:number,s:{notes:Record<string,unknown[]>})=>n+Object.values(s.notes).reduce((c,ns)=>c+ns.length,0),0)
    add((grounded?'沉稳':'轻盈')+'曲谱',[ok('reopen',!differences(base,reopen).length,notes),ok('duration',types.musicDuration(base)>0,types.musicDuration(base))])
  }
  const renderer=await sibling('music','render.ts')
  for(const grounded of [false,true]){
    const recipe=scores.compose(grounded)
    recipe.loop.endBar=1
    const seconds=types.musicDuration(recipe)*2, rate=24000
    const started=performance.now(), pcm=renderer.renderMusic(recipe,[],seconds,rate), elapsed=performance.now()-started
    const repeat=renderer.renderMusic(JSON.parse(JSON.stringify(recipe)),[],seconds,rate)
    const lanes=['left','right'] as const
    const checks:Verdict[]=[]
    for(const channel of lanes){
      const backing=pcm[channel] as Float32Array, foreground=new Float32Array(backing.length), visual=new Float32Array(Math.ceil(30*seconds))
      const observed=inspectTake({fps:30,rate,backing,foreground,mix:backing,visual},
        {seconds,audioCues:[],visualCues:[],loop:{start:0,end:seconds/2}})
      checks.push(...observed.filter(c=>['samples','sample-peak','loop-seam','loop-repeat'].includes(c.id)).map(c=>({...c,id:channel+'/'+c.id})),
        ok(channel+'/reopen',backing.every((v,i)=>Object.is(v,repeat[channel][i])),backing.length))
    }
    checks.push(ok('offline-render-ms',elapsed<=1000,{elapsed,budgetMs:1000}))
    add((grounded?'沉稳':'轻盈')+'缩短到一小节并实播两圈',checks)
  }
  let api
  try{api=await sibling('music')}catch(e){missing('玩家语言',String(e));return}
  await musicAudio(api,add,missing)
}
async function musicAudio(api:Record<string,any>,add:Collector,missing:(probe:string,reason:string)=>void){
  if(typeof api.designMusic!=='function'){missing('玩家语言','模块未导出 designMusic');return}
  const scores=await sibling('music','scores.ts')
  const voices=[['drum','鼓'],['bass','低音'],['pluck','拨弦'],['bow','弦群']] as const
  for(const [index,[part,word]] of voices.entries()){
    const base=scores.compose(index%2!==0)
    const section=index%3
    const keep=voices[(index+1)%voices.length][1]
    const text='第'+(section+1)+'段的'+word+'减半，'+keep+'别动，后面的节奏照旧'
    const expected=structuredClone(base); expected.sections[section].mix[part]*=0.5
    const next=api.designMusic(text,structuredClone(base))
    add(text,inspectEdit(base,expected,next))
  }
  const base=scores.compose(false), expected=structuredClone(base);expected.master*=0.5
  for(const text of ['配乐减半，鼓别关掉','鼓不要静音，只把配乐减半','配乐减半但别动鼓']){
    const next=api.designMusic(text,structuredClone(base))
    add(text,inspectEdit(base,expected,next))
  }
}

const probes: Record<string,ModuleProbe>={soundfx,music,mixlab,effectkit}
// Independently draw the initial state and the meaning-bearing clauses.
// Each SDK receives its native document and the full composed sentence.
async function drawnLanguage(module:string,seed:number,add:Collector) {
  const api=await sibling(module)
  let state=seed>>>0
  const pick=<T>(items:readonly T[]):T=>{
    state=(Math.imul(state,1664525)+1013904223)>>>0
    return items[Math.floor(state/2**32*items.length)]
  }
  for(let i=0;i<8;i++){
    const protectFirst=pick([true,false]), negative=i%2===1
    let base,expected,next,request:string,keep:string
    const sentence=()=>protectFirst?keep+'，'+request:request+'，'+keep
    if(module==='soundfx'){
      const tail=pick([120,145,220,310]), original=pick(['水晶','木头','石头'])
      base=api.designSfx('命中用'+original+'，脚步用布')
      expected=structuredClone(base);expected.events.contact.tailMs=tail
      request='命中收尾 '+tail+' 毫秒'
      keep=negative?'脚步不要换成金属':'脚步保持原样'
      next=api.designSfx(sentence(),structuredClone(base))
    }else if(module==='music'){
      base=api.designMusic(pick(['沉稳蓄势','轻盈流动']))
      const index=pick([0,1,2]),part=pick([['鼓','drum'],['低音','bass'],['拨弦','pluck']])
      expected=structuredClone(base);expected.sections[index].mix[part[1]]/=2
      request='第'+(index+1)+'段的'+part[0]+'减半'
      keep=negative?'主旋律别静音':'主旋律保持原样'
      next=api.designMusic(sentence(),structuredClone(base))
    }else if(module==='effectkit'){
      base=api.applyFxPlan(api.emptyFx(pick([24,30,60])),{operations:[{op:'add',kind:'ring',params:{}},{op:'add',kind:'spark',params:{}}],unresolved:[]}).document
      const hex=pick(['#459d7b','#9364dd','#ffae75'])
      expected=structuredClone(base);expected.layers[0].material.color=hex
      request='把光环改成 '+hex
      keep=negative?'光点不要改颜色':'光点照旧'
      next=api.reviseFx(structuredClone(base),sentence()).document
    }else{
      base={...api.defaultMix,musicDb:pick([-12,-9,-6]),muted:['step'],gainsDb:{contact:-1}}
      const amount=pick([2,3,6])
      expected={...structuredClone(base),musicDb:base.musicDb-amount}
      request='配乐降低 '+amount+' 分贝'
      keep=negative?'别把接触静音':'接触不动'
      next=api.designMix(sentence(),structuredClone(base))
    }
    add('字段回归 '+(i+1)+' / '+sentence(),inspectEdit(base,expected,next))
  }
}

export async function runNeighbors(seed=18473) {
  const rows:NeighborRow[]=[]
  for(const [module,probe] of Object.entries(probes)) {
    const missing=(probe:string,reason:string)=>rows.push({module,probe,status:'untested',detail:reason})
    const add:Collector=(probe,checks)=>rows.push({module,probe,status:checks.every(c=>c.pass)?'pass':'fail',detail:checks})
    if(!probe){
      try {const api=await sibling(module); missing('接口适配','当前导出 '+Object.keys(api).join(', '))}
      catch(e){missing('接口适配',String(e))}
      continue
    }
    try{await probe(add,missing);await drawnLanguage(module,seed,add)}catch(e){
      if((e as NodeJS.ErrnoException).code==='ENOENT'||(e as NodeJS.ErrnoException).code==='ERR_MODULE_NOT_FOUND') missing('入口',String(e))
      else rows.push({module,probe:'执行',status:'fail',detail:String(e)})
    }
  }
  return rows
}
