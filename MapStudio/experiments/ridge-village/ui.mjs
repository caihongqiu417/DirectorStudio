import {join} from 'node:path'
import {readFile,writeFile} from 'node:fs/promises'
import {strFromU8,unzipSync} from 'fflate'
import {deepStrictEqual,strictEqual} from 'node:assert'

/** Drive the unchanged public application through DOM controls in a fresh
 * browser context. No access to React state, private workspace or prior DB. */
export async function verify({page,url,save,out,log}){
  const file=join(out,'scene.zaojing')
  const read=async f=>JSON.parse(strFromU8(unzipSync(new Uint8Array(await readFile(f)))['world.json']))
  const original=await read(file)
  const trace=[]
  page.setDefaultTimeout(180000)
  const ready=()=>page.locator('[data-ready=true]').waitFor()
  const stage=async()=>{await page.locator('[data-review]').waitFor();await ready()}
  const done=async()=>{await page.locator('[data-review]').waitFor({state:'hidden'});await ready()}
  const click=async name=>{
    log('操作',name)
    await page.getByRole('button',{name,exact:true}).first().click()
  }
  const snap=async name=>{
    await ready()
    await page.screenshot({path:join(save,name+'.jpg'),quality:92,animations:'disabled'})
    const state=await page.locator('[data-ready]').getAttribute('data-rev')
    trace.push({name,revision:state,utc:new Date().toISOString()})
    await writeFile(join(save,'steps.json'),JSON.stringify(trace,null,2))
    log(name,state)
  }
  const accept=async()=>{await stage();await click('确认写入');await done()}
  const download=async name=>{
    const [f]=await Promise.all([page.waitForEvent('download'),click('保存工程 Ctrl+S')])
    const path=join(save,name+'.zaojing')
    await f.saveAs(path)
    return read(path)
  }
  try{
    await page.goto(url)
    await ready()
    await snap('00-blank')
    await page.locator('input[type=file][aria-label="打开工程"]').setInputFiles(file)
    await stage()
    await snap('01-open')
    await accept()
    await snap('02-accepted')
    await click('环境设置')
    const field=page.getByLabel('雾气值',{exact:true})
    await field.fill('0.71')
    await field.press('Tab')
    await click('预览环境')
    await stage()
    await snap('03-haze')
    await click('对照原版')
    await ready()
    await snap('04-source')
    await click('返回预览')
    await accept()
    const edited=await download('fog')
    deepStrictEqual(edited,{...original,sky:{...original.sky,haze:.71}})
    await click('撤销 Ctrl+Z')
    await accept()
    const restored=await download('restored')
    deepStrictEqual(restored,original)
    await snap('05-undo')
    await page.reload()
    await ready()
    strictEqual((await page.locator('button.projectTitle').innerText()).trim(),original.title)
    await snap('06-recovered')
    log('界面往返一致')
  }catch(e){
    await page.screenshot({path:join(save,'issue.jpg'),timeout:60000}).catch(()=>{})
    log((await page.locator('body').innerText()).slice(0,900))
    throw e
  }
}
