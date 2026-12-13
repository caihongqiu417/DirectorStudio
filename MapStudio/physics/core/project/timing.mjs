// Measure ready-to-paint latency, scrub cost and the frame numbers actually
// presented to the workbench's two canvases. Wall time includes browser work.
import {offline} from './desk/play.mjs'
import {pathToFileURL} from 'node:url'
import {resolve} from 'node:path'
import {cpus} from 'node:os'
import assert from 'node:assert/strict'

const [input,out,...positions]=process.argv.slice(2)
await offline(out,async (page,report)=>{
  report.cpu=cpus()[0].model
  report.takes=[]
  await page.goto(pathToFileURL(resolve(input)).href)
  const wait=async id=>{
    await page.waitForFunction(id=>document.querySelector('#status.bad')||!document.getElementById(id).matches(':disabled'),id,
      {timeout:120000})
    assert(!await page.locator('#status.bad').count(),await page.locator('#status').innerText())
  }
  await wait('preview')
  const count=await page.locator('#library option').count()
  const order=positions.length?positions.map(Number):Array.from({length:count},(_,i)=>i)
  for(const index of order){
    if(index!==Number(await page.locator('#library').inputValue())){
      await page.locator('#library').selectOption(String(index))
      await wait('preview')
    }
    const chosen=await page.evaluate(()=>{
      const $=id=>document.getElementById(id)
      const options=Array.from($('choice').options)
      const option=options.find(o=>o.label.includes('帧间避让')||o.label.includes('按鞋服碰撞'))??
        options.find(o=>o.label.includes('双手避让'))??
        options.find(o=>o.label.includes('持物避让')||o.label.includes('试走另一条路线'))
      if(option){
        $('choice').value=option.value
        $('choice').dispatchEvent(new Event('change'))
      }
      const change=$('choice').selectedOptions[0].label
      if(change.includes('高度')||change.includes('座面'))$('v0').value=Number($('v0').value)+5
      return {title:$('library').selectedOptions[0].label,change}
    })
    const before=await page.evaluate(()=>{
      const start=performance.now()
      document.getElementById('preview').click()
      return start
    })
    await wait('approve')
    const measured=await page.evaluate(async before=>{
      const $=id=>document.getElementById(id)
      const latency=performance.now()-before,status=$('status').textContent
      const length=Number($('scrub').max)+1
      const seek=i=>{
        $('scrub').value=i
        $('scrub').dispatchEvent(new Event('input'))
      }
      const next=()=>new Promise(done=>requestAnimationFrame(done))
      seek(0)
      await next()
      const start=performance.now()
      const observed=[0]
      $('play').click()
      do{
        await next()
        const tick=Number($('scrub').value)
        if(tick!==observed.at(-1))observed.push(tick)
        if(performance.now()-start>60000)throw Error('播放超时')
      }while($('play').textContent==='暂停')
      const duration=(performance.now()-start)/1000
      const costs=[]
      for(let i=length-1;i>=0;i--){
        const t=performance.now()
        seek(i)
        costs.push(performance.now()-t)
        if(i%12===0)await next()
      }
      const sorted=costs.toSorted((a,b)=>a-b)
      const percentile=p=>sorted[Math.ceil(p*length)-1]
      const missing=Array.from({length},(_,i)=>i).filter(i=>!observed.includes(i))
      return {length,width:$('a').width,height:$('a').height,latency,status,duration,displayed:observed.length,
        missing,meanRate:observed.length/duration,scrubP50:percentile(.5),scrubP95:percentile(.95),costs}
    },before)
    report.takes.push({index,...chosen,...measured})
    const {latency,length,displayed,meanRate,scrubP50,scrubP95}=measured
    console.log(index,chosen.change,{latency,length,displayed,meanRate,scrubP50,scrubP95})
    await page.locator('#discard').click()
  }
})
