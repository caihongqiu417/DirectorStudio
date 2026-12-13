/** Run in two separate browser profiles. Default mode exercises the reference
 * uploader only and blocks inference. Set TRANSFER_INFER=1 for local models. */
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {strFromU8,unzipSync} from 'fflate'
import {record} from './record.mjs'
import {base,reports,start} from './driver.mjs'

const infer=process.env.TRANSFER_INFER==='1',video=process.env.TRANSFER_VIDEO==='1'
const run=process.env.STUDY||('ui-'+Date.now())
assert.match(run,/^[a-zA-Z0-9_-]+$/)
assert.equal(base,'http://127.0.0.1:47960')
const input=join(reports,'inputs'),folder=join(reports,run)
const manifest=JSON.parse(await readFile(join(input,'manifest.json'),'utf8'))
const request='在空地上建一栋观测楼。楼层数和左右位置只看机位图，画面左边放在西侧，右边放在东侧。只用风格图决定墙面材质。不要加别的东西。'
await mkdir(folder)
const save=(name,data)=>writeFile(join(folder,name+'.json'),JSON.stringify(data,null,2),{flag:'wx'})
const selected=(process.env.CASES||'a,b').split(',')
assert.ok(selected.every(x=>x==='a'||x==='b'))
const cases=[]
for(const id of selected){
  const pair=id+'e',dir=join(folder,pair)
  await mkdir(dir)
  const {browser,page,snap,errors}=await start(1536,960)
  const result={pair,request,infer,steps:[],inputs:[],calls:[],errors}
  cases.push(result)
  const button=name=>page.getByRole('button',{name,exact:true}).first()
  const click=name=>button(name).click({timeout:18000})
  const rev=async()=>Number(await page.locator('.app').getAttribute('data-rev'))
  const ready=()=>page.locator('.app[data-ready=true]').waitFor({timeout:120000})
  const shot=async name=>{
    if(video)await page.waitForTimeout(530)
    result.steps.push({name,time:Date.now()})
    await snap(run+'/'+pair+'/'+name)
  }
  const download=async name=>{
    const [dl]=await Promise.all([page.waitForEvent('download',{timeout:60000}),click('保存工程 Ctrl+S')])
    const file=join(dir,name+'.zaojing')
    await dl.saveAs(file)
    await ready()
    return JSON.parse(strFromU8(unzipSync(await readFile(file))['world.json']))
  }
  const checkReview=async revision=>{
    await page.locator('[data-review],.notification.error').first().waitFor({timeout:360000})
    await ready()
    if(await page.locator('.notification.error').isVisible())throw Error(await page.locator('.notification.error').innerText())
    assert.equal(await rev(),revision)
    assert.ok(await button('保存工程 Ctrl+S').isDisabled())
  }
  const decide=async approve=>{
    await click(approve?'确认写入':'放弃预览')
    await page.locator('[data-review]').waitFor({state:'detached'})
    await ready()
  }
  async function upload(code,role,label,n){
    const file=join(input,code+'.png')
    const hash=createHash('sha256').update(await readFile(file)).digest('hex')
    assert.equal(hash,manifest.find(m=>m.id===code).hash)
    const [chooser]=await Promise.all([page.waitForEvent('filechooser'),click(label)])
    await chooser.setFiles(file)
    const form=page.locator('dialog .boardForm')
    await form.locator('select').selectOption(role)
    await form.locator('.imageEditor img').evaluate(img=>img.decode())
    assert.equal(await form.locator('select').inputValue(),role)
    result.inputs.push({code,hash,role,chosen:await form.locator('select option:checked').innerText()})
    await shot(n+'-role')
    await click('预览参考图')
    await checkReview(n-1)
    await shot(n+'-review')
    await decide(true)
    assert.equal(await rev(),n)
    await click('返回三维场景')
    await ready()
    assert.equal(await page.locator('.composer .tags img').count(),n)
  }
  let end,blocked=0
  const pending=[]
  try{
    const status=await (await page.request.get(base+'/api/status')).json()
    result.service={model:status.model,vision:status.vision,local:status.local,provider:status.provider}
    assert.ok(status.local&&status.ready&&status.provider==='llama.cpp'&&/7B/i.test(status.model)&&/2B/i.test(status.vision))
    if(!infer)await page.route('**/api/chat',route=>{blocked++;return route.abort()})
    page.on('response',response=>{
      if(response.url()!==base+'/api/chat')return
      const index=result.calls.length
      const data={status:response.status()}
      result.calls.push(data)
      pending.push(response.json().then(reply=>{data.reply=reply}).catch(err=>{data.error=String(err)}))
      console.log(pair,'response',index+1,response.status())
    })
    await page.goto(base)
    await ready()
    assert.equal(await rev(),0)
    if(video)end=await record(page,dir,'process')
    await shot('00-empty')
    await upload(id,'view','从参考图开始',1)
    await upload('e','style','添加参考图片',2)
    const before=await download('references')
    assert.equal(before.nodes.length,0)
    assert.deepEqual(before.boards.map(b=>b.role),['view','style'])
    await click('从上看')
    await ready()
    await page.getByLabel('这次改什么').selectOption('add')
    result.scope=await page.locator('select.scope option:checked').innerText()
    const prompt=page.getByLabel('场景指令')
    await prompt.fill(request)
    assert.equal(await prompt.inputValue(),request)
    await shot('03-input')
    console.log(pair,'ready',result.scope)
    assert.equal(result.calls.length,0)
    if(infer){
      const then=Date.now()
      await click('生成预览')
      await checkReview(2)
      result.elapsedSec=(Date.now()-then)/1000
      result.review=await page.locator('[data-review]').innerText()
      await shot('04-preview')
      await click('查看完整规划')
      result.plan=JSON.parse(await page.locator('dialog pre').innerText())
      assert.equal(result.plan.requested,request)
      assert.equal(result.plan.observations.length,2)
      await shot('05-plan')
      await click('关闭窗口')
      await click('对照原版')
      await ready()
      assert.ok(await button('确认写入').isDisabled())
      await shot('06-original')
      await click('返回预览')
      await ready()
      await shot('07-return')
      await decide(false)
      assert.equal(await rev(),2)
      await shot('08-discard')
      const after=await download('discarded')
      assert.deepEqual(after,before)
      result.discardedUnchanged=true
      console.log(pair,result.elapsedSec,result.review)
    }else assert.equal(blocked,0)
    assert.deepEqual(errors,[])
  }catch(e){
    result.failure=String(e).slice(0,800)
    await shot('failure').catch(()=>{})
    if(await page.locator('[data-review]').isVisible())await decide(false).catch(()=>{})
    console.log(pair,result.failure)
    process.exitCode=1
  }finally{
    await Promise.all(pending)
    await save(pair+'/report',result)
    try{if(end)await end()}finally{await browser.close()}
  }
}
await save('report',cases)
