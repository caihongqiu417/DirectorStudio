import {homedir as reviewHome} from 'node:os'
import assert from 'node:assert/strict'
import { cpus } from 'node:os'
import { join } from 'node:path'
import { readFile,writeFile,mkdir } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { projectSchema,modify,Session } from '../../sdk/document.js'
import { createRuntime } from '../../sdk/runtime.js'
import { inspectTake, inspectEdit, compareTakes, timingBudget } from './index.js'
import { checkScore, newScene, renderFixture, wave, type Score } from './fixture.js'
import { faults, extraControls } from './controls.js'
import { conversations,evaluateLanguage,sdkOffline } from './corpus.js'
import { runNeighbors } from './neighbors.js'

const out=reviewHome() + '/Documents/SkillStudioDev/contrib/avcheck'
await mkdir(out,{recursive:true})
const save=(name:string,value:unknown)=>writeFile(join(out,name),JSON.stringify(value,null,2)+'\n','utf8')
const wasm=await readFile(new URL('../../public/runtime.wasm',import.meta.url))
const runtime=await createRuntime(wasm)
const scene=newScene(), editor=new Session(scene.project)
const baseHash=JSON.stringify(editor.accepted)
editor.propose(modify(editor.accepted,'echo',{sound:'pulse'}))
editor.cancel()
const canceled=JSON.stringify(editor.accepted)===baseHash
editor.propose(modify(editor.accepted,'echo',{sound:'wind'}))
editor.accept()
const light={...scene,project:editor.accepted}
const original=renderFixture(runtime,scene)
const edited=renderFixture(runtime,light)
await save('accepted.skillproject',light.project)
await save('accepted.score.json',light.score)
const reopened={project:projectSchema.parse(JSON.parse(await readFile(join(out,'accepted.skillproject'),'utf8'))),
  score:checkScore(JSON.parse(await readFile(join(out,'accepted.score.json'),'utf8')) as Score)}
const fresh=await createRuntime(wasm)
const roundTrip=compareTakes(edited.take,renderFixture(fresh,reopened).take,'disk-reopen')
const invalid=structuredClone(reopened)
invalid.score.gain*=2
const damaged=compareTakes(edited.take,renderFixture(fresh,invalid).take,'disk-reopen')
await writeFile(join(out,'original.wav'),wave(original.take.mix,original.take.rate))
await writeFile(join(out,'accepted.wav'),wave(edited.take.mix,edited.take.rate))
await writeFile(join(out,'music-loop.wav'),wave(edited.take.backing,edited.take.rate))

const controls=faults(original.take,original.expected)
for(const [title,file] of [['音效晚 90 毫秒','late.wav'],['同频声部盖过接触音','masked.wav']]){
  const take=controls.find(c=>c.name===title)!.take
  await writeFile(join(out,file),wave(take.mix,take.rate))
}
const protectedEdit=modify(scene.project,'echo',{camera:'still'})
const collateral=structuredClone(protectedEdit)
collateral.skills[1].volume=0
const negatives=[
  ...controls.map(({name,detector,checks})=>({name,detector,checks})),
  ...await extraControls(original.take),
  {name:'候选漏改镜头',detector:'requested-values',checks:inspectEdit(scene.project,protectedEdit,scene.project)},
  {name:'误改下一段声音',detector:'preserved-values',checks:inspectEdit(scene.project,protectedEdit,collateral)},
  {name:'重开读错伴奏增益',detector:'disk-reopen',checks:[damaged]}
]
const matrix=[]
for(const fps of [24,30,60] as const) for(const mode of ['hit','swap','miss','silent','hidden']) {
  const next=structuredClone(scene)
  next.project.fps=fps
  if(mode==='swap') [next.project.actors[0].pos,next.project.actors[1].pos]=[next.project.actors[1].pos,next.project.actors[0].pos]
  if(mode==='miss')next.project.actors[1].pos.x=8
  if(mode==='silent')next.project=modify(next.project,'echo',{sound:'off'})
  if(mode==='hidden')next.project=modify(next.project,'echo',{impact:false})
  const {take,expected,contacts,frameMs}=renderFixture(runtime,next)
  // Known event in this field layout. Prevent an empty kernel result from satisfying its own oracle.
  const authored=mode==='miss'?[]:[next.project.skills[0].release]
  expected.audioCues=mode==='silent'?[]:authored
  expected.visualCues=mode==='hidden'?[]:authored
  const checks=inspectTake(take,expected)
  matrix.push({fps,mode,contacts,checks,frameCpu:timingBudget(frameMs,1000/fps)})
}
const preview: Record<number,number[]>={}
for (const fps of [24,30,60] as const) preview[fps]=Array.from(renderFixture(runtime,{...scene,project:{...scene.project,fps}}).take.visual)
await save('preview.json',preview)
const repeats=[], exact=[]
for(let i=0;i<24;i++){
  const start=performance.now()
  const attempt=renderFixture(runtime,scene)
  repeats.push(performance.now()-start)
  exact.push(compareTakes(original.take,attempt.take))
}
const seed=Number(process.argv.slice(2).find(arg=>arg!=='--gate')??18473)
const dialogs=conversations(seed)
const language=await evaluateLanguage(dialogs,sdkOffline,false)
let playerResults:Awaited<ReturnType<typeof import('./players.js')['runPlayerCases']>>|undefined
let playerBlocker:string|undefined
try { playerResults=await (await import('./players.js')).runPlayerCases(seed) }
catch(e){if(['ENOENT','ERR_MODULE_NOT_FOUND'].includes((e as NodeJS.ErrnoException).code??''))playerBlocker=String(e);else throw e}
const playerSummary={bgm:{same:playerResults?.pairs.filter(r=>r.status==='fail').length,changed:playerResults?.pairs.filter(r=>r.status==='pcm-change').length},
  followups:playerResults?.followups.map(r=>r.status),
  sfx:{pass:playerResults?.sfx.filter(r=>r.status==='pass').length,fail:playerResults?.sfx.filter(r=>r.status==='fail').length},blocker:playerBlocker}
