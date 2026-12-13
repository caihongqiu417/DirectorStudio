/** Render real editor passes at a fixed time. Compare only runs that share
 * the same lighting, camera, terrain and browser. No saved editor is opened. */
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {join,basename} from 'node:path'
import {readFile,writeFile} from 'node:fs/promises'
import {reports,start} from './driver.mjs'

const folder=process.env.CANOPY_FIXED_RENDERER
const freeze={name:'fixed-light-and-terrain',setup(m){
  m.onLoad({filter:/[\\/]renderer[\\/].*\.ts$/},async({path})=>{
    if(basename(path)==='library.ts')return
    return {contents:await readFile(join(folder,basename(path)),'utf8'),loader:'ts'}
  })
}}
const js=(await build({stdin:{resolveDir:process.cwd(),contents:`
import * as T from 'three'
import {compile,readWorld} from './sdk/index.ts'
import {buildView,Cache} from './renderer/set.ts'
import {Film} from './renderer/light.ts'
import {surfaceSampler} from './renderer/surfaces.ts'
const W=960,H=540,cache=new Cache(),film=new Film()
cache.clock.value=1.375
const gl=new T.WebGLRenderer({preserveDrawingBuffer:true})
gl.setSize(W,H)
gl.shadowMap.enabled=true
gl.shadowMap.type=T.PCFShadowMap
gl.toneMapping=T.ACESFilmicToneMapping
const c=document.createElement('canvas')
c.width=W;c.height=H
const ctx=c.getContext('2d',{willReadFrequently:true})
const snapshot=()=>{
  ctx.drawImage(gl.domElement,0,0)
  return ctx.getImageData(0,0,W,H).data
}
const hash=async data=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),v=>v.toString(16).padStart(2,'0')).join('')
function stats(pixels,accept){
  const rgb=[0,0,0],l=[],chroma=[]
  for(let i=0;i<pixels.length;i+=4){
    if(!accept(i))continue
    const r=pixels[i],g=pixels[i+1],b=pixels[i+2]
    rgb[0]+=r;rgb[1]+=g;rgb[2]+=b
    l.push(.2126*r+.7152*g+.0722*b)
    chroma.push(Math.max(r,g,b)-Math.min(r,g,b))
  }
  if(!l.length)throw Error('No object samples')
  l.sort((a,b)=>a-b)
  return {n:l.length,rgb:rgb.map(x=>Math.round(x/l.length)),l:[.1,.5,.9,1].map(q=>+l[Math.floor((l.length-1)*q)].toFixed(1)),
    chroma:+(chroma.reduce((a,b)=>a+b,0)/l.length).toFixed(1)}
}
const textures={}
async function inspect(use){
  const id=use.node.body.asset
  if(textures[id])return
  const {map,color}=use.model.parts.find(p=>p.material.name==='leaf').material
  const im=map.image
  if(im.decode)await im.decode()
  const t=document.createElement('canvas')
  t.width=im.width;t.height=im.height
  const g=t.getContext('2d')
  g.drawImage(im,0,0)
  const raw=g.getImageData(0,0,t.width,t.height).data
  textures[id]={sRGB:map.colorSpace,premultiplied:map.premultiplyAlpha,material:color.getHexString(),...stats(raw,i=>raw[i+3]>=240)}
}
const cam=new T.PerspectiveCamera(45,W/H,.08,1800)
window.sample=async({season,lowlands})=>{
  const assets=lowlands?['oak','maple','birch','maple','birch','oak']:['cedar','pine','blossom','willow','pine','cedar']
  const world=readWorld({id:'grove',sky:{season,azimuth:12,hour:lowlands?16.7:10,wind:.21,cloud:.12,haze:.13},
    terrain:lowlands?{span:48}:{span:165,form:'hills',relief:4,profile:'weathered'},
    nodes:assets.map((asset,i)=>({id:'t'+i,name:asset,position:[(i%3-1)*5.5,0,(i<3?-3.2:3.2)+(i%2-.5)*1.35],
      rotation:[0,53*i,0],body:{kind:'prop',variant:i%3,asset}}))})
  const view=await buildView(compile(world),cache,new Map())
  const sampler=surfaceSampler(gl,view)
  const results=[]
  for(const use of view.models)await inspect(use)
  const ground=view.site.ground.height([0,0])
  for(const side of [1,-1]){
    cam.position.set(side*3.4,ground+(lowlands?1.72:4.3),side*(lowlands?14.6:19))
    cam.lookAt(0,ground+(lowlands?4:5.3),0)
    const sample=sampler.capture(cam,W,H,cache.clock.value)
    const object=i=>sample.id[i]>=3
    const id=await hash(sample.id),depth=await hash(sample.depth),normal=await hash(sample.normal)
    view.setPass('block')
    film.render(gl,view.scene,cam,view.lighting,false)
    const block=await hash(snapshot())
    view.setPass('beauty')
    film.render(gl,view.scene,cam,view.lighting,true)
    const pixels=snapshot()
    const jpg=c.toDataURL('image/jpeg',.94).split(',')[1]
    results.push({name:season+'-'+(side===1?'front':'back'),id,depth,normal,block,jpg,
      eye:cam.position.toArray(),pixels:stats(pixels,object)})
  }
  // Black-room check. Disable every light, environment, atmospheric and
  // grading contribution. No leaf should have an independent light source.
  view.scene.traverse(o=>{if(o.isLight)o.visible=false})
  view.scene.background=new T.Color(0)
  view.scene.environment=null;view.scene.fog=null
  gl.render(view.scene,cam)
  const dark=stats(snapshot(),()=>true).l.at(-1)
  sampler.dispose();view.dispose()
  return {results,textures,dark}
}
`},plugins:folder?[freeze]:[],bundle:true,write:false})).outputFiles[0].text
const {browser,page,errors}=await start(960,540)
const frames=[]
try{
  await page.route('**/*',async r=>{
    const p=new URL(r.request().url()).pathname
    if(p==='/')return r.fulfill({contentType:'text/html',body:'<!doctype html><body></body>'})
    if(p.startsWith('/data/'))return r.fulfill({path:'.'+p})
    return r.abort()
  })
  await page.goto('http://127.0.0.1/')
  await page.addScriptTag({content:js})
  let textures={}
  for(const season of ['summer','autumn','spring','winter']){
    const reply=await page.evaluate(a=>window.sample(a),{season,lowlands:season==='summer'||season==='autumn'})
    textures=reply.textures
    for(const {jpg,...row} of reply.results){
      await writeFile(join(reports,row.name+'.jpg'),Buffer.from(jpg,'base64'))
      frames.push({...row,dark:reply.dark})
      console.log(row.name,row.pixels,'dark max',reply.dark)
    }
  }
  await writeFile(join(reports,'frames.json'),JSON.stringify({frames,textures,errors},null,2))
  assert.deepEqual(errors,[])
  if(process.env.CANOPY_COMPARE){
    const base=JSON.parse(await readFile(process.env.CANOPY_COMPARE,'utf8'))
    assert.equal(base.frames.length,frames.length)
    for(const [i,f] of frames.entries()){
      for(const k of ['name','block','id','depth','normal'])assert.equal(f[k],base.frames[i][k],f.name+' '+k)
      assert.equal(f.dark,0)
    }
  }
}finally{await browser.close()}
