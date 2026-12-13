/** Export a saved player build in a new workbench. Pass the .zaojing
 * as argv[2], with a fresh MAP_REPORTS. Check the actual downloaded zip. */
import assert from 'node:assert/strict'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {strFromU8,unzipSync} from 'fflate'
import {readExchange,compile,readWorld} from '../dist/sdk/index.js'
import {base} from './driver.mjs'
import {page,browser,log,src,ready,open,shot,down,click,read,errors,file} from './flora-tools.mjs'
try{
  const original=await read(src)
  await page.goto(base);await ready()
  await open(src)
  await shot('01-project')
  await click('导出')
  const zip=await down('scene.zip','跨引擎场景包')
  const files=unzipSync(await readFile(zip))
  const manifest=readExchange(JSON.parse(strFromU8(files['manifest.json'])))
  const world=readWorld(JSON.parse(strFromU8(files['world.json'])))
  assert.deepEqual(world,original)
  const site=compile(world)
  for(const n of site.objects){
    const item=manifest.nodes.find(v=>v.id===n.id)
    assert.ok(item?.mesh)
    if(n.body.kind==='shape'){
      assert.equal(item.collision,n.body.walkable?'floor':'solid')
      assert.ok(Math.hypot(...item.translation.map((v,i)=>v-n.position[i]))<.00001)
    }
  }
  const floors=manifest.nodes.filter(v=>v.kind==='shape'&&v.collision==='floor')
  assert.ok(floors.length>0)
  log.walkable=floors.map(v=>v.id)
  for(const [path,data] of Object.entries(files)){
    const parts=path.split('/')
    assert.ok(parts.every(part=>/^[a-z0-9_.-]+$/i.test(part)&&part!=='.'&&part!=='..'))
    const directory=join(file('exchange'),...parts.slice(0,-1))
    await mkdir(directory,{recursive:true})
    await writeFile(join(directory,parts.at(-1)),data,{flag:'wx'})
  }
  assert.deepEqual(errors,[]);log.pass=true
  console.log('export',manifest.nodes.length,'nodes',manifest.meshes.length,'meshes',floors.length,'walkable shapes')
}finally{
  await writeFile(file('trace.json'),JSON.stringify({...log,errors},null,2))
  await browser.close()
}
