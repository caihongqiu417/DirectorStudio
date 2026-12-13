// Standalone browser export smoke test. Does not overwrite the shared web build.
import {build} from 'esbuild'
import {mkdir,writeFile,readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {strict as assert} from 'node:assert'
import {createHash} from 'node:crypto'
import {unzipSync,strFromU8} from 'fflate'
import {start,base,reports} from './driver.mjs'

const out=join(reports,'exchange')
await mkdir(join(out,'Models'),{recursive:true})
const result=await build({write:false,bundle:true,format:'esm',target:'es2022',stdin:{resolveDir:process.cwd(),contents:
  "import {exportExchange} from './renderer/exchange.ts'; import {nodeSchema,blank} from './sdk/model.ts';"+
  "window.testExport=async source=>{const world={...blank('跨引擎布局',17,'test'),...source};"+
  "world.nodes=source.nodes.map(n=>nodeSchema.parse({name:n.id,...n}));"+
  "const markers=[{id:'a',path:'street',t:.1,tags:['entry']},{id:'b',path:'street',t:.9,tags:['exit']}];"+
  "const blob=await exportExchange(world,new Map(),{worldId:world.id,markers});const a=document.createElement('a');"+
  "a.href=URL.createObjectURL(blob);a.download='exchange.zip';a.click()}",
}})
const source={
  terrain:{span:32,form:'plane',cover:.01},
  nodes:[
    {id:'cottage',group:'courtyard',position:[-8,0,1],rotation:[0,26,0],body:{kind:'building',roof:'hip',entry:'through',floors:2}},
    {id:'wood',position:[6,0,2],body:{kind:'prop',asset:'pine',variant:1,height:5}},
    {id:'other',position:[7,0,-6],body:{kind:'prop',asset:'pine',variant:1,height:3}},
    {id:'stone',position:[-4,0,-12],rotation:[12,23,34],scale:[1.1,1.2,.9],body:{kind:'shape',surface:'stone'}},
    {id:'street',position:[1,0,0],rotation:[0,4,0],body:{kind:'path',points:[[0,-15],[0,15]],width:3}},
    {id:'lamp',position:[5,1,0],body:{kind:'light',type:'spot'}},
    {id:'paint',body:{kind:'patch',area:[[-14,0],[-14,12],[-5,12]],mode:'paint',surface:'sand'}},
    {id:'vase',anchor:{path:'street',t:.73,side:2.5},body:{kind:'prop',asset:'vase'}},
    {id:'pool',body:{kind:'patch',area:[[9,8],[13,12],[10,14]],mode:'water',amount:.2}},
    {id:'hidden',visible:false,body:{kind:'shape'}},
  ]
}
const {browser,page,errors}=await start()
try {
  await page.route(base+'/exchange-test.html',route=>route.fulfill({contentType:'text/html',body:'<meta charset="utf-8">'}))
  await page.goto(base+'/exchange-test.html')
  await page.addScriptTag({type:'module',content:result.outputFiles[0].text})
  await page.waitForFunction(()=>!!window.testExport)
  const dl=page.waitForEvent('download',{timeout:180000})
  await page.evaluate(s=>window.testExport(s),source)
  const zip=join(out,'exchange.zip')
  await (await dl).saveAs(zip)
  assert.deepEqual(errors,[])
  const files=unzipSync(await readFile(zip))
  const manifest=JSON.parse(strFromU8(files['manifest.json']))
  const {nodes,meshes}=manifest
  assert.equal(nodes.length,source.nodes.length+1)
  const get=id=>nodes.find(n=>n.id===id)
  assert(!get('hidden'))
  assert.equal(get('wood').mesh,get('other').mesh)
  assert(Math.abs(get('wood').scale[1]/get('other').scale[1]-5/3)<1e-6)
  assert.deepEqual(get('street').translation,[1,0,0])
  assert.equal(get('lamp').light.type,'spot')
  assert.equal(get('street').collision,'floor')
  assert.equal(get('paint').mesh,undefined)
  const sha=b=>createHash('sha256').update(b).digest('hex')
  assert.equal(manifest.markers.length,2)
  assert(Math.abs(Math.hypot(...manifest.markers[0].translation.map((x,i)=>x-manifest.markers[1].translation[i]))-24)<.001)
  assert(manifest.obstacles.filter(o=>o.id==='cottage').length>1)
  for(const name of ['world','credits','navigation']){
    const data=files[name+'.json']
    assert.equal(sha(data),manifest[name+'SHA256'])
    await writeFile(join(out,name+'.json'),data)
  }
  for(const m of meshes){
    const name='Models/'+m.hash+'.glb'
    const bytes=files[name]
    assert.equal(sha(bytes),m.hash)
    const view=new DataView(bytes.buffer,bytes.byteOffset)
    const doc=JSON.parse(strFromU8(bytes.subarray(20,20+view.getUint32(12,true))))
    assert.equal(doc.meshes.length,1)
    assert.equal(doc.nodes.length,1)
    for(const p of doc.meshes[0].primitives){
      assert('NORMAL' in p.attributes)
      assert('POSITION' in p.attributes)
    }
    if(m.hash===get('cottage').mesh){
      assert(doc.materials.some(mat=>mat.normalTexture&&mat.pbrMetallicRoughness?.metallicRoughnessTexture))
    }
    if(m.hash===get('@terrain').mesh){
      assert.equal(m.min[0],-16)
      assert.equal(m.max[2],16)
      assert(doc.materials[0].pbrMetallicRoughness.baseColorTexture)
    }
    await writeFile(join(out,name),bytes)
  }
  await writeFile(join(out,'manifest.json'),files['manifest.json'])
  console.log('EXCHANGE_OK',nodes.length,meshes.length,meshes.reduce((s,m)=>s+m.bytes,0),out)
}finally{await browser.close()}
