// node tests/vfx-aura.mjs <新目录>。在真实角色、SDK 位移与 WebGL 上复核光罩、残影和回拖。
import {build} from 'esbuild'
import {chromium} from 'playwright-core'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {resolve,join} from 'node:path'
import assert from 'node:assert/strict'

const dir=resolve(process.argv[2]),root=fileURLToPath(new URL('..',import.meta.url))
await mkdir(dir)
const script=await build({stdin:{resolveDir:root,loader:'ts',contents:`
import * as T from 'three'
import {Aura} from './app/aura.ts'
import {loadActor,rigActor} from './motion/index.ts'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {sampleMovement} from './sdk/movement.ts'
import {makeBehavior} from './sdk/behavior.ts'
const renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true})
renderer.setSize(540,428)
renderer.toneMapping=T.ACESFilmicToneMapping
const scene=new T.Scene(),aura=new Aura(scene)
const camera=new T.OrthographicCamera(-1.89,1.89,1.5,-1.5,.01,20)
const sun=new T.DirectionalLight(0xffefcf,2.6),rim=new T.DirectionalLight(0x7edfff,3.15)
sun.position.set(-3,4,4)
rim.position.set(2,1,-4)
scene.background=new T.Color(0x13243b)
const floor=new T.Mesh(new T.PlaneGeometry(40,40),new T.MeshStandardMaterial({color:0x223855}))
floor.rotateX(-Math.PI/2)
scene.add(sun,rim,new T.HemisphereLight(0xfff4fa,0xb5c8ff,1.55),floor)
let model,previous
const target=new T.WebGLRenderTarget(540,428,{samples:0})
const multi=new T.WebGLRenderTarget(540,428,{type:T.HalfFloatType,samples:4})
function resolveHdr(){
  const data=new Uint16Array(540*428*4)
  renderer.readRenderTargetPixels(multi,0,0,540,428,data)
  return Uint8Array.from(data,h=>Math.round(T.MathUtils.clamp(T.DataUtils.fromHalfFloat(h),0,1)*255))
}
const v=(x=0,y=0,z=0)=>new T.Vector3(x,y,z)
const actor={id:1,team:0,pos:v(),velocity:v(),height:1.82,radius:.36,immune:false}
const caster={...actor,id:2,team:1,pos:v(-1)}
window.draw=async(name,t,top)=>{
  if(!model){model=await loadActor('ranger');scene.add(model.root)}
  const move=makeBehavior(name)
  const sending=name==='launch'||name==='push'
  const actors=sending?[caster,actor]:[actor]
  const pos=name==='shield'?v(t*.37):sampleMovement(move,actors,v(5),0,t)[0].pos
  model.root.position.copy(pos)
  model.root.rotation.y=.81
  model.sample({action:'idle',power:1,duration:1,release:.5,hand:'right',time:t})
  const wide=name!=='shield'&&name!=='launch'
  camera.zoom=wide?.67:name==='launch'?.63:.94
  camera.updateProjectionMatrix()
  const center=v().copy(pos)
  if(wide)center.x*=.59
  center.y=name==='launch'?1.6:.94
  camera.position.copy(center).add(top?v(.7,6,1.4):v(.44,1.85,5))
  camera.lookAt(center)
  aura.update([{kind:name,time:t,duration:move.duration,start:v(),pos,height:actor.height,color:'#55deff',accent:'#ffd38c'}])
  const glass=scene.getObjectByName('Aura/glass')
  if(name==='shield'&&Math.abs(glass.position.x-pos.x)>1e-6)throw Error('护盾不跟随')
  scene.traverseVisible(o=>{
    if(!o.name.startsWith('VFX/'))return
    const g=o.geometry
    const attr=g.getAttribute('position')
    for(let i=0;i<g.drawRange.count;i++){
      const p=v().fromBufferAttribute(attr,g.index.getX(i))
      if(!Number.isFinite(p.length())||p.length()>14)throw Error('位移残影异常')
    }
  })
  renderer.render(scene,camera)
  const result={image:renderer.domElement.toDataURL('image/png'),...renderer.info.render}
  if(name==='shield'&&t===.97&&!top){
    // 同时检查多重采样后的显示输出、单采样目标和着色器输入几何。
    const gl=renderer.getContext(),data=new Uint8Array(540*428*4),offscreen=new Uint8Array(data.length)
    gl.readPixels(0,0,540,428,gl.RGBA,gl.UNSIGNED_BYTE,data)
    renderer.setRenderTarget(target)
    renderer.render(scene,camera)
    renderer.readRenderTargetPixels(target,0,0,540,428,offscreen)
    renderer.setRenderTarget(multi)
    renderer.render(scene,camera)
    const multiPixels=resolveHdr()
    renderer.setRenderTarget(null)
    const vertices=[]
    scene.getObjectByName('Aura').traverseVisible(o=>{
      if(!o.isMesh)return
      vertices.push(...o.matrixWorld.elements)
      const attr=o.geometry.getAttribute('position'),idx=o.geometry.index
      if(!idx)return
      for(let i=0;i<o.geometry.drawRange.count;i++){
        const first=idx.getX(i)*attr.data.stride
        for(let k=0;k<attr.data.stride;k++)vertices.push(attr.data.array[first+k])
      }
    })
    if(previous){
      let max=0,different=0,singleMax=0,multiMax=0,multiDifferent=0
      for(let i=0;i<data.length;i++){
        const diff=Math.abs(data[i]-previous.data[i])
        if(diff)different++
        max=Math.max(max,diff)
        singleMax=Math.max(singleMax,Math.abs(offscreen[i]-previous.offscreen[i]))
        const delta=Math.abs(multiPixels[i]-previous.multiPixels[i])
        if(delta)multiDifferent++
        multiMax=Math.max(multiMax,delta)
      }
      const sameGeometry=vertices.length===previous.vertices.length&&vertices.every((v,i)=>v===previous.vertices[i])
      result.comparison={max,different,singleMax,multiMax,multiDifferent,sameGeometry,vertices:vertices.length}
    }
    previous={data,offscreen,multiPixels,vertices}
  }
  aura.update([])
  if(scene.getObjectByName('Aura').visible)throw Error('清空图层后仍可见')
  return result
}
window.isolate=()=>{
  const results=[]
  function compare(part){
    let max=0,xy='',previous,changed=0
    for(let i=0;i<8;i++){
      renderer.setRenderTarget(multi)
      renderer.render(scene,camera)
      const pixels=resolveHdr()
      renderer.setRenderTarget(null)
      if(previous)for(let j=0;j<pixels.length;j++){
        const d=Math.abs(pixels[j]-previous[j])
        if(d>max){max=d;xy=[(j>>2)%540,427-Math.floor(j/2160)].join(',')}
        if(d)changed++
      }
      previous=pixels
    }
    results.push({part,max,xy,changed})
  }
  const group=scene.getObjectByName('Aura')
  compare('actor')
  group.visible=true
  compare('scene')
  for(const child of group.children){
    for(const peer of group.children)peer.visible=peer===child
    compare(child.name)
  }
  model.root.visible=false
  for(const peer of group.children)peer.visible=true
  compare('aura')
  for(const child of group.children){
    for(const peer of group.children)peer.visible=peer!==child
    compare('without '+child.name)
  }
  return results
}
window.capture=async src=>{
  document.body.style.margin='0'
  document.body.appendChild(renderer.domElement)
  model=rigActor('ranger',await new GLTFLoader().parseAsync(Uint8Array.from(atob(src),c=>c.charCodeAt(0)).buffer,''))
  scene.add(model.root)
  await window.draw('shield',.97,false)
  scene.getObjectByName('Aura').visible=true
  const draw=()=>{renderer.render(scene,camera);requestAnimationFrame(draw)}
  draw()
}
window.cleanup=()=>{aura.dispose();if(scene.getObjectByName('Aura'))throw Error('未移除图层')}
`},bundle:true,platform:'browser',format:'iife',write:false})
if(process.argv.includes('--capture')){
  const asset=await readFile(join(root,'public','actors','ranger.glb'),'base64')
  await writeFile(join(dir,'aura.js'),script.outputFiles[0].text)
  await writeFile(join(dir,'aura.html'),`<!doctype html><body><script src="aura.js"></script><script>window.capture('${asset}')</script>`)
  process.exit(0)
}
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--use-angle=d3d11']})
try{
  const page=await browser.newPage()
  const issues=[]
  page.on('console',m=>{if(m.type()==='error')issues.push(m.text())})
  page.on('pageerror',e=>issues.push(e.message))
  await page.route('http://aura.local/**',async route=>{
    const path=new URL(route.request().url()).pathname
    if(path==='/')return route.fulfill({body:'<!doctype html><body></body>',contentType:'text/html'})
    if(path==='/actors/ranger.glb')return route.fulfill({body:await readFile(join(root,'public','actors','ranger.glb')),contentType:'model/gltf-binary'})
    return route.fulfill({status:204})
  })
  await page.goto('http://aura.local/')
  await page.addScriptTag({content:script.outputFiles[0].text})
  const cases=[['shield',.14],['shield',.97],['shield',.97,true],['shield',1.83],['shield',1.91],
    ['dash',.265],['return',.62],['return',.71,true],['push',.23],['launch',.36],['launch',.57],['launch',.79],
    ['blink',.13],['blink',.206],['blink',.26,true]]
  const draw=spec=>page.evaluate(spec=>window.draw(...spec),spec)
  const report=[]
  let repeat
  for(const spec of cases){
    const {image,...stats}=await draw(spec)
    const key=spec.join('-')
    if(key==='shield-0.97')repeat=image
    await writeFile(join(dir,key+'.png'),Buffer.from(image.split(',')[1],'base64'))
    report.push({key,...stats})
  }
  const replay=await draw(['shield',.97])
  if(replay.image!==repeat)await writeFile(join(dir,'replay.png'),Buffer.from(replay.image.split(',')[1],'base64'))
  const still=await draw(['shield',.97])
  report.push({rewind:replay.comparison,sameFrame:still.comparison})
  const isolated=await page.evaluate(()=>window.isolate())
  report.push({isolated})
  console.log(isolated)
  await page.evaluate(()=>window.cleanup())
  await writeFile(join(dir,'review.json'),JSON.stringify({issues,report},null,2))
  console.log({rewind:replay.comparison,sameFrame:still.comparison})
  assert.ok(replay.comparison.sameGeometry,'回拖后几何数据变化')
  assert.equal(replay.comparison.singleMax,0,'单采样输出在回拖后变化')
  // 在工作台的半精度、四重采样格式中，静止画面重复绘制后再量化至 8 位，
  // 透明叠加边缘存在末位取整差异。单采样和实际顶点仍应逐值相同。
  assert.ok(replay.comparison.multiMax<=1,'离屏多采样回拖差异超出 8 位量化末位')
  assert.deepEqual(issues,[])
  console.log(cases.length,'views, single-sample image and vertex data identical')
}finally{await browser.close()}
