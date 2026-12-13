/** Run a private, CPU-only test server. All output is outside the repository. */
import {build} from 'esbuild'
import {chromium} from 'playwright-core'
import {join,resolve,sep,extname} from 'node:path'
import {createServer} from 'node:http'
import {readFile,writeFile,mkdir,realpath} from 'node:fs/promises'
import {existsSync} from 'node:fs'
import {once} from 'node:events'
import assert from 'node:assert/strict'
import {TemporalWorker} from './worker.mjs'

const [weights,out,input,mode='edit']=process.argv.slice(2)
const python=process.env.ZAOJING_VIDEO_PYTHON
if(!python||!existsSync(python))throw Error('请指定 ZAOJING_VIDEO_PYTHON')
const video=new TemporalWorker(weights,python)
assert(video.enabled)
const origin='http://127.0.0.1:48231'
const data=await realpath(resolve(import.meta.dirname,'../../data'))
const bundled=await build({entryPoints:[join(import.meta.dirname,'bench.js')],outdir:process.env.MAP_DIST,
  target:'es2022',format:'esm',write:false,bundle:true,define:{'process.env.NODE_ENV':'"production"'}})
const server=createServer(async(req,res)=>{
  function send(type,content,status=200){
    res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store',
      'Cross-Origin-Resource-Policy':'same-origin'})
    res.end(content)
  }
  try{
    if('http://'+req.headers.host!==origin)throw Error('只允许本机访问')
    if(req.method==='POST'&&req.url==='/api/frame'&&req.headers.origin===origin&&req.headers['content-type']==='application/json'){
      if(video.active)return send('application/json','{}',429)
      const ctrl=new AbortController()
      res.on('close',()=>{if(!res.writableEnded)ctrl.abort()})
      const chunks=[]
      let bytes=0
      for await(const buf of req){
        if((bytes+=buf.length)>1100000)throw Error('画面过大')
        chunks.push(buf)
      }
      return send('application/json',JSON.stringify(await video.frame(JSON.parse(Buffer.concat(chunks)),ctrl.signal)))
    }
    if(req.method!=='GET')throw Error('请求无效')
    if(req.url==='/')return send('text/html','<meta charset="utf-8"><link rel="stylesheet" href="/bench.css"><script type="module" src="/bench.js"></script>')
    for(const b of bundled.outputFiles){
      if(req.url==='/bench'+extname(b.path))return send(b.path.endsWith('.css')?'text/css':'text/javascript',b.contents)
    }
    const url=decodeURIComponent(new URL(req.url,origin).pathname)
    if(!url.startsWith('/data/'))return send('text/plain','',404)
    const p=await realpath(resolve(data,url.slice(6)))
    if(!p.startsWith(data+sep)||!/[.](jpg|png|webp|hdr|glb|json)$/i.test(p))throw Error('不支持的资源')
    send('application/octet-stream',await readFile(p))
  }catch(e){
    console.warn(req.url,e.message)
    if(!res.destroyed)send('application/json',JSON.stringify({error:e.message}),400)
  }
})

const json=(file,obj)=>writeFile(join(out,file),JSON.stringify(obj,null,2))
const keep=(name,data)=>writeFile(join(out,name),Buffer.from(data,'base64'))
function stats(rows){
  const x=rows.slice(1).map(r=>r.end-r.start).sort((a,b)=>a-b)
  return {first:rows[0].end-rows[0].start,fps:1000*x.length/(rows.at(-1).end-rows[0].end),
    p50:x[Math.ceil(.5*x.length)-1],p95:x[Math.ceil(.95*x.length)-1]}
}
await mkdir(out)
server.listen(48231,'127.0.0.1')
await once(server,'listening')
let browser
try{
  const executablePath=process.env.ZAOJING_BROWSER||['C:/Program Files/Google/Chrome/Application/chrome.exe',
     'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p=>existsSync(p))
  browser=await chromium.launch({headless:true,executablePath,args:['--disable-gpu','--use-gl=angle',
    '--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-background-networking','--no-first-run']})
  const page=await browser.newPage({viewport:{width:512,height:288}})
  const errors=[]
  page.on('pageerror',e=>{errors.push(e.message);console.error(e)})
  page.on('console',m=>{if(m.type()==='error')console.warn(m.text().slice(0,300))})
  await page.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort())
  await page.goto(origin)
  await page.waitForFunction(()=>window.bench)
  const device=await page.evaluate(()=>window.bench.device)
  console.log(device)
  assert.match(device,/SwiftShader/)
  if(mode==='edit'){
    for(const id of ['surface','block','surface-key']){
      const pass=id.split('-')[0]
      const first=id.endsWith('-key')?(await readFile(join(input,'frames','0024','beauty.png'))).toString('base64'):undefined
      const inputs=[]
      for(let i=24;i<72;i++){
        inputs.push((await readFile(join(input,'frames',String(i).padStart(4,'0'),pass+'.png'))).toString('base64'))
      }
      const {rows,output}=await page.evaluate(args=>window.bench.play(...args),[inputs,pass,first])
      assert.equal(rows.filter(r=>r.reset).length,1)
      assert(rows.every(r=>r.palette===!!first))
      console.log(id,stats(rows))
      await json(id+'.json',{device,stats:stats(rows),rows})
      await keep(id+'.png',output)
    }
    const {frames,file,...report}=await page.evaluate(()=>window.bench.edit())
    await keep('arch.zaojing',file)
    report.timings={}
    for(const [name,frame] of Object.entries(frames)){
      await keep(name+'-source.png',frame.source)
      await keep(name+'-output.png',frame.output)
      report.timings[name]=frame.timing
    }
    report.stats=stats(report.rows)
    console.log(report.stats,report.editMs,report.changed,report.restored,report.restoredSource)
    await json('edit.json',report)
    assert(report.changed&&report.restored&&report.restoredSource)
  }else{
    const file=(await readFile(input)).toString('base64')
    const project=await page.evaluate(b=>window.sequence.load(b),file)
    const view=project.cameras[0].view
    const track=[]
    let keys
    // Lateral reveal through a foreground obstruction, then the identical
    // camera poses in reverse. Preserve the original view's centre.
    for(let i=0;i<16;i++){
      const u=(i<8?i:15-i)/7
      const [x,y,z]=view.eye
      const t={view:{...view,eye:[x+6*u-3,y,z],aspect:16/9},time:i/6}
      track.push(t)
      const r=await page.evaluate(t=>window.sequence.frame(t),t)
      keys??=r.keys
      assert.deepEqual(keys,r.keys)
      const folder=join('frames',String(i).padStart(4,'0'))
      await mkdir(join(out,folder),{recursive:true})
      for(const [key,value] of Object.entries(r.planes))await keep(join(folder,key+'.png'),value)
      await json(join(folder,'camera.json'),r.camera)
      if(i%4===3)console.log(i+1)
    }
    await json('sequence.json',{format:'zaojing/reference@1',device,track,keys,world:project.id})
  }
  assert.deepEqual(errors,[])
}finally{
  video.close()
  await browser?.close()
  server.closeAllConnections()
  server.close()
}
