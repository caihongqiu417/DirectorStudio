import {homedir as reviewHome} from 'node:os'
// 从空工程开始：node tests/impact-ui.mjs。默认 CASES=edit,hit,miss。
// 加 before 录原稿。仅 CASES=hit 或 miss 可复用已保存的工程。
// CAMERAS=素排,全身,反面,演出 作用于所有指定录像，CAMERAS=none 只做检查。
import assert from 'node:assert/strict'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {join,resolve,extname} from 'node:path'
import {execFileSync} from 'node:child_process'
import {chromium} from 'playwright-core'

const out=resolve(process.env.STUDY||reviewHome() + '/Documents/SkillStudioDev/impact/main')
await mkdir(out,{recursive:true})
process.env.TEMP=process.env.TMP=out
const url='http://127.0.0.1:'+(process.env.SKILL_PORT||48938)+'/?review&graph'
const list=s=>[...new Set(s.split(/[,，]/).map(x=>x.trim()).filter(Boolean))]
const cases=list(process.env.CASES||'edit,hit,miss')
const all=['素排','全身','反面','演出']
const cameras=process.env.CAMERAS==='none'?[]:process.env.CAMERAS?list(process.env.CAMERAS):undefined
assert.ok(cases.length&&cases.every(k=>['edit','before','hit','miss'].includes(k)),'请检查 CASES')
assert.ok(!cameras||cameras.every(k=>all.includes(k)),'请检查 CAMERAS')
const rawFile='before.skillproject',workFile='impact.skillproject',packFile='impact.skillpack'
const write=(file,value)=>writeFile(join(out,file),JSON.stringify(value,null,2))
const read=async file=>JSON.parse(await readFile(join(out,file),'utf8'))
const report={url,cases,edits:[],review:{},errors:[],units:'零基作品帧，秒，米，度。surface 是发光末端到对方最终蒙皮三角面的无符号距离。'}
console.log(out,cases,cameras??'默认机位')
const browser=await chromium.launch({channel:'chrome',headless:true,args:[
  '--use-angle=d3d11','--enable-webgl','--ignore-gpu-blocklist','--disable-background-timer-throttling'
]})
const page=await browser.newPage({viewport:{width:1536,height:966},acceptDownloads:true})
page.setDefaultTimeout(60000)
page.on('pageerror',e=>{report.errors.push(e.message);console.error(e.message)})
page.on('dialog',async d=>{
  if(d.type()==='confirm'&&d.message().includes('替换当前工程'))await d.accept()
  else{report.errors.push(d.message());await d.dismiss()}
})
const button=name=>page.getByRole('button',{name,exact:true})
const click=name=>button(name).click()
const project=()=>page.evaluate(()=>JSON.parse(JSON.stringify(window.review.state().data.project)))
const snap=file=>page.screenshot({path:join(out,file+'.jpg'),quality:90})
const pause=async()=>{if(await button('暂停').isVisible())await click('暂停')}
const alert=page.getByRole('alert')
async function waitState(n,value){
  await page.waitForFunction(([n,value])=>{
    const state=window.review?.state(),p=state?.data.project
    if(document.querySelector('[role=alert]'))return true
    return state?.ready&&p.skills.length===n&&(!value||p.skills.every(s=>
      ['amplitude','weight','shade'].every(key=>s.expression?.[key]===value[key])))
  },[n,value],{timeout:30000})
  if(await alert.isVisible())throw Error(await alert.innerText())
  await pause()
  return project()
}
async function open(file,expected){
  await click('新建空工程')
  await waitState(0)
  await page.locator('header input[type=file]').setInputFiles(join(out,file))
  assert.deepEqual(await waitState(expected.skills.length),expected,file+' 重开不一致')
  await page.waitForFunction(id=>window.review.state().data.skill?.id===id,expected.previewEntry??expected.skills[0].id)
}
async function save(action,name){
  const timeout=300000
  const result=Promise.race([page.waitForEvent('download',{timeout}),alert.innerText({timeout})])
  await click(action)
  const item=await result
  if(typeof item==='string')throw Error(item)
  const extension=extname(item.suggestedFilename())
  if(action!=='录像')assert.equal(extension,extname(name))
  else assert.ok(['.mp4','.webm'].includes(extension))
  const file=action==='录像'?name+extension:name
  await item.saveAs(join(out,file))
  await item.delete()
  return file
}

