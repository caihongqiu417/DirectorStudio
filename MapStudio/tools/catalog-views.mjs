/** node tools/catalog-views.mjs --out path/to/fresh-directory
 * Offline browser harness. Only the in-memory module and locally verified
 * GLBs are available to the page. No server, inference, or dist output. */
import {build} from 'esbuild'
import assert from 'node:assert/strict'
import {mkdir,readFile,readdir,writeFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {dirname,join,resolve} from 'node:path'
import {parseArgs} from 'node:util'

const {values:{out}}=parseArgs({options:{out:{type:'string'}}})
assert.ok(out?.trim(),'--out must specify a fresh directory')
const dir=resolve(out)
await mkdir(dirname(dir),{recursive:true})
await mkdir(dir)
process.env.MAP_REPORTS=dir
const {start}=await import('../tests/driver.mjs')
const save=(name,data)=>writeFile(join(dir,name),data,{flag:'wx'})
const sha=data=>createHash('sha256').update(data).digest('hex')
const credits=JSON.parse(await readFile('data/credits.json','utf8'))
const inputs=new Map()
for(const filename of (await readdir('data/models')).filter(n=>n.endsWith('.glb')).sort()){
  const id=filename.slice(0,-4),path='models/'+filename
  assert.match(id,/^[a-zA-Z0-9_-]+$/)
  const source=await readFile('data/'+path),sha256=sha(source)
  const credit=credits.find(c=>c.id===id&&c.kind==='models')
  assert.equal(sha256,credit?.sha256[path],filename+' source changed')
  inputs.set(id,{source,sha256})
}

// The same camera, crop and PNG code runs for built-ins and private uploads.
// Validate the encoded files after decoding the PNG, independently of the
// renderer's supersampled working buffer.
const bundle=await build({bundle:true,write:false,stdin:{resolveDir:process.cwd(),contents:`
import * as T from 'three'
import {Models} from './renderer/library.ts'
import {catalogAngles} from './renderer/catalog-views.ts'
import {renderCatalogViews} from './renderer/thumbnail.ts'
import {blank,compile} from './sdk/index.ts'
const site=compile(blank()),gl=new T.WebGLRenderer({alpha:true,powerPreference:'low-power'})
const context=gl.getContext(),info=context.getExtension('WEBGL_debug_renderer_info')
gl.setClearColor(0x156238,.72)
const bg=gl.getClearColor(new T.Color())
window.inventory={
  gpu:info?context.getParameter(info.UNMASKED_RENDERER_WEBGL):null,angles:catalogAngles,
  rows:[...site.library.values()].filter(i=>i.source==='scan').map(i=>({id:i.id,count:i.variants?.length??1})),
}
const canvas=document.createElement('canvas')
canvas.width=canvas.height=224
const ctx=canvas.getContext('2d',{willReadFrequently:true})
async function check(url){
  const image=new Image()
  image.src=url
  await image.decode()
  if(image.width!==224||image.height!==224)throw Error('PNG dimensions')
  ctx.clearRect(0,0,224,224);ctx.drawImage(image,0,0)
  const {data}=ctx.getImageData(0,0,224,224)
  let l=224,r=-1,t=224,b=-1,visible=0
  for(let y=0;y<224;y++)for(let x=0;x<224;x++)if(data[(y*224+x)*4+3]){
    l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y);visible++
  }
  if(!visible||Math.min(l,t,223-r,223-b)<1)throw Error('Empty or clipped PNG')
  return {box:[l,t,r,b],visible,fill:Math.max(r-l+1,b-t+1)/224}
}
window.release=async()=>{await window.models?.dispose();window.models=undefined}
window.photo=async(id,variant)=>{
  if(!variant)window.models=new Models({value:0})
  const view={active:{site},gl,cache:{models:window.models}}
  const urls=await renderCatalogViews(view,new Map(),id,variant)
  if(gl.getRenderTarget()||gl.getClearAlpha()!==.72||!gl.getClearColor(new T.Color()).equals(bg))throw Error('Renderer state changed')
  const result=[]
  for(const url of urls)result.push({url,...await check(url)})
  return result
}
window.stopGPU=()=>gl.dispose()
`}})
const started=performance.now(),items=[],checks=[]
const {page,browser,errors}=await start(320,320)
try{
  await page.route('**/*',route=>{
    const url=new URL(route.request().url())
    if(url.origin!=='http://127.0.0.1')return route.abort()
    if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><body></body>'})
    const id=/^\/data\/models\/([a-zA-Z0-9_-]+)\.glb$/.exec(url.pathname)?.[1]
    const file=inputs.get(id)
    return file?route.fulfill({contentType:'model/gltf-binary',body:file.source}):route.abort()
  })
  await page.goto('http://127.0.0.1/')
  await page.addScriptTag({content:bundle.outputFiles[0].text})
  const {rows,gpu,angles}=await page.evaluate(()=>window.inventory)
  assert.deepEqual(rows.map(r=>r.id).sort(),[...inputs.keys()])
  console.log('Catalog',gpu,rows.length,'sources',rows.reduce((n,r)=>n+r.count,0),'variants')
  const distinct=new Set()
  for(const {id,count} of rows){
    const {sha256}=inputs.get(id)
    for(let variant=0;variant<count;variant++){
      const images=await page.evaluate(([id,v])=>window.photo(id,v),[id,variant])
      assert.equal(images.length,4)
      const files=[]
      for(const [i,{url,...metric}] of images.entries()){
        const file=id+'-'+variant+'-'+i+'.png'
        assert.ok(!distinct.has(file))
        distinct.add(file)
        assert.ok(url.startsWith('data:image/png;base64,'))
        const png=Buffer.from(url.split(',')[1],'base64')
        await save(file,png)
        files.push(file)
        checks.push({file,...metric,sha256:sha(png)})
      }
      items.push({id,variant,files,sha256})
    }
    await page.evaluate(()=>window.release())
    console.log(id,count,items.length,'variants rendered')
  }
  await page.evaluate(()=>window.stopGPU())
  assert.deepEqual(errors,[])
  const fills=checks.map(c=>c.fill)
  const stats={gpu,browser:browser.version(),seconds:(performance.now()-started)/1000,angles,
    assets:rows.length,variants:items.length,images:checks.length,
    fill:{min:Math.min(...fills),mean:fills.reduce((a,b)=>a+b,0)/fills.length,max:Math.max(...fills)},
    border:Math.min(...checks.map(({box:[l,t,r,b]})=>Math.min(l,t,223-r,223-b)))}
  await save('coverage.json',JSON.stringify({...stats,checks},null,2))
  await save('items.json',JSON.stringify(items,null,2))
  console.log(dir,stats)
}finally{await browser.close()}
