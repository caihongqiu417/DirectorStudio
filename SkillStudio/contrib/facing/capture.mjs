import {build} from 'esbuild'
import {chromium} from 'playwright-core'
import {join} from 'node:path'
import {readFile,writeFile} from 'node:fs/promises'
import {homedir} from 'node:os'
import {spawn,execFileSync} from 'node:child_process'
import {once} from 'node:events'
import {createServer} from 'node:http'
import assert from 'node:assert/strict'

const out=join(homedir(),'Documents/SkillStudioDev/loadout/facing')
process.env.TEMP=process.env.TMP=out
const {outputFiles}=await build({entryPoints:['contrib/facing/stage.mjs'],bundle:true,format:'esm',target:'es2022',write:false})
const data=await readFile(join(out,'tracks.json'))
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
const page=await browser.newPage({viewport:{width:640,height:360}})
page.on('pageerror',e=>console.error(e.message))
page.on('console',m=>console.log(m.text().slice(0,180)))
const server=createServer(async(req,res)=>{
  const path=req.url
  const send=(type,body)=>{res.setHeader('Content-Type',type);res.end(body)}
  try{
    if(path==='/')return send('text/html','<!doctype html><link rel="icon" href="data:,"><body><script type="module" src="/stage.js"></script>')
    if(path==='/stage.js')return send('application/javascript',outputFiles[0].contents)
    if(path==='/tracks')return send('application/json',data)
    if(/^\/actors\/[a-z-]+\.glb$/.test(path))return send('model/gltf-binary',await readFile('public'+path))
    res.writeHead(404);res.end()
  }catch{res.writeHead(500);res.end()}
})
server.listen(0,'127.0.0.1')
await once(server,'listening')
const clip=name=>join(out,name+'.mp4')
const metricOnly=process.argv.includes('--metrics')
const q=(name,f)=>page.evaluate(([name,f,only])=>window.sampleFacing(name,f,only),[name,f,metricOnly])
const opts={windowsHide:true,stdio:['pipe','ignore','inherit']}
const encode=['-c:v','libx264','-threads','3','-crf','15','-pix_fmt','yuv420p']
async function record(name){
  const rows=[]
  const processVideo=metricOnly?null:spawn('ffmpeg',['-y','-loglevel','error','-f','image2pipe','-framerate','30','-vcodec','mjpeg','-i','pipe:0',...encode,clip(name)],opts)
  const done=processVideo&&once(processVideo,'exit')
  try{
    for(let i=0;i<81;i++){
      const {world,image}=await q(name,i)
      if(world)rows.push(world)
      if(processVideo&&!processVideo.stdin.write(Buffer.from(image.split(',')[1],'base64')))await once(processVideo.stdin,'drain')
    }
    if(rows.length){
      for(const f of [55,5,31,70,21,12])assert.deepEqual((await q(name,f)).world,rows[f])
      await writeFile(join(out,name+'.json'),JSON.stringify(rows))
    }
  }finally{processVideo?.stdin.end()}
  if(done)assert.equal((await done)[0],0)
  console.log(name,rows.length)
}
try{
  await page.goto('http://127.0.0.1:'+server.address().port+'/',{waitUntil:'commit',timeout:120000})
  await page.waitForFunction(()=>window.sampleFacing!==undefined,undefined,{timeout:120000,polling:250})
  const contacts=await page.evaluate(()=>window.facingContacts())
  await writeFile(join(out,'surface.json'),JSON.stringify(contacts,null,2))
  const probe=process.argv.includes('--contact')
  if(!probe)for(const name of ['snap','late','cross'])await record(name)
  if(!probe&&!metricOnly){
    execFileSync('ffmpeg',['-y','-loglevel','error','-i',clip('snap'),'-i',clip('late'),'-i',clip('cross'),'-filter_complex','hstack=inputs=3',...encode,clip('compare')],{windowsHide:true})
    for(const name of ['film','reverse','mirror','miss'])await record(name)
  }
}finally{await browser.close();server.close()}
