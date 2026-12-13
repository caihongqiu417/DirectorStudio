// Drive real controls in the unmodified public app. No Workspace instance
// or scene setter is exposed here. The local server has no inference backend.
import { join } from 'node:path'
import { writeFileSync,readFileSync } from 'node:fs'
import { unzipSync,strFromU8 } from 'fflate'
import assert from 'node:assert/strict'
export async function exercise({page,out,file,log}){
  const events=[],errors=[]
  const ready=()=>page.locator('.app[data-ready=true]').waitFor()
  const button=label=>page.getByRole('button',{name:label,exact:true}).first()
  const press=async label=>{
    const b=button(label)
    await b.waitFor()
    await b.evaluate(el=>{if(el.disabled)throw Error(el.title+' 不可点击');el.click()})
    log('button',label)
  }
  const snap=async name=>{
    await ready()
    const stage=page.locator('.app')
    await page.screenshot({path:join(out,name+'.jpg'),quality:94,animations:'disabled'})
    const item={name,rev:await stage.getAttribute('data-rev'),review:await page.locator('[data-review]').count(),
      title:await page.locator('.projectTitle').innerText()}
    events.push(item);log(item)
    writeFileSync(join(out,file+'-ui.json'),JSON.stringify({events,errors},null,2))
  }
  const read=f=>JSON.parse(strFromU8(unzipSync(readFileSync(join(out,f+'.zaojing')))['world.json']))
  const save=async name=>{
    await ready()
    const got=page.waitForEvent('download')
    await press('保存工程 Ctrl+S')
    await (await got).saveAs(join(out,name+'.zaojing'))
    return read(name)
  }
  const preview=async()=>{await page.locator('[data-review]').waitFor();await ready()}
  const accept=async()=>{
    await preview();await press('确认写入')
    await page.locator('[data-review]').waitFor({state:'detached'});await ready()
  }
  const load=async name=>{
    await page.locator('input[accept=".zaojing,.json"][aria-label="打开工程"]').first()
      .setInputFiles(join(out,name+'.zaojing'))
    await preview()
  }
  page.on('pageerror',e=>errors.push(e.message))
  page.setDefaultTimeout(240000)
  try{
    await ready()
    await snap(file+'-ui0')
    await load(file)
    await snap(file+'-ui1')
    await accept()
    await snap(file+'-ui2')
    const original=read(file)
    assert.deepEqual(await save(file+'-saved'),original)
    const bridge=original.nodes.find(n=>n.body.use==='bridge')
    await press('我的物件')
    const input=page.getByPlaceholder('查找场景对象')
    await input.fill(bridge.name)
    await press('隐藏 '+bridge.name)
    await preview()
    await snap(file+'-ui3')
    await press('对照原版')
    await button('返回预览').waitFor()
    await snap(file+'-ui4')
    await press('返回预览')
    await button('对照原版').waitFor()
    await accept()
    const hidden=await save(file+'-hidden')
    assert.deepEqual(hidden,{...original,nodes:original.nodes.map(n=>n.id===bridge.id?{...n,visible:false}:n)})
    await snap(file+'-ui5')
    await press('撤销 Ctrl+Z')
    await accept()
    await snap(file+'-ui6')
    assert.deepEqual(await save(file+'-restored'),original)
    assert.deepEqual(errors,[])
    log('verified',file)
  }catch(e){
    log((await page.locator('body').innerText()).slice(-870))
    await page.screenshot({path:join(out,file+'-error.jpg')})
    throw e
  }
}
