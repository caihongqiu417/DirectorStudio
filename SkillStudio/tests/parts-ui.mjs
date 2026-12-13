// 先启动工作台，设 SKILL_PORT 和可选的 STUDY 输出目录，运行 node tests/parts-ui.mjs。
// GUIDE=1 另录一段无声的真实操作，保留操作时长和桌面等待时间。每次录制使用新目录。
import assert from 'node:assert/strict'
import {mkdir,mkdtemp,readFile,writeFile} from 'node:fs/promises'
import {homedir} from 'node:os'
import {join,resolve} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {chromium} from 'playwright-core'
import {beginGuide} from './guide-capture.mjs'

const base=join(homedir(),'Documents/SkillStudioDev/step/parts-test')
await mkdir(base,{recursive:true})
const out=process.env.STUDY?resolve(process.env.STUDY):await mkdtemp(join(base,'run-'))
await mkdir(out,{recursive:true})
process.env.TEMP=process.env.TMP=out
const url='http://127.0.0.1:'+(process.env.SKILL_PORT||49341)+'/?graph&review'
const report={url,checks:[],previews:[],wiring:[],review:{},errors:[],passed:false}
console.log(url,out)
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--use-angle=d3d11','--ignore-gpu-blocklist','--disable-background-timer-throttling']})
const page=await browser.newPage({viewport:{width:1440,height:992},acceptDownloads:true})
page.setDefaultTimeout(15000)
page.on('pageerror',e=>report.errors.push(e.message))
page.on('dialog',async d=>{
  if(d.type()==='confirm'&&d.message().includes('替换当前工程'))await d.accept()
  else{report.errors.push(d.message());await d.dismiss()}
})

let guide
const parts=page.locator('[data-skill-parts]')
const button=name=>page.getByRole('button',{name,exact:true})
const click=locator=>guide?guide.click(locator):locator.click()
const press=name=>click(button(name))
const chapter=(...args)=>guide?.chapter(...args)
const pause=ms=>guide&&wait(ms)
const field=name=>parts.getByLabel(name,{exact:true})
const snap=name=>page.screenshot({path:join(out,name+'.jpg'),quality:94})
const data=()=>page.evaluate(()=>JSON.parse(JSON.stringify(window.review.state().data.project)))
const change=(p,update)=>{const next=structuredClone(p);update(next);return next}

async function ready(n){
  await page.waitForFunction(n=>{
    const view=window.review?.state()
    return document.querySelector('[role=alert]')||view?.ready&&view.data.project.skills.length===n
  },n,{timeout:60000})
  const alert=page.getByRole('alert')
  if(await alert.isVisible())throw Error(await alert.innerText())
  return data()
}
async function check(label,p,index){
  assert.deepEqual(await ready(p.skills.length),p,label+' 改动了其他字段')
  if(index!=null){
    await parts.waitFor()
    assert.equal(await page.evaluate(()=>window.review.state().data.skill.id),p.skills[index].id,label+' 选择有误')
  }
  report.checks.push({label,index,values:p.skills.map(({id,area,speed,volume,expression})=>({id,area,speed,volume,expression})),edges:p.graph?.edges})
}
async function expand(number,p){
  await press('展开第'+number+'段蓝图')
  await check('展开第'+number+'段',p,number-1)
  for(const name of ['动作节点','声音节点','命中节点','落空节点',p.skills[number-1].melee?'近战范围节点':'飞行轨迹节点'])
    await button(name).waitFor()
}
async function number(label,n){
  const input=field(label)
  await click(input)
  await input.fill(String(n))
  await pause(350)
  await input.press('Enter')
}
async function connect(from,to){
  const a=field(from),b=field(to)
  if(guide)await guide.drag(a,b)
  else{
    await a.hover()
    const target=await b.boundingBox()
    await page.mouse.down()
    await page.mouse.move(target.x+target.width/2,target.y+target.height/2,{steps:18})
    await page.mouse.up()
  }
}
async function wiring(label){
  const frames=await parts.evaluate(async root=>{
    const samples=[]
    for(let i=0;i<4;i++){
      await new Promise(resolve=>requestAnimationFrame(resolve))
      const nodes=root.querySelectorAll('.react-flow__node').length
      const paths=Array.from(root.querySelectorAll('.react-flow__edge-path')).filter(p=>p.getTotalLength()>0)
      const time=window.review.state().data.time
      samples.push({time,nodes,edges:paths.length})
    }
    return samples
  })
  report.wiring.push({label,frames})
  assert.ok(frames.at(-1).time>frames[0].time,label+' 没有在播放')
  assert.ok(frames.every(f=>f.nodes>=3&&f.edges>=f.nodes-1),label+' 播放中缺少连线 '+JSON.stringify(frames))
}
async function save(name,p){
  await press('采用')
  const [file]=await Promise.all([page.waitForEvent('download'),press('保存')])
  const path=join(out,name+'.skillproject')
  await file.saveAs(path)
  assert.deepEqual(JSON.parse(await readFile(path,'utf8')),p,name+' 保存与候选不符')
  return path
}
async function reopen(name,path,p){
  await press('新建空工程')
  await ready(0)
  const [chooser]=await Promise.all([page.waitForEvent('filechooser'),press('打开工程')])
  await chooser.setFiles(path)
  await check(name+' 重开',p)
  await parts.waitFor({state:'hidden'})
}
async function play(label,p,index,expected){
  await press(index===0?'试放整图':'试放本招')
  await page.waitForFunction(id=>{
    const v=window.review.state().data
    return v.skill.id===id&&v.time>0
  },p.skills[index].id)
  await button('从头播放').waitFor()
  const casts=await page.evaluate(()=>{
    const {project,time}=window.review.state().data
    return window.review.combat(Math.round(time*project.fps)).casts
  })
  assert.deepEqual(casts.map(c=>c.id),expected.map((_,i)=>p.skills[index+i].id),label+' 触发路径不对')
  assert.deepEqual(casts.map(c=>c.contacts.some(h=>h.target>0&&!h.immune)),expected,label+' 命中不符')
  report.previews.push({label,casts})
  await check(label,p,index===0?undefined:index)
  await snap(label)
}
async function flight(label,p){
  const i=Math.ceil((p.skills[0].release+.2)*p.fps)
  const {image,frame}=await page.evaluate(i=>window.review.sample(i),i)
  assert.ok(frame.shots.length,label+' 缺少飞行体')
  await writeFile(join(out,label+'.jpg'),Buffer.from(image.split(',')[1],'base64'))
  report.previews.push({label,frame:i,shots:frame.shots})
  return frame.shots
}

