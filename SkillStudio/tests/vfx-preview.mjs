// node tests/vfx-preview.mjs <new-folder>：单独拍摄材质与几何，不用于代替人物全身审片。
import { build } from 'esbuild'
import { chromium } from 'playwright-core'
import { mkdir,writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
const output=resolve(process.argv[2])
await mkdir(output)
const here=fileURLToPath(new URL('..',import.meta.url))
const preview=await build({stdin:{contents:`
import * as T from 'three'
import {Effects,EffectLights} from './vfx/index.ts'
import {createForm,formLibrary} from './vfx/generator.ts'
import {createSkill} from './sdk/document.ts'
const scene=new T.Scene()
// RenderDoc MCP 的逐像素历史只支持单采样目标。普通复拍仍启用抗锯齿。
const r=new T.WebGLRenderer({antialias:${!process.argv.includes('--single-sample')},preserveDrawingBuffer:true})
r.toneMapping=T.ACESFilmicToneMapping
r.setSize(840,540)
document.body.style.margin='0'
document.body.appendChild(r.domElement)
scene.background=new T.Color(0x152034)
scene.fog=new T.FogExp2(0x152034,.09)
const floor=new T.Mesh(new T.PlaneGeometry(100,100),new T.MeshStandardMaterial({color:0x293952}))
floor.rotateX(-Math.PI/2)
scene.add(floor)
const origin={x:0,y:1,z:-2.5},aim={x:0,y:0,z:2}
const fx=new Effects(),cam=new T.PerspectiveCamera(34,840/540,.05,80)
const skill=createSkill('材质检查','r')
const lights=new EffectLights()
scene.add(fx.root,lights.root,new T.AmbientLight(0xffffff,Math.PI))
const actor={pos:{x:0,y:0,z:0},height:1.8,radius:.36,id:1}
const shot={id:0,target:1,pos:{x:0,y:1,z:0},progress:.59,trail:Array.from({length:17},(_,i)=>({x:Math.sin(i*Math.PI/16)*.42,y:1+Math.sin(i*Math.PI/16)*.65,z:-2+i/8}))}
window.snap=(phase,shape,angle)=>{
  const isHit=phase==='impact'||phase==='burst',st=phase==='status',cast=phase==='charge'
  let time=isHit?1.62:st?2:cast?.68:1.26
  const pos={x:0,y:angle==='ground'?0:1,z:0}
  const frame={
    shots:st||isHit||cast?[]:[shot],
    statuses:st?[{target:1,effect:'freeze',start:1.4,end:3.8,active:true,stacks:3}]:[],
    contacts:isHit?[{pos,shot:1,time:1.4,target:1,immune:false}]:[]
  }
  cam.position.set(...(angle==='top'?[.12,3.15,.6]:angle==='reverse'?[2,1.38,-1.6]:[1.35,2.44,1.18]))
  if(st||isHit)cam.position.set(2.86,2.63,3.35)
  if(isHit&&angle==='top')cam.position.set(.25,5.3,.32)
  cam.lookAt(0,st||isHit?.95:1,0)
  const custom=phase==='custom'
  const form=custom?formLibrary[Number(shape)]?.form??createForm({symmetry:'pair',blade:'plate',core:'facet',count:4,layers:2,sweep:.44}):undefined
  const color=custom?['#fc607d','#6795fe','#5cf2ff','#c4e1ff','#ac7dfa','#ffaa49','#fd7790','#dd6eeb','#28d0e8'][Number(shape)]:skill.color
  const look=phase==='burst'?{burst:shape,impact:({bloom:'#ff8290',wave:'#61f2dc',spiral:'#b470fa',shards:'#64b6ff'})[shape]}:undefined
  fx.sample({...skill,shape:custom?'custom':look?'orb':shape,form,color,look,area:1.07,size:.5},frame,[actor],time,cast?pos:origin,aim)
  lights.sample(fx)
  r.render(scene,cam)
  return {img:r.domElement.toDataURL(),stats:{...r.info.render},gpu:r.getContext().getParameter(r.getContext().getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)}
}
window.redraw=()=>r.render(scene,cam)
window.clipCheck=()=>{
  // 纯波纹试验只含一个不透明平面，临时绕过精灵深度测试即可量出被地面裁掉的像素。
  const material=fx.root.getObjectByName('VFX/impact/spark').material
  const gl=r.getContext()
  function sample(depthTest){
    material.depthTest=depthTest
    window.redraw()
    const pixels=new Uint8Array(840*540*4)
    gl.readPixels(0,0,840,540,gl.RGBA,gl.UNSIGNED_BYTE,pixels)
    return pixels
  }
  const normal=sample(true)
  try{
    const flat=sample(false)
    let pixels=0,largest=0
    for(let n=0;n<normal.length;n+=4){
      const delta=Math.max(...[0,1,2].map(i=>Math.abs(normal[n+i]-flat[n+i])))
      if(delta>2)pixels++
      largest=Math.max(delta,largest)
    }
    return {pixels,largest}
  }finally{material.depthTest=true}
}
`,resolveDir:here,loader:'ts'},platform:'browser',bundle:true,format:'iife',write:false})
if(process.argv.includes('--capture')){
  await writeFile(resolve(output,'ground.js'),preview.outputFiles[0].text)
  await writeFile(resolve(output,'ground.html'),`<!doctype html><body><script src="ground.js"></script>
    <script>
      window.snap('burst','wave','ground')
      function paint(){window.redraw();requestAnimationFrame(paint)}
      paint()
    </script>`)
  process.exit(0)
}
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-unsafe-swiftshader']})
const problems=[]
try{
  const page=await browser.newPage({viewport:{width:840,height:540}})
  page.on('console',message=>{
    if(message.type()==='error'||message.text().includes('THREE.WebGLProgram'))problems.push(message.text())
  })
  page.on('pageerror',err=>problems.push(err.message))
  await page.addScriptTag({content:preview.outputFiles[0].text})
  const report=[]
  for(const spec of ['charge-wing-near','flight-wing-near','flight-wing-top','flight-wing-reverse','flight-crystal-near','flight-orb-near','flight-ring-near','impact-crystal-near','status-wing-near',
    ...Array.from({length:9},(_,i)=>'custom-'+i+'-near'), 'custom-1-top','custom-8-reverse',
    ...['bloom','wave','spiral','shards'].flatMap(shape=>['near','top','ground'].map(angle=>'burst-'+shape+'-'+angle))]){
    const {img,stats,gpu}=await page.evaluate(args=>window.snap(...args),spec.split('-'))
    if(spec==='burst-wave-ground'){
      stats.clipping=await page.evaluate(()=>window.clipCheck())
      if(stats.clipping.pixels)problems.push('贴地光晕深度裁切 '+JSON.stringify(stats.clipping))
    }
    await writeFile(resolve(output,spec+'.png'),Buffer.from(img.split(',')[1],'base64'))
    report.push({spec,...stats,gpu})
  }
  await writeFile(resolve(output,'review.json'),JSON.stringify({problems,report},null,2))
  if(problems.length)throw new Error(problems.join('; '))
  console.log(report)
}finally{await browser.close()}
