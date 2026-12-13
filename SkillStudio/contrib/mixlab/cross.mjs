// One controlled reproduction of the listen probe. Only the contact list is injected.
import assert from 'node:assert/strict'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {build} from 'esbuild'
import {chromium} from 'playwright-core'
import {createRuntime} from '../../sdk/runtime.ts'
import {projectSchema} from '../../sdk/document.ts'
import {fromProject} from '../score/index.ts'
import {renderSfx,designSfx} from '../soundfx/index.ts'
import {defaultMix,eventsFromSequence,mixTimeline,wav} from './index.ts'

const root=join(homedir(),'Documents/SkillStudioDev/contrib')
const out=join(root,'mixlab')
const temp=join(out,'browser-tmp')
await mkdir(temp,{recursive:true})
process.env.TMP=temp
process.env.TEMP=temp
const p=projectSchema.parse(JSON.parse(await readFile(join(root,'listen','hit.skillproject'),'utf8')))
const engine=await createRuntime(await readFile(new URL('../../public/runtime.wasm',import.meta.url)))
const {sequence}=fromProject(p,engine)
const cast=sequence.casts[0]
const first={time:1.001,shot:0,target:2,pos:{x:0,y:0,z:0},immune:false}
const second={...first,time:1.025,shot:1}
const spread={...first,secondary:true,target:3}
const cases={one:[first],two:[first,second],three:[first,spread,second],onlySecondary:[spread],
  separate:[first,{...spread,time:1.012},second],ground:[{...first,target:-1}]}
const rate=48000,end=1+1/30,split=1.015
const wide=[[1,end]],narrow=[[1,split],[split,end]]
const inWindow=e=>e.time>1&&e.time<=end
const delta=(a,b)=>a.reduce((max,v,i)=>Math.max(max,Math.abs(v-b[i])),0)
const material=designSfx(cast.skill.sound)
const adapted={},received={},variants={}
for(const [name,contacts] of Object.entries(cases)){
  const events=eventsFromSequence([{...cast,contacts}]).filter(inWindow)
  adapted[name]=events
  const log=[]
  received[name]=log
  variants[name]=mixTimeline({duration:2,sampleRate:rate,events,sfx:e=>{
    log.push({kind:e.kind,time:e.time,sample:Math.round(e.time*rate),shot:e.shot,target:e.target})
    return renderSfx(material,e,rate)
  }})
}
const events=adapted.three
const cached=events.map(e=>renderSfx(material,e,rate))
const read=(start,length)=>mixTimeline({duration:2,start,length,events,sfx:cached,sampleRate:rate})
const full=variants.three
const left=read(0,split),right=read(split,2-split)
const divided=Float32Array.from([...left.left,...right.left])
const windows=[1.032,.993,1.015,1.001,1.025,1.015].map(start=>{
  const j=Math.round(start*rate)
  const pcm=read(start,.06)
  const err=Math.max(...['left','right'].map(ch=>delta(pcm[ch],full[ch].subarray(j,j+pcm[ch].length))))
  return {start,offset:j,count:pcm.left.length,maxDiff:err}
})
const replay=eventsFromSequence(sequence).filter(e=>e.kind==='contact').map(e=>Math.ceil(e.time*p.fps-1e-8))
const mixer={replay,received,secondInOneWindow:delta(variants.one.left,variants.two.left),
  secondaryDifference:delta(variants.two.left,full.left),splitWindowDifference:delta(divided,full.left),
  windows,tailAtSplit:right.left[0]}
await writeFile(join(out,'cross-contacts.wav'),wav(full,rate))
const bundle=async(path,name)=>(await build({entryPoints:[fileURLToPath(new URL(path,import.meta.url))],
  bundle:true,write:false,format:'iife',globalName:name})).outputFiles[0].text
const browser=await chromium.launch({channel:'msedge',headless:true,downloadsPath:temp,
  args:['--disable-gpu','--mute-audio','--disk-cache-dir='+join(temp,'cache')]})
