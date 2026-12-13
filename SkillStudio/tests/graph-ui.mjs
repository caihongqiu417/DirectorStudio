// Start the local editor, then run node tests/graph-ui.mjs.
// A fresh Chrome profile edits the real canvas. review is only used to read results.
import {chromium} from 'playwright-core'
import {unzipSync,strFromU8} from 'fflate'
import {readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'

const origin='http://127.0.0.1:'+(process.env.SKILL_PORT||48937)
const status=await fetch(origin+'/api/status',{redirect:'error'}).then(r=>r.json())
assert.equal(status.app,'skillstudio')
assert.equal(status.remote,false,'界面回归仅使用本机服务')
const browser=await chromium.launch({channel:'chrome',headless:true,args:[
  '--enable-webgl','--use-angle=d3d11','--ignore-gpu-blocklist','--disable-background-timer-throttling',
]})
const page=await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:1,acceptDownloads:true})
page.setDefaultTimeout(12000)
const errors=[]
page.on('pageerror',e=>errors.push(e.message))
page.on('response',r=>{if(r.status()>=400&&r.url().includes('/blocks/'))errors.push(r.status()+' '+r.url())})
const button=name=>page.getByRole('button',{name,exact:true})
const label=name=>page.getByLabel(name,{exact:true})
const cue=n=>page.locator('[data-cue="'+n+'"]')
const click=name=>button(name).click()
const ready=()=>page.waitForFunction(()=>window.review?.state().ready,undefined,{timeout:60000})
const project=()=>page.evaluate(()=>JSON.parse(JSON.stringify(window.review.state().data.project)))
const same=async p=>assert.deepEqual(await project(),p)
const wire=(from,to,when,passive=false,wait=0)=>({from,to,when,passive,wait})
const line=id=>page.locator('.react-flow__edge[data-id="'+id+'"]')
let phase=''
function step(name){phase=name;console.log('  '+name)}

// fitView animates after changing node and edge counts. Wait for stationary
// screen coordinates before placing the physical pointer over a handle.
async function settle(){
  await page.locator('.react-flow__viewport').evaluate(el=>new Promise((resolve,reject)=>{
    let before='',stable=0
    const start=performance.now()
    function frame(){
      const current=getComputedStyle(el).transform
      stable=current===before?stable+1:0
      before=current
      const elapsed=performance.now()-start
      if(elapsed>260&&stable>=3)return resolve()
      if(elapsed>6000)return reject(Error('画布仍在缩放'))
      requestAnimationFrame(frame)
    }
    frame()
  }))
}
async function center(locator){
  const r=await locator.boundingBox()
  assert.ok(r,'找不到操作目标')
  return {x:r.x+r.width/2,y:r.y+r.height/2}
}
async function drag(from,to){
  await page.mouse.move(from.x,from.y)
  await page.mouse.down()
  // React Flow starts a node drag after crossing its movement threshold.
  await page.mouse.move(from.x+2*Math.sign(to.x-from.x),from.y+2*Math.sign(to.y-from.y))
  await page.mouse.move(to.x,to.y,{steps:12})
  await page.mouse.up()
}
async function connect(n,port,next,mode){
  await settle()
  const a=label('第'+n+'段'+port),b=label('接入第'+next+'段')
  if(mode==='drag')await drag(await center(a),await center(b))
  else {await a.click();await b.click()}
}
async function pickLine(id){
  await settle()
  const {x,y}=await line(id).locator('.react-flow__edge-path').evaluate(path=>{
    const p=path.getPointAtLength(path.getTotalLength()*.3).matrixTransform(path.getScreenCTM())
    return {x:p.x,y:p.y}
  })
  await page.mouse.click(x,y)
  await button('断开').waitFor()
}
async function download(action,extension){
  const [file]=await Promise.all([page.waitForEvent('download'),click(action)])
  assert.ok(file.suggestedFilename().endsWith(extension))
  return {name:file.suggestedFilename(),mimeType:'application/octet-stream',buffer:await readFile(await file.path())}
}
async function verifyBoard(expected){
  await ready()
  await cue(3).waitFor()
  await settle()
  await same(expected)
  assert.equal(await page.locator('.react-flow__edge').count(),expected.graph.edges.length)
  for(const edge of expected.graph.edges){
    const rendered=line(edge.to)
    await rendered.waitFor()
    if(edge.wait)assert.equal(await rendered.locator('text').textContent(),'+'+edge.wait+'s')
  }
  // Compare positions in flow units, so zooming the camera does not affect the check.
  for(const [id,pos] of Object.entries(expected.graph.positions)){
    const actual=await page.locator('.react-flow__node[data-id="'+id+'"]').evaluate(el=>{
      const transform=new DOMMatrixReadOnly(getComputedStyle(el).transform)
      return {x:transform.e,y:transform.f}
    })
    assert.ok(Math.hypot(actual.x-pos.x,actual.y-pos.y)<.01,'画布节点移位 '+id)
  }
}
async function reopen(file,expected){
  // This is a throwaway browser context containing only the generated test project.
  page.once('dialog',dialog=>dialog.type()==='confirm'?dialog.accept():dialog.dismiss())
  await click('新建空工程')
  await button('生成蓝图').waitFor()
  assert.equal((await project()).skills.length,0)
  const [chooser]=await Promise.all([page.waitForEvent('filechooser'),click('打开工程')])
  await chooser.setFiles(file)
  await verifyBoard(expected)
}

