import { createServer } from 'node:http'
import { existsSync,mkdirSync,readFileSync,writeFileSync,createReadStream,statSync,appendFileSync } from 'node:fs'
import { resolve,join,extname,sep } from 'node:path'
import { build } from 'esbuild'
import { chromium } from 'playwright-core'
import { fileURLToPath } from 'node:url'
const src=fileURLToPath(new URL('.',import.meta.url)),studio=resolve(src,'../..')
const out=resolve(process.env.LANE_OUT),dist=resolve(process.env.MAP_DIST)
if(!dist.startsWith(out+sep)||!process.env.TEMP.startsWith(out))throw Error('需要独立输出目录')
const [mode='stills',file='scene',w='1152',indices='0,1,2,3,4,5,6']=process.argv.slice(2)
const ui=mode==='ui',film=mode==='film'
const width=+w,height=ui?900:Math.round(width*9/16)
mkdirSync(dist,{recursive:true})
const entries=ui?{index:'app/index.tsx','traversal-worker':'app/traversal-worker.ts','road-worker':'app/road-worker.ts'}:{viewer:'experiments/lane-valley/capture.ts'}
await build({entryPoints:entries,absWorkingDir:studio,bundle:true,format:'esm',target:'es2022',outdir:dist,
  minify:true,define:{'process.env.NODE_ENV':'"production"'}})
writeFileSync(join(dist,'index.html'),ui?readFileSync(join(studio,'app/index.html')):
  '<!doctype html><meta charset=utf-8><style>body{margin:0}canvas{width:100vw;height:100vh;display:block}</style><canvas></canvas><script type=module src=viewer.js></script>')
const base='http://127.0.0.1:48244'
const server=createServer((req,res)=>{
  const url=new URL(req.url,base),p=decodeURIComponent(url.pathname).slice(1)||'index.html'
  if(p==='api/status'){res.writeHead(200,{'content-type':'application/json'});res.end('{}');return}
  const root=p.startsWith('data/')?join(studio,'data'):/^[a-z0-9-]+\.zaojing$/.test(p)?out:dist
  const path=resolve(root,p.startsWith('data/')?p.slice(5):p)
  if(!path.startsWith(root+sep)||!existsSync(path)||!statSync(path).isFile()){res.writeHead(404);res.end();return}
  res.setHeader('content-type',({'.js':'text/javascript','.css':'text/css','.html':'text/html;charset=utf-8','.jpg':'image/jpeg','.json':'application/json'})[extname(path)]||'application/octet-stream')
  createReadStream(path).pipe(res)
})
await new Promise((ok,no)=>server.once('error',no).listen(48244,'127.0.0.1',ok))
if(mode==='probe'){
  // Short-lived static page for an external frame debugger. No extra browser.
  writeFileSync(join(dist,'index.html'),`<!doctype html><meta charset=utf-8><style>body{margin:0}canvas{display:block;width:100vw;height:100vh}</style>
    <canvas></canvas><script type="module">import './viewer.js'
    await window.show('road-prior')
    for(let i=0;i<6;i++){
      await new Promise(requestAnimationFrame)
      window.picture(0)
    }</script>`)
  console.log(base)
  setTimeout(()=>server.close(),120000)
}else{
let browser
try{
  const chrome=process.env.ZAOJING_BROWSER||'C:/Program Files/Google/Chrome/Application/chrome.exe'
  browser=await chromium.launch({headless:true,executablePath:chrome,downloadsPath:process.env.TEMP,args:[
    '--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-background-networking','--no-first-run','--disable-dev-shm-usage']})
  const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:1,acceptDownloads:true})
  await page.route('**/*',r=>r.request().url().startsWith(base+'/')?r.continue():r.abort())
  page.on('pageerror',e=>console.error('PAGE ERROR',e))
  page.on('console',m=>{
    if(/GL_INVALID|feedback loop|CONTEXT_LOST/i.test(m.text()))
      appendFileSync(join(out,'graphics.log'),[mode,file,m.type(),m.text()].join(' ')+'\n')
  })
  page.on('console',m=>{if(['error','warning'].includes(m.type()))console.log(m.type(),m.text().slice(0,230))})
  page.setDefaultTimeout(120000)
  const start=Date.now(),log=(...s)=>console.log(((Date.now()-start)/1000).toFixed(2),...s)
  await page.goto(base)
  if(ui){
    const {exercise}=await import('./ui.mjs')
    await exercise({page,out,file,log})
  }else{
    await page.waitForFunction(()=>!!window.show)
    const device=await page.evaluate(()=>window.device)
    log(device)
    const save=(name,jpg)=>writeFileSync(join(out,name+'.jpg'),Buffer.from(jpg,'base64'))
    for(const key of file.split(',')){
      log(await page.evaluate(([key,film])=>window.show(key,film),[key,film]))
      if(film){
        const [fps,n,x,z,heading,speed]=indices.split(',').map(Number)
        await page.evaluate(a=>window.stroll(...a),[[x,z],heading,speed,fps])
        mkdirSync(join(out,'frames'),{recursive:true})
        const path=[]
        for(let i=0;i<n;i++){
          const {jpg,...frame}=await page.evaluate(()=>window.frame())
          save('frames/'+String(i).padStart(4,'0'),jpg)
          path.push({...frame,elapsedMs:Date.now()-start})
          if(i%5===0)log(i,frame.feet)
          if(Math.abs(Math.hypot(frame.feet[0]-x,frame.feet[2]-z)-i*speed/fps)>1e-5)throw Error('走动受阻')
        }
        writeFileSync(join(out,'play.json'),JSON.stringify({device,width,height,fps,path},null,2))
      }else for(const idx of indices.split(',')){
        const [index,pass]=idx.split('-')
        const shot=await page.evaluate(([i,p])=>window.picture(i,p),[key.endsWith('-0')?{eye:[4,78,86],target:[0,2,0],fov:37,aspect:16/9}:+index,pass||'beauty'])
        save(key+'-view'+idx,shot)
        log(key,idx)
      }
    }
  }
}finally{await browser?.close();server.close()}
}
