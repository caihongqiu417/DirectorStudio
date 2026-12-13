/** Standalone A/B runner. Launch at most one listener, always on 127.0.0.1:48237. */
import {createServer} from 'node:http'
import {readFile,writeFile,mkdir,realpath} from 'node:fs/promises'
import {existsSync} from 'node:fs'
import {join,resolve,sep} from 'node:path'
import {once} from 'node:events'
import {spawn} from 'node:child_process'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {cpus} from 'node:os'
import {build} from 'esbuild'
import {chromium} from 'playwright-core'
import {TemporalWorker} from '../stream/worker.mjs'
import {FastTemporalWorker} from './worker.mjs'

const here=import.meta.dirname
const [folder,task='compare']=process.argv.slice(2)
const out=resolve(folder)
const {ZAOJING_VIDEO_PYTHON:python,ZAOJING_STREAM_WEIGHTS:weights,MAP_DIST:dist}=process.env
const review=resolve(weights,'../..')
const origin='http://127.0.0.1:48237'
const isLook=task==='look'||task==='look-test'
const isLive=isLook||['live','live-old','soak','soak-blob'].includes(task)
const save=(name,data)=>writeFile(join(out,name),JSON.stringify(data,null,2))
const keep=(name,data)=>writeFile(join(out,name),Buffer.from(data,'base64'))
const sha=b=>createHash('sha256').update(b).digest('hex')
const spawnPy=(...args)=>spawn(python,['-I','-B','-u',...args],
  {windowsHide:true,stdio:['ignore','pipe','inherit'],cwd:here})
const html='<meta charset="utf-8"><link rel="icon" href="data:,"><style>body{margin:0}</style>'+
  (isLive?'<link rel="stylesheet" href="/bench.css">':'')+
  '<script type="module" src="/bench.js"></script>'

async function launchLegacy(){
  const Worker=task==='pipe'?FastTemporalWorker:TemporalWorker
  const worker=new Worker(weights,python)
  const root=await realpath(resolve(here,'../../data'))
  const bundle=await readFile(join(dist,'bench.js'))
  const server=createServer(async (req,res)=>{
    function send(code,mime,body){
      res.writeHead(code,{'Content-Type':mime,'Cache-Control':'no-store'})
      res.end(body)
    }
    try{
      if('http://'+req.headers.host!==origin)return send(403,'text/plain','')
      if(req.method==='GET'&&req.url==='/')return send(200,'text/html',html)
      if(req.method==='GET'&&req.url==='/bench.js')return send(200,'text/javascript',bundle)
      if(isLive&&req.method==='GET'){
        if(req.url==='/bench.css')return send(200,'text/css',await readFile(join(dist,'bench.css')))
        const url=decodeURIComponent(new URL(req.url,origin).pathname)
        if(url.startsWith('/data/')){
          const file=await realpath(resolve(root,url.slice(6)))
          if(file.startsWith(root+sep)&&/\.(png|jpg|webp|hdr|glb|json)$/i.test(file))
            return send(200,'application/octet-stream',await readFile(file))
        }
      }
      if(req.method!=='POST'||req.url!=='/api/frame'||req.headers.origin!==origin||
        req.headers['content-type']!=='application/json')return send(403,'text/plain','')
      if(worker.active)return send(429,'application/json','{}')
      const chunks=[]
      let n=0
      for await(const b of req){
        if((n+=b.length)>1100000)throw Error('数据过大')
        chunks.push(b)
      }
      const value=await worker.frame(JSON.parse(Buffer.concat(chunks)),new AbortController().signal)
      send(200,'application/json',JSON.stringify(value))
    }catch(e){send(400,'application/json',JSON.stringify({error:e.message}))}
  })
  server.listen(48237,'127.0.0.1')
  await once(server,'listening')
  return async ()=>{
    worker.close()
    server.closeAllConnections()
    await new Promise(ok=>server.close(ok))
  }
}

