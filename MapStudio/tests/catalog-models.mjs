/** Exercise the actual GLTFLoader, including embedded textures, in Chrome.
 * Captures raw source kits and two isolated variants for visual inspection. */
import {build} from 'esbuild'
import {readFile,writeFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {start,reports} from './driver.mjs'
const ids=['bag','hydrant','condenser','wood','lamp','books','pipes']
const credits=JSON.parse(await readFile('data/credits.json','utf8'))
const source=await Promise.all(ids.map(async id=>{
  const c=credits.find(x=>x.kind==='models'&&x.id===id)
  const bytes=await readFile('data/models/'+id+'.glb')
  const hash=createHash('sha256').update(bytes).digest('hex')
  assert.equal(hash,c.sha256['models/'+id+'.glb'])
  const json=JSON.parse(bytes.toString('utf8',20,20+bytes.readUInt32LE(12)))
  return {id,source:c.source,license:c.license,hash,nodes:json.nodes.map(n=>n.name)}
}))
const js=(await build({stdin:{resolveDir:process.cwd(),contents:`
import * as T from 'three'
import {Models} from './renderer/library.ts'
import {blank,compile} from './sdk/index.ts'
window.measure=async ids=>{
  const models=new Models({value:0}),site=compile(blank()),media=new Map(),results=[]
  const renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true})
  renderer.setSize(380,210)
  renderer.setClearColor(0x273039)
  document.body.style.cssText='margin:0;display:grid;grid-template-columns:repeat(3,380px);background:#181d23;color:white;gap:1px;font:16px sans-serif'
  for(const id of ids)for(const variant of ['source',0,1]){
    const item=site.library.get(id),model=await models.get(site,media,id,variant)
    const scene=new T.Scene()
    const box=new T.Box3()
    let radius=0,supportVertices=0
    for(const part of model.parts){
      const mesh=new T.Mesh(part.geometry,part.material)
      scene.add(mesh)
      box.expandByObject(mesh,true)
      const p=part.geometry.attributes.position
      for(let i=0;i<p.count;i++){
        radius=Math.max(radius,Math.hypot(p.getX(i),p.getZ(i)))
        if(Math.abs(p.getY(i))<.0001)supportVertices++
      }
    }
    const size=box.getSize(new T.Vector3()),center=box.getCenter(new T.Vector3())
    const distance=Math.max(size.y,size.x*.6,size.z)
    const camera=new T.PerspectiveCamera(35,380/210,.01,1000)
    camera.position.copy(center).addScaledVector(new T.Vector3(.68,.66,2.1),distance)
    camera.lookAt(center)
    const key=new T.DirectionalLight(0xfff1db,2.3)
    key.position.set(2,5,4)
    scene.add(key,new T.HemisphereLight(0xffffff,0xc5d9ff,1.9))
    renderer.render(scene,camera)
    const card=document.createElement('div'),image=document.createElement('img')
    image.src=renderer.domElement.toDataURL()
    await image.decode()
    card.append(image,id+'  /  '+variant+'  ·  '+model.parts.length+' parts')
    document.body.append(card)
    results.push({id,variant,group:variant==='source'?null:item.variants[variant],parts:model.parts.length,
      expected:item.height,size:size.toArray(),radius,limit:item.radius,minY:box.min.y,maxY:box.max.y,supportVertices,x:center.x,z:center.z})
  }
  renderer.dispose()
  await models.dispose()
  return results
}
`},bundle:true,write:false})).outputFiles[0].text
const {browser,page,errors}=await start(1142,1620)
try{
  await page.route('**/*',async route=>{
    const p=new URL(route.request().url()).pathname
    if(p==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><body></body>'})
    if(!ids.some(id=>p==='/data/models/'+id+'.glb'))return route.abort()
    await route.fulfill({path:'.'+p,contentType:'model/gltf-binary'})
  })
  await page.goto('http://127.0.0.1/')
  await page.addScriptTag({content:js})
  const results=await page.evaluate(ids=>window.measure(ids),ids)
  await page.screenshot({path:join(reports,'catalog.jpg'),quality:94,fullPage:true})
  await writeFile(join(reports,'catalog.json'),JSON.stringify({source,results},null,2))
  assert.deepEqual(errors,[])
  for(const r of results){
    assert.ok(r.supportVertices>0&&Math.abs(r.x)<1e-5&&Math.abs(r.z)<1e-5)
    if(r.id==='condenser')assert.ok(r.minY<-.31&&r.minY>-.33&&r.supportVertices>=16)
    else assert.ok(Math.abs(r.minY)<1e-5)
    assert.ok(Math.abs(r.maxY-r.expected)<1e-5)
    if(r.group){
      assert.ok(r.radius<r.limit+1e-5,r.id+' insufficient footprint')
      assert.equal(r.group.length,({bag:4,hydrant:5})[r.id]??1)
      assert.ok(r.parts>=r.group.length)
    }
  }
  console.log('Verified',results.length,'catalogue prototypes')
}finally{await browser.close()}
