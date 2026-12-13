import {browser} from './check.mjs'
import assert from 'node:assert/strict'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
const out=process.env.NPC_OUT||'review/tmp'
const root='http://127.0.0.1:'+(process.env.NPC_PORT||47972)
mkdirSync(out,{recursive:true})
const {b,p}=await browser()
try{
  const file=process.argv[2]||'examples/letter.take.json'
  const take=JSON.parse(readFileSync(file))
  await p.goto(root+'/app/check.html')
  await p.waitForFunction(()=>window.render)
  const report=await p.evaluate(take=>{
    const canvas=document.querySelector('canvas')
    const gl=canvas.getContext('webgl2')
    const render=f=>{
      window.render(take,f,'wide',1)
      const pixels=new Uint8Array(canvas.width*canvas.height*4)
      gl.readPixels(0,0,canvas.width,canvas.height,gl.RGBA,gl.UNSIGNED_BYTE,pixels)
      return pixels
    }
    const targets=[...new Set([0,15,78,120,180,251,305,405,...take.cues.filter(c=>c.skill&&c.director)
      .flatMap(c=>[c.frame+Math.round(c.director.release*take.fps),c.frame+Math.round(c.director.arrival*take.fps)])].filter(f=>f+7<take.frames))]
    const full=[]
    for(const f of targets){
      const first=render(f)
      for(let k=0;k<7;k++)render(f+k+1)
      const second=render(f)
      let changed=0,max=0
      for(let i=0;i<first.length;i++){
        const delta=Math.abs(first[i]-second[i])
        if(delta>0)changed++
        max=Math.max(delta,max)
      }
      full.push([f,changed,max])
    }
    return full
  },take)
  console.log('固定机位相同帧返回一致',report)
  assert.ok(report.every(row=>row[1]===0||row[2]<=1))
  await p.goto(root+'/')
  await p.waitForSelector('#open:enabled')
  await p.locator('#project').setInputFiles(file)
  await p.waitForSelector('#export:enabled')
  await p.locator('#watch').click()
  await p.waitForSelector('#theater[open]',{timeout:1200000})
  await p.waitForFunction(()=>document.getElementById('movie').ended,null,{timeout:260000})
  const playback=await p.locator('#movie').evaluate(v=>{
    const q=v.getVideoPlaybackQuality()
    return {duration:v.duration,total:q.totalVideoFrames,dropped:q.droppedVideoFrames,preroll:JSON.parse(v.dataset.preroll||'null')}
  })
  console.log('缓存播放',playback)
  await p.locator('#back').click()
  const result=p.waitForEvent('download',{timeout:240000})
  await p.locator('#export').click()
  await p.waitForSelector('#cancel[hidden]',{state:'attached',timeout:240000})
  const label=await p.locator('#status').textContent()
  console.log(label)
  assert.match(label,/影片已导出/)
  const download=await result
  const ext=download.suggestedFilename().endsWith('.mp4')?'mp4':'webm'
  console.log('format',ext)
  await download.saveAs(join(out,'export.'+ext))
  writeFileSync(process.env.NPC_OUT?join(out,'checks.json'):'review/checks.json',JSON.stringify({seek:report,export:label,playback},null,2))
}finally{await b.close()}
