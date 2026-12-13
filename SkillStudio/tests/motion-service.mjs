// Browser smoke test with a real CPU worker and local weights. No WebGL required.
import {build} from 'esbuild'
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {fileURLToPath} from 'node:url'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'

const output=process.argv[2]||join(tmpdir(),'skillstudio-service')
const studio=fileURLToPath(new URL('../',import.meta.url))
await mkdir(output,{recursive:true})
const js=(await build({bundle:true,write:false,format:'esm',minify:true,
  stdin:{resolveDir:studio,contents:`
import {generateMotion} from './motion/service/index'
import {loadMotion,loadActor} from './motion/index'
const actors=await Promise.all(['mage','ranger'].map(loadActor))
window.take=async input=>{
  const then=performance.now()
  const {data,...meta}=await generateMotion(input)
  const ms=Math.round(performance.now()-then)
  const {clips:[clip]}=await loadMotion(meta.filename,data)
  const results=[]
  for(const actor of actors){
    const motion={clip,start:0,end:clip.duration,speed:1}
    const right=[],left=[]
    for(let i=0;i<=Math.ceil(clip.duration*30);i++){
      actor.sample({action:'cast',motion,time:i/30,hand:'right',release:.7,duration:clip.duration,power:1})
      right.push(actor.point('right').y)
      left.push(actor.point('left').y)
    }
    const range=values=>Math.max(...values)-Math.min(...values)
    results.push({right:range(right),left:range(left),peakRight:Math.max(...right)})
  }
  return {meta,clip,ms,results,size:data.byteLength,
    bvh:meta.method==='model'?new TextDecoder().decode(data):undefined}
}
`}})).outputFiles[0].contents
const server=createServer(async(req,res)=>{
  if(req.url==='/')res.writeHead(200,{'Content-Type':'text/html'}).end('<script type="module" src="/main.js"></script>')
  else if(req.url==='/main.js')res.writeHead(200,{'Content-Type':'text/javascript'}).end(js)
  else if(/^\/(actors\/[a-z]+\.glb|models\/sprongmotion\.(js|wasm|bin))$/.test(req.url)) {
    const type=req.url.endsWith('.js')?'text/javascript':'application/octet-stream'
    res.writeHead(200,{'Content-Type':type}).end(await readFile(join(studio,'public',req.url)))
  }else res.writeHead(404).end()
})
server.listen(0,'127.0.0.1')
await once(server,'listening')
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome',headless:true,args:['--disable-gpu']})
try {
  const page=await browser.newPage()
  page.on('pageerror',e=>console.error(e))
  await page.goto('http://127.0.0.1:'+server.address().port)
  await page.waitForFunction(()=>window.take!=null)
  const all=[]
  for(const request of [
    {text:'投掷',duration:2},{text:'右手挥手',duration:3,seed:1},
    {text:'a person waves with the right hand',duration:3,seed:2},
    {text:'双手向前推',duration:2,seed:7}
  ]){
    const {bvh,...result}=await page.evaluate(input=>window.take(input),request)
    if(bvh)await writeFile(join(output,result.meta.filename),bvh)
    console.log(result)
    assert.ok(Math.abs(result.clip.duration-request.duration)<.001)
    assert.ok(result.size>1024&&result.size<200000)
    for(const m of result.results)assert.ok(Number.isFinite(m.right)&&Number.isFinite(m.left))
    all.push({request,...result})
  }
  assert.equal(all[0].meta.method,'library')
  assert.equal(all[1].meta.method,'model')
  assert.equal(all[1].clip.joints,22)
  assert.ok(all.slice(1,3).some(x=>x.results.every(y=>y.right>.3&&y.right>y.left)))
  await writeFile(join(output,'metrics.json'),JSON.stringify(all,null,2))
} finally {
  await browser.close()
  server.close()
}