async function launchFast(){
  const start=Date.now()
  const p=spawnPy('service.py',weights,'--bench',dist,...(isLook?['--shot']:task==='reference'?['--reference']:[]))
  const done=once(p,'exit')
  const ready=await Promise.race([once(p.stdout,'data').then(([data])=>String(data).trim()),done.then(()=>false)])
  if(ready!=='ready'){p.kill();throw Error('无法启动本机预览')}
  await save('startup.json',{start,readyMs:Date.now()-start})
  return async ()=>{p.kill();await done}
}
export function stats(rows){
  const timed=rows.slice(1)
  const values={first:rows[0].end-rows[0].start,fps:1000*timed.length/(rows.at(-1).end-rows[0].end)}
  const series={total:r=>r.end-r.start,infer:r=>r.inferMs,codec:r=>r.processMs-r.inferMs,
    read:r=>r.readMs,wire:r=>r.wireMs,show:r=>r.showMs,interval:(r,i)=>r.end-rows[i].end}
  if('draw' in timed[0])series.draw=r=>r.draw-r.start
  for(const [name,fn] of Object.entries(series)){
    const a=timed.map(fn).sort((a,b)=>a-b)
    values[name]=[.5,.95,.99].map(q=>a[Math.ceil(q*a.length)-1])
  }
  values.overBudget=timed.filter(r=>r.end-r.start>1000/24).length
  values.inferFps=1000*timed.length/timed.reduce((v,r)=>v+r.inferMs,0)
  return values
}
const swift=['--disable-gpu','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']
const exe=process.env.ZAOJING_BROWSER||['C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync)
await mkdir(out)
await mkdir(dist,{recursive:true})
await build({entryPoints:[{in:join(here,isLook?'look.js':isLive?'live.js':'bench.js'),out:'bench'}],outdir:dist,
  format:'esm',bundle:true,target:'es2022',define:{'process.env.NODE_ENV':'"production"',
  'process.env.PREVIEW_TEST_CODEC':JSON.stringify(task==='live-old'?'legacy':task==='soak-blob'?'blob':'jpeg')}})
await writeFile(join(dist,'index.html'),html)
const usage=spawnPy('resource.py',String(process.pid),out)
const usageDone=once(usage,'exit')
let browser
async function pageFor(legacy){
  const page=await browser.newPage({viewport:{width:512,height:288}})
  page.on('pageerror',e=>console.error(e))
  page.on('console',m=>{if(m.type()==='error')console.error(m.text().slice(0,500),m.location())})
  if(legacy&&!isLive&&task!=='unrouted')await page.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort())
  await page.goto(origin)
  await page.waitForFunction(()=>window.lab)
  return page
}
async function bench(mode){
  const stop=await (mode==='legacy'?launchLegacy():launchFast())
  try{
    const page=await pageFor(mode==='legacy')
    if(isLook){
      const {reviewLook}=await import('./look.mjs')
      await reviewLook({page,review,out,save,keep,stats,short:task==='look-test'})
      await page.close()
      return
    }
    if(task.startsWith('soak')){
      await page.waitForFunction(()=>window.live)
      const file=(await readFile(join(review,'pattern-ui03/garden.zaojing'))).toString('base64')
      const device=await page.evaluate(()=>window.live.device)
      assert.doesNotMatch(device,/SwiftShader|Basic Render/)
      await page.evaluate(data=>window.live.setup(data,false),file)
      const start=Date.now()
      const rows=await page.evaluate(()=>window.live.soak())
      const end=Date.now()
      assert.equal(rows.length,720)
      const missed=rows.filter(r=>r.end>r.due+1000/24).map(r=>r.i)
      const summary=stats(rows)
      await save('soak.json',{device,start,end,stats:summary,missed,rows})
      console.log(device,summary,'missed',missed)
      const ext=task==='soak'?'webm':'ivf'
      await keep('take.'+ext,await page.evaluate(()=>window.live.video()))
      await page.close()
      return
    }
    if(isLive){
      const {live}=await import('./live.mjs')
      await live({page,review,out,save,keep,stats,legacy:mode==='legacy'})
      await page.close()
      return
    }
    const home=join(review,'stream/turbo/frames')
    const read=async(i,k)=>(await readFile(join(home,String(i).padStart(4,'0'),k+'.png'))).toString('base64')
    const first=await read(24,'beauty')
    for(const pass of (['full','proof'].includes(task)?['surface',...(task==='full'?['block']:[])]:['surface'])){
      const inputs=await Promise.all(Array.from({length:48},(_,i)=>read(i+24,pass)))
      await page.evaluate(args=>window.lab.load(...args),[inputs,first])
      if(task==='proof'){
        for(const codec of mode==='legacy'?['legacy']:['jpeg','rgba']){
          await mkdir(join(out,codec))
          for(let i=0;i<48;i++){
            const {output,jpeg}=await page.evaluate(args=>window.lab.record(...args),[codec,i])
            await keep(codec+'/'+i+'.png',output)
            if(codec!=='rgba')await keep(codec+'/'+i+'.jpg',jpeg)
          }
        }
        continue
      }
      for(const codec of mode==='legacy'?['legacy']:task==='blob'?['blob']:['jpeg','rgba']){
        for(const key of task==='full'&&pass==='surface'?[false,true]:[false]){
          const name=codec+'-'+pass+(key?'-key':'')
          const start=Date.now()
          const {rows,output}=await page.evaluate(args=>window.lab.run(...args),[codec,pass,key])
          const end=Date.now()
          assert.equal(rows.length,48)
          assert.equal(rows.filter(r=>r.reset).length,1)
          assert(rows.every((r,i)=>r.index===i&&r.palette===key))
          const summary=stats(rows)
          console.log(name,summary.fps,summary.total,summary.infer)
          await save(name+'.json',{start,end,stats:summary,rows,hash:sha(Buffer.from(output,'base64'))})
          await keep(name+'.png',output)
          if(task==='blob'){
            await mkdir(join(out,'blob'))
            for(let i=0;i<48;i++){
              const proof=await page.evaluate(i=>window.lab.record('blob',i),i)
              await keep('blob/'+i+'.png',proof.output)
              await keep('blob/'+i+'.jpg',proof.jpeg)
            }
          }
        }
      }
      if(mode!=='legacy'&&pass==='surface'){
        const checks=await page.evaluate(()=>window.lab.checks())
        await save('checks.json',checks)
        assert(Object.values(checks).every(Boolean))
      }
    }
    await page.close()
  }finally{await stop()}
}
try{
  const args=[...(isLive?['--use-angle=d3d11']:swift),'--disable-background-networking','--no-first-run']
  browser=await chromium.launch({headless:true,executablePath:exe,args})
  const hashes={}
  for(const pass of ['surface','block'])hashes[pass]=sha(await readFile(join(weights,pass+'.json')))
  await save('env.json',{args,version:browser.version(),cpu:cpus()[0].model,weights,hashes,exe,task})
  if(['compare','full','proof','live-old','unrouted','pipe'].includes(task))await bench('legacy')
  if(!['live-old','pipe'].includes(task))await bench('fast')
}finally{
  await browser?.close()
  await writeFile(join(out,'stop'),'')
  await usageDone
}