const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)
function turn(a,b,c){
  const l=distance(a,b),r=distance(b,c)
  if(l<1e-5||r<1e-5)return null
  const dot=(b.x-a.x)*(c.x-b.x)+(b.y-a.y)*(c.y-b.y)+(b.z-a.z)*(c.z-b.z)
  return Math.acos(Math.min(1,Math.max(-1,dot/(l*r))))*180/Math.PI
}
const sumPath=(points,key)=>points.slice(1).reduce((d,q,i)=>d+distance(points[i][key],q[key]),0)
function windowStats(points,contact){
  const heights=points.map(x=>x.tip.y)
  return {from:points[0].frame,to:points.at(-1).frame,tipPath:sumPath(points,'tip'),handPath:sumPath(points,'hand'),
    verticalSpan:Math.max(...heights)-Math.min(...heights),
    fromContact:Math.max(...points.map(q=>distance(q.tip,contact.tip)))}
}
async function audit(label,p,hit=true){
  const fps=p.fps,frameOf=sec=>Math.ceil(sec*fps-1e-8)
  const at=(index,target)=>page.evaluate(([i,id])=>window.review.combat(i,id),[index,target])
  const {casts}=await at(0)
  assert.deepEqual(casts.map(c=>c.kind),['basic','heavy','basic'])
  const hits=casts.flatMap(c=>c.contacts.filter(k=>k.target>0&&!k.immune)
    .map(k=>({id:c.id,target:k.target,time:c.start+k.time})))
  assert.equal(hits.length,hit?3:0,label+' 命中数量')
  const opponent=p.actors.find(a=>a.team!==p.actors[0].team)
  const contacts=casts.map(c=>{
    const h=hits.find(h=>h.id===c.id)
    if(hit)assert.ok(h,c.name+' 未命中')
    return {name:c.name,time:h?.time??c.start+c.release,target:h?.target??opponent.id,
      frame:frameOf(h?.time??c.start+c.release),hit:!!h}
  })
  const end=frameOf(casts.at(-1).start+p.skills.at(-1).release+p.skills.at(-1).recovery)
  const frames=[]
  // 每帧重采实际视图骨架。只有出手及其相邻帧需要逐三角面测距。
  for(let i=0;i<=end;i++){
    const near=contacts.find(c=>Math.abs(c.frame-i)<=1)
    const {tip,hand,foot,surface,contacts:events}=await at(i,near?.target)
    assert.ok([tip,hand,foot].every(v=>v&&[v.x,v.y,v.z].every(Number.isFinite)),'骨架无效 '+i)
    if(near){
      assert.ok(Number.isFinite(surface)&&surface>=0)
      const exists=events.some(e=>e.target===near.target&&Math.abs(e.time-near.time)<1e-6)
      assert.equal(exists,hit&&i>=near.frame,label+' 触发帧 '+i)
    }
    const prev=frames.at(-1)
    frames.push({frame:i,tip,hand,foot,surface,step:prev?distance(prev.tip,tip):0})
  }
  for(let i=1;i<end;i++)frames[i].turn=turn(frames[i-1].tip,frames[i].tip,frames[i+1].tip)
  const strokes=contacts.map((c,j)=>{
    const entry=frameOf(casts[j].start)
    const exit=casts[j+1]?frameOf(casts[j+1].start):end
    const point=frames[c.frame]
    return {...c,previousGap:frames[c.frame-1].surface,surface:point.surface,nextGap:frames[c.frame+1].surface,
      before:windowStats(frames.slice(entry,c.frame+1),point),
      after:windowStats(frames.slice(c.frame,exit+1),point)}
  })
  const transitions=[]
  for(const c of casts.slice(1)){
    const i=frameOf(c.start)
    assert.ok(distance((await at(i)).tip,frames[i].tip)<1e-4,'倒拖后道具末端位置不一致')
    transitions.push({name:c.name,frame:i,before:windowStats(frames.slice(i-3,i+1),frames[i]),
      after:windowStats(frames.slice(i,i+4),frames[i]),neighborhood:frames.slice(i-3,i+4)})
  }
  const summary={fps,end,hits:hits.length,tipPath:sumPath(frames,'tip'),handPath:sumPath(frames,'hand'),
    maxStep:Math.max(...frames.map(v=>v.step)),strokes}
  await write(label+'.json',{...summary,casts,transitions,frames})
  console.log(label,'总路程',summary.tipPath.toFixed(3),'米，出手帧与末端距离',strokes.map(h=>[h.frame,h.surface.toFixed(4)]))
  return {summary,frames}
}
function compare(reference,expanded,modified){
  const measurements={}
  for(const [label,x] of Object.entries({reference,expanded,modified})){
    const {summary,frames}=x
    assert.equal(frames.length,reference.frames.length)
    const offsets=frames.map((frame,i)=>distance(frame.tip,reference.frames[i].tip))
    measurements[label]={...summary,largestOffset:Math.max(...offsets),offsetFrame:offsets.indexOf(Math.max(...offsets))}
  }
  return measurements
}

