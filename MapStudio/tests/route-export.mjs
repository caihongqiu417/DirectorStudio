/** Open a saved map from the file picker and export it with its route.
 * Only unpack referenced meshes and the documented exchange manifests. */
import assert from 'node:assert/strict'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {join} from 'node:path'
import {strFromU8,unzipSync} from 'fflate'
import {readExchange,readWorld,meshPath,navigationSchema} from '../dist/sdk/index.js'
import {base} from './driver.mjs'
import {page,browser,log,src,ready,open,preview,decide,shot,down,click,errors,file} from './flora-tools.mjs'
const json=data=>JSON.parse(strFromU8(data))
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
try{
  const raw=unzipSync(await readFile(src))
  const original=readWorld(json(raw['world.json']))
  const nav=navigationSchema.parse(json(raw['navigation.json']))
  assert.equal(original.id,nav.worldId)
  await page.goto(base);await ready()
  if(process.argv[3]){
    await open(process.argv[3])
    await page.locator('[aria-label="打开工程"][type=file]').setInputFiles(src)
    const diff=await preview()
    assert.match(diff,/资产/)
    assert.doesNotMatch(diff,/新增 |移除 |更改 \d+|路线/)
    await shot('00-preview')
    await click('对照原版');await shot('00-original');await click('返回预览')
    await decide()
  }else await open(src)
  await shot('01-map')
  await click('导出')
  const zip=await down('scene.zip','跨引擎场景包')
  const files=unzipSync(await readFile(zip)),manifest=readExchange(json(files['manifest.json']))
  assert.deepEqual(readWorld(json(files['world.json'])),original)
  assert.ok(files['navigation.json'],'已保存的路线未进入跨引擎场景包')
  assert.deepEqual(navigationSchema.parse(json(files['navigation.json'])),nav)
  assert.deepEqual(manifest.markers.map(m=>m.id),nav.markers.map(m=>m.id))
  const out=file('exchange')
  await mkdir(out);await mkdir(join(out,'Models'))
  const save=async(name,digest)=>{
    if(digest)assert.equal(hash(files[name]),digest)
    await writeFile(join(out,name),files[name],{flag:'wx'})
  }
  await save('manifest.json');await save('world.json',manifest.worldSHA256)
  await save('credits.json',manifest.creditsSHA256);await save('navigation.json',manifest.navigationSHA256)
  for(const m of manifest.meshes)await save(meshPath(m.hash),m.hash)
  log.result={world:manifest.id,markers:nav.markers.length,links:nav.links.length,
    nodes:manifest.nodes.length,meshes:manifest.meshes.length,rest:original.nodes.filter(n=>n.rest).length}
  console.log(log.result)
  assert.deepEqual(errors,[])
  log.pass=true
}finally{
  await writeFile(file('trace.json'),JSON.stringify({...log,errors},null,2),{flag:'wx'})
  await browser.close()
}
