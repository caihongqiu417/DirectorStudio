/** Set MAP_SOURCE to one .zaojing, MAP_URL to the local editor and MAP_REPORTS
 * to a fresh directory. With a staged MAP_DIST run
 * node --import ./server/dist.mjs tests/temporal-player.mjs
 * No mocked responses, renderer hooks or project writes through the SDK. */
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {realpath,readdir,writeFile} from 'node:fs/promises'
import {base,reports} from './driver.mjs'

assert.ok(process.env.MAP_SOURCE&&process.env.MAP_REPORTS&&process.env.MAP_URL,'请指定工程、本机地址和全新的输出目录')
const source=await realpath(process.env.MAP_SOURCE),endpoint=new URL('/api/frame',base)
assert.match(source,/\.zaojing$/i)
assert.ok(['127.0.0.1','localhost','[::1]'].includes(endpoint.hostname),'试画只连接本机')
assert.ok(!(await readdir(reports)).some(n=>/\.(jpg|png|json|zaojing)$/i.test(n)),'MAP_REPORTS 必须是新目录')
const {read,log,file,page,browser,snap,errors,btn,click,ready,shot,preview,decide,save,open,hide}=
  await import('./flora-tools.mjs')
const panel=page.locator('canvas[aria-label="本机试画"]')
const revision=()=>page.locator('.app').getAttribute('data-rev')
const sha=data=>createHash('sha256').update(data).digest('hex')
const brief=e=>String(e).replace(/[A-Za-z0-9+/=]{96,}/g,'[omitted]').slice(0,600)
const frames=[],segments=[],requests=new WeakMap()
const result={source,steps:log.steps,frames,segments,pass:false}
let phase='open'

// Pair by the actual Playwright request. A pass or world change can abort the
// preceding request after the first request of the next stream has started.
page.on('request',r=>{
  if(r.url()!==endpoint.href)return
  const f={phase,at:Date.now()}
  frames.push(f);requests.set(r,f)
  try{
    assert.equal(r.method(),'POST')
    const {stream,index,pass,steps,image}=r.postDataJSON()
    assert.ok(typeof stream==='string'&&stream.length>0&&stream.length<=128,'缺少试画流编号')
    assert.ok(Number.isInteger(index)&&index>=0,'缺少试画帧号')
    assert.ok(['surface','block'].includes(pass),'试画视图类型错误')
    assert.ok(typeof image==='string'&&image.length>0,'缺少视口输入')
    Object.assign(f,{stream,index,pass,steps,inputSHA256:sha(Buffer.from(image,'base64'))})
  }catch(e){f.error=brief(e)}
})
page.on('requestfailed',r=>{
  const f=requests.get(r)
  if(!f)return
  f.failure=brief(r.failure()?.errorText)
  if(!/abort|cancel/i.test(f.failure))f.error=f.failure
})
page.on('requestfinished',async r=>{
  const f=requests.get(r)
  if(!f)return
  try{
    const res=await r.response()
    f.status=res.status()
    f.roundTripMs=Date.now()-f.at
    if(f.status===429)return // No frame accepted. Retry keeps the same index.
    assert.equal(f.status,200,'试画请求失败')
    const {reset,image,inferMs,processMs,model,device,peakMiB}=await res.json()
    assert.equal(typeof reset,'boolean','缺少时序重置标记')
    assert.ok(typeof image==='string'&&image.length>0,'缺少模型输出')
    Object.assign(f,{reset,inferMs,processMs,model,device,peakMiB,outputSHA256:sha(Buffer.from(image,'base64'))})
  }catch(e){f.error=brief(e)}
})