try{
  await page.goto(url)
  await ready(0)
  if(process.env.GUIDE==='1')guide=await beginGuide(page,out)
  await chapter(1,'搭三连','从空白开始，点「普攻 → 重击 → 普攻」。看过一遍，点「采用」。')
  await press('普攻 → 重击 → 普攻')
  const original=await ready(3)
  assert.deepEqual(original.skills.map(s=>s.melee.kind),['basic','heavy','basic'])
  await pause(2600)
  await press('采用')

  await chapter(2,'打开中间这一招','点重击卡上的「展开」。把近战范围改到 0.5 米，试试打空的情况。')
  await expand(2,original)
  await press('近战范围节点')
  await pause(650)
  await snap('01-重击内部')
  const small=change(original,p=>p.skills[1].area=.5)
  await number('近战范围',.5)
  await check('只改第二招的范围',small,1)
  await wiring('近战')

  await chapter(3,'落空时才接普攻','从「落空」右侧的橙点拖到「接第3段」左侧。退一步，再重做，看看连线的变化。')
  await connect('落空出口','接入第3段')
  const branch=change(small,p=>p.graph.edges.find(e=>e.to===p.skills[2].id).when='miss')
  await check('只改接第三段的条件',branch,1)
  await press('接第3段')
  assert.equal(await field('触发时机').inputValue(),'miss')
  await pause(400)
  await press('退一步')
  await check('退回范围修改',small,1)
  await press('重做一步')
  await check('恢复落空条件',branch,1)
  await play('02-重击落空接普攻',branch,1,[false,true])
  await play('02b-整图重击落空接普攻',branch,0,[true,false,true])

  await chapter(4,'保存后再打开','点「采用」和「保存」。新建空工程，打开刚保存的文件，展开第二段。')
  const path=await save('重击落空时补普攻',branch)
  await reopen('三连',path,branch)
  await expand(2,branch)
  await press('近战范围节点')
  assert.equal(Number(await field('近战范围').inputValue()),.5)

  await chapter(5,'改远一点再试','把范围改到 2 米，点「试放整图」。重击能打到对方了，最后一下就不再触发。')
  const wide=change(branch,p=>p.skills[1].area=2)
  await number('近战范围',2)
  await check('重开后改大范围',wide,1)
  await play('03-重击命中停在第二段',wide,0,[true,true])
  const widePath=await save('重击命中不补普攻',wide)
  if(guide){
    report.guide=await guide.finish()
    guide=undefined
    report.review.guide={fps:30,end:report.guide.frames-1}
  }

  await reopen('扩大范围',widePath,wide)
  await expand(2,wide)
  await press('接第3段')
  assert.equal(await field('触发时机').inputValue(),'miss')
  await field('触发时机').selectOption('contact')
  const onHit=change(wide,p=>p.graph.edges.find(e=>e.to===p.skills[2].id).when='contact')
  await check('改成命中再接',onHit,1)
  await number('等待秒数',.6)
  const later=change(onHit,p=>p.graph.edges.find(e=>e.to===p.skills[2].id).wait=.6)
  await check('等待后接普攻',later,1)
  await play('04-命中后延时接招',later,1,[true,true])
  assert.ok(Math.abs(report.previews.at(-1).casts[1].start-later.skills[1].release-.6)<1e-6)
  await press('断开')
  const split=change(later,p=>p.graph.edges=p.graph.edges.filter(e=>e.to!==p.skills[2].id))
  await check('断开保留三段',split,1)
  await press('退一步')
  await check('恢复连接',later,1)
  await press('放弃')
  await check('放弃后保留原条件',wide)
  await press('动作节点')
  const big=change(wide,p=>p.skills[1].expression={weight:1,shade:'light',amplitude:1.2})
  await number('动作幅度',1.2)
  await check('只扩大重击动作',big,1)
  const heavy=change(big,p=>p.skills[1].expression.weight=1.4)
  await number('打击力度',1.4)
  await check('只加重打击力度',heavy,1)
  await press('外观节点')
  await field('特效明暗').selectOption('ink')
  const ink=change(heavy,p=>p.skills[1].expression.shade='ink')
  await check('只改重击为墨色',ink,1)
  await snap('重击外观')
  await reopen('墨色重击',await save('单招加重改墨色',ink),ink)

  await press('新建空工程')
  await ready(0)
  await page.getByLabel('蓝图描述',{exact:true}).fill('向对手沿直线发射一枚蓝色冰球')
  await press('生成蓝图')
  const orb=await ready(1)
  assert.equal(orb.skills[0].path,'line')
  await press('采用')
  await expand(1,orb)
  await press('飞行轨迹节点')
  const slow=await flight('05-原速',orb)
  const fast=change(orb,p=>p.skills[0].speed=10)
  await number('飞行速度',10)
  await check('只改飞行速度',fast,0)
  await wiring('远程')
  await snap('06-冰球内部')
  const shots=await flight('07-加速',fast)
  assert.equal(shots[0].target,slow[0].target)
  assert.ok(shots[0].progress>slow[0].progress)
  await press('退一步')
  await check('撤销加速',orb,0)
  await press('重做一步')
  await check('重做加速',fast,0)
  const ice=await save('加快冰球',fast)
  await reopen('冰球',ice,fast)
  await expand(1,fast)
  await press('飞行轨迹节点')
  assert.equal(Number(await field('飞行速度').inputValue()),10)
  assert.deepEqual(await flight('08-重开加速',fast),shots)
  await press('声音节点')
  await number('音量',.25)
  const quiet=change(fast,p=>p.skills[0].volume=.25)
  await check('重开后只改音量',quiet,0)
  await snap('09-改音量')
  await press('返回整套')
  await parts.waitFor({state:'hidden'})
  await reopen('减小音量',await save('加速后调小声音',quiet),quiet)
  await expand(1,quiet)
  await press('镜头节点')
  await field('镜头').selectOption('push')
  const close=change(quiet,p=>p.skills[0].camera='push')
  await check('远程跟进镜头',close,0)
  await press('命中节点')
  const effect=close.skills[0].effect==='freeze'?'root':'freeze'
  await field('命中状态').selectOption(effect)
  const active=change(close,p=>p.skills[0].effect=effect)
  await check('远程命中附加状态',active,0)
  await press('状态生效节点')
  await number('持续时间',1.5)
  const timed=change(active,p=>p.skills[0].duration=1.5)
  await check('状态持续时间',timed,0)
  await snap('10-状态生效')
  await reopen('命中状态',await save('冰球命中带状态',timed),timed)
  await expand(1,timed)
  await press('状态生效节点')
  await field('接到').selectOption('new:dash')
  const linked=await ready(2)
  assert.equal(linked.graph.behaviors[linked.skills[1].id].kind,'dash')
  assert.equal(linked.graph.edges.at(-1).when,'active')
  await press('退一步')
  await check('撤销新增后续不留空节点',timed,0)
  await press('重做一步')
  await check('恢复状态生效后突进',linked,0)
  await press('接第2段')
  await press('查看后一段')
  await press('结束节点')
  await field('接到').selectOption('new:sweep')
  const assembled=await ready(3)
  assert.equal(assembled.skills[2].melee.kind,'sweep')
  assert.equal(assembled.graph.edges[1].when,'finish')
  await check('从突进后新接横扫',assembled,1)
  await reopen('新建后续',await save('冰球生效后突进横扫',assembled),assembled)
  await expand(1,assembled)
  await press('试放整图')
  await button('从头播放').waitFor()
  const replay=await page.evaluate(()=>window.review.combat(0).casts)
  assert.deepEqual(replay.map(c=>c.id),assembled.skills.map(q=>q.id))
  report.previews.push({label:'冰球生效后突进横扫',casts:replay})

  await press('新建空工程')
  await ready(0)
  await press('突进挑飞，落地接强化普攻')
  const combo=await ready(5)
  await press('采用')
  const id=combo.skills[0].id
  assert.equal(combo.graph.behaviors[id].kind,'dash')
  await press('展开第1段蓝图')
  await number('行为时长',.6)
  const dash=change(combo,p=>p.graph.behaviors[id].duration=.6)
  await check('只改突进时长',dash,0)
  await snap('11-位移内部')
  await reopen('突进时长',await save('延长突进',dash),dash)
  assert.deepEqual(report.errors,[])
  report.passed=true
  console.log('通过',report.checks.length,'次工程对照，试放与同帧采样',report.previews.length,'组',report.guide?.seconds??'未录制')
}catch(e){
  report.failure=e.stack
  await snap('failure').catch(()=>{})
  await guide?.finish().catch(()=>{})
  throw e
}finally{
  await writeFile(join(out,'report.json'),JSON.stringify(report,null,2))
  await browser.close()
}
