import {homedir as reviewHome} from 'node:os'
// node tests/drive-ui.mjs  从主入口打开示例，采样、追改、保存重开并录像。
// CASES=guard,shadow,mix  VERSIONS=default,edit  CAMERAS=素排,演出,反面
// CAMERAS=none 仅测数值。FAST=1 仅采冲刺、接招、命中邻帧。PAIRS=1 另存原速双画面。
// VERIFY_ONLY=1 只复查已生成的时间、帧号和指定影片，不启动浏览器。
import assert from 'node:assert/strict'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {execFileSync} from 'node:child_process'
import {chromium} from 'playwright-core'

const home=reviewHome() + '/Documents/SkillStudioDev'
const old=join(home,'loadout/review')
const out=resolve(process.env.STUDY||join(home,'impact/drive'))
const examples=fileURLToPath(new URL('../examples/',import.meta.url))
const names={guard:'15-approach',shadow:'16-return',mix:'17-mixed'}
const presets={'素排':'wide','全身':'wide','反面':'back','演出':'film'}
const prompt='这一套动作幅度再大点，打得更重，特效改成黑紫色'
const url='http://127.0.0.1:'+(process.env.SKILL_PORT||48938)+'/?review&graph'
const list=value=>[...new Set(value.split(/[,，]/).map(s=>s.trim()).filter(Boolean))]
const cases=list(process.env.CASES||'guard,shadow,mix')
const versions=list(process.env.VERSIONS||'default,edit')
const only=process.env.VERIFY_ONLY==='1',fast=process.env.FAST==='1'
const cameras=v=>process.env.CAMERAS==='none'?[]:list(process.env.CAMERAS||(v==='edit'?'素排,演出,反面':'素排,演出'))
assert.ok(cases.length&&cases.every(k=>Object.hasOwn(names,k)),'请检查 CASES')
assert.ok(versions.length&&versions.every(v=>['default','edit'].includes(v)),'请检查 VERSIONS')
assert.ok(versions.every(v=>cameras(v).every(k=>Object.hasOwn(presets,k))),'请检查 CAMERAS')
await mkdir(out,{recursive:true})
process.env.TEMP=process.env.TMP=out
const read=async path=>JSON.parse(await readFile(path,'utf8'))
const save=(name,data)=>writeFile(join(out,name),JSON.stringify(data,null,2))
const reference=(await read(join(old,'report.json'))).review
const report={cases,versions,prompt,only,fast,review:{},measurements:{},errors:[],
  notes:'零基帧，秒，米。对照图左为原片，右为当前版本。surface 是末端到目标最终蒙皮的无符号距离，命中以引擎事件为准。'}
const close=(actual,expected,label)=>assert.ok(Math.abs(actual-expected)<1e-6,label+'，实际 '+actual+'，原片 '+expected)
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)
const sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z})
const seq=(a,b)=>Array.from({length:b-a+1},(_,i)=>a+i)
const probe=file=>{
  const {streams}=JSON.parse(execFileSync('ffprobe',['-v','error','-show_entries',
    'stream=codec_type,width,height,nb_frames,duration,start_time,avg_frame_rate','-of','json',file],
  {encoding:'utf8',windowsHide:true}))
  const v=streams.find(s=>s.codec_type==='video'),a=streams.find(s=>s.codec_type==='audio')
  assert.ok(v&&a,'画面或声音缺失 '+file)
  const [n,d]=v.avg_frame_rate.split('/').map(Number)
  return {width:v.width,height:v.height,fps:n/d,start:Math.round(+v.start_time*n/d),
    end:+v.nb_frames-1,seconds:+v.duration,audio:+a.duration}
}

