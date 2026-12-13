// Original workbench VFX shader, with the cache camera and release sockets.
import {build} from 'esbuild'
import {chromium} from 'playwright-core'
import {readFile,readdir} from 'node:fs/promises'
import {join} from 'node:path'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
const root=process.argv[2]
const wasm=[...await readFile('public/runtime.wasm')]
const {outputFiles}=await build({write:false,platform:'browser',bundle:true,format:'iife',stdin:{resolveDir:process.cwd(),contents:`
import * as T from 'three'
import {createRuntime} from './sdk/runtime.ts'
import {Effects} from './vfx/index.ts'
window.setup=async ({meta,doc,bytes})=>{
  const runtime=await createRuntime(new Uint8Array(bytes)), fx=new Effects()
  const r=new T.WebGLRenderer({antialias:false,preserveDrawingBuffer:true})
  r.setSize(meta.width,meta.height)
  const scene=new T.Scene(),x=meta.span/2,y=x*meta.height/meta.width
  const cam=new T.OrthographicCamera(-x,x,y,-y,.01,10*meta.span)
  const a=meta.tilt*Math.PI/180
  cam.position.copy(meta.pivot).addScaledVector(new T.Vector3(0,Math.sin(a),Math.cos(a)),meta.span*2)
  cam.lookAt(meta.pivot.x,meta.pivot.y,meta.pivot.z)
  scene.add(fx.root)
  const s=doc.skills[meta.slot]
  window.frame=(index)=>{
    const time=index/meta.fps
    const f=runtime.sample(s,doc.actors,time,meta.origin,doc.aim,meta.sockets)
    const actors=doc.actors.map((v,k)=>({...v,pos:f.motion[k].pos}))
    fx.sample(s,f,actors,time,meta.origin,doc.aim)
    r.render(scene,cam)
    return r.domElement.toDataURL('image/png').split(',')[1]
  }
}
`}})
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-webgl','--use-angle=d3d11','--ignore-gpu-blocklist']})
try{
  for(const d of await readdir(root,{withFileTypes:true})){
    if(!d.isDirectory())continue
    const dir=join(root,d.name)
    const meta=JSON.parse(await readFile(join(dir,'geometry.json'),'utf8'))
    const doc=JSON.parse(await readFile(join(dir,'project.json'),'utf8'))
    const page=await browser.newPage()
    page.on('console',m=>{if(m.type()==='error')console.log(m.text())})
    await page.addScriptTag({content:outputFiles[0].text})
    await page.evaluate(args=>window.setup(args),{meta,doc,bytes:wasm})
    const ff=spawn('ffmpeg',['-v','error','-n','-f','image2pipe','-vcodec','png','-r',String(meta.fps),'-i','pipe:0',
      '-f','rawvideo','-pix_fmt','rgb24',join(dir,'web.rgb')],{windowsHide:true,stdio:['pipe','ignore','inherit']})
    const result=once(ff,'exit')
    for(let i=0;i<meta.frames;i++){
      const png=await page.evaluate(i=>window.frame(i),i)
      if(!ff.stdin.write(Buffer.from(png,'base64')))await once(ff.stdin,'drain')
    }
    ff.stdin.end()
    if((await result)[0]!==0)throw Error('WebGL readback failed')
    console.log('WebGL',dir,meta.frames,'frames')
    await page.close()
  }
}finally{await browser.close()}