try{
  const page=await browser.newPage()
  await page.addScriptTag({content:await bundle('../../app/audio.ts','hostAudio')})
  const observed=await page.evaluate(async({cases,skill,wide,narrow,rate})=>{
    async function host(contacts,windows,realClock=false){
      const ctx=new OfflineAudioContext(1,2*rate,rate)
      const starts=[]
      const create=ctx.createBufferSource.bind(ctx)
      ctx.createBufferSource=()=>{
        const b=create(),start=b.start.bind(b)
        b.start=(...args)=>{starts.push(args[0]);return start(...args)}
        return b
      }
      const sound=new hostAudio.Sound()
      sound.ctx=ctx
      sound.bus=ctx.createGain()
      sound.bus.connect(ctx.destination)
      const frame={shots:[],statuses:[],contacts}
      for(const [from,to] of windows){
        if(realClock)sound.cue(skill,frame,from,to)
        else hostAudio.playCues(ctx,ctx.destination,skill,frame,from,to,to)
      }
      sound.stop()
      sound.cue(skill,frame,1,1+1/30)
      return {starts,pcm:(await ctx.startRendering()).getChannelData(0)}
    }
    const one=await host(cases.one,wide),two=await host(cases.two,wide),three=await host(cases.three,wide)
    const split=await host(cases.three,narrow),onlySecondary=await host(cases.onlySecondary,wide)
    const live=await host(cases.three,wide,true),paused=await host(cases.three,[],true)
    const delta=(a,b)=>a.pcm.reduce((max,v,i)=>Math.max(max,Math.abs(v-b.pcm[i])),0)
    return {old:{one:one.starts,two:two.starts,three:three.starts,split:split.starts,onlySecondary:onlySecondary.starts,
      liveAtContextZero:live.starts,paused:paused.starts,secondInOneWindow:delta(one,two),
      secondaryDifference:delta(two,three),splitWindowDifference:delta(three,split)}}
  },{cases,skill:cast.skill,wide,narrow,rate})
  // 在真实试听页上重放相同输入，观察 AudioBufferSourceNode 实际开始和停止的次数。
  const encode=a=>Buffer.from(a.buffer,a.byteOffset,a.byteLength).toString('base64')
  const silence=encode(new Float32Array(rate*2))
  const data={base:defaultMix,command:'',takes:{hit:{duration:2,events,sfx:cached.map(encode),left:silence,right:silence}}}
  const html=await readFile(new URL('./player.html',import.meta.url),'utf8')
  await page.setContent(html.replace('/*DATA*/',()=>JSON.stringify(data)))
  await page.evaluate(()=>{
    window.scheduled=[]
    window.stops=0
    const {start,stop}=AudioBufferSourceNode.prototype
    AudioBufferSourceNode.prototype.start=function(...args){
      window.scheduled.push({offset:Math.round((args[1]??0)*this.buffer.sampleRate),length:this.buffer.length})
      return start.apply(this,args)
    }
    AudioBufferSourceNode.prototype.stop=function(...args){
      window.stops++
      return stop.apply(this,args)
    }
  })
  await page.addScriptTag({content:await bundle('./player.ts','preview')})
  await page.click('#play')
  await page.waitForFunction(()=>window.scheduled.length===1)
  const before=await page.evaluate(()=>window.scheduled.length)
  const box=await page.locator('#seek').boundingBox()
  await page.mouse.move(box.x+box.width*.12,box.y+box.height*.5)
  await page.mouse.down()
  for(const f of [.54,.32,.52])await page.mouse.move(box.x+box.width*f,box.y+box.height*.5,{steps:4})
  await page.mouse.up()
  await page.evaluate(times=>{
    const slider=document.querySelector('#seek')
    for(const t of times){slider.value=t;slider.dispatchEvent(new Event('input',{bubbles:true}))}
  },windows.map(w=>w.start))
  const after=await page.evaluate(()=>window.scheduled.length)
  await page.click('#play')
  await page.waitForFunction(n=>window.scheduled.length>n,after)
  const ui=await page.evaluate(()=>({starts:window.scheduled,stops:window.stops}))
  observed.sourceCount={before,after,resumed:ui.starts.length}
  observed.ui=ui
  const report={browser:browser.version(),wide,narrow,input:cases.three,...observed,mixer}
  console.log(JSON.stringify(report,null,2))
  await writeFile(join(out,'cross.json'),JSON.stringify(report,null,2))
  assert.deepEqual(mixer.received.three.map(e=>e.sample),[48048,49200])
  assert.deepEqual(mixer.replay,[31,46,48,62,64,79])
  assert.equal(mixer.secondaryDifference,0)
  assert.equal(mixer.splitWindowDifference,0)
  assert.ok(mixer.secondInOneWindow>0)
  assert.ok(windows.every(w=>w.maxDiff===0))
  assert.deepEqual(observed.sourceCount,{before:1,after:1,resumed:2})
  assert.equal(ui.starts[1].offset,48720)
  assert.equal(ui.stops,1)
}finally{await browser.close()}
