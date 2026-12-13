/** Import a photograph from a different saved project under an anonymous
 * name. Keep the target and all existing authored objects unchanged. */
import {join} from 'node:path'
import {readFile,writeFile} from 'node:fs/promises'
import {base,reports} from './driver.mjs'
import {log,file,page,browser,snap,errors,btn,click,ready,shot,preview,decide,save,open,hide,finish,capture,startFilm,video,src} from './flora-tools.mjs'
import {compile} from '../dist/sdk/index.js'
import assert from 'node:assert/strict'
const samples=process.env.CASES?.split(',')??['a','b']
const searches=log.searches=[]
page.on('response',async response=>{
  if(response.url()!==base+'/api/search')return
  const {model,elapsedMs,matches,error}=await response.json()
  searches.push({status:response.status(),model,elapsedMs,error,top:matches?.map(r=>r.slice(0,4))})
})
try{
  await page.goto(base);await ready()
  if(video)await startFilm('reference')
  log.results=[]
  for(const key of samples){
    await open(src)
    const original=await save(key+'-original')
    const parent=original.nodes.find(n=>n.body.asset==='desk')
    const [x,y,z]=compile(original).byId.get(parent.id).position
    const camera=[[x+.25,y+1.56,z+1.9],[x,y+.89,z],41]
    await capture(key+'-empty',camera)
    const buffer=await readFile(join(reports,'..',process.env.STUDY||'table-vision01',key+'.png'))
    await page.locator('input[type=file][aria-label="添加图片"]').setInputFiles({name:'参考.png',mimeType:'image/png',buffer})
    await page.locator('.boardForm select').selectOption('view')
    await shot(key+'-view');await click('预览参考图');await decide()
    if(await btn('返回三维场景').isVisible())await click('返回三维场景')
    await hide();await click('我的物件')
    await page.locator('.leafTitle').filter({hasText:parent.name}).first().click({timeout:5500})
    await click('说说要摆什么')
    await page.getByLabel('场景指令').fill('把图中台面上的三件东西照着画面从左到右，分别放在所选桌子的左边、中间、右边。不要添加下方家具。')
    await shot(key+'-prompt')
    const index=log.calls.length,previous=searches.length
    await click('生成预览');await preview();await shot(key+'-preview')
    const calls=log.calls.slice(index)
    assert.ok(calls.length>=2)
    if(process.env.MAP_ASSERT_SEARCH==='1'){
      assert.equal(searches.length,previous+1)
      assert.equal(searches.at(-1).status,200)
      assert.equal(searches.at(-1).top.length,3)
    }
    if(key===process.env.SWAP){
      const current=()=>page.locator('[data-review]').getAttribute('data-review')
      const before=await current()
      await page.locator('.rowPicks>button').nth(1).click()
      await shot(key+'-options')
      await page.locator('dialog .repick button').getByText('书册 · 第 20 款',{exact:true}).click()
      await page.locator('dialog').waitFor({state:'detached'})
      await preview();await shot(key+'-changed')
      const next=await current()
      assert.notEqual(next,before)
      assert.match(await page.locator('.rowPicks>button').nth(1).innerText(),/20/)
      await click('对照原版');await ready();await shot(key+'-original')
      await click('返回预览');await ready()
      await page.locator('.rowPicks>button').nth(1).click()
      await page.locator('dialog .repick button').getByText('木碗',{exact:true}).click()
      await page.locator('dialog').waitFor({state:'detached'})
      await preview();await shot(key+'-restored')
      assert.notEqual(next,await current())
      assert.equal(log.calls.length-index,calls.length)
    }
    const committed=await saveAfterDecision()
    async function saveAfterDecision(){
      await decide()
      return save(key+'-furnished')
    }
    const fresh=committed.nodes.filter(n=>!original.nodes.some(o=>o.id===n.id))
    assert.deepEqual(committed.nodes.filter(n=>!fresh.includes(n)),original.nodes)
    assert.ok(fresh.every(n=>n.rest===parent.id))
    const items=fresh.sort((a,b)=>a.position[0]-b.position[0]).map(n=>n.body.asset)
    const answer=['vase','bowl','jar']
    if(['b','c'].includes(key))answer.reverse()
    log.results.push({key,items,answer,pass:JSON.stringify(items)===JSON.stringify(answer),models:calls.map(c=>c.model)})
    await capture(key+'-result',camera)
    console.log(log.results.at(-1))
  }
  assert.deepEqual(errors,[])
  log.pass=log.results.every(r=>r.pass)
}catch(e){await snap('error');throw e}
finally{
  await writeFile(file('trace.json'),JSON.stringify({...log,errors},null,2))
  try{await finish()}finally{await browser.close()}
}
