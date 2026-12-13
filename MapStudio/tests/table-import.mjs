/** Run in a fresh MAP_REPORTS directory. RECORD=1 also saves editing.mp4.
 * Every edit uses the visible workbench. Read only the downloaded archives
 * for model identity, attachment, height, persistence and exchange checks. */
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFile,writeFile} from 'node:fs/promises'
import {unzipSync,strFromU8} from 'fflate'
import {compile,meshPath,readExchange,readWorld} from '../dist/sdk/index.js'
import {displayGLB,stand} from './table-asset.mjs'
import {base} from './driver.mjs'
import {log,file,page,browser,snap,errors,btn,click,ready,shot,preview,decide,
  down,save,capture,finish,startFilm,video} from './flora-tools.mjs'

const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
const choose=async(name,path)=>{
  const [picker]=await Promise.all([page.waitForEvent('filechooser'),click(name)])
  await picker.setFiles(path)
}
const label=name=>page.locator('dialog').getByLabel(name,{exact:true})
const host=()=>page.locator('.leafTitle').filter({hasText:stand.name})
async function selectHost(){
  if(!await host().isVisible())await click('我的物件')
  await host().click()
  await page.getByLabel('要摆的东西').waitFor()
}
async function propose(item,side,key){
  await page.getByLabel('要摆的东西').selectOption({label:item})
  await page.getByLabel('摆在哪里').selectOption({label:side})
  if(key)await shot(key+'-choice')
  await click('预览摆放')
  await preview()
  if(key)await shot(key+'-preview')
}
const verifyAttachment=async(name,hash)=>{
  const files=unzipSync(await readFile(file(name+'.zaojing')))
  assert.equal(sha(files['media/'+hash]),hash)
}
const stages=[
  {item:'瓷瓶',id:'vase',side:'左边',key:'06-vase',level:stand.high},
  {item:'水壶',id:'jar',side:'右边',key:'08-jar',level:stand.low},
  {item:'木碗',id:'bowl',side:'中间',key:'09-bowl',level:stand.low},
]
try{
  const glb=await displayGLB(),hash=sha(glb),path=file('stand.glb')
  await writeFile(path,glb,{flag:'wx'})
  await page.goto(base);await ready()
  if(video)await startFilm()
  await shot('00-empty')
  const empty=await save('empty')
  assert.equal(empty.nodes.length+empty.assets.length,0)

  await click('素材库')
  await choose('导入 GLB',path)
  const model=page.getByLabel('模型旋转预览')
  await model.waitFor({timeout:60000});await ready()
  await label('名称').fill(stand.name)
  await label('高度（米）').fill(String(stand.high))
  await label('来源').fill(stand.source)
  await label('使用许可').fill(stand.license)
  await label('检索标签').fill('展陈，黄铜，双层')
  await page.locator('dialog').getByText(/找到\s*2\s*处平面/).waitFor({timeout:8000})
  await shot('01-model')
  const box=await model.boundingBox()
  await page.mouse.move(box.x+box.width*.40,box.y+box.height*.48)
  await page.mouse.down()
  await page.mouse.move(box.x+box.width*.56,box.y+box.height*.60,{steps:18})
  await page.mouse.up()
  await shot('02-rotate')
  await click('预览导入');await preview();await shot('03-import')
  await decide()
  // The approved import is already in the player's hand.
  const view=await page.getByLabel('三维视口').boundingBox()
  await page.mouse.click(view.x+view.width*.54,view.y+view.height*.505)
  await preview();await shot('04-place');await decide()
  await selectHost();await click('聚焦所选');await shot('05-stand')
  const initial=await save('stand')
  assert.equal(initial.assets.length,1)
  assert.equal(initial.nodes.length,1)
  const [asset]=initial.assets,[parent]=initial.nodes
  assert.equal(parent.body.asset,asset.id)
  assert.equal(asset.hash,hash)
  assert.equal(asset.source,stand.source)
  assert.equal(asset.license,stand.license)
  assert.equal(asset.height,stand.high)
  assert.equal(asset.tops.length,2)
  await verifyAttachment('stand',hash)
  log.asset=asset

  for(const {item,side,key} of stages){
    await propose(item,side,key)
    if(key===stages[0].key){
      await click('对照原版');await ready()
      assert.ok(await btn('确认写入').isDisabled())
      await shot('07-original')
      await click('返回预览');await ready()
      await decide(false)
      assert.deepEqual(await save('discarded'),initial)
      await propose(item,side)
    }
    await decide()
  }
  await shot('10-arranged')
  const placed=await save('placed')
  assert.equal(placed.nodes.length,4)
  assert.deepEqual(placed.nodes.find(n=>n.id===parent.id),parent)
  const site=compile(placed),[x,y,z]=site.byId.get(parent.id).position
  log.contacts=stages.map(({item,id,side,level})=>{
    const node=placed.nodes.find(n=>n.body.asset===id)
    assert.equal(node.rest,parent.id)
    assert.equal(node.snap,'absolute')
    const local=node.position
    const position=site.byId.get(node.id).position
    const delta=position[1]-y-level
    assert.ok(Math.abs(delta)<1e-6,item+' 实际高度不符')
    if(side==='左边')assert.ok(local[0]<0)
    if(side==='右边')assert.ok(local[0]>0)
    if(side==='中间')assert.ok(Math.abs(local[0])<.45&&Math.abs(local[2])<.19)
    return {item,id:node.id,rest:node.rest,side,level,local,position,delta}
  })
  // Save both inspection angles in the project. The last one opens first.
  const aim=[x,y+.76,z]
  await capture('11-back',[[x-.78,y+2.16,z-2.24],aim,39],'从背面看两层台面')
  await capture('12-front',[[x+.73,y+1.59,z+2.54],aim,39],'展台正面')
  const final=await save('display')
  assert.deepEqual(final.nodes,placed.nodes)
  assert.equal(final.cameras.length,2)
  await click('新建工程');await decide()
  const reset=await save('reset')
  assert.equal(reset.nodes.length+reset.assets.length,0)
  await choose('打开工程',file('display.zaojing'))
  await preview();await shot('13-open');await decide()
  assert.deepEqual(await save('reopened'),final)
  await verifyAttachment('reopened',hash)
  await selectHost();await shot('14-reopened')
  await click('导出')
  const zip=await readFile(await down('exchange.zip','跨引擎场景包'))
  const files=unzipSync(zip),json=name=>JSON.parse(strFromU8(files[name]))
  const manifest=readExchange(json('manifest.json'))
  assert.deepEqual(readWorld(json('world.json')),final)
  assert.equal(sha(files['world.json']),manifest.worldSHA256)
  assert.equal(sha(files['credits.json']),manifest.creditsSHA256)
  assert.equal(json('credits.json').custom.find(c=>c.id===asset.id)?.hash,hash)
  for(const mesh of manifest.meshes)assert.equal(sha(files[meshPath(mesh.hash)]),mesh.hash)
  log.exchange={sha256:sha(zip),meshes:manifest.meshes.length,props:final.nodes.map(({id})=>{
    const n=manifest.nodes.find(n=>n.id===id)
    assert.ok(n?.mesh&&n.sourceId===id)
    const expected=site.byId.get(id).position
    const error=Math.hypot(...n.translation.map((v,i)=>v-expected[i]))
    assert.ok(error<1e-6,id+' 导出位置发生变化')
    return {id,mesh:n.mesh,position:n.translation,error}
  })}
  assert.deepEqual(log.calls,[])
  assert.deepEqual(errors,[])
  log.ok=true
  console.table(log.contacts)
}catch(e){
  log.error=String(e)
  await snap('failure')
  throw e
}finally{
  log.errors=errors
  await writeFile(file('trace.json'),JSON.stringify(log,null,2))
  try{await finish()}finally{await browser.close()}
}