function montage(file,name,indices,columns){
  const frames=[...new Set(indices)].sort((a,b)=>a-b)
  const select=frames.map(i=>'eq(n\\,'+i+')').join('+')
  const tile=columns+'x'+Math.ceil(frames.length/columns)
  execFileSync('ffmpeg',['-v','error','-y','-i',join(out,file),'-vf',
    'select='+select+',scale=384:-2,tile='+tile+':padding=2:color=black','-frames:v','1','-q:v','2',join(out,name+'.jpg')],
  {windowsHide:true})
  return frames
}
async function film(label,p,summary,defaults){
  const requested=cameras??defaults
  if(!requested.length)return
  await click('AI 与精修')
  for(const camera of requested){
    const name=label+'-'+camera,fx=camera!=='素排'
    await click(fx?camera:'全身')
    if((await button('显示特效').getAttribute('aria-pressed')==='true')!==fx)await click('显示特效')
    await page.waitForFunction(fx=>window.review.state().data.showFx===fx,fx)
    await page.waitForTimeout(320)
    const file=await save('录像',name)
    const probe=JSON.parse(execFileSync('ffprobe',['-v','error','-count_frames','-show_entries',
      'stream=codec_type,codec_name,avg_frame_rate,duration,nb_read_frames,channels,width,height:format=duration',
      '-of','json',join(out,file)],{encoding:'utf8',windowsHide:true}))
    const video=probe.streams.find(s=>s.codec_type==='video'),audio=probe.streams.find(s=>s.codec_type==='audio')
    assert.ok(video&&audio,'录像缺少画面或声音')
    const [num,den]=video.avg_frame_rate.split('/').map(Number)
    const end=Number(video.nb_read_frames)-1
    assert.equal(num/den,p.fps)
    assert.ok(end>=summary.end,'录像未覆盖最后收势')
    if(video.duration&&audio.duration)assert.ok(Math.abs(video.duration-audio.duration)<.05,'音画时长不一致')
    const sheet=montage(file,name,Array.from({length:16},(_,i)=>Math.round(i*end/15)),4)
    const adjacent=montage(file,name+'-出手',summary.strokes.flatMap(h=>[h.frame-1,h.frame,h.frame+1]),3)
    report.review[name]={file,fps:p.fps,end,video,audio,sheet,adjacent}
    console.log(file,video.nb_read_frames,'帧')
  }
  if(await button('显示特效').getAttribute('aria-pressed')==='false')await click('显示特效')
  await click('技能蓝图')
}

