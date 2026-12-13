// 启动本机工作台后执行 node tests/slots-guide.mjs。STUDY 可指定新的录制目录。
// 与 guide-capture 共用 30 帧无声录屏。保留操作和播放的实际用时，不跳帧求值或修改播放速度。
import assert from 'node:assert/strict'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {homedir} from 'node:os'
import {join,resolve} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {chromium} from 'playwright-core'
import {beginGuide} from './guide-capture.mjs'

const dir=resolve(process.env.STUDY||join(homedir(),'Documents/SkillStudioDev/loadout/guide'))
const first='技能用穿身，普攻用普攻，大招用重击再回到原地'
const update='把大招换成上挑击飞'
const url='http://127.0.0.1:'+(process.env.SKILL_PORT||48938)+'/?graph&review'
await mkdir(dir,{recursive:true})
process.env.TEMP=process.env.TMP=dir
console.log('录制目录',dir)
const browser=await chromium.launch({channel:'chrome',headless:true,args:[
  '--use-angle=d3d11','--enable-webgl','--ignore-gpu-blocklist','--disable-background-timer-throttling'
]})
const page=await browser.newPage({viewport:{width:1440,height:992},acceptDownloads:true})
page.setDefaultTimeout(20000)
const errors=[]
page.on('pageerror',e=>errors.push(e.message))
page.on('dialog',async d=>{
  if(d.type()==='confirm'&&d.message().includes('替换当前工程'))await d.accept()
  else{errors.push(d.message());await d.dismiss()}
})
const button=name=>page.getByRole('button',{name,exact:true})
const doc=()=>page.evaluate(()=>JSON.parse(JSON.stringify(window.review.state().data.project)))
const kind=(p,s)=>{
  const b=p.graph?.behaviors?.[s.id]
  return b?.travel??b?.kind??s.melee?.kind
}
async function waitForCount(n){
  await page.waitForFunction(n=>{
    const state=window.review?.state()
    return (state?.ready&&state.data.project.skills.length===n)||!!document.querySelector('[role=alert]')
  },n)
  const alert=page.getByRole('alert')
  if(await alert.isVisible())throw Error(await alert.innerText())
  return doc()
}
async function playToEnd(){
  // 回看进度只读，等实际播放结束再进行下一步。
  await page.waitForFunction(()=>{
    const range=document.querySelector('.boardBar input[aria-label="回看进度"]')
    return range&&range.valueAsNumber>0&&range.valueAsNumber>=Number(range.max)-1/30
      &&!!document.querySelector('.boardBar button[aria-label="从头播放"]')
  })
  await delay(360)
}

let guide
try{
  await page.goto(url)
  await page.waitForFunction(()=>window.review?.state().ready,undefined,{timeout:90000})
  assert.equal((await doc()).skills.length,0,'请从空白工程开始')
  await button('生成蓝图').waitFor()
  guide=await beginGuide(page,dir)
  const {chapter,click}=guide
  const press=name=>click(button(name))
  async function say(text,action){
    const field=page.getByLabel('蓝图描述',{exact:true})
    await click(field)
    assert.equal(await field.inputValue(),'')
    for(const ch of text){
      await page.keyboard.insertText(ch)
      await delay(ch==='，'?245:105)
    }
    assert.equal(await field.inputValue(),text)
    await delay(650)
    await press(action)
  }
  async function arrange(source,order,expected){
    for(const [i,name] of order.entries()){
      const slot=page.locator('.slotRack .slotName').filter({hasText:name})
      assert.equal((await slot.innerText()).trim(),name)
      await click(slot)
      await delay(220)
      assert.equal(await page.locator('.slotQueue button').count(),i+1)
    }
    await delay(550)
    await press('生成连招')
    const p=await waitForCount(source.skills.length+expected.length)
    const copies=p.skills.slice(source.skills.length)
    assert.deepEqual(p.skills.slice(0,source.skills.length),source.skills)
    assert.deepEqual(p.slots,source.slots)
    assert.deepEqual(copies.map(s=>kind(p,s)),expected)
    assert.equal(p.previewEntry,copies[0].id)
    await playToEnd()
    return p
  }
  async function keep(p,filename){
    await press('采用')
    const [download]=await Promise.all([page.waitForEvent('download'),press('保存')])
    const path=join(dir,filename)
    await download.saveAs(path)
    assert.deepEqual(JSON.parse(await readFile(path,'utf8')),p)
    await delay(500)
    return path
  }

  await chapter(1,'配好三招','在「蓝图描述」里写下每一招要做什么，再点「生成蓝图」。')
  await say(first,'生成蓝图')
  const source=await waitForCount(4)
  assert.deepEqual(source.slots.map(s=>s.role),['skill','basic','ultimate'])
  await button('装入普攻').waitFor()
  await playToEnd()

  await chapter(2,'点招式排顺序','在右侧依次点穿身、普攻和大招。点「生成连招」，看看能不能回到起点。')
  const combo=await arrange(source,['穿身','普攻','重击再回到原地'],['through','basic','heavy','return'])

  await chapter(3,'保存这套连招','点「采用」确认，再点顶部的「保存」，就能留下可继续编辑的工程。')
  const path=await keep(combo,'回到起点.skillproject')

  await chapter(4,'重新打开工程','先新建空工程，再点左上角的文件夹，选回刚保存的工程。')
  await press('新建空工程')
  await waitForCount(0)
  await delay(460)
  const [chooser]=await Promise.all([page.waitForEvent('filechooser'),press('打开工程')])
  await chooser.setFiles(path)
  assert.deepEqual(await waitForCount(8),combo)
  await delay(750)

  await chapter(5,'只换大招','输入「把大招换成上挑击飞」，点「修改选中」。已经排好的连招会保留。')
  await say(update,'修改选中')
  const swapped=await waitForCount(10)
  assert.deepEqual(swapped.slots.slice(0,2),combo.slots.slice(0,2))
  assert.equal(swapped.slots[2].id,combo.slots[2].id)
  assert.equal(swapped.slots[2].entry,swapped.skills[8].id)
  assert.deepEqual(swapped.skills.slice(0,8),combo.skills)
  await playToEnd()

  await chapter(6,'试试新的收尾','再点穿身、普攻和上挑击飞，生成第二套连招。上挑命中后，对手才会腾空。')
  const final=await arrange(swapped,['穿身','普攻','上挑击飞'],['through','basic','rising','launch'])
  const [rise,lift]=final.skills.slice(-2)
  assert.ok(final.graph.edges.some(e=>e.from===rise.id&&e.to===lift.id&&e.when==='contact'&&e.passive))
  await keep(final,'上挑击飞.skillproject')
  assert.deepEqual(errors,[])
  const result=await guide.finish()
  await writeFile(join(dir,'guide.json'),JSON.stringify({...result,first,update,errors},null,2))
  console.log(result.movie,result.frames,'帧',result.seconds,'秒')
}catch(e){
  await page.screenshot({path:join(dir,'failure.jpg')}).catch(()=>{})
  await guide?.finish().catch(()=>{})
  throw e
}finally{await browser.close()}