const neighbors=await runNeighbors(seed)
const unmeasured=[
  {id:'model-routing',reason:'没有调用模型服务；尚未用宿主统一文字入口分派跨声音、配乐、混音和效果的复合候选。'},
  {id:'device-av-latency',reason:'浏览器报告的是排程和绘制回调时刻，未接扬声器回采或屏幕光电传感器。'},
  {id:'viewport-compositing',reason:'取效果命令活动度，尚未采样主视口经遮挡和后处理后的画面像素。'},
  {id:'integrated-save',reason:'已实测现有工程加本线旁车重开，发布版单文件内整合视听配方的入口另验。'},
  {id:'perceptual-panel',reason:'频谱余量与采样峰值实测，玩家听辨率、本轮校准 WAV 的真峰值及 LUFS 见独立质量报告。'}
]
const sources:Record<string,string>={}
for(const [folder,files] of Object.entries({soundfx:['recipe','synth'],music:['design','render','scores','instruments','types'],
  mixlab:['events','index','settings','wav'],effectkit:['document','edit','intent','runtime']})){
  for(const name of files){
    try{sources[folder+'/'+name+'.ts']=createHash('sha256').update(await readFile(new URL('../'+folder+'/'+name+'.ts',import.meta.url))).digest('hex')}
    catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e}
  }
}
const report={recordedAt:new Date().toISOString(),sources,unmeasured,playerSummary,seed,cpu:cpus()[0]?.model,node:process.version,wasmSha256:createHash('sha256').update(wasm).digest('hex'),
  fixtures:{canceled,roundTrip,deterministic:exact.every(r=>r.pass),renderBudget:timingBudget(repeats,100),
    elapsedMs:repeats,matrix,negatives}, sdkOffline:language, neighbors}
await save('measured.json',report)
await save('dialogues.json',dialogs)
const count=(rows:{status:string}[])=>Object.fromEntries(['pass','fail','untested'].map(status=>[status,rows.filter(r=>r.status===status).length]))
const good=matrix.every(r=>r.checks.every(c=>c.pass)&&r.frameCpu.pass)
const detected=negatives.filter(r=>r.checks.some(c=>c.id===r.detector&&!c.pass)).length
console.log(JSON.stringify({out,playerSummary,calibration:{good,detected,total:negatives.length,canceled,roundTrip:roundTrip.pass,
  renderP95:report.fixtures.renderBudget.detail},sdkOffline:count(language),neighbors:count(neighbors)},null,2))
assert.ok(good && detected===negatives.length && canceled && roundTrip.pass && report.fixtures.deterministic && report.fixtures.renderBudget.pass,
  'fixture calibration failed; inspect measured.json')
if(process.argv.includes('--gate') && (playerBlocker||playerSummary.bgm.same||playerSummary.sfx.fail||playerSummary.followups?.includes('fail')||[...language,...neighbors].some(r=>r.status!=='pass'))) process.exitCode=2