// 只比较可从旧录制中复核的调度、命中和片长。不能把动画末端距离当作触发时刻。
function verify(log,baseline,timing){
  assert.equal(log.fps,timing.fps)
  assert.equal(log.start,0)
  assert.equal(log.frames[0].frame,log.start)
  assert.equal(log.frames.at(-1).frame,log.end)
  assert.equal(log.end,timing.end)
  close(log.span,timing.end/timing.fps,'工程时长')
  assert.equal(log.casts.length,baseline.casts.length)
  for(const [i,c] of log.casts.entries()){
    const ref=baseline.casts[i]
    assert.deepEqual([c.id,c.kind,c.targets],[ref.id,ref.kind,ref.targets])
    close(c.start,ref.start,c.name+' 开始时间')
    close(c.release,ref.release,c.name+' 出手时间')
  }
  assert.equal(log.actual.length,baseline.actual.length,'命中数改变')
  for(const [i,h] of log.actual.entries()){
    const ref=baseline.actual[i]
    assert.deepEqual([h.name,h.target,h.frame],[ref.name,ref.target,ref.frame])
    close(h.sec,ref.sec,h.name+' 触发时间')
    assert.deepEqual(h.observed,[false,true,true],h.name+' 事件应从对应作品帧开始可读')
    assert.ok([h.previousGap,h.surface,h.nextGap].every(n=>Number.isFinite(n)&&n>=0))
  }
}
function verifyMovie(source,file,timing){
  const ref=probe(source),movie=probe(file)
  assert.deepEqual([ref.fps,ref.end],[timing.fps,timing.end])
  for(const key of ['fps','start','end','width','height','seconds'])assert.equal(movie[key],ref[key],file+' '+key)
  assert.ok(Math.abs(movie.seconds-movie.audio)<.05,'新片音画时长不一致')
  return {...movie,sourceStart:ref.start,sourceEnd:ref.end}
}
function paired(source,file,name,indices){
  const args=['-v','error','-y','-i',source,'-i',file]
  const frames=[...new Set(indices)].sort((a,b)=>a-b)
  const select=frames.map(f=>'eq(n\\,'+f+')').join('+')
  // 两边取同一个零基画格。保留视频原有帧率，不插帧、不重映射时间。
  const side='[0:v][1:v]hstack=inputs=2'
  const sheet=side+',select='+select+',scale=896:-2,tile=2x'+Math.ceil(frames.length/2)+':padding=3:color=black'
  execFileSync('ffmpeg',[...args,'-filter_complex',sheet,'-frames:v','1','-q:v','2',join(out,name+'-对照.jpg')],{windowsHide:true})
  if(process.env.PAIRS==='1')execFileSync('ffmpeg',[...args,'-filter_complex',side+'[pair]','-map','[pair]','-map','1:a:0',
    '-c:v','libx264','-crf','16','-preset','veryfast','-threads','4','-pix_fmt','yuv420p','-c:a','copy','-movflags','+faststart',
    join(out,name+'-对照.mp4')],{windowsHide:true})
  return frames
}

let browser,page
const button=name=>page.getByRole('button',{name,exact:true})
const click=name=>button(name).click()
const project=()=>page.evaluate(()=>JSON.parse(JSON.stringify(window.review.state().data.project)))
const at=(frame,target)=>page.evaluate(([f,id])=>window.review.combat(f,id),[frame,target])
const pause=async()=>{if(await button('暂停').isVisible())await click('暂停')}
const snap=name=>page.screenshot({path:join(out,name+'.jpg'),quality:90})
async function checkError(){
  const alert=page.getByRole('alert')
  if(await alert.isVisible())throw Error(await alert.innerText())
}
async function download(label,path){
  const timeout=300000
  const waiting=Promise.race([page.waitForEvent('download',{timeout}),page.getByRole('alert').innerText({timeout})])
  await click(label)
  const item=await waiting
  if(typeof item==='string')throw Error(item)
  assert.ok(item.suggestedFilename().endsWith(label==='录像'?'.mp4':'.skillproject'))
  await item.saveAs(path)
  await item.delete()
}
async function open(path,p){
  if((await project()).skills.length){
    await click('新建空工程')
    await page.waitForFunction(()=>!window.review.state().data.skill)
  }
  await page.locator('header input[type=file]').setInputFiles(path)
  await page.waitForFunction(id=>{
    const s=window.review.state()
    return s.ready&&s.data.skill?.id===id||!!document.querySelector('[role=alert]')
  },p.previewEntry)
  await checkError()
  await page.waitForTimeout(350)
  assert.deepEqual(await project(),p,'原稿、预览入口或重开工程发生变化')
}
function editedProject(p,baseline){
  const active=new Set(baseline.casts.filter(c=>!p.graph.behaviors?.[c.id]).map(c=>c.id))
  return {...p,skills:p.skills.map(s=>active.has(s.id)?{...s,expression:{amplitude:1.2,weight:1.2,shade:'ink'}}:s)}
}
async function edit(name,expected){
  await page.getByLabel('蓝图描述').fill(prompt)
  await click('修改选中')
  await page.waitForFunction(()=>window.review.state().data.project.skills.some(s=>s.expression?.shade==='ink')
    ||!!document.querySelector('[role=alert]'),undefined,{timeout:20000})
  await checkError()
  await pause()
  assert.deepEqual(await project(),expected,'只应更新所选预览分支的动作表现')
  await snap(name+'-追改')
  await click('采用')
  const path=join(out,name+'.skillproject')
  await download('保存',path)
  assert.deepEqual(await read(path),expected)
  await open(path,expected)
}

