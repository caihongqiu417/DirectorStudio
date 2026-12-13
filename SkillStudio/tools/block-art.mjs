// 在 SkillStudio 下运行 node tools/block-art.mjs [卡片名 ...]。
// 单个 WebGL 上下文直接渲染 WebP 卡片，不依赖工作台、截图或临时图片。
import {build} from 'esbuild'
import {chromium} from 'playwright-core'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'

const root=fileURLToPath(new URL('../',import.meta.url))
const out=join(root,'public','blocks')
const editor=await build({stdin:{resolveDir:root,loader:'ts',contents:`
import * as T from 'three'
import {Effects,EffectLights} from './vfx/index.ts'
import {formLibrary} from './vfx/generator.ts'
import {createSkill} from './sdk/document.ts'
import {loadActor} from './motion/index.ts'
import {createRuntime} from './sdk/runtime.ts'
import {HeldProps} from './app/props.ts'

const scene=new T.Scene()
scene.background=new T.Color(0x111e32)
const renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true})
renderer.toneMapping=T.ACESFilmicToneMapping
renderer.setSize(272,160)
const camera=new T.OrthographicCamera(-1.7,1.7,1,-1,.01,60)
const fx=new Effects(),lights=new EffectLights()
scene.add(fx.root,lights.root)
const v=(x=0,y=0,z=0)=>new T.Vector3(x,y,z)
const start=v(0,1,-3),aim=v(0,0,3),center=v(0,1,0)
const skill=createSkill('造型','block')
const empty={contacts:[],shots:[],statuses:[]}
const specs={
  wing:['#56deff','#ffe39e',[.12,1.6,-1.1],1.42],
  orb:['#a774ff','#ffe6a9',[1.1,.81,1.2],1.52],
  ring:['#50e9c3','#ffd486',[.74,.61,1.68],1.18],
  crystal:['#72afff','#bbfbff',[-1.42,.71,.68],1.22],
  form0:['#fe6485','#ffe4a3',[.45,1.2,1.1],1.25],
  form1:['#78c3ff','#ffcf7b',[.18,1.64,-1.2],1.31],
  form5:['#ffaa49','#fdedd2',[.32,2,1.14],1.42],
  form6:['#fe71c8','#ffe29b',[.23,1.67,1.25],1.62],
}
const bursts={bloom:'#fe8499',wave:'#50f2c8',spiral:'#a67dff',shards:'#6abfff'}
const actions=['cast','gather','leap','sweep']
const paths=['arc','line','home','return','orbit']
const props=['staff','fan','blade']
window.catalog=[...Object.keys(specs),...Object.keys(bursts),...actions,...paths,...props]

// 由实际渲染三角面的机位空间范围选择取景。光晕保留自然衰减，不参与算框。
function frame(direction,padding,extra=[]){
  camera.position.set(...direction).normalize().multiplyScalar(12)
  camera.lookAt(0,0,0)
  camera.updateMatrixWorld()
  const box=new T.Box3(),pos=v()
  const include=p=>box.expandByPoint(pos.copy(p).applyMatrix4(camera.matrixWorldInverse))
  for(const p of extra)include(p)
  scene.updateMatrixWorld(true)
  scene.traverseVisible(mesh=>{
    if(!mesh.isMesh||mesh.name.endsWith('/spark'))return
    const g=mesh.geometry,idx=g.index
    const count=Math.min(g.drawRange.count,idx?idx.count:g.attributes.position.count)
    const p=v()
    for(let i=0;i<count;i++){
      mesh.getVertexPosition(idx?idx.getX(i):i,p)
      include(p.applyMatrix4(mesh.matrixWorld))
    }
  })
  const c=box.getCenter(v()),size=box.getSize(v())
  camera.position.add(v(c.x,c.y,0).applyQuaternion(camera.quaternion))
  camera.zoom=padding*Math.min(3.4/size.x,2/size.y)
  camera.updateProjectionMatrix()
}

function subject(key){
  const [color,accent,angle,time]=specs[key]
  const custom=key.startsWith('form')
  const form=custom?formLibrary[Number(key.slice(4))].form:undefined
  const shot={id:0,target:1,pos:center,progress:.7,trail:[start,center]}
  fx.sample({...skill,color,accent,form,shape:custom?'custom':key,tail:false,charge:false,size:.8,glow:1.31},
    {...empty,shots:[shot]},[],time,start,aim)
  frame(angle,.82)
}

function burst(key){
  const pos=v(0,.44,0)
  const contact={pos,target:-1,shot:1,time:1.4,immune:false}
  const look={impact:bursts[key],burst:key}
  fx.sample({...skill,area:1.02,size:.52,density:.6,glow:1.28,look},{...empty,contacts:[contact]},[],1.64,start,aim)
  frame([1.36,.88,1.18],.82)
}

// 挂点与动作全部来自工作台角色，在出手附近构图。腾空使用脚下平面提供高度参照。
const actorGroup=new T.Group()
const keyLight=new T.DirectionalLight(0xfff1cf,2.34)
keyLight.position.set(-2.1,3.8,3.7)
const rim=new T.DirectionalLight(0x83dfff,4.6)
rim.position.set(2.6,1.8,-4)
actorGroup.add(keyLight,rim,new T.HemisphereLight(0xfff4ff,0xc8bcee,1.48))
scene.add(actorGroup)
let mage,ground
const held=new HeldProps(scene)
const poses={
  cast:[.812,'right','#45dffc',[-1.52,.17,1.01],.28],
  gather:[.73,'center','#cc82ff',[-1.12,.13,1.25],.24],
  leap:[.82,'right','#82ffd1',[-1.13,.35,1.3],.18],
  sweep:[.876,'right','#ff8a4d',[-.32,.21,1.35],.26],
}
async function action(key){
  if(!mage){
    mage=await loadActor('mage')
    actorGroup.add(mage.root)
    ground=new T.Mesh(new T.RingGeometry(.507,.534,72),new T.MeshBasicMaterial({color:0x74cef8,transparent:true,opacity:.47,side:T.DoubleSide}))
    ground.rotateX(-Math.PI/2)
    actorGroup.add(ground)
  }
  mage.root.visible=true
  ground.visible=key==='leap'
  const [time,hand,color,angle,size]=poses[key]
  const pose={action:key,duration:1.7,release:.8,hand,power:1.23}
  const trace=[]
  for(let i=24;i>=0;i--){
    mage.sample({...pose,time:time-i*.009})
    const point=mage.point(hand)
    if(key==='sweep'){
      const radial=point.clone().sub(mage.point('chest')).setY(0).normalize()
      trace.push(point.addScaledVector(radial,.71))
    }
  }
  const p=mage.point(hand)
  const shot={id:0,target:1,pos:trace.at(-1),progress:.9,trail:trace}
  const shots=key==='sweep'?[shot]:[]
  fx.sample({...skill,hand,color,size,density:.48,body:false,tail:true,glow:1.37},
    {...empty,shots},[],time,p,aim)
  frame(angle,.92,[p.clone().addScaledVector(v(0,1,0),size)])
}

// 复用正常挂点更新后单独展示物件。--grip 模式保留整个人物，便于复核左右手与宝石中心。
async function prop(key,grip){
  await action('cast')
  ground.visible=false
  mage.root.visible=!!grip
  const time=.81,hand=grip||'right'
  mage.sample({action:'cast',duration:1.7,release:.8,time,hand,power:1})
  const s={...skill,hand,prop:key}
  held.update(mage,s,time)
  const point=held.point(mage,s,time)
  const actual=held.root.getObjectByName('Held/'+key).getObjectByName('Prop/spark').getWorldPosition(v())
  if(actual.distanceTo(point)>1e-6)throw Error('持物挂点与光心不一致')
  fx.sample({...skill,charge:false},empty,[],time,point,aim)
  if(grip)frame([hand==='right'?-1.4:1.4,.35,1.45],.89)
  else{
    held.root.quaternion.setFromEuler(new T.Euler(-.04,key==='fan'?-.34:.14,key==='fan'?-.21:-.97))
    frame([.21,.15,1.46],.85)
  }
}

// 用 SDK 计算实际轨迹，包括跟随移动目标、去程、回程及绕身运动。
let runtime
const marker=new T.Group()
for(const [inner,outer,color] of [[0,.054,0xffe9ab],[.165,.187,0x92eed8],[.248,.27,0xffd497]]){
  const ring=new T.RingGeometry(inner,outer,48)
  marker.add(new T.Mesh(ring,new T.MeshBasicMaterial({color,toneMapped:false,side:T.DoubleSide})))
}
scene.add(marker)
async function path(key){
  if(!runtime)runtime=await createRuntime()
  const home=key==='home',orbit=key==='orbit'
  const color={arc:'#50caff',line:'#fdaf57',home:'#5bffca',return:'#e38cff',orbit:'#a5b6ff'}[key]
  const age={arc:.94,line:.96,home:1.24,return:1.71,orbit:1.92}[key]
  const angle={arc:[-.18,.22,1],line:[.29,.73,1.5],home:[.37,2.2,1.37],return:[0,2.31,.71],orbit:[0,.91,1.56]}[key]
  const s={...skill,path:key,count:1,trail:orbit?1.55:2,charge:false,impact:false,status:false,
    target:home?'enemy':orbit?'self':'ground',effect:'none',color,size:.58,glow:1.76,density:1.26,
    speed:home?2.6:5,shape:'crystal',bend:key==='arc'?.2:1.47,lift:key==='arc'?1.84:.46}
  const p=orbit?v(0,.91,0):v(-2.5,1.01,0)
  const end=v(2.6,0,0)
  const caster={id:1,team:0,pos:v(p.x,0,0),velocity:v(),radius:.31,height:1.71,immune:false}
  const actors=home?[caster,{...caster,id:2,team:1,pos:v(1.46,0,-1.24),velocity:v(0,0,1.55)}]:[caster]
  const sample=runtime.sample(s,actors,s.release+age,p,end)
  if(!sample.shots[0])throw Error('所选时间未采到活跃轨迹 '+key)
  fx.sample(s,sample,actors,s.release+age,p,end)
  if(home){
    marker.position.copy(sample.motion[1].pos)
    marker.position.y+=actors[1].height*.55
    marker.quaternion.setFromUnitVectors(v(0,0,1),v(...angle).normalize())
  }
  frame(angle,.88)
}

window.renderBlock=async (key,grip)=>{
  actorGroup.visible=actions.includes(key)||props.includes(key)
  held.root.visible=false
  marker.visible=key==='home'
  if(specs[key])subject(key)
  else if(bursts[key])burst(key)
  else if(actions.includes(key))await action(key)
  else if(paths.includes(key))await path(key)
  else if(props.includes(key))await prop(key,grip)
  else throw Error('未知卡片 '+key)
  lights.sample(fx)
  renderer.render(scene,camera)
  return renderer.domElement.toDataURL('image/webp',.97)
}
`},platform:'browser',format:'iife',bundle:true,write:false})
await mkdir(out,{recursive:true})
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--use-angle=d3d11']})
try{
  const page=await browser.newPage()
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  await page.route('http://blocks.local/**',async route=>{
    const path=new URL(route.request().url()).pathname
    if(path==='/')return route.fulfill({body:'<!doctype html><body></body>',contentType:'text/html'})
    if(path==='/actors/mage.glb')return route.fulfill({body:await readFile(join(root,'public','actors','mage.glb')),contentType:'model/gltf-binary'})
    if(path==='/runtime.wasm')return route.fulfill({body:await readFile(join(root,'public','runtime.wasm')),contentType:'application/wasm'})
    return route.fulfill({status:204})
  })
  await page.goto('http://blocks.local/')
  await page.addScriptTag({content:editor.outputFiles[0].text})
  const catalog=await page.evaluate(()=>window.catalog)
  const test=process.argv[2]==='--grip'
  for(const key of test?['staff','fan','blade']:process.argv.length>2?process.argv.slice(2):catalog){
    if(!catalog.includes(key))throw Error('未收录 '+key)
    if(test){
      for(const hand of ['left','right']){
        const url=await page.evaluate(({key,hand})=>window.renderBlock(key,hand),{key,hand})
        if(errors.length)throw Error(errors.join(' / '))
        console.log(url)
      }
      continue
    }
    const url=await page.evaluate(async key=>{
      const url=await window.renderBlock(key)
      const proof=new Image()
      proof.src=url
      await proof.decode()
      if(proof.naturalWidth!==272||proof.naturalHeight!==160)throw Error('卡片尺寸不正确 '+key)
      return url
    },key)
    if(!url.startsWith('data:image/webp;base64,')||errors.length)throw Error('绘制失败 '+errors.join(' / '))
    const bytes=Buffer.from(url.split(',')[1],'base64')
    await writeFile(join(out,key+'.webp'),bytes)
    console.log(key,bytes.length)
  }
}finally{await browser.close()}
