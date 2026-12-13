/** UI-only authoring. Models only see player input via the actual editor. */
import {chromium} from 'playwright-core'
import {readFileSync, writeFileSync, mkdirSync, appendFileSync, existsSync} from 'node:fs'
import {resolve, join, basename} from 'node:path'
import {createHash} from 'node:crypto'
import {record} from '../record.mjs'
import assert from 'node:assert/strict'

const [source,out,...ids]=process.argv.slice(2)
assert(source && out && ids.length, 'node tests/playtest/run.mjs <inputs.json> <new-directory> <id...>')
const input=JSON.parse(readFileSync(source,'utf8').replace(/^\uFEFF/, ''))
const root=resolve(out)
mkdirSync(root)
process.env.TMP=process.env.TEMP=process.env.MAP_REPORTS=root
const {base}=await import('../driver.mjs')
assert(/^http:\/\/127\.0\.0\.1:\d+$/.test(base))
const status=await (await fetch(base+'/api/status')).json()
assert(status.local && status.ready,'Requires an existing local model')
const exe=[process.env.ZAOJING_BROWSER,'C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p=>p&&existsSync(p))
const args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-background-timer-throttling','--disable-renderer-backgrounding']
const browser=await chromium.launch({executablePath:exe,headless:true,args})
const viewport={width:1280,height:768}
const sha=b=>createHash('sha256').update(b).digest('hex')
writeFileSync(join(root,'run.json'),JSON.stringify({status,base,chrome:browser.version(),args,viewport,inputs:sha(readFileSync(source)),at:new Date()},null,2))

async function play(id,script){
  const dir=join(root,id)
  mkdirSync(dir)
  const ctx=await browser.newContext({viewport,acceptDownloads:true,serviceWorkers:'block'})
  const page=await ctx.newPage()
  page.setDefaultTimeout(25000)
  const trail=[],pending=[]
  let turn=0
  function log(kind,data={}){
    appendFileSync(join(dir,'events.jsonl'),JSON.stringify({at:Date.now(),turn,kind,...data})+'\n')
  }
  function step(action){
    trail.push(action)
    log('step',{action})
  }
  page.on('pageerror',e=>log('pageError',{message:e.message}))
  page.on('response',r=>{
    const url=r.url(),n=turn
    if(url===base+'/api/chat'||url===base+'/index.js'){
      const at=Date.now()
      pending.push(r.body().then(b=>log('response',{turn:n,at,url,status:r.status(),...(url.endsWith('.js')?{sha:sha(b)}:{body:JSON.parse(b.toString())})})).catch(e=>log('readError',{message:e.message})))
    }
  })
  const btn=name=>page.getByRole('button',{name,exact:true}).first()
  const click=async name=>{step(name);await btn(name).click()}
  const visible=name=>btn(name).isVisible()
  const ready=()=>page.locator('.app[data-ready=true]').waitFor({timeout:120000})
  const box=page.getByLabel('场景指令',{exact:true})
  const panel=page.locator('[data-review]').first(),warning=page.locator('.notification.error').first()
  const path=n=>join(dir,n)
  const shot=async name=>{
    await page.waitForTimeout(160)
    const jpg=await page.screenshot({path:path(name+'.jpg'),quality:90,timeout:45000})
    log('shot',{name,sha:sha(jpg)})
  }
  async function download(file,button='保存工程 Ctrl+S'){
    await ready()
    assert(!await panel.isVisible())
    const [item]=await Promise.all([page.waitForEvent('download',{timeout:90000}),click(button)])
    await item.saveAs(path(file))
    log('download',{file,sha:sha(readFileSync(path(file)))})
    await ready()
  }
  const save=name=>download(name+'.zaojing')
  async function upload(label,file){
    const [chooser]=await Promise.all([page.waitForEvent('filechooser'),click(label)])
    step('选择文件 '+basename(file))
    await chooser.setFiles(file)
  }
  async function inspect(name,approve,compare=false){
    await page.locator('[data-review],.notification.error,.composer .clarify').first().waitFor({timeout:260000})
    await ready()
    const at=Date.now(),ok=await panel.isVisible()
    const question=await visible('结束提问')
    const text=await (ok?panel:question?page.locator('.composer .clarify'):warning).innerText()
    log('result',{at,name,preview:ok,question,text,last3:trail.slice(-3),locked:await btn('保存工程 Ctrl+S').isDisabled()})
    console.log(id,name,ok?'preview':'error',text.slice(-60).replaceAll('\n',' '))
    await shot(name)
    if(!ok){
      if(await visible('关闭提示'))await click('关闭提示')
      if(question)await click('结束提问')
      return false
    }
    if(compare){
      await click('对照原版');await btn('返回预览').waitFor({timeout:90000});await ready()
      await shot(name+'-before')
      await click('返回预览');await btn('对照原版').waitFor({timeout:90000});await ready()
    }
    await click(approve?'确认写入':'放弃预览')
    await panel.waitFor({state:'detached',timeout:90000});await ready()
    return true
  }
  async function circle(side){
    if(await visible('清除笔迹'))await click('清除笔迹')
    await click('从上看');await click('圈选  L');await click('绘制地表')
    const rect=await page.getByLabel('三维视口').boundingBox()
    const {x,y,width:w,height:h}=rect
    step('画一个圈 '+(side<0?'左':'右'))
    for(let i=0;i<=24;i++){
      const a=i*Math.PI/12
      await page.mouse.move(x+w/2+h*(side*.2+.1*Math.cos(a)),y+h*(.45+.1*Math.sin(a)))
      if(!i)await page.mouse.down()
    }
    await page.mouse.up()
    await page.waitForTimeout(300)
    log('gesture',{rect,side,received:await visible('种花草')})
  }
  const finish=await record(page,dir,'play')
  try{
    step('打开空白工作台')
    await page.goto(base,{waitUntil:'domcontentloaded'})
    await ready()
    await box.waitFor()
    assert(await visible('画条路'),'Expected welcome screen')
    await shot('start')
    if(script.open){
      await upload('打开工程',resolve(script.open))
      assert(await inspect('open',true,true))
      await save('opened')
      if(script.mistake){
        await click('新建工程')
        assert(await inspect('mistake',false))
        await save('kept')
      }
      if(script.exportView){
        await shot('loaded')
        await click('导出')
        await download('view.png','视口图片')
      }
    }
    for(const [i,text] of script.rounds.entries()){
      turn=i+1
      const name='r'+turn
      log('start',{text,mode:script.mode})
      if(i===(script.changeAt??2)){
        if(script.mode==='circle')await circle(1)
        else await click('从上看')
      }
      if(!text){
        if(script.mode==='circle')await circle(-1)
        if(script.mode==='upload')await attach()
        await ready()
        const disabled=await btn('生成预览').isDisabled()
        log('gestureOnly',{last3:trail.slice(-3),disabled})
        if(script.submitGesture&&!disabled){
          await shot(name+'-input')
          log('submit',{text:await box.inputValue()})
          await click('生成预览')
          await inspect(name,false)
        }else await shot(name)
      }else{
        if(script.scope){
          step('选择 '+script.scope)
          await page.getByLabel('这次改什么',{exact:true}).selectOption({label:script.scope})
        }
        if(script.selectFirst&&i===script.selectFirst-1){
          await click('我的物件')
          const row=page.locator('.leafTitle:visible').first()
          step('点选列表首项 '+await row.innerText())
          await row.click()
          if(await visible('收起左栏'))await click('收起左栏')
        }
        step('输入 '+text);await box.fill(text)
        await page.waitForTimeout(300)
        log('submit',{text:await box.inputValue(),tags:await page.locator('.tags').allInnerTexts()})
        await click('生成预览')
        await inspect(name,script.confirm?.[i]??(i!==1),i===0)
      }
      await save(name)
    }
    turn=0
    if(process.env.PLAYER_HISTORY!=='off'&&await btn('撤销 Ctrl+Z').isEnabled()){
      await click('撤销 Ctrl+Z')
      if(await inspect('undo',true)){
        await save('undo')
        await click('重做 Ctrl+Y')
        if(await inspect('redo',true))await save('redo')
      }
    }
    if(await visible('自由看')){
      await click('自由看');await shot('final')
      await click('走进去')
      step('按住 W 前进');await page.keyboard.down('w');await page.waitForTimeout(1700);await page.keyboard.up('w')
      await shot('walk')
      await page.keyboard.press('Escape')
    }
    log('end')
  }catch(e){
    console.error(id,e.message.slice(0,460))
    log('blocked',{message:e.stack,last3:trail.slice(-3),screen:await page.locator('body').innerText({timeout:3000}).catch(()=>null)})
    await shot('blocked').catch(()=>{})
    process.exitCode=1
  }finally{
    await Promise.allSettled(pending)
    try{await finish()}finally{await ctx.close()}
  }
  async function attach(){
    await upload('从参考图开始',resolve(process.env.PLAYER_PICTURE))
    await shot('upload')
    await click('预览参考图')
    await inspect('board',true)
    if(await visible('返回三维场景'))await click('返回三维场景')
  }
}
try{for(const id of ids){assert(/^\w+$/.test(id)&&input[id]);await play(id,input[id])}}finally{await browser.close()}
