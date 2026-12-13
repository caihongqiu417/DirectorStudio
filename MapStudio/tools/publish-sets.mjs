/** Bake local editable starter sets. Takes a reviewed folder of .zaojing cards,
 * an empty destination and the URL of a running local workbench. The workbench
 * renders each portrait in the same import dialog a player uses. */
import {mkdir,readFile,readdir,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {unzipSync} from 'fflate'
import {base,start} from '../tests/driver.mjs'
const [source,out]=process.argv.slice(2)
assert(source&&out&&/^http:\/\/127\.0\.0\.1:\d+$/.test(base))
await mkdir(out)
const {page,browser,errors}=await start()
const button=name=>page.getByRole('button',{name,exact:true}).first()
const ready=()=>page.locator('.app[data-ready=true]').waitFor({timeout:60000})
const sets=[],seen=new Set()
try{
  await page.goto(base);await ready()
  for(const f of (await readdir(source)).filter(s=>s.endsWith('.zaojing'))){
    const file=join(source,f)
    const entries=unzipSync(await readFile(file)),bytes=entries['world.json']
    const world=JSON.parse(Buffer.from(bytes).toString())
    const key=createHash('sha256').update(bytes).digest('hex').slice(0,20)
    if(!await button('我的搭配').isVisible())await button('素材库').click()
    await button('我的搭配').click();await ready()
    await page.locator('dialog input[type=file]').setInputFiles(file)
    await ready()
    const image=page.getByAltText('搭配实物预览')
    await image.waitFor({timeout:8000})
    const src=await image.getAttribute('src')
    assert(src?.startsWith('data:image/webp;base64,'))
    await button('取消收藏').click()
    await writeFile(join(out,key+'.webp'),Buffer.from(src.split(',')[1],'base64'),{flag:'wx'})
    await writeFile(join(out,key+'.json'),bytes,{flag:'wx'})
    for(const a of world.assets){
      const data=entries['media/'+a.hash]
      assert.equal(createHash('sha256').update(data).digest('hex'),a.hash)
      assert(a.source&&a.license)
      if(!seen.has(a.hash))await writeFile(join(out,a.hash+'.glb'),data,{flag:'wx'})
      seen.add(a.hash)
    }
    sets.push({key,title:world.title,names:world.nodes.map(n=>n.name)})
    console.log(world.title,world.nodes.length)
  }
  assert.deepEqual(errors,[])
  await writeFile(join(out,'index.json'),JSON.stringify(sets,null,2)+'\n',{flag:'wx'})
}finally{await browser.close()}
