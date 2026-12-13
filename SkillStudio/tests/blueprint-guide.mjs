import {homedir as reviewHome} from 'node:os'
// Start the editor first. Optional STUDY selects a fresh output directory.
// node tests/blueprint-guide.mjs
import {chromium} from 'playwright-core'
import {readFile,writeFile,mkdir,access} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import assert from 'node:assert/strict'
import {strFromU8,unzipSync} from 'fflate'
import {beginGuide} from './guide-capture.mjs'

const output=resolve(process.env.STUDY||reviewHome() + '/Documents/SkillStudioDev/blocks/guide-'+Date.now())
const origin='http://127.0.0.1:'+(process.env.SKILL_PORT||48937)
const url=origin+'/?graph&review'
const projectPath=join(output,'blueprint.skillproject'),packPath=join(output,'blueprint.skillpack')
await mkdir(output,{recursive:true})
for(const path of [projectPath,packPath,join(output,'guide.mp4'),join(output,'README.md'),join(output,'report.json')]){
  try{await access(path);throw Error('请使用新的录屏目录，已有文件 '+path)}
  catch(e){if(e.code!=='ENOENT')throw e}
}
console.log('录制到',output)
const browser=await chromium.launch({channel:'chrome',headless:true,args:[
  '--enable-webgl','--use-angle=d3d11','--ignore-gpu-blocklist','--disable-background-timer-throttling',
]})
const page=await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:1,acceptDownloads:true})
page.setDefaultTimeout(11000)
const errors=[]
page.on('pageerror',e=>errors.push(e.message))
await page.route('**/api/status',route=>route.fulfill({json:{app:'skillstudio',model:null,vision:false,remote:false}}))
await page.route('**/api/design',route=>{errors.push('录制过程出现了模型请求');return route.abort()})
const btn=name=>page.getByRole('button',{name,exact:true})
const label=name=>page.getByLabel(name,{exact:true})
const cue=n=>page.locator('[data-cue="'+n+'"]')
const doc=()=>page.evaluate(()=>JSON.parse(JSON.stringify(window.review.state().data.project)))
const ready=()=>page.waitForFunction(()=>window.review?.state().ready,undefined,{timeout:35000})
const prompt='手持月杖横扫，挥出一道金色近身光弧'
const patch='改为紫色'
let capture
try{
  await page.goto(url)
  await ready()
  assert.equal((await doc()).skills.length,0)
  await btn('加节点').waitFor()
  capture=await beginGuide(page,output)
  const {chapter,click,drag}=capture
  const press=name=>click(btn(name))
  const say=async(number,title,detail)=>{console.log(number,title);await chapter(number,title,detail)}
  async function type(value){
    const field=label('蓝图描述')
    await click(field)
    assert.equal(await field.inputValue(),'')
    for(const c of value){
      await page.keyboard.insertText(c)
      await delay(c==='，'?230:90)
    }
    assert.equal(await field.inputValue(),value)
    await delay(650)
  }
  async function add(name,n,kind){
    await press('加节点')
    await delay(450)
    await press(name)
    await cue(n).waitFor()
    const p=await doc()
    assert.equal(p.graph.behaviors[p.skills[n-1].id].kind,kind)
    await delay(980)
  }
  async function pullBack(){
    const box=await label('三维试验场').boundingBox()
    const pointer=await page.evaluate(()=>document.getElementById('guide-capture').guide.position)
    const x=box.x+box.width*.64,y=box.y+box.height*.6
    for(let i=1;i<=20;i++){
      const t=.5-.5*Math.cos(i*Math.PI/20)
      await page.mouse.move(pointer.x+(x-pointer.x)*t,pointer.y+(y-pointer.y)*t)
      await delay(12)
    }
    for(let i=0;i<3;i++){await page.mouse.wheel(0,120);await delay(140)}
  }
  async function wire(from,port,to,when){
    const source=cue(from).locator('[data-handleid="'+when+'"]')
    const input=cue(to).locator('[data-handleid="in"]')
    await drag(source,input)
    const p=await doc()
    assert.deepEqual(p.graph.edges.find(e=>e.to===p.skills[to-1].id),{
      from:p.skills[from-1].id,to:p.skills[to-1].id,when,wait:0,passive:when==='release',
    },'拖动连线失败 '+from+port+' → '+to)
    await delay(1950)
    if(await btn('关闭连线设置').isVisible())await press('关闭连线设置')
  }
  // Give the drag helper a destination measured relative to the existing node
  // in screen space. Only pointer events change the document and the layout.
  async function move(n,x,y){
    const p=await doc(),id=p.skills[n-1].id,prior=p.graph.positions[id]
    const handle=cue(n).locator('.cueHead strong')
    const box=await handle.boundingBox()
    const scale=await cue(n).evaluate(el=>el.getBoundingClientRect().width/el.offsetWidth)
    const point={x:box.x+box.width/2+(x-prior.x)*scale,y:box.y+box.height/2+(y-prior.y)*scale}
    const pane=page.locator('.mapCanvas')
    const bounds=await pane.boundingBox()
    assert.ok(point.y>bounds.y+12&&point.y<bounds.y+bounds.height-12,'拖动终点越出画布')
    await drag(handle,{
      waitFor:()=>pane.waitFor(),
      scrollIntoViewIfNeeded:()=>pane.scrollIntoViewIfNeeded(),
      boundingBox:async()=>({...point,width:0,height:0}),
    })
    const next=(await doc()).graph.positions[id]
    assert.ok(Math.hypot(next.x-x,next.y-y)<22,'节点没有移动到预期位置')
  }
  async function download(name,path){
    const [file]=await Promise.all([page.waitForEvent('download'),press(name)])
    await file.saveAs(path)
    return await readFile(path)
  }
  async function play(){
    await press('试放整图')
    await page.waitForFunction(()=>window.review.state().frame.contacts.some(c=>c.target===2))
    await btn('从头播放').waitFor()
    await delay(420)
  }

  await say(1,'先靠近对手','点「加节点」，选「突进」。默认向前移动 3.4 米。')
  await add('突进',1,'dash')

  await say(2,'写下第二段动作','描述想要的动作和光效，点「新建一段」，保留刚才的突进。')
  await type(prompt)
  await press('新建一段')
  await cue(2).waitFor()
  const golden=(await doc()).skills[1]
  assert.deepEqual([golden.prop,golden.pattern,golden.action,golden.color],['staff','sweep','sweep','#ffc25c'])
  await delay(1860)

  await say(3,'接上横扫','从突进右边的「结束」拉到横扫左边的白点。角色到位后再挥杖。')
  await wire(1,'结束',2,'finish')

  await say(4,'命中才击飞','滚动鼠标滚轮拉远镜头。添加「击飞」，把横扫的「命中」连过去。')
  await pullBack()
  await add('击飞',3,'launch')
  await wire(2,'命中',3,'contact')

  await say(5,'给护盾留个位置','再加一个「护盾」。展开画布，拖动标题，把两条分支上下排开。')
  await add('护盾',4,'shield')
  await press('展开画布')
  await delay(550)
  const nodes=await doc(),column=nodes.graph.positions[nodes.skills[2].id].x
  await move(3,column,126)
  await move(4,column,-83)

  await say(6,'出手时开盾','把横扫的「出手」连到护盾。挥杖就能开盾，击飞仍要等命中。')
  await wire(2,'出手',4,'release')
  await press('展开画布')
  await delay(640)
  await pullBack()

  await say(7,'只改横扫的颜色','点第二段，输入「改为紫色」，再点「修改选中」。其他节点和连线保持原样。')
  await click(cue(2).locator('.cueHead strong'))
  const before=await doc()
  await type(patch)
  await press('修改选中')
  const project=await doc()
  before.skills[1].color='#b285ff'
  assert.deepEqual(project,before)
  assert.equal(project.graph.edges.length,3)
  await delay(2390)

  await say(8,'从头试放','点「试放整图」，看角色突进、挥杖开盾，再把近处的对手击飞。')
  await play()
  await say(9,'保存可编辑的工程','先点「采用」，再点「保存」留下工程。「导出」可以另存一份技能包。')
  await press('采用')
  const saved=await download('保存',projectPath)
  const packed=await download('导出',packPath)
  assert.deepEqual(JSON.parse(saved.toString('utf8')),project)
  assert.deepEqual(JSON.parse(strFromU8(unzipSync(packed)['project.json'])),project)

  await say(10,'重开后继续编辑','回到空工程，点左上角的文件夹，打开刚保存的工程。节点位置和连线都会回来。')
  // Only this isolated Chrome context is reset. Both files are already verified.
  page.once('dialog',dlg=>dlg.type()==='confirm'?dlg.accept():dlg.dismiss())
  await press('新建空工程')
  await btn('生成蓝图').waitFor()
  assert.equal((await doc()).skills.length,0)
  await delay(440)
  const [chooser]=await Promise.all([page.waitForEvent('filechooser'),press('打开工程')])
  await chooser.setFiles(projectPath)
  await cue(4).waitFor()
  await ready()
  await delay(700)
  assert.deepEqual(await doc(),project)
  assert.equal(await page.locator('.react-flow__edge').count(),3)
  await say(11,'再看一次成品','重开后直接试放整图。想换动作、改距离或调整顺序，都可以在这张蓝图上继续。')
  await play()
  const movie=await capture.finish()
  // The recording has stopped. Probe fixed work frames separately from the
  // real-time interaction, so measurements cannot interrupt the walkthrough.
  const probe=await page.evaluate(()=>{
    const frames=[0,13,36,37,48,59]
    return frames.map(index=>{
      const {frame}=window.review.sample(index)
      return {index,hit:frame.contacts.map(c=>[c.target,c.time]),positions:frame.motion.map(a=>a.pos)}
    })
  })
  const [start,landing,prior,hit,peak,end]=probe
  const travel=landing.positions[0].x-start.positions[0].x
  assert.ok(Math.abs(travel-3.4)<.001)
  assert.deepEqual(prior.hit,[])
  assert.deepEqual(hit.hit,[[2,1.22]])
  assert.ok(peak.positions[1].y>1.48&&peak.positions[2].y===0&&end.positions[1].y===0)
  assert.deepEqual(errors,[])
  const report={url,model:false,prompt,patch,movie,projectBytes:saved.length,packBytes:packed.length,
    fps:project.fps,probe,reopened:true,errors}
  await writeFile(join(output,'report.json'),JSON.stringify(report,null,2),'utf8')
  const chapters=movie.chapters.map(c=>'- '+Math.floor(c.seconds/60)+' 分 '+(c.seconds%60).toFixed(1)+' 秒　'+c.title)
  await writeFile(join(output,'README.md'),[
    '# 突进、横扫、击飞与护盾','',
    '在星织技能工坊点「打开工程」，选择 blueprint.skillproject，点「试放整图」。blueprint.skillpack 是同一作品的导出包。','',
    'guide.mp4 记录 Chrome 内的真实操作，画面 1440 × 992，30 帧/秒，时长 '+movie.seconds.toFixed(1)+' 秒。顶部是教程字幕。录屏无音轨。','',
    '录制仅使用编辑器本机的文字规则。浏览器把模型状态设为空，禁止请求设计服务。操作从空工程开始，在画布上拖动节点和三条连线。保存后重新打开，工程、技能包中的数据与画布重开的工程逐项一致。','',
    '工程为 '+project.fps+' 帧/秒。施法者突进 '+travel.toFixed(1)+' 米，第 36 帧尚未命中，第 37 帧首次读到 1.22 秒的接触。第 48 帧近处对手脚底高 '+peak.positions[1].y.toFixed(3)+' 米，远处对手仍站在地面。第 59 帧近处对手已经落地。','',
    '## 教程章节','',...chapters,'',
    '## 复现','',
    '在 SkillStudio 目录启动本机服务后，运行 `node tests/blueprint-guide.mjs`。可通过 STUDY 指定新目录。逐帧数据与录制时刻见 report.json。','',
  ].join('\n'),'utf8')
  console.log('PASS',output,movie.seconds,movie.frames,movie.received,JSON.stringify(probe))
}catch(e){
  console.error('录制未通过',errors,await page.getByRole('alert').allTextContents().catch(()=>[]))
  await page.screenshot({path:join(output,'failed.jpg')}).catch(()=>{})
  if(capture)await capture.finish().catch(()=>{})
  throw e
}finally{await browser.close()}