function pathLength(points){
  return points.slice(1).reduce((sum,p,i)=>sum+distance(points[i],p),0)
}
function segment(frames,start,end,fps,front){
  const samples=frames.filter(q=>q.frame>=start&&q.frame<=end)
  assert.equal(samples.length,end-start+1)
  const result={start,end,seconds:(end-start)/fps}
  for(const key of ['logical','foot','hip','chest','ankleL','ankleR','hand','tip']){
    if(!samples.every(q=>q[key]))continue
    const points=samples.map(q=>q[key])
    const rel=samples.map(q=>sub(q[key],q.logical))
    const y=rel.map(p=>p.y)
    const z=rel.map(p=>p.x*front.x+p.z*front.z)
    const lateral=rel.map(p=>p.x*front.z-p.z*front.x)
    result[key]={path:pathLength(points),relativePath:pathLength(rel),verticalSpan:Math.max(...y)-Math.min(...y),
      localForward:z.at(-1)-z[0],forwardSpan:Math.max(...z)-Math.min(...z),sideSpan:Math.max(...lateral)-Math.min(...lateral),
      horizontalPath:pathLength(points.map(p=>({...p,y:0}))),
      net:distance(points[0],points.at(-1)),maxStep:Math.max(...points.slice(1).map((p,i)=>distance(p,points[i])))}
  }
  // 区分逻辑根停止和身体真正静止。每项独立报告位移低于 1 厘米的最长连续区间。
  for(const key of ['logical','hip','hand','tip'])if(result[key]){
    let count=0,peak=0
    for(let i=1;i<samples.length;i++){
      count=distance(samples[i-1][key],samples[i][key])<.01?count+1:0
      peak=Math.max(peak,count)
    }
    result[key].longestUnder1cm=peak/fps
  }
  return result
}
async function audit(name,p,baseline){
  const fps=p.fps
  const {casts}=await at(0)
  const span=Number(await page.getByLabel('回看进度').getAttribute('max'))
  const end=Math.ceil(span*fps)
  const hits=casts.flatMap(c=>c.contacts.filter(h=>h.target>0&&!h.immune).map(h=>({
    name:c.name,target:h.target,sec:c.start+h.time,frame:Math.ceil((c.start+h.time)*fps-1e-6)
  })))
  assert.ok(hits.length,'动作没有实际命中')
  const cut=baseline.transitions[0].frame,impact=baseline.actual[0].frame
  const needed=new Set([end,...seq(0,impact+3)])
  for(const transition of baseline.transitions)for(const n of seq(transition.frame-2,transition.frame+3))needed.add(n)
  for(const hit of hits)for(const n of seq(hit.frame-1,hit.frame+1))needed.add(n)
  const frames=[]
  for(let i=0;i<=end;i++){
    if(fast&&!needed.has(i))continue
    const h=hits.find(h=>Math.abs(h.frame-i)<=1)
    const q=await at(i,h?.target)
    const {tip,hand,foot,hip,chest,ankleL,ankleR,surface}=q
    const logical=q.motion.find(a=>a.target===p.actors[0].id).pos
    assert.ok([logical,tip,hand,foot].every(p=>[p.x,p.y,p.z].every(Number.isFinite)))
    const event=h&&q.contacts.some(e=>e.target===h.target&&Math.abs(e.time-h.sec)<1e-6)
    frames.push({frame:i,logical,foot,hip,chest,ankleL,ankleR,hand,tip,surface,event})
  }
  const lookup=new Map(frames.map(q=>[q.frame,q]))
  const actual=hits.map((h,i)=>{
    const [before,sample,after]=[-1,0,1].map(offset=>lookup.get(h.frame+offset))
    return {...h,observed:[before.event,sample.event,after.event],previousGap:before.surface,surface:sample.surface,
      nextGap:after.surface,tip:sample.tip,originalSurface:baseline.actual[i]?.surface}
  })
  const transitions=[]
  for(const ref of baseline.transitions){
    const points=seq(ref.frame-2,ref.frame+3).map(f=>lookup.get(f).tip)
    assert.ok(distance(points[2],(await at(ref.frame)).tip)<1e-4,'倒拖后末端漂移')
    transitions.push({frame:ref.frame,originalTipStep:ref.tipStep,tipStep:points.slice(1).map((p,i)=>distance(p,points[i]))})
  }
  // 方向取首个接触帧从角色逻辑位置指向对手的水平向量。穿身后面对的方向与来向相反。
  const target=casts.flatMap(c=>c.contacts).find(h=>h.target===hits[0].target)
  const face=sub(target.pos,lookup.get(impact).logical)
  const length=Math.hypot(face.x,face.z)
  assert.ok(length>0)
  const front={x:face.x/length,z:face.z/length}
  const measure=(a,b)=>segment(frames,a,b,fps,front)
  const drive={front,approach:measure(0,cut),handoff:measure(cut-3,cut+3),
    windup:measure(cut,impact),contact:measure(impact-2,impact+3)}
  const startFrames=casts.map((c,i)=>({name:c.name,original:Math.ceil(baseline.casts[i].start*fps-1e-8),
    current:Math.ceil(c.start*fps-1e-8)}))
  const data={name,fps,start:0,end,span,casts,startFrames,actual,transitions,drive,frames}
  await save(name+'.json',data)
  return data
}
async function record(camera,path){
  const fx=camera!=='素排'
  await click(fx?camera:'全身')
  if((await button('显示特效').getAttribute('aria-pressed')==='true')!==fx)await click('显示特效')
  await page.waitForFunction(([mode,fx])=>{
    const v=window.review.state().data
    return v.camera===mode&&v.showFx===fx
  },[presets[camera],fx])
  await page.waitForTimeout(320)
  await download('录像',path)
}
async function run(key,version){
  const name=key+'-'+version,example=join(examples,names[key]+'.skillproject')
  const p=await read(example),baseline=await read(join(old,key+'.json'))
  assert.deepEqual(p,await read(join(old,key+'.skillproject')),'示例与录制原稿不同')
  const timing=reference[key+'-素排']
  const current=version==='default'?p:editedProject(p,baseline)
  console.log(name,only?'离线校验':'开始采样')
  if(!only){
    await open(example,p)
    if(version==='edit')await edit(name,current)
  }else if(version==='edit')assert.deepEqual(await read(join(out,name+'.skillproject')),current)
  const data=only?await read(join(out,name+'.json')):await audit(name,current,baseline)
  verify(data,baseline,timing)
  const {span,start,end,startFrames,actual,drive}=data
  report.measurements[name]={span,start,end,startFrames,actual,drive}
  console.log('命中',actual.map(a=>a.frame),'秒',span,'起势手部相对路程',drive.windup.hand.relativePath.toFixed(3))
  const todo=cameras(version)
  if(!only&&todo.length)await click('AI 与精修')
  for(const camera of todo){
    const keyframe=key+'-'+camera,base=join(old,keyframe+'.mp4')
    const label=name+'-'+camera,file=join(out,label+'.mp4')
    if(!only)await record(camera,file)
    const movie=verifyMovie(base,file,reference[keyframe])
    const start=baseline.transitions[0].frame,hit=actual[0].frame
    const indices=[0,start-5,start-2,start,start+2,hit-4,hit-1,hit,hit+2,hit+5]
    const frames=only?indices:paired(base,file,label,indices)
    report.review[label]={...movie,frames}
    console.log(label,movie.end+1,'帧')
  }
  if(!only&&todo.length)await click('技能蓝图')
}
try{
  if(!only){
    browser=await chromium.launch({channel:'chrome',headless:true,args:['--use-angle=d3d11','--enable-webgl','--ignore-gpu-blocklist']})
    page=await browser.newPage({viewport:{width:1536,height:966},acceptDownloads:true})
    page.setDefaultTimeout(60000)
    page.on('pageerror',e=>report.errors.push(e.message))
    page.on('dialog',async d=>{
      if(d.type()==='confirm'&&d.message().includes('替换当前工程'))await d.accept()
      else{report.errors.push(d.message());await d.dismiss()}
    })
    await page.goto(url)
    await page.waitForFunction(()=>window.review?.state().ready,undefined,{timeout:90000})
  }
  for(const key of cases)for(const version of versions)await run(key,version)
  assert.deepEqual(report.errors,[])
  report.passed=true
}catch(error){
  report.failure=String(error.stack??error)
  if(page)await snap('failure').catch(()=>{})
  throw error
}finally{
  await browser?.close()
  await save(only?'verification.json':'report.json',report)
}
