// Verifies the packaged, pre-rendered samples and collects real decoder stats.
import {browser} from './check.mjs'
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
const {b,p}=await browser()
const out=process.env.NPC_OUT||'review/tmp'
mkdirSync(out,{recursive:true})
const root='http://127.0.0.1:'+(process.env.NPC_PORT||47972)
const reports=[]
try{
  const failed=[]
  p.on('response',r=>{if(r.status()>=400)failed.push(r.url())})
  await p.goto(root+'/')
  await p.waitForSelector('#sample:enabled',{timeout:160000})
  await p.evaluate(()=>{
    const v=document.getElementById('movie')
    v.onplay=()=>{
      v.losses=[]
      let n=0
      function inspect(){
        const lost=v.getVideoPlaybackQuality().droppedVideoFrames
        if(lost!==n)v.losses.push([+v.currentTime.toFixed(3),lost-n])
        n=lost
      }
      v.ontimeupdate=inspect
    }
  })
  for(const title of process.argv.length>2?process.argv.slice(2):['eclipse','eclipse-ai','ferry','ferry-ai','storm','afterbell']){
    const original=JSON.parse(readFileSync('examples/'+title+'.take.json','utf8'))
    await p.selectOption('#preset',title)
    await p.click('#sample')
    await p.waitForSelector('#theater[open]')
    const result=await p.locator('#movie').evaluate(async v=>{
      if(!v.ended)await new Promise(resolve=>v.addEventListener('ended',resolve,{once:true}))
      const q=v.getVideoPlaybackQuality()
      return {total:q.totalVideoFrames,dropped:q.droppedVideoFrames,duration:v.duration,rate:v.playbackRate,losses:v.losses,preroll:JSON.parse(v.dataset.preroll||'null')}
    })
    console.log(title,result)
    assert.equal(result.total,original.frames)
    assert.equal(result.rate,1)
    await p.click('#back')
    const save=p.waitForEvent('download')
    await p.click('#save')
    const path=join(out,title+'-work.npc.json')
    await (await save).saveAs(path)
    const saved=JSON.parse(readFileSync(path,'utf8'))
    assert.deepEqual(saved.cues,original.cues)
    reports.push({title,...result})
  }
  assert.deepEqual(failed,[])
  writeFileSync(join(out,'checkout.json'),JSON.stringify(reports,null,2))
}finally{await b.close()}
