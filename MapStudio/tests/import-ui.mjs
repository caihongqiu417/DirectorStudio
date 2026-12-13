/** A fresh browser profile and an ephemeral copy of the local gateway.
 * Bundle the current sources in memory so a running editor is never replaced. */
import {build} from 'esbuild'
import {fork} from 'node:child_process'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {readFile,writeFile} from 'node:fs/promises'
import {join,basename} from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {unzipSync,strFromU8} from 'fflate'
import {Mesh,MeshStandardMaterial,CylinderGeometry} from 'three'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
import {start,reports,base} from './driver.mjs'

// Procedural test double for the asset provider. This is not neural inference.
// The supplied description affects the material. No cloud credentials needed.
globalThis.FileReader=class {
  async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend?.()}
}
async function generate(text){
  const color=createHash('sha256').update(text).digest().readUIntBE(0,3)
  const mesh=new Mesh(new CylinderGeometry(.4,.55,.65,16),new MeshStandardMaterial({color}))
  const bytes=await new GLTFExporter().parseAsync(mesh,{binary:true})
  return Buffer.from(bytes)
}
const output=await build({entryPoints:{index:'app/index.tsx','traversal-worker':'app/traversal-worker.ts'},
  outdir:'unused',bundle:true,write:false,format:'esm',target:'es2022',define:{'process.env.NODE_ENV':'"production"'}})
