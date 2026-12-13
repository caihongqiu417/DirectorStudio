import {build} from 'esbuild'
import {chromium} from 'playwright-core'
import {join,resolve,sep,extname} from 'node:path'
import {createServer} from 'node:http'
import {readFile,writeFile,mkdir,realpath} from 'node:fs/promises'
import {existsSync} from 'node:fs'
import {once} from 'node:events'
import assert from 'node:assert/strict'

const dest=resolve(process.argv[2])
const origin='http://127.0.0.1:48238'
const data=await realpath(resolve(import.meta.dirname,'../../data'))
const bundled=await build({entryPoints:[join(import.meta.dirname,'studio.js')],outdir:process.env.MAP_DIST,
  target:'es2022',format:'esm',write:false,bundle:true,define:{'process.env.NODE_ENV':'"production"'}})
const server=createServer(async(req,res)=>{
  try{
    if('http://'+req.headers.host!==origin||req.method!=='GET')throw Error()
    if(req.url==='/')return res.end('<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/studio.css"><script type="module" src="/studio.js"></script>')
    for(const b of bundled.outputFiles){
      if(req.url==='/studio'+extname(b.path)){
        res.setHeader('Content-Type',b.path.endsWith('.css')?'text/css':'text/javascript')
        return res.end(b.contents)
      }
    }
    const url=decodeURIComponent(new URL(req.url,origin).pathname)
    if(!url.startsWith('/data/'))throw Error()
    const p=await realpath(resolve(data,url.slice(6)))
    if(!p.startsWith(data+sep)||!/[.](jpg|png|webp|hdr|glb|json)$/i.test(p))throw Error()
    res.end(await readFile(p))
  }catch{res.writeHead(404);res.end()}
})
await mkdir(dest)
server.listen(48238,'127.0.0.1')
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
  await page.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort())
  await page.goto(origin)
  await page.waitForFunction(()=>window.detail)
  const {device,training,shots}=await page.evaluate(()=>({...window.detail,setup:null,change:null}))
  console.log(device)
  assert.match(device,/SwiftShader/)
  const store=async (prefix,list)=>{
    for(const record of list)await writeFile(join(dest,prefix+'-'+record.name+'.zaojing'),Buffer.from(record.bytes,'base64'))
  }
  const run=async(name,views)=>{
    const dir=join(dest,name)
    await mkdir(dir)
    const track=[]
    let keys
    for(const [i,view] of views.entries()){
      const t={view,time:i/6}
      const started=performance.now()
      const r=await page.evaluate(t=>window.sequence.frame(t),t)
      keys??=r.keys
      assert.deepEqual(keys,r.keys)
      const folder=join(dir,'frames',String(i).padStart(4,'0'))
      await mkdir(folder,{recursive:true})
      for(const [key,value] of Object.entries(r.planes))await writeFile(join(folder,key+'.png'),Buffer.from(value,'base64'))
      await writeFile(join(folder,'camera.json'),JSON.stringify(r.camera))
      track.push({...t,captureMs:performance.now()-started})
      console.log(name,i,track.at(-1).captureMs)
    }
    await writeFile(join(dir,'sequence.json'),JSON.stringify({format:'zaojing/reference@1',device,keys,track},null,2))
  }
  await store('learn',await page.evaluate(()=>window.detail.setup(true)))
  await run('learn',training)
  await store('test',await page.evaluate(()=>window.detail.setup(false)))
  await run('test',shots)
  for(const mode of ['swap','dark']){
    await store('test',await page.evaluate(m=>window.detail.change(m),mode))
    await run(mode,[shots[0],shots[9]])
  }
  const reopened=await readFile(join(dest,'test-dark-undo.zaojing'))
  await page.evaluate(b=>window.sequence.load(b),reopened.toString('base64'))
  await run('undo',[shots[0],shots[9]])
  assert.deepEqual(errors,[])
}finally{
  await browser?.close()
  server.closeAllConnections()
  server.close()
}