try{
  step('从空工程输入一次描述，生成腾空和两条同时命中分支')
  await page.goto(origin+'/?graph&review')
  await ready()
  const blank=await project()
  assert.equal(blank.skills.length,0)
  await label('蓝图描述').fill('先腾空，命中后同时放出星环和灵珠')
  await click('生成蓝图')
  await cue(3).waitFor()
  const initial=await project()
  const [a,b,c]=initial.skills.map(q=>q.id)
  assert.equal(initial.skills.length,3)
  assert.deepEqual([initial.skills[0].action,initial.skills[1].shape,initial.skills[2].shape],['leap','ring','orb'])
  assert.deepEqual(initial.graph.edges,[wire(a,b,'contact',true),wire(a,c,'contact',true)])
  assert.ok(await button('保存').isDisabled())
  assert.ok(await button('导出').isDisabled())

  step('指定第二段改为花，第一、第三段和两条连线保持原值')
  await label('蓝图描述').fill('第二段换成花，第一段的动作颜色都别动')
  await click('修改选中')
  await page.waitForFunction(()=>window.review.state().data.project.skills[1]?.form?.blade==='petal')
  const revised=await project()
  assert.deepEqual(revised.skills[0],initial.skills[0])
  assert.deepEqual(revised.skills[2],initial.skills[2])
  assert.deepEqual(revised.graph,initial.graph)
  await click('展开画布')

  step('点击实际曲线并断开第二段，指针拖线从收势重新接入')
  await pickLine(b)
  assert.equal(await label('触发').inputValue(),'contact')
  assert.ok(await label('同时播放').isChecked())
  await click('断开')
  assert.deepEqual((await project()).graph.edges,[wire(a,c,'contact',true)])
  await line(b).waitFor({state:'detached'})
  await connect(1,'收势',2,'drag')
  await line(b).waitFor()
  assert.deepEqual((await project()).graph.edges,[wire(a,c,'contact',true),wire(a,b,'finish')])

  step('修改连线触发、等待 0.6 秒及同时播放')
  await label('触发').selectOption('contact')
  await label('等待秒数').fill('0.6')
  await label('同时播放').check()
  const contact=wire(a,b,'contact',true,.6)
  assert.deepEqual((await project()).graph.edges,[wire(a,c,'contact',true),contact])
  assert.equal(await line(b).locator('text').textContent(),'+0.6s')
  await click('关闭连线设置')

  step('依次点两端接入落空分支，替换第三段的旧输入')
  await connect(1,'落空',3,'click')
  const fork=await project()
  assert.deepEqual(fork.graph.edges,[contact,wire(a,c,'miss')])
  if(!await button('断开').isVisible()){
    console.warn('  点对点连线后面板已收起，重新点线核对触发')
    await pickLine(c)
  }
  assert.equal(await label('触发').inputValue(),'miss')
  await click('关闭连线设置')

  step('第二段回连第一段应提示循环，并完整保留原图')
  await connect(2,'出手',1,'drag')
  const alert=page.getByRole('alert')
  await alert.waitFor()
  assert.match(await alert.innerText(),/循环/)
  await same(fork)
  await click('关闭提示')

  step('拖动第三段，检查屏幕位移与画布坐标，再退一步和重做')
  await settle()
  const from=await center(cue(3).locator('.cueHead strong'))
  const zoom=await cue(3).evaluate(el=>el.getBoundingClientRect().width/el.offsetWidth)
  const dx=95,dy=-20
  await drag(from,{x:from.x+dx,y:from.y+dy})
  const moved=await project()
  const pos=moved.graph.positions[c],old=fork.graph.positions[c]
  assert.ok(Math.abs((pos.x-old.x)*zoom-dx)<3.5&&Math.abs((pos.y-old.y)*zoom-dy)<3.5,
    '拖动距离不一致 '+JSON.stringify({old,pos,zoom,dx,dy}))
  assert.deepEqual({...moved,graph:{...moved.graph,positions:{...moved.graph.positions,[c]:old}}},fork)
  await click('退一步')
  await same(fork)
  await click('重做一步')
  await same(moved)

  step('删除起点后两个分支独立保留，撤销后恢复起点与全部连线')
  await cue(1).locator('.cueHead strong').click()
  await click('删除节点')
  const removed=await project()
  assert.deepEqual(removed.skills,moved.skills.slice(1))
  assert.deepEqual(removed.graph.edges,[])
  assert.deepEqual(removed.graph.positions,{[b]:moved.graph.positions[b],[c]:moved.graph.positions[c]})
  await click('退一步')
  await verifyBoard(moved)
  await click('试放整图')
  await page.waitForFunction(id=>{
    const state=window.review.state().data
    return state.skill?.id===id&&state.time>.1
  },a)
  step('回看进度拖至结束，命中后的接招应经过等待和起势，落空支路不出场')
  await label('回看进度').press('End')
  await page.waitForFunction(()=>window.review.state().frame.contacts.some(c=>c.shot>=32))
  const contacts=await page.evaluate(()=>window.review.state().frame.contacts)
  // The SDK assigns 32 shot slots to each cast in playback order.
  const hit=contacts.find(c=>c.shot<32&&c.target>=0&&!c.immune)
  const follow=contacts.find(c=>c.shot>=32)
  assert.ok(hit&&follow&&follow.time>=hit.time+contact.wait+moved.skills[1].release-1e-6)
  assert.ok(contacts.every(c=>c.shot<64),'命中时不应同时执行落空分支')
  console.log('  首次命中',hit.time.toFixed(3),'秒，接招首次接触',follow.time.toFixed(3),'秒')
  await click('采用')
  await button('采用').waitFor({state:'hidden'})
  assert.ok(await button('退一步').isDisabled())
  assert.ok(await button('重做一步').isDisabled())
  await click('撤销')
  await same(blank)
  await click('重做')
  await verifyBoard(moved)

  step('保存工程、导出技能包，核对实际下载的两份完整工程')
  const saved=await download('保存','.skillproject')
  const packed=await download('导出','.skillpack')
  assert.deepEqual(JSON.parse(saved.buffer.toString('utf8')),moved)
  assert.deepEqual(JSON.parse(strFromU8(unzipSync(packed.buffer)['project.json'])),moved)
  step('重新加载本机工程，再分别从空工程打开 .skillproject 与 .skillpack')
  await page.reload()
  await verifyBoard(moved)
  await reopen(saved,moved)
  await reopen(packed,moved)
  assert.deepEqual(errors,[])
  console.log('PASS graph-ui',JSON.stringify({nodes:moved.skills.length,edges:moved.graph.edges.length,
    projectBytes:saved.buffer.length,packBytes:packed.buffer.length}))
}catch(e){
  console.error('FAIL graph-ui',phase,errors)
  console.error('alerts',await page.getByRole('alert').allTextContents().catch(()=>[]))
  throw e
}finally{await browser.close()}