const bundled=new Map(output.outputFiles.map(file=>[basename(file.path),file.contents]))
const imageSearch=process.env.IMPORT_VISION==='1'
if(imageSearch){
  assert.equal(new URL(base).hostname,'127.0.0.1')
  const status=await (await fetch(base+'/api/status',{redirect:'error'})).json()
  assert.ok(status.local&&status.vision&&status.provider==='llama.cpp')
}
const calls=[],proof={}
const endpoint=createServer(async (req,res)=>{
  try{
    const chunks=[]
    for await(const chunk of req)chunks.push(chunk)
    const {description,image}=JSON.parse(Buffer.concat(chunks))
    calls.push({method:req.method,description,attached:!!image})
    const bytes=await generate(description)
    res.writeHead(200,{'Content-Type':'model/gltf-binary'}).end(bytes)
  }catch(e){res.writeHead(400).end(String(e))}
})
endpoint.listen(0,'127.0.0.1')
await once(endpoint,'listening')
const env={...process.env,ZAOJING_PORT:'0',ZAOJING_ASSET_URL:'http://127.0.0.1:'+endpoint.address().port}
for(const key of ['ZAOJING_ASSET_KEY','ZAOJING_CHAT_KEY','ZAOJING_CHAT_URL'])delete env[key]
const service=fork('server/start.mjs',[],{windowsHide:true,env})
const [{url:serviceUrl}]=await once(service,'message')
const {browser,page,snap,errors}=await start(1520,932)
const button=name=>page.getByRole('button',{name,exact:true}).first()
const click=async name=>button(name).click()
const ready=()=>page.locator('[data-ready=true]').waitFor({timeout:90000})
const review=async()=>{await page.locator('[data-review]').waitFor({timeout:90000});await ready()}
const approve=async()=>{await review();await click('确认写入');await page.locator('[data-review]').waitFor({state:'hidden'});await ready()}
const choose=async(name,file)=>{
  const [dialog]=await Promise.all([page.waitForEvent('filechooser'),click(name)])
  await dialog.setFiles(file)
}
const archive=async name=>{
  const [download]=await Promise.all([page.waitForEvent('download'),click('保存工程 Ctrl+S')])
  const path=join(reports,name+'.zaojing')
  await download.saveAs(path)
  const files=unzipSync(await readFile(path))
  const world=JSON.parse(strFromU8(files['world.json']))
  return {files,world,path}
}
const canvas=page.getByLabel('模型旋转预览')
const modelReady=async()=>{await canvas.waitFor({timeout:60000});await ready();await page.waitForTimeout(400)}
const label=s=>page.locator('dialog').getByLabel(s,{exact:true}).first()
// Exercise the app's ClipboardEvent FileList path without changing the user's
// OS clipboard. File picker, model orbit, keyboard and review controls use UI.
const paste=async(path,type)=>page.evaluate(({data,name,type})=>{
  const transfer=new DataTransfer()
  transfer.items.add(new File([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],name,{type}))
  window.dispatchEvent(new ClipboardEvent('paste',{clipboardData:transfer,bubbles:true,cancelable:true}))
},{data:(await readFile(path)).toString('base64'),name:basename(path),type})
try{
  const url=service.connected&&service.exitCode===null?serviceUrl:undefined
  assert.ok(url)
  await page.route('**/*',async route=>{
    const request=route.request(),u=new URL(request.url())
    if(u.origin!==new URL(url).origin)return route.abort()
    if(u.pathname==='/api/chat'){
      if(!imageSearch)throw Error('意外的模型请求')
      const reply=await fetch(base+'/api/chat',{method:'POST',redirect:'error',headers:{Origin:base,'Content-Type':'application/json'},body:request.postData()})
      const payload=await reply.json()
      proof.vision=payload
      return route.fulfill({json:payload,status:reply.status})
    }
    const name=u.pathname.slice(1)
    if(bundled.has(name))return route.fulfill({body:Buffer.from(bundled.get(name)),contentType:name.endsWith('.js')?'text/javascript':'text/css'})
    if(!name)return route.fulfill({path:'app/index.html',contentType:'text/html'})
    return route.continue()
  })
  await page.goto(url)
  await ready()
  await click('素材库')
  const search=page.getByPlaceholder(/找素材/)
  await search.fill('Vintage Suitcase')
  await page.locator('.gallery button').getByText('旅行箱').waitFor()
  await search.press('Control+a')
  await search.press('Backspace')
  if(imageSearch){
    const input=process.env.IMPORT_IMAGE
    assert.ok(input,'设置 IMPORT_IMAGE 指向本机已知的消防栓示例图。')
    await choose('本机以图查找',input)
    await page.locator('.modelMatch').waitFor({timeout:140000})
    await ready()
    await page.locator('.gallery button').getByText('消防栓').waitFor({timeout:10000})
    await page.waitForTimeout(400)
    await snap('lookup')
    await writeFile(join(reports,'vision.json'),JSON.stringify(proof.vision,null,2))
    await click('取消以图查找')
  }
  await choose('导入 GLB','data/models/chest.glb')
  await modelReady()
  const frame=await canvas.boundingBox()
  await snap('front')
  await page.mouse.move(frame.x+frame.width*.75,frame.y+frame.height*.52)
  await page.mouse.down()
  await page.mouse.move(frame.x+frame.width*.25,frame.y+frame.height*.52,{steps:22})
  await page.mouse.up()
  await snap('back')
  await click('取消导入')
  await paste('data/models/chest.glb','model/gltf-binary')
  await modelReady()
  const credits=JSON.parse(await readFile('data/credits.json','utf8'))
  const credit=credits.find(c=>c.id==='chest'&&c.kind==='models')
  const fill=async()=>{
    await label('名称').fill('驿站货箱')
    await label('高度（米）').fill('0.8')
    await label('来源').fill(credit.source)
    await label('使用许可').fill(credit.license)
    await label('检索标签').fill('转运，铁锁')
    await click('预览导入')
    await review()
  }
  await fill()
  await snap('preview')
  assert.ok(await button('保存工程 Ctrl+S').isDisabled())
  assert.equal(await page.locator('[data-rev]').getAttribute('data-rev'),'0')
  await click('对照原版')
  await ready()
  await click('返回预览')
  await ready()
  await click('放弃预览')
  await page.locator('[data-review]').waitFor({state:'hidden'})
  await ready()
  const draft=await archive('before')
  assert.equal(draft.world.assets.length,0)
  assert.deepEqual(Object.keys(draft.files),['world.json'])
  await choose('导入 GLB','data/models/chest.glb')
  await modelReady()
  await fill()
  await approve()
  await search.fill('铁锁 CC0')
  await page.locator('.gallery button').getByText('驿站货箱').click()
  const view=await page.locator('canvas[aria-label="三维视口"]').boundingBox()
  await page.mouse.click(view.x+view.width*.57,view.y+view.height*.52)
  await review()
  await snap('placement')
  await approve()
  await page.keyboard.press('f')
  await page.waitForTimeout(500)
  await snap('focused')
  const orbit=await page.locator('canvas[aria-label="三维视口"]').boundingBox()
  await page.mouse.move(orbit.x+orbit.width/2+orbit.height/4,orbit.y+orbit.height*.45)
  await page.mouse.down({button:'right'})
  await page.mouse.move(orbit.x+orbit.width/2-orbit.height/4,orbit.y+orbit.height*.45,{steps:16})
  await page.mouse.up({button:'right'})
  await page.waitForTimeout(500)
  await snap('reverse')
  const saved=await archive('placed')
  const asset=saved.world.assets[0]
  assert.equal(asset.hash,credit.sha256['models/chest.glb'])
  assert.equal(asset.license,credit.license)
  assert.equal(asset.source,credit.source)
  assert.equal(asset.height,.8)
  assert.equal(asset.bounds.low,0)
  assert.ok(asset.bounds.width>0&&asset.bounds.depth>0)
  const {compile,readWorld}=await import('../dist/sdk/index.js')
  const compiled=compile(readWorld(saved.world))
  const placed=compiled.obstacles.find(o=>o.id===saved.world.nodes[0].id)
  assert.ok(placed&&!placed.round)
  assert.deepEqual(placed.half,[asset.bounds.width*.4,asset.bounds.depth*.4])
  assert.deepEqual(asset.tags,['转运','铁锁'])
  assert.equal(saved.world.nodes[0].body.asset,asset.id)
  assert.equal(createHash('sha256').update(saved.files['media/'+asset.hash]).digest('hex'),asset.hash)
  proof.import=asset
  await page.reload()
  await ready()
  await snap('recovered')
  assert.deepEqual((await archive('autosave')).world,saved.world)
  proof.autosaveRecovered=true
  await click('素材库')
  await choose('导入 GLB','data/models/chest.glb')
  await page.getByText(/该模型已在素材库中.*驿站货箱/).waitFor()
  await ready()
  await click('关闭提示')
  assert.equal(await canvas.count(),0)
  proof.duplicateRejected=true
  await choose('导入 GLB',{name:'incomplete.glb',mimeType:'model/gltf-binary',buffer:Buffer.from('glTF')})
  await page.getByText('需要完整的 GLB 2.0 文件。').waitFor()
  await ready()
  await click('关闭提示')
  assert.equal(await canvas.count(),0)
  proof.incompleteRejected=true
  await paste('data/textures/roof.jpg','image/jpeg')
  await page.locator('dialog select').selectOption('asset')
  await click('预览参考图')
  await approve()
  proof.paste=true
  await click('素材库')
  await click('生成素材')
  await page.getByPlaceholder('物品的名称、材质和尺寸').fill('多面陶盆')
  await click('提交生成')
  await modelReady()
  await snap('generated')
  await label('使用许可').fill('仅限项目内部使用')
  await click('预览导入')
  await approve()
  const generated=await archive('generated')
  assert.equal(generated.world.assets.length,2)
  assert.equal(generated.world.assets[1].source,new URL(env.ZAOJING_ASSET_URL).host)
  assert.equal(calls.length,1)
  assert.ok(calls[0].attached)
  await choose('打开工程',saved.path)
  await approve()
  const reopened=await archive('reopened')
  assert.deepEqual(reopened.world,saved.world)
  proof.reopened=true
  await snap('reopened')
  assert.deepEqual(errors,[])
  console.log('IMPORT_OK',proof)
}catch(e){
  errors.push(String(e))
  await snap('failed-'+Date.now())
  console.log((await page.locator('body').innerText()).slice(-750))
  throw e
}finally{
  await writeFile(join(reports,'results.json'),JSON.stringify({proof,calls,errors},null,2))
  await browser.close()
  if(service.connected)service.disconnect()
  endpoint.close()
}
