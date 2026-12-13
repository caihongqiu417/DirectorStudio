// 从正式工程的声音字段进入 app/soundtrack.compose。没有修改或替代主线混音实现。
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {createSkill,emptyProject,pt,Session,projectSchema} from '../../sdk/document.ts'
import {createRuntime} from '../../sdk/runtime.ts'
import {buildSequence} from '../../sdk/kit.ts'
import {compose} from '../../app/soundtrack.ts'
import {designMix,eventsFromSequence} from '../mixlab/index.ts'
import {wave} from './wav.ts'

const root=join(homedir(),'Documents/SkillStudioDev/contrib/music/interactive/host')
mkdirSync(root,{recursive:true})
const read=path=>readFileSync(new URL(path,import.meta.url))
const hash=data=>createHash('sha256').update(data).digest('hex')
const hashes=Object.fromEntries(['../../sdk/document.ts','../../sdk/kit.ts','../../public/runtime.wasm',
  '../../app/soundtrack.ts','../../app/impactSound.ts','../mixlab/index.ts','../soundfx/synth.ts','./design.ts','./render.ts'].map(k=>[k,hash(read(k))]))
const runtime=await createRuntime(read('../../public/runtime.wasm'))
const rate=24000,channels=['left','right']
function stats(p,from=0,to=p.left.length/rate){
  let peak=0,energy=0,n=0
  for(const ch of channels)for(let i=Math.round(from*rate);i<Math.round(to*rate);i++){
    const x=p[ch][i]
    peak=Math.max(peak,Math.abs(x));energy+=x*x;n++
  }
  return {peak,rmsDb:10*Math.log10(energy/n)}
}
function subtract(a,b){
  return Object.fromEntries(channels.map(ch=>[ch,a[ch].map((v,i)=>v-b[ch][i])]))
}
function sequenceFor(p){
  return buildSequence(runtime,p.skills,p.previewEntry,p.actors,(_,__,actors)=>({
    aim:p.aim,origins:[{...actors[0].pos,y:1.1}]}),p.graph?.edges,p.graph?.behaviors)
}
function startSession(music){
  const s=new Session(emptyProject())
  const [caster,other]=s.accepted.actors
  const skill={...createSkill('拂浪','sweep'),action:'sweep',pattern:'sweep',area:2.5,count:1,release:1.1,volume:.7}
  s.propose({...s.accepted,skills:[skill],previewEntry:skill.id,actors:[
    {...caster,pos:pt(0,0)},{...other,pos:pt(0,2)}
  ],aim:pt(0,4)})
  s.accept()
  const soundtrack={music,sfx:'蓄力用风，出手用脉冲，命中用水晶，落空用风',
    mix:'配乐调到 -3 分贝，命中时音乐让位 4 分贝',musicOn:true,sfxOn:true}
  s.propose({...s.accepted,soundtrack})
  assert.equal(s.accepted.soundtrack,undefined)
  s.accept()
  s.propose({...s.accepted,soundtrack:{...soundtrack,sfxOn:false}})
  s.cancel()
  assert.equal(s.accepted.soundtrack.sfxOn,true)
  return s
}
function render(project,tag,result){
  const file=join(root,tag+'-'+result),name=tag+'-'+result
  const source=sequenceFor(project)
  const expected=compose(project.soundtrack,source,source.span,rate)
  writeFileSync(file+'.skillproject',JSON.stringify(projectSchema.parse(project),null,2))
  const opened=new Session(JSON.parse(readFileSync(file+'.skillproject','utf8')))
  const p=opened.accepted,seq=sequenceFor(p),duration=seq.span
  const events=eventsFromSequence(seq),contacts=seq.casts.flatMap(c=>c.contacts)
  assert.deepEqual(events.map(e=>e.kind),['charge','release',result])
  assert.ok(contacts.some(c=>c.target===(result==='contact'?p.actors[1].id:-1)))
  assert.deepEqual(eventsFromSequence(source),events)
  assert.deepEqual(p,project)
  const t=events.at(-1).time,frame=Math.round(t*p.fps)
  assert.equal(frame,33)
  const onFrame=seq.sample(frame/p.fps).contacts,previous=seq.sample((frame-1)/p.fps).contacts
  assert.equal(previous.length,0)
  assert.equal(onFrame[0].target,contacts[0].target)
  const full=compose(p.soundtrack,seq,duration,rate)
  assert.deepEqual(full,expected)
  const bgm=compose({...p.soundtrack,sfxOn:false},seq,duration,rate)
  const fx=compose({...p.soundtrack,musicOn:false},seq,duration,rate)
  const muted=compose({...p.soundtrack,musicOn:false,sfxOn:false},seq,duration,rate)
  assert.equal(stats(muted).peak,0)
  assert.deepEqual(p,project)
  // 关掉音效会改变侧链。因此额外保存实际整轨扣除音效后的配乐，明确区分两者。
  const post=subtract(full,fx)
  const residual=stats(subtract(post,bgm))
  const settings=designMix(p.soundtrack.mix)
  assert.equal(settings.musicDb,-3)
  const files={}
  for(const [suffix,pcm] of Object.entries({full,bgm,fx,'music-post':post})){
    const data=wave(pcm,rate)
    assert.equal(pcm.left.length,Math.round(duration*rate))
    assert.ok(stats(pcm).peak>0&&stats(pcm).peak<=.89)
    writeFileSync(file+'-'+suffix+'.wav',data)
    files[suffix]={...stats(pcm),atResult180ms:stats(pcm,t,t+.18),sha256:hash(data)}
  }
  const row={name,duration,sampleRate:rate,samples:full.left.length,frame,track:p.soundtrack,settings,
    range:p.actors[1].pos.z,contacts,events,previous,onFrame,files,soloResidual:residual,reopenSamePCM:true}
  console.log(name,events.map(e=>e.kind+'@'+e.time),contacts.map(c=>c.target),
    duration,files.full.peak,files.bgm.peak,files.fx.peak,residual.peak)
  return row
}

const rows=[]
for(const [tag,music] of [['flow','轻盈流动'],['weight','沉稳蓄势']]){
  const session=startSession(music)
  const p=session.accepted
  rows.push(render(p,tag,'contact'))
  session.propose({...p,actors:[p.actors[0],{...p.actors[1],pos:pt(0,6)}]})
  session.accept()
  rows.push(render(session.accepted,tag,'miss'))
}
assert.equal(rows[0].files.fx.sha256,rows[2].files.fx.sha256)
assert.equal(rows[1].files.fx.sha256,rows[3].files.fx.sha256)
assert.notEqual(rows[0].files.fx.sha256,rows[1].files.fx.sha256)
assert.notEqual(rows[0].files.bgm.sha256,rows[2].files.bgm.sha256)
assert.notEqual(rows[0].files.bgm.sha256,rows[1].files.bgm.sha256)
writeFileSync(join(root,'metrics.json'),JSON.stringify({hashes,rows},null,2))