function checkFrames(){
  const bad=frames.find(f=>f.error)
  if(bad)throw Error(bad.phase+' '+bad.error)
}
async function observe(name,pass,action){
  const mark=frames.length,old=new Set(frames.map(f=>f.stream))
  phase=name
  await action()
  const deadline=Date.now()+160000
  let run
  while(Date.now()<deadline){
    checkFrames()
    const latest=frames.slice(mark).findLast(f=>f.pass===pass&&!old.has(f.stream))
    if(latest){
      run=frames.slice(mark).filter(f=>f.stream===latest.stream&&f.outputSHA256)
      if(run.length>=2)break
    }
    await page.waitForTimeout(100)
  }
  assert.ok(run?.length>=2,name+' 没有观察到新流的连续两帧')
  const firstRequest=frames.findIndex(f=>f.stream===run[0].stream)
  assert.ok(firstRequest>=mark,name+' 复用了旧流')
  assert.equal(frames[firstRequest].index,0,name+' 首次请求没有从 0 开始')
  assert.deepEqual(run.slice(0,2).map(f=>[f.index,f.reset]),[[0,true],[1,false]],name)
  await panel.waitFor({state:'visible',timeout:15000})
  // Only the visible output canvas is sampled, never editor state or WebGL.
  const pixels=await panel.evaluate(c=>{
    const {width,height}=c,rgba=c.getContext('2d').getImageData(0,0,width,height).data
    let min=255,max=0
    for(let i=0;i<rgba.length;i+=4){
      const value=(rgba[i]+rgba[i+1]+rgba[i+2])/3
      min=Math.min(min,value);max=Math.max(max,value)
    }
    return {width,height,min,max}
  })
  assert.ok(pixels.max>pixels.min,name+' 输出画布仍为空白')
  segments.push({name,pass,stream:run[0].stream,firstRequest,pixels})
  await shot(name)
}

try{
  const world=await read(source)
  await page.goto(base);await ready()
  assert.equal((await save('empty')).nodes.length,0)
  await open(source) // The file picker is followed by preview and explicit acceptance.
  await hide()
  const rev=await revision()
  await click('看材质')
  await observe('01-material','surface',()=>click('AI 试画'))
  await observe('02-layout','block',()=>click('看布局'))
  await observe('03-material','surface',()=>click('看材质'))
  await click('环境设置')
  await click('夜晚')
  assert.equal(Number(await page.getByLabel('时间值',{exact:true}).inputValue()),21)
  await observe('04-night-preview','surface',async()=>{
    await click('预览环境');await preview();await hide()
  })
  assert.equal(await revision(),rev)
  await observe('05-discard','surface',()=>decide(false))
  phase='close'
  await click('关闭试画')
  await panel.waitFor({state:'detached'})
  const stopped=frames.length
  await page.waitForTimeout(450)
  const saved=await save('reopened')
  assert.equal(frames.length,stopped,'关闭后仍在发出新的试画请求')
  checkFrames()
  for(const segment of segments){
    const received=frames.filter(f=>f.stream===segment.stream&&f.outputSHA256)
    segment.accepted=received.length
    received.forEach((f,i)=>{
      assert.equal(f.pass,segment.pass)
      assert.equal(f.index,i,segment.name+' 帧号不连续')
      assert.equal(f.reset,i===0,segment.name+' 时序重置异常')
    })
  }
  assert.equal(await revision(),rev)
  result.world={id:world.id,nodes:world.nodes.length,before:sha(JSON.stringify(world)),after:sha(JSON.stringify(saved))}
  assert.deepEqual(saved,world,'试画和放弃环境预览后工程发生变化')
  assert.equal(log.calls.length,0)
  assert.deepEqual(errors.filter(e=>!/AbortError|ERR_ABORTED/.test(e)&&
    !(e.includes('429')&&frames.some(f=>f.status===429))),[])
  result.pass=true
}catch(e){
  result.error=brief(e)
  await snap('error').catch(()=>{})
  throw e
}finally{
  try{
    await writeFile(file('trace.json'),JSON.stringify({...result,errors:errors.map(brief)},null,2),{flag:'wx'})
  }finally{await browser.close()}
}
