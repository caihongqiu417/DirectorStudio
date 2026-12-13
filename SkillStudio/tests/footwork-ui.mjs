// 从空白三连验证换脚。只由可见控件编辑，review 读取整图的真实施放、脚踝和画面。
// 运行 node tests/footwork-ui.mjs。可用 SKILL_PORT、STUDY 指定服务及输出目录。
import assert from 'node:assert/strict'
import {mkdir,mkdtemp,readFile,writeFile} from 'node:fs/promises'
import {homedir} from 'node:os'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright-core'

const base=join(homedir(),'Documents/SkillStudioDev/step/footwork-ui')
await mkdir(base,{recursive:true})
const out=process.env.STUDY?resolve(process.env.STUDY):await mkdtemp(join(base,'run-'))
await mkdir(out,{recursive:true})
process.env.TEMP=process.env.TMP=out
const url='http://127.0.0.1:'+(process.env.SKILL_PORT||48938)+'/?graph&review'
const report={url,units:'米、秒，作品帧从零开始。脚踝相对角色逻辑位置，不能代替鞋底接地测量。',checks:[],takes:{},errors:[],passed:false}
console.log(url,out)
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--use-angle=d3d11','--ignore-gpu-blocklist']})
const page=await browser.newPage({viewport:{width:1536,height:966},acceptDownloads:true})
page.setDefaultTimeout(20000)
page.on('pageerror',e=>report.errors.push(e.message))
page.on('dialog',async d=>{
  if(d.type()==='confirm'&&d.message().includes('替换当前工程'))await d.accept()
  else{report.errors.push(d.message());await d.dismiss()}
})
const button=name=>page.getByRole('button',{name,exact:true})
const click=name=>button(name).click()
const parts=page.locator('[data-skill-parts]')
const input=name=>parts.getByLabel(name,{exact:true})
const mode=input('步法'),stride=input('步幅')
const alert=page.getByRole('alert')
const snap=name=>page.screenshot({path:join(out,name+'.jpg'),quality:95})
const write=(name,obj)=>writeFile(join(out,name+'.json'),JSON.stringify(obj,null,2))
const say=async text=>{
  await page.getByLabel('蓝图描述',{exact:true}).fill(text)
  await click('修改选中')
}
async function ready(n){
  await page.waitForFunction(n=>{
    const v=window.review?.state()
    return document.querySelector('[role=alert]')||v?.ready&&v.data.project.skills.length===n
  },n,{timeout:60000})
  if(await alert.isVisible())throw Error(await alert.innerText())
  if(await button('暂停').isVisible())await click('暂停')
  return page.evaluate(()=>{
    const {project,skill}=window.review.state().data
    return {project:JSON.parse(JSON.stringify(project)),id:skill?.id}
  })
}
function edit(p,patch,i=1){
  const next=structuredClone(p)
  const s=next.skills[i]
  s.expression={amplitude:1,weight:1,shade:'light',...s.expression,...patch}
  return next
}
async function check(label,p,i=1){
  const state=await ready(p.skills.length)
  assert.deepEqual(state.project,p,label+' 改动范围超出预期')
  const s=p.skills[i]
  assert.equal(state.id,s.id,label+' 焦点跳到其他招式')
  assert.equal(await parts.getAttribute('data-skill-parts'),s.id)
  assert.equal(await mode.inputValue(),s.expression?.step??'auto')
  assert.equal(+await stride.inputValue(),s.expression?.stride??1)
  assert.equal(await stride.isDisabled(),s.expression?.step==='stay')
  report.checks.push({label,selected:s.id,expression:s.expression,range:s.area})
}
async function expand(p,i=1){
  await click('展开第'+(i+1)+'段蓝图')
  await click('步法节点')
  await check('展开第'+(i+1)+'段',p,i)
}
async function saveAndReopen(label,p){
  await click('采用')
  const [file]=await Promise.all([page.waitForEvent('download'),click('保存')])
  const path=join(out,label+'.skillproject')
  await file.saveAs(path)
  assert.deepEqual(JSON.parse(await readFile(path,'utf8')),p,label+' 文件与候选不一致')
  await click('新建空工程')
  await ready(0)
  const [chooser]=await Promise.all([page.waitForEvent('filechooser'),click('打开工程')])
  await chooser.setFiles(path)
  assert.deepEqual((await ready(3)).project,p,label+' 重开不一致')
  await expand(p)
}

