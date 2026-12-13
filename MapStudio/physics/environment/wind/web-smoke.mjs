import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
import {writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'
const req=createRequire(import.meta.url)
const base=fileURLToPath(new URL('.',import.meta.url))
const outputDir=process.argv[2]
const {chromium}=req('playwright-core'),esbuild=req('esbuild')
const js=await esbuild.build({stdin:{resolveDir:base,contents:`
import * as T from 'three'
import {createWind} from './index.mjs'
import {createWindView} from '../../../../StudioKit/wind-view.js'
const renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true})
renderer.setSize(640,360)
document.body.style='margin:0'
document.body.appendChild(renderer.domElement)
const scene=new T.Scene(),camera=new T.PerspectiveCamera(54,16/9,.06,100)
camera.position.set(-.5,1.7,4.5)
camera.lookAt(0,1.25,0)
scene.background=new T.Color(0x354557)
scene.fog=new T.FogExp2(0x8395a5,.063)
const floor=new T.Mesh(new T.PlaneGeometry(32,32),new T.MeshBasicMaterial({color:0x324943}))
floor.rotation.x=-Math.PI/2;scene.add(floor,new T.HemisphereLight(0xffffff,0xbbccdd,2.7))
const wind=createWind({wind:[3,.42]})
const view=createWindView({scene,camera,THREE:T},{wind})
const ribbonAnchor={x:-1.2,y:1.45,z:0}
const player={x:0,y:0,z:0}
window.render=(weather)=>{
  let counts
  for(let i=0;i<55;i++){wind.step(1/60);counts=view.draw(1/60,{player,weather,ribbonAnchor})}
  renderer.render(scene,camera)
  return {counts,drawCalls:renderer.info.render.calls,gl:renderer.getContext().getError()}
}`},bundle:true,write:false,format:'iife',platform:'browser',target:'es2022'})
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--use-angle=swiftshader']})
try{
 const page=await browser.newPage({viewport:{width:640,height:360}})
 const errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 page.on('console',e=>{if(e.type()==='error')errors.push(e.text())})
 await page.addScriptTag({content:js.outputFiles[0].text})
 for(const weather of ['wind','rain','snow']){
  const result=await page.evaluate(weather=>window.render(weather),weather)
  assert.equal(result.gl,0)
  assert.ok(result.drawCalls>1)
  assert.ok(result.counts[weather==='wind'?'leaves':weather]>0)
  if(outputDir)await writeFile(join(outputDir,weather+'.png'),await page.screenshot({type:'png'}))
  console.log({weather,...result})
 }
 assert.deepEqual(errors,[])
}finally{await browser.close()}