const defaults={amplitude:1,weight:1,shade:'light'}
async function tune(p,text,patch){
  const expected={...p,skills:p.skills.map(s=>({...s,expression:{...defaults,...s.expression,...patch}}))}
  await page.getByLabel('蓝图描述',{exact:true}).fill(text)
  await click('修改选中')
  const next=await waitState(3,expected.skills[0].expression)
  assert.deepEqual(next,expected,text+' 不能改动无关字段')
  report.edits.push({text,expressions:next.skills.map(s=>s.expression)})
  return next
}

try{
  await page.goto(url)
  await page.waitForFunction(()=>window.review?.state().ready,undefined,{timeout:90000})
  assert.equal((await project()).skills.length,0)
  let initial,finished,finalAudit
  if(cases.includes('edit')){
    await snap('空白')
    await click('普攻 → 重击 → 普攻')
    initial=await waitState(3)
    assert.deepEqual(initial.skills.map(s=>s.melee.kind),['basic','heavy','basic'])
    await click('采用')
    await save('保存',rawFile)
    assert.deepEqual(await read(rawFile),initial)
    const reference=await audit('original',initial)
    if(cases.includes('before'))await film('原稿',initial,reference.summary,['全身'])
    const big=await tune(initial,'这一套动作幅度再大点',{amplitude:1.2})
    const expanded=await audit('amplitude',big)
    const heavy=await tune(big,'这一套打得更重',{weight:1.2})
    finished=await tune(heavy,'这一套特效改成黑紫色',{shade:'ink'})
    await click('退一步')
    assert.deepEqual(await waitState(3,heavy.skills[0].expression),heavy)
    await click('重做一步')
    assert.deepEqual(await waitState(3,finished.skills[0].expression),finished)
    await snap('追改')
    await click('采用')
    await save('保存',workFile)
    await save('导出',packFile)
    assert.deepEqual(await read(workFile),finished)
    await open(packFile,finished)
    await open(workFile,finished)
    finalAudit=await audit('hit',finished)
    const comparison=compare(reference,expanded,finalAudit)
    await write('comparison.json',comparison)
    assert.ok(comparison.expanded.largestOffset>.001,'动作幅度已修改，但实际末端轨迹没有改变')
  }else if(cases.includes('before')){
    initial=await read(rawFile)
    await open(rawFile,initial)
    await film('原稿',initial,(await audit('original',initial)).summary,['全身'])
  }
  if(cases.includes('hit')){
    if(!finished){finished=await read(workFile);await open(workFile,finished)}
    finalAudit??=await audit('hit',finished)
    await film('命中',finished,finalAudit.summary,all)
  }
  if(cases.includes('miss')){
    const missed=structuredClone(finished??await read(workFile))
    const caster=missed.actors[0]
    // 对手沿原有朝向退后四米，角色动作、所有效果和帧率原样保留。
    for(const a of missed.actors)if(a.team!==caster.team){
      const dx=a.pos.x-caster.pos.x,dz=a.pos.z-caster.pos.z,r=Math.hypot(dx,dz)
      a.pos.x+=r?4*dx/r:4
      a.pos.z+=r?4*dz/r:0
    }
    await write('miss.skillproject',missed)
    await open('miss.skillproject',missed)
    const miss=await audit('miss',missed,false)
    await film('落空',missed,miss.summary,['全身'])
  }
  assert.deepEqual(report.errors,[])
  report.passed=true
}catch(e){
  report.passed=false
  report.failure=String(e.stack??e)
  await snap('failure').catch(()=>{})
  console.error((await page.locator('body').innerText().catch(()=>'' )).slice(0,700))
  throw e
}finally{
  await write('report.json',report)
  await browser.close()
}
