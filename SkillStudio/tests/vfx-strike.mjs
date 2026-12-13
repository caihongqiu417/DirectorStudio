// 独立渲染检查，不覆盖工作台产物。参数是新的临时目录。
import {build} from 'esbuild'
import {chromium} from 'playwright-core'
import {mkdir,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'

const dir=resolve(process.argv[2])
const root=fileURLToPath(new URL('..',import.meta.url))
await mkdir(dir)
const {outputFiles}=await build({stdin:{resolveDir:root,loader:'ts',contents:`
import * as T from 'three'
import {StrikeFx} from './app/strikeFx.ts'
import {loadActor} from './motion/index.ts'
import {createStrike} from './sdk/fighter.ts'
import {createRuntime} from './sdk/runtime.ts'

const r=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true})
r.toneMapping=T.ACESFilmicToneMapping
r.setSize(680,430)
const scene=new T.Scene(),cam=new T.PerspectiveCamera(33,680/430,.05,40)
const fx=new StrikeFx(scene)
const sun=new T.DirectionalLight(0xffedce,2.44),rim=new T.DirectionalLight(0x81d5ff,3.46)
sun.position.set(3,4,4);rim.position.set(-3,2,-5)
const plane=new T.Mesh(new T.PlaneGeometry(55,55),new T.MeshStandardMaterial({color:0x243d55}))
plane.rotateX(-Math.PI/2)
scene.add(sun,rim,new T.HemisphereLight(0xfff8fd,0xcad2ff,1.4),plane)
const [runtime,a,b]=await Promise.all([createRuntime(),loadActor('ember'),loadActor('astral')])
scene.add(a.root,b.root)
const v=(x=0,y=0,z=0)=>new T.Vector3(x,y,z)
window.draw=(kind,age,top,miss)=>{
  const skill=createStrike(kind)
  const time=skill.release+age
  const self={id:1,team:0,pos:v(-.76,0,0),velocity:v(),height:1.8,radius:.32,immune:false}
  const enemy={...self,id:2,team:1,pos:miss?v(3.3,0,.86):v(.76,0,0)}
  const actors=[self,enemy]
  a.root.position.copy(self.pos);b.root.position.copy(enemy.pos)
  a.root.rotation.y=Math.PI/2;b.root.rotation.y=-Math.PI/2
  a.sample({...skill,time,duration:skill.release+skill.recovery})
  const {contacts}=runtime.sample(skill,actors,time,a.point(skill.hand),v(.76,0,0))
  const hit=contacts.find(c=>c.target===enemy.id)
  b.sample({action:hit?'hit':'idle',release:.18,duration:.62,time:hit?age:time,hand:'right',power:1})
  fx.update([{skill,time,center:self.pos,yaw:Math.PI/2,contacts}])
  cam.position.set(...(top?[.31,5.7,1.3]:[.97,2.25,5.28]))
  cam.lookAt(0,top?.45:1,0)
  r.render(scene,cam)
  let contactGlow=false
  scene.traverseVisible(o=>{if(o.name==='VFX/impact/spark')contactGlow=true})
  return {image:r.domElement.toDataURL(),contactGlow,contacts,...r.info.render}
}
`},bundle:true,platform:'browser',format:'esm',write:false})
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--use-angle=d3d11']})
try{
  const page=await browser.newPage()
  const errors=[]
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  page.on('pageerror',e=>errors.push(String(e)))
  await page.route('http://127.0.0.1:48681/**',route=>{
    const url=new URL(route.request().url())
    if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><script type="module" src="test.js"></script>'})
    if(url.pathname==='/test.js')return route.fulfill({contentType:'application/javascript',body:outputFiles[0].text})
    if(['/actors/ember.glb','/actors/astral.glb','/runtime.wasm'].includes(url.pathname))
      return route.fulfill({path:join(root,'public',url.pathname)})
    return route.fulfill({status:204})
  })
  await page.goto('http://127.0.0.1:48681/')
  await page.waitForFunction(()=>window.draw!==undefined)
  const rows=[]
  for(const kind of ['basic','heavy','rising','empowered','sweep']){
    for(const [age,top,miss] of [[-.033,false,false],[0,false,false],[.046,false,false],[.046,true,false],[.046,false,true]]){
      const key=kind+'-'+(top?'top':miss?'miss':age)
      const {image,...info}=await page.evaluate(args=>window.draw(...args),[kind,age,top,miss])
      await writeFile(join(dir,key+'.png'),Buffer.from(image.split(',')[1],'base64'))
      rows.push({key,...info})
    }
  }
  await writeFile(join(dir,'review.json'),JSON.stringify({errors,rows},null,2))
  assert.deepEqual(errors,[])
  for(const row of rows)assert.equal(row.contactGlow,row.contacts.some(c=>c.target>=0),row.key)
  assert.equal(rows.filter(x=>x.contactGlow).length,15)
  console.log(rows.length,'frames',rows.filter(x=>x.contactGlow).length,'hits')
}finally{await browser.close()}
