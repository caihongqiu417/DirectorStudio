import {chromium} from 'playwright-core'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'

export async function verifyPage(url,out){
  const scratch=join(out,'browser-tmp')
  await mkdir(scratch,{recursive:true})
  process.env.TEMP=scratch
  process.env.TMP=scratch
  const browser=await chromium.launch({channel:'chrome',headless:true,
    args:['--disable-gpu','--autoplay-policy=no-user-gesture-required'],downloadsPath:scratch})
  try{
    const page=await browser.newPage({viewport:{width:1060,height:820},acceptDownloads:true})
    const errors=[]
    page.on('pageerror',e=>errors.push(String(e)))
    await page.goto(url)
    const click=id=>page.locator('#'+id).click({timeout:4500})
    const files=[]
    async function compare(name){
      const promise=page.waitForEvent('download',{timeout:5000})
      await click('export')
      const download=await promise
      const a=await readFile(await download.path())
      const b=await readFile(join(out,name+'.wav'))
      assert.ok(a.equals(b),name+' WAV bytes differ')
      files.push(name)
    }
    await compare('hit-before')
    await page.locator('#text').press('Enter')
    await compare('hit')
    await click('compare')
    await compare('hit-before')
    await click('cancel')
    await page.locator('#text').press('Enter')
    await click('accept')
    await page.locator('#solo').selectOption('contact')
    await compare('hit-contacts')
    await click('cancel')
    await page.locator('#markers button').last().click()
    assert.equal(Math.round(Number(await page.inputValue('#seek'))*48000),81866)
    await click('play')
    await page.waitForFunction(()=>+document.querySelector('#seek').value>1.8)
    await click('play')
    await click('rewind')
    await page.locator('#take').selectOption('miss')
    await compare('miss')
    await page.locator('#take').selectOption('hold')
    await compare('hold')
    await page.locator('#take').selectOption('hit')
    await page.screenshot({path:join(out,'preview.png')})
    const result=await page.evaluate(async()=>{
      const {timelineBuffer,transport,startFrame}=await import('/transport.js')
      const {mixTimeline,designMix}=await import('/mix.js')
      const data=JSON.parse(document.querySelector('#takes').textContent)
      const t=data.takes.hit,samples=b=>new Float32Array(Uint8Array.from(atob(b),c=>c.charCodeAt(0)).buffer)
      const pcm=mixTimeline({...t,music:{left:samples(t.left),right:samples(t.right)},
        sfx:t.sfx.map(samples),mix:designMix(data.command,data.base)})
      const ctx=new AudioContext({sampleRate:48000})
      await ctx.resume()
      const source=`class Probe extends AudioWorkletProcessor{
        process(inputs){
          const a=inputs[0]
          if(a.length===2)this.port.postMessage({at:currentFrame,l:a[0],r:a[1]})
          return true
        }
      }
      registerProcessor('capture',Probe)`
      const blob=URL.createObjectURL(new Blob([source],{type:'text/javascript'}))
      await ctx.audioWorklet.addModule(blob)
      URL.revokeObjectURL(blob)
      const tap=new AudioWorkletNode(ctx,'capture',{channelCount:2,channelCountMode:'explicit'})
      tap.connect(ctx.destination)
      const bus=transport(ctx,timelineBuffer(ctx,pcm,48000),tap)
      const checks=[]
      for(const offset of [0,62639,81866]){
        const count=offset?24000:pcm.left.length
        const when=ctx.currentTime+.100013
        const begin=startFrame(when,48000)
        let maxDiff=0,compared=0,pcm16Differences=0
        await new Promise((resolve,reject)=>{
          const timeout=setTimeout(()=>reject(Error('audio tap timed out')),11000)
          tap.port.onmessage=({data:{at,l,r}})=>{
            for(let i=Math.max(0,begin-at);i<l.length&&at+i<begin+count;i++){
              const j=at+i-begin+offset
              maxDiff=Math.max(maxDiff,Math.abs(l[i]-pcm.left[j]),Math.abs(r[i]-pcm.right[j]))
              if(Math.round(l[i]*32767)!==Math.round(pcm.left[j]*32767)||
                Math.round(r[i]*32767)!==Math.round(pcm.right[j]*32767))pcm16Differences++
              compared++
            }
            if(at+l.length>=begin+count){
              clearTimeout(timeout)
              tap.port.onmessage=null
              bus.pause()
              resolve()
            }
          }
          bus.play(offset/48000,when)
        })
        checks.push({offset,begin,count,compared,maxDiff,pcm16Differences})
      }
      await ctx.close()
      return {sampleRate:ctx.sampleRate,checks}
    })
    const record={version:browser.version(),files,errors,...result}
    console.log(record)
    await writeFile(join(out,'playback.json'),JSON.stringify(record,null,2))
    assert.deepEqual(errors,[])
    for(const item of result.checks){
      assert.equal(item.compared,item.count)
      assert.equal(item.pcm16Differences,0)
      assert.equal(item.maxDiff,0)
    }
  }finally{await browser.close()}
}
