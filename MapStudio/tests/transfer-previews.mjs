/** Replay saved proposals in the editor's import preview. The temporary
 * archive lives in memory. No approved document or autoload is created. */
import assert from 'node:assert/strict'
import {readFile,readdir,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {zipSync,strToU8} from 'fflate'
import {start,base,reports} from './driver.mjs'

const run=process.argv[2]
assert.ok(run&&/^[\w-]+$/.test(run))
assert.equal(new URL(base).origin,'http://127.0.0.1:47960')
const src=join(reports,run),input=join(reports,'inputs')
const out=join(reports,run+'-preview')
await mkdir(out)
const frames=JSON.parse(await readFile(join(input,'manifest.json'),'utf8'))
const {page,browser,snap,errors}=await start(1440,900)
const ready=()=>page.locator('.app[data-ready=true]').waitFor({timeout:75000})
const click=name=>page.getByRole('button',{name,exact:true}).first().click({timeout:10000})
const revision=()=>page.locator('.app').getAttribute('data-rev')
try{
  await page.goto(base)
  await ready()
  const initial=await revision()
  for(const file of await readdir(src)){
    if(!file.startsWith('split')||!file.endsWith('.json'))continue
    const row=JSON.parse(await readFile(join(src,file),'utf8'))
    if(!row.world)continue
    const contents={'world.json':strToU8(JSON.stringify(row.world))}
    for(const {hash} of row.world.boards){
      const {id}=frames.find(f=>f.hash===hash)
      contents['media/'+hash]=await readFile(join(input,id+'.png'))
    }
    await page.locator('input[aria-label="打开工程"]').setInputFiles({
      name:'review.zaojing',mimeType:'application/zip',buffer:Buffer.from(zipSync(contents,{level:0})),
    })
    await page.locator('[data-review]').waitFor()
    await ready()
    await click('从上看')
    await click('看全貌')
    await ready()
    const name=run+'-preview/'+file.slice(0,-5)
    await snap(name)
    await click('放弃预览')
    await page.locator('[data-review]').waitFor({state:'detached'})
    await ready()
    assert.equal(await revision(),initial)
    console.log(name)
  }
  assert.deepEqual(errors,[])
}finally{await browser.close()}
