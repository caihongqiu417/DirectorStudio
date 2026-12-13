import {build} from 'esbuild'
import {chromium} from 'playwright-core'
import {createServer} from 'node:http'
import {readFile,writeFile,mkdir,stat} from 'node:fs/promises'
import {join,resolve,extname,relative,sep} from 'node:path'
import {fileURLToPath} from 'node:url'
import {performance} from 'node:perf_hooks'
const here=fileURLToPath(new URL('.',import.meta.url)), root=resolve(here,'../..')
const out=process.env.RIDGE_OUT, dist=process.env.MAP_DIST
if(!out||!dist||!out.toLowerCase().startsWith('c:')||resolve(out,'dist')!==resolve(dist)||
   ![process.env.TEMP,process.env.TMP].every(t=>t&&resolve(t)===resolve(out,'temp'))) throw Error('请先按 README 设置专用输出和临时目录')
const [mode='test',tag='draft',w='800',shots='8,0,3,1']=process.argv.slice(2)
if(!/^[a-z0-9_-]+$/i.test(tag))throw Error('非法目录名')
const width=Number(w),height=Math.round(width*9/16),save=join(out,tag)
await mkdir(save,{recursive:true})
const entries={capture:join(here,'capture.ts'),index:join(root,'app/index.tsx'),'traversal-worker':join(root,'app/traversal-worker.ts'),'road-worker':join(root,'app/road-worker.ts')}
await build({entryPoints:entries,bundle:true,format:'esm',outdir:dist,target:'es2022',minify:true,define:{'process.env.NODE_ENV':'"production"'},legalComments:'eof'})
await writeFile(join(dist,'index.html'),await readFile(join(root,'app/index.html')))
await writeFile(join(dist,'capture.html'),'<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><body style="margin:0"><script type=module src="capture.js"></script>')
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.jpg':'image/jpeg','.json':'application/json','.png':'image/png','.glb':'model/gltf-binary'}
const server=createServer(async(req,res)=>{
  try{
    const path=decodeURIComponent(new URL(req.url,url).pathname.slice(1))||'index.html'
    if(path==='api/status'){res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({online:false}));return}
    if(path.includes('..')||path.includes('\\')||path.includes(':'))throw Error()
    const base=path.startsWith('data/')?join(root,'data'):dist
    const file=resolve(base,path.replace(/^data\//,''))
    if(!file.startsWith(base+sep)||!(await stat(file)).isFile())throw Error()
    const data=await readFile(file)
    res.writeHead(200,{'Content-Type':mime[extname(file)]??'application/octet-stream'})
    res.end(data)
  }catch{res.writeHead(404);res.end()}
})
const url='http://127.0.0.1:48243/'
await new Promise((yes,no)=>server.once('error',no).listen(48243,'127.0.0.1',yes))
let browser
const t0=performance.now(),log=(...m)=>console.log(((performance.now()-t0)/1000).toFixed(2),...m)
const events=[]
try{
  browser=await chromium.launch({executablePath:process.env.ZAOJING_BROWSER||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,
    args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-background-timer-throttling','--no-first-run','--disable-background-networking','--disable-gpu-compositing','--disk-cache-dir='+join(out,'temp','disk')]})
  const context=await browser.newContext({viewport:{width,height},deviceScaleFactor:1,acceptDownloads:true})
  await context.route('**/*',r=>r.request().url().startsWith(url)?r.continue():r.abort())
  const page=await context.newPage()
  page.on('pageerror',e=>{events.push(String(e));log('pageerror',e.message)})
  page.on('console',m=>{if(m.type()==='error'){events.push(m.text());log(m.text().slice(0,450))}})
  if(mode==='ui'){
    const {verify}=await import('./ui.mjs')
    await verify({page,url,save,out,log})
  }else{
    await page.goto(url+'capture.html')
    await page.waitForFunction(()=>!!window.capture,null,{timeout:60000})
    const {software,cameras,stages}=await page.evaluate(()=>{const {software,cameras,stages}=window.capture;return {software,cameras,stages}})
    log(software,stages)
    async function load(i){
      const {bytes,...stats}=await page.evaluate(i=>window.capture.load(i),i)
      if(i===stages.length)await writeFile(join(save,'scene.zaojing'),Buffer.from(bytes,'base64'))
      log('load',i,stats)
    }
    async function take(name,view,time=1,pass='beauty'){
      const t=performance.now()
      const data=await page.evaluate(o=>window.capture.frame(o.view,o.time,o.pass),{view,time,pass})
      await writeFile(join(save,name+'.jpg'),Buffer.from(data,'base64'))
      log(name,Math.round(performance.now()-t),'ms')
    }
    if(mode==='steps'){
      for(let i=0;i<=stages.length;i++){
        await load(i)
        await take('step'+i,cameras.at(-1).view)
        if(i===2)await take('clay',cameras.at(-1).view,1,'block')
      }
    }else await load(stages.length)
    if(mode==='steps'){
      await take('wind1',cameras[0].view,1)
      await take('wind2',cameras[0].view,2)
      await take('tower-inside',{eye:[28,16.02,-54],target:[28,15.9,-61.5],fov:67,aspect:16/9})
      await take('through',{eye:[0,2.02,-10.8],target:[0,2,20],fov:67,aspect:16/9})
    }
    if(mode==='speed')log(await page.evaluate(()=>window.capture.profile()))
    if(mode==='play'){
      const {record}=await import('./movie.mjs')
      await record({page,take,save,log})
    }else{
      for(const k of shots.split(','))await take('view'+k,cameras[Number(k)].view)
    }
    await writeFile(join(save,'capture.json'),JSON.stringify({width,height,software,cameras,stages,events},null,2))
  }
}finally{
  await writeFile(join(save,'errors.json'),JSON.stringify(events,null,2))
  await browser?.close();server.close()
}
