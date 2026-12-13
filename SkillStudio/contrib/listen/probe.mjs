import {chromium} from 'playwright-core'
import {build} from 'esbuild'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {output} from './fixture.ts'
import {fromProject} from '../score/index.ts'
import {createRuntime} from '../../sdk/runtime.ts'
import {pcmWav} from './index.ts'
const read=async(file)=>JSON.parse(await readFile(join(output,file),'utf8'))
const wasm=await readFile(new URL('../../public/runtime.wasm',import.meta.url))
const engine=await createRuntime(wasm)
const scenes=[]
for (const id of ['hit','miss']) {
  const p=await read(id+'.skillproject')
  const {sequence}=fromProject(p,engine)
  scenes.push({id,s:p.skills[0],fps:p.fps,contacts:sequence.casts[0].contacts,span:sequence.span})
}
const script=await build({entryPoints:[fileURLToPath(new URL('../../app/audio.ts',import.meta.url))],
  bundle:true,write:false,format:'iife',globalName:'hostAudio'})
const temp=join(output,'browser-tmp')
await mkdir(temp,{recursive:true})
process.env.TMP=temp;process.env.TEMP=temp
const browser=await chromium.launch({channel:'msedge',headless:true,downloadsPath:temp,args:['--disable-gpu','--mute-audio',
  '--disk-cache-dir='+join(output,'browser-cache')]})
try {
  const page=await browser.newPage({acceptDownloads:true})
  const errors=[]
  page.on('pageerror',e=>errors.push(String(e)))
  await page.goto(pathToFileURL(join(output,'试听.html')).href)
  await page.selectOption('#trial','focus')
  await page.selectOption('#range','hit')
  await page.click('#a')
  await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('播放第'))
  await page.focus('#chooseB');await page.keyboard.press('Enter')
  assert.match(await page.textContent('#vote'),/已记录 B/)
  await page.selectOption('#instrument','pluck');await page.click('#preview')
  await page.click('#cancel')
  assert.equal(await page.inputValue('#instrument'),'mallet')
  await page.selectOption('#instrument','pluck');await page.click('#accept')
  await page.selectOption('#instrument','mallet');await page.click('#cancel')
  assert.equal(await page.inputValue('#instrument'),'pluck')
  const downloaded=page.waitForEvent('download')
  await page.click('#exportVoice')
  const voicePath=join(output,'edited.voice.json')
  await (await downloaded).saveAs(voicePath)
  const edited=await read('edited.voice.json')
  assert.equal(edited.instrument,'pluck')
  await page.reload()
  await page.setInputFiles('#importVoice',voicePath)
  await page.waitForFunction(()=>document.querySelector('#instrument').value==='pluck')
  await page.click('#cancel')
  assert.equal(await page.inputValue('#instrument'),'mallet')
  await page.selectOption('#place',{index:1});await page.click('#old')
  await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('播放第'))
  await page.click('#stop')
  assert.deepEqual(errors,[])
  await page.addScriptTag({content:script.outputFiles[0].text})
  const report=await page.evaluate(async({scenes})=>{
    async function mix(s,intervals,contacts,span=2) {
      const ctx=new OfflineAudioContext(1,Math.ceil(span*48000),48000)
      for (const [from,to] of intervals)
        hostAudio.playCues(ctx,ctx.destination,s,{shots:[],contacts,statuses:[]},from,to,to)
      return (await ctx.startRendering()).getChannelData(0)
    }
    const difference=(a,b)=>a.reduce((max,v,i)=>Math.max(max,Math.abs(v-b[i])),0)
    const skill=scenes[0].s
    const c=(time,shot,target=2)=>({shot,target,pos:{x:0,y:0,z:0},time,immune:false})
    const first=c(1.001,0),second=c(1.025,1),wide=[[1,1+1/30]]
    const one=await mix(skill,wide,[first])
    const packed=await mix(skill,wide,[first,second])
    const divided=await mix(skill,[[1,1.015],[1.015,1+1/30]],[first,second])
    const ground=await mix(skill,wide,[c(1.001,0,-1)])
    const tracks=[]
    for (const scene of scenes) {
      const end=Math.ceil(scene.span*scene.fps)
      const ranges=Array.from({length:end},(_,i)=>[i/scene.fps,(i+1)/scene.fps])
      const all=await mix(scene.s,ranges,scene.contacts,(end+1)/scene.fps)
      const valid=await mix(scene.s,ranges,scene.contacts.filter(e=>e.target>=0&&!e.immune),(end+1)/scene.fps)
      // Transfer bytes in short chunks. Node is responsible for the PCM container.
      const raw=new Uint8Array(all.buffer)
      let binary=''
      for (let at=0;at<raw.length;at+=8192) binary+=String.fromCharCode(...raw.subarray(at,at+8192))
      tracks.push({name:scene.id,differenceAfterFilter:difference(all,valid),raw:btoa(binary),
        events:scene.contacts.map(e=>({frame:Math.ceil(e.time*scene.fps-1e-8),target:e.target,shot:e.shot}))})
    }
    return {secondInOneWindow:difference(one,packed),splitWindowDifference:difference(packed,divided),
      groundVsEntity:difference(one,ground),tracks}
  },{scenes})
  for (const track of report.tracks) {
    const raw=Buffer.from(track.raw,'base64')
    await writeFile(join(output,'host-'+track.name+'.wav'),pcmWav(new Float32Array(raw.buffer,raw.byteOffset,raw.byteLength/4)))
    delete track.raw
  }
  const result={browser:browser.version(),ui:'键盘作答、试听、采用、放弃、保存、重开和换位通过',...report}
  await writeFile(join(output,'host-report.json'),JSON.stringify(result,null,2))
  console.log(JSON.stringify(result,null,2))
} finally {await browser.close()}