// 每次从第一段开始回放，避免单独播放第二段改变自动换步的前后文。
// 用真实接触帧定位，窗口只覆盖本次出手和随后的短暂承重。
async function measure(label,p){
  await click('试放整图')
  await page.waitForFunction(id=>window.review.state().data.skill.id===id,p.skills[0].id)
  assert.deepEqual((await ready(3)).project,p)
  const at=i=>page.evaluate(i=>window.review.combat(i),i)
  const {casts}=await at(0)
  assert.deepEqual(casts.map(c=>c.id),p.skills.map(s=>s.id))
  const events=casts.map(c=>{
    const {time,target}=c.contacts.find(h=>h.target>0&&!h.immune&&!h.secondary)
    return {id:c.id,start:c.start,release:c.release,target,time:c.start+time,frame:Math.ceil((c.start+time)*p.fps-1e-8)}
  })
  if(report.events)assert.deepEqual(events,report.events,label+' 触发时间或目标发生变化')
  else report.events=events
  const hit=events[1].frame
  const from=Math.max(events[0].frame+1,hit-Math.floor(.25*p.fps))
  const to=Math.min(events[2].frame-1,hit+Math.floor(.2*p.fps))
  const frames=[]
  for(let i=from;i<=to;i++){
    const {motion,ankleL,ankleR,hip,contacts}=await at(i)
    const root=motion.find(a=>a.target===p.actors[0].id).pos
    const local=q=>[q.x-root.x,q.y-root.y,q.z-root.z]
    const row={i,root,left:local(ankleL),right:local(ankleR),hip:local(hip)}
    for(const part of [row.left,row.right,row.hip])assert.ok(part.every(Number.isFinite))
    const reached=contacts.some(c=>c.target===events[1].target&&Math.abs(c.time-events[1].time)<1e-6)
    assert.equal(reached,i>=hit,label+' 实际事件没有对齐第二招')
    frames.push(row)
  }
  const {image}=await page.evaluate(i=>window.review.sample(i),hit)
  await writeFile(join(out,label+'-接触.jpg'),Buffer.from(image.split(',')[1],'base64'))
  const sample={fps:p.fps,events,frames}
  await write(label,sample)
  return frames
}
function compared(label,rows,stay){
  const peak=items=>Math.max(...items)
  const bySide=side=>{
    const d=rows.map((r,i)=>{
      const [x,y,z]=r[side], [sx,sy,sz]=stay[i][side]
      assert.equal(r.i,stay[i].i)
      assert.deepEqual(r.root,stay[i].root)
      return {i:r.i,travel:Math.hypot(x-sx,z-sz),height:y-sy}
    })
    const impact=d.find(q=>q.i===report.events[1].frame)
    return {travel:peak(d.map(q=>q.travel)),lift:peak(d.map(q=>q.height)),impact}
  }
  const result={left:bySide('left'),right:bySide('right')}
  report.takes[label]=result
  console.log(label,result.left.travel.toFixed(3),result.right.travel.toFixed(3))
  return result
}
function checkSide(take,side){
  const main=take[side],other=take[side==='left'?'right':'left']
  assert.ok(main.impact.travel>.05&&main.impact.travel>other.impact.travel+.04,side+' 未明显迈出')
  assert.ok(main.lift>.025,side+' 没有可见抬脚')
  assert.ok(Math.abs(main.impact.height)<.025,side+' 到出手时没有落回')
}
try{
  await page.goto(url)
  await ready(0)
  await click('普攻 → 重击 → 普攻')
  const {project:original}=await ready(3)
  assert.deepEqual(original.skills.map(s=>s.melee.kind),['basic','heavy','basic'])
  assert.equal(original.skills[0].name,original.skills[2].name)
  await click('采用')
  await expand(original)
  const auto=await measure('自动换步',original)
  await expand(original)
  await mode.selectOption('stay')
  const fixed=edit(original,{step:'stay'})
  await check('原地',fixed)
  await snap('原地')
  const stay=await measure('原地',fixed)
  const defaults=compared('自动换步',auto,stay)
  assert.ok(Math.max(defaults.left.travel,defaults.right.travel)>.05)
  await expand(fixed)
  await mode.selectOption('right')
  const full=edit(fixed,{step:'right'})
  await check('右脚迈出',full)
  const right=compared('右脚',await measure('右脚',full),stay)
  checkSide(right,'right')
  await expand(full)
  await stride.fill('0.7')
  await stride.press('Enter')
  const short=edit(full,{stride:.7})
  await check('右脚缩至 0.7 倍',short)
  await click('退一步')
  await check('撤销步幅保留右脚',full)
  await click('重做一步')
  await check('恢复步幅',short)
  await snap('右脚小步')
  const before=await measure('右脚小步',short)
  const small=compared('右脚小步',before,stay)
  checkSide(small,'right')
  assert.ok(small.right.impact.travel<right.right.impact.travel-.02,'减小步幅没有缩短落点')
  await saveAndReopen('重击右脚小步',short)
  const after=await measure('右脚小步重开',short)
  assert.deepEqual(after,before,'重开后逐帧姿势改变')
  await expand(short)

  const prompt='这下换左脚迈出'
  await say(prompt)
  const left=edit(short,{step:'left'})
  await check(prompt,left)
  await snap('口语换左脚')
  const other=compared('左脚小步',await measure('左脚小步',left),stay)
  checkSide(other,'left')
  await saveAndReopen('重击左脚小步',left)
  await click('返回整套')
  await expand(left,2)
  await mode.selectOption('stay')
  await check('同名普攻只改第三段',edit(left,{step:'stay'},2),2)
  await click('放弃')
  assert.deepEqual((await ready(3)).project,left)

  // 在精修中用玩家实际可用的动作锁，尝试从蓝图继续修改。
  if(await parts.isVisible())await click('返回整套')
  await click('精修第2段')
  await click('锁定')
  await click('采用')
  await click('技能蓝图')
  const locked=structuredClone(left)
  locked.locks.push({id:left.skills[1].id,part:'action'})
  await expand(locked)
  await mode.selectOption('right')
  await alert.waitFor()
  report.lock=await alert.innerText()
  assert.match(report.lock,/锁定/)
  await snap('锁定拒绝')
  await click('关闭提示')
  await check('动作锁保护步法',locked)

  await click('新建空工程')
  await ready(0)
  await page.getByLabel('蓝图描述',{exact:true}).fill('向对手沿直线发射一枚蓝色冰球')
  await click('生成蓝图')
  const remote=(await ready(1)).project
  assert.equal(remote.skills[0].path,'line')
  await click('展开第1段蓝图')
  await button('飞行轨迹节点').waitFor()
  assert.equal(await button('步法节点').count(),0)
  assert.deepEqual((await ready(1)).project,remote)
  await snap('远程不显示步法')
  report.remote=true
  assert.deepEqual(report.errors,[])
  report.passed=true
  console.log('通过',report.checks.length,'次完整工程与选区对照')
}catch(e){
  report.failure=e.stack
  await snap('failure').catch(()=>{})
  throw e
}finally{
  await write('report',report)
  await browser.close()
}
