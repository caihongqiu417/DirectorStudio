/** Real local planner and ordinary workbench interactions. The case list is
 * never imported by the app. Keep weak outputs and test failures for review. */
import {start,reports,base} from './driver.mjs'
import {join} from 'node:path'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {strFromU8,unzipSync} from 'fflate'
import {changes,readExchange,compile,readWorld,opening} from '../dist/sdk/index.js'
import {record as capture} from './record.mjs'
import assert from 'node:assert/strict'

const cases=[
  ['village','网游聚落','做块八十米见方的山谷，高差十二米，地上有草。','一条石板路从南通到北，路旁一栋两层木客栈。','秋天的傍晚六点。','valley',80,1,1,'autumn',18],
  ['lanes','多人对线','要一片边长一百米的平地，中间留给玩家对战。','从地图左下到右上铺三条分开的路。一条走西北，一条走中间，一条走东南。','春天早上七点，空气清透。','plane',100,3,0,'spring',7],
  ['quarry','策略采集','边长九十米的盆地，高差十米。','从西侧仓库往东侧的矿场修一条碎石路，仓库和矿场各一座砖房。','冬天中午十二点，多云。','basin',90,1,2,'winter',12],
  ['circuit','竞速','做边长一百六十米的平坦场地，地面是沙土。','用一条八米宽的沥青路绕场一圈，首尾闭合。','夏天下午三点，万里无云。','plane',160,1,0,'summer',15],
  ['cloister','室内探索','做一块四十米见方的平地，地面铺石板。','中央放一层石砌展厅，前后门相通。从南侧铺一条石板路到门前。','秋天晚上八点，有薄雾。','plane',40,1,1,'autumn',20],
  ['dunes','开放荒野','做一片边长二百米的沙丘，高差十五米，沙地没有草。','一条蜿蜒土路横穿东西，路旁放一座残破的石塔。','夏季清晨六点，风大。','dunes',200,1,1,'summer',6],
  ['port','港区经营','一百二十米见方的海岸，有海水，岸上有砂石。','在陆地西边从北到南铺一条沥青路，路边盖两座平顶仓库。','春天下午四点，刚下过雨。','shore',120,1,2,'spring',16],
  ['gardens','花园解谜','边长六十米的低矮丘陵，高差三米。','从南入口往北铺一条弯弯的石板路，尽头有一座木屋。路边三棵枫树。','秋天傍晚五点，雾很淡。','hills',60,1,1,'autumn',17],
]
// Compare the same prompts when the tester also picks a layout from the menu.
const guided=process.env.PLAY_GUIDED==='1'
const shapes={lanes:'branches',circuit:'loop',avenues:'parallel'}
if(guided)cases.push(['avenues','城市交通','做九十米见方的平地。','从北到南并排修三条四米宽的沥青路，中心间隔二十米。','夏天上午九点。','plane',90,3,0,'summer',9])
const write=(name,value)=>writeFile(join(reports,name+'.json'),JSON.stringify(value,null,2))
const results=[]
for(const spec of cases){
  const [id,genre,ground,layout,weather,form,span,roads,builds,season,hour]=spec
  if(process.argv[2]&&!process.argv[2].split(',').includes(id))continue
  const record={id,genre,turns:[],checks:{}}
  results.push(record)
  const {browser,page,errors,snap}=await start(1366,768)
  let stop
  const requests=[]
  page.on('response',res=>{
    if(res.url()!==base+'/api/chat'||!record.turns.length)return
    const {calls}=record.turns.at(-1)
    const slot={status:res.status()}
    calls.push(slot)
    requests.push(res.json().then(({plan,model,usage,timing})=>Object.assign(slot,{plan,model,usage,timing}))
      .catch(()=>{slot.failed=true}))
  })
  const ready=()=>page.locator('.app[data-ready=true]').waitFor({timeout:100000})
  const button=name=>page.getByRole('button',{name,exact:true}).first()
  const click=name=>button(name).click({timeout:10000})
  const rev=async()=>await page.locator('.app').getAttribute('data-rev')
  const save=async name=>{
    const [dl]=await Promise.all([page.waitForEvent('download'),click('保存工程 Ctrl+S')])
    const file=join(reports,id,name+'.zaojing')
    await dl.saveAs(file);await ready()
    return JSON.parse(strFromU8(unzipSync(await readFile(file))['world.json']))
  }
  async function review(){
    await page.locator('[data-review],.notification.error').first().waitFor({timeout:200000})
    await ready()
    if(await page.locator('.notification.error').isVisible())throw Error(await page.locator('.notification.error').innerText())
    assert.equal(await button('保存工程 Ctrl+S').isDisabled(),true)
  }
  const accept=async()=>{await click('确认写入');await page.locator('[data-review]').waitFor({state:'detached'});await ready()}
  let before
  async function turn(scope,prompt,step=scope){
    const old=await rev()
    const log={scope,prompt,step,calls:[]}
    record.turns.push(log)
    const choice=guided&&scope==='add'&&shapes[id]||scope
    log.choice=choice
    await page.getByLabel('这次改什么').selectOption(choice)
    if(process.env.PLAY_COUNT==='1'&&['branches','parallel'].includes(choice)){
      log.roadCount=roads
      await page.getByLabel('道路条数').fill(String(roads))
    }
    await page.getByLabel('场景指令').fill(prompt)
    if(stop)await page.waitForTimeout(850)
    const t=Date.now()
    await click('生成预览')
    await review()
    assert.notEqual(step,'rejected','应当拦截临水方案')
    log.ms=Date.now()-t
    assert.equal(await rev(),old)
    await click('查看完整规划')
    log.plan=JSON.parse(await page.locator('dialog pre').innerText())
    await click('关闭窗口')
    const focus=process.env.PLAY_FOCUS==='1'&&['grade','selected'].includes(step)
    if(focus){await click('看改动');await ready();await page.waitForTimeout(400)}
    await snap(id+'/'+step)
    if(stop)await page.waitForTimeout(1150)
    await click('对照原版');await ready()
    if(stop)await page.waitForTimeout(850)
    assert.equal(await button('确认写入').isDisabled(),true)
    await click('返回预览');await ready()
    if(stop)await page.waitForTimeout(750)
    if(focus){await click('回原机位');await ready();await page.waitForTimeout(400)}
    await accept()
    assert.equal(Number(await rev()),Number(old)+1)
    const world=await save(step)
    log.diff=changes(before,world)
    const {added,modified,removed,fields}=log.diff
    const touched=added.map(id=>world.nodes.find(n=>n.id===id)?.body.kind)
    log.contained=scope==='ground'?fields.every(k=>k==='terrain')&&touched.every(k=>k==='patch')&&!modified.length&&!removed.length:
      scope==='weather'?fields.join()==='sky'&&!added.length&&!removed.length&&!modified.length:
      scope==='add'?!!added.length&&!fields.length&&!modified.length&&!removed.length:
      !fields.length&&!added.length&&!removed.length&&modified.length===1
    assert.ok(log.contained)
    before=world
    console.log(id,scope,log.ms,log.plan.instructions.summary)
    await write('progress',results)
    return world
  }
  try{
    await mkdir(join(reports,id),{recursive:true})
    assert.ok((await (await page.request.get(base+'/api/status')).json()).local)
    await page.goto(base);await ready()
    if(process.env.RECORD==='1')stop=await capture(page,join(reports,id),'authoring')
    await snap(id+'/empty')
    before=await save('empty')
    assert.equal(before.nodes.length,0)
    const land=await turn('ground',ground)
    record.checks.terrain=land.terrain.form===form&&land.terrain.span===span
    await click('从上看');await click('看布局')
    const built=await turn('add',layout)
    const paths=built.nodes.filter(n=>n.body.kind==='path'&&n.body.use==='road')
    record.checks.counts=paths.length===roads&&built.nodes.filter(n=>n.body.kind==='building').length===builds
    const points=paths.map(p=>p.body.points)
    const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
    if(id==='lanes')record.checks.layout=points.length===3&&points.every(p=>same(p[0],points[0][0])&&same(p.at(-1),points[0].at(-1))&&p[0][0]<0&&p[0][1]>0&&p.at(-1)[0]>0&&p.at(-1)[1]<0)&&
      [[-1,-1],[0,0],[1,1]].every(([x,z])=>points.some(p=>p.some(([u,v])=>Math.sign(u)===x&&Math.sign(v)===z)))
    if(id==='circuit')record.checks.layout=points.length===1&&same(points[0][0],points[0].at(-1))&&paths[0].body.width===8&&paths[0].body.surface==='asphalt'&&
      [[-1,-1],[1,-1],[1,1],[-1,1]].every(([x,z])=>points[0].some(([u,v])=>u*x>span/4&&v*z>span/4))
    if(id==='avenues')record.checks.layout=points.length===3&&paths.every((p,i)=>p.body.surface==='asphalt'&&p.body.width===4&&points[i].every(([x])=>Math.abs(x-(i-1)*20)<.001)&&points[i].at(-1)[1]-points[i][0][1]>=85)
    if(id==='cloister')record.checks.entry=built.nodes.some(n=>n.body.kind==='building'&&n.body.entry==='through')
    if(id==='port'){
      const halls=built.nodes.filter(n=>n.body.kind==='building')
      record.checks.westAsphalt=paths.length===1&&paths[0].body.surface==='asphalt'&&
        paths[0].body.points.every(([x])=>x<0)&&paths[0].body.points[0][1]<paths[0].body.points.at(-1)[1]
      record.checks.halls=halls.length===builds&&halls.every(n=>n.body.frame==='portal'&&n.body.roof==='flat'&&n.body.entry!=='closed')
      record.doors=halls.map(n=>({id:n.id,name:n.name,frame:n.body.frame,entry:n.body.entry,
        width:opening(n.body).clear*n.scale[0],height:opening(n.body).clearance*n.scale[1]}))
      record.checks.noExtras=built.nodes.length-land.nodes.length===roads+builds
    }
    await click('自由看');await click('看全貌')
    const lit=await turn('weather',weather)
    record.checks.time=lit.sky.season===season&&lit.sky.hour===hour
    if(!paths.length)throw Error('未生成可供精修的道路')
    const path=paths[0],width=path.body.width===5?6:5
    await click('我的物件')
    await page.locator('.leafTitle').filter({has:page.getByText(path.name,{exact:true})}).first().click()
    let checkpoint=lit
    const asked=process.env.GRADE_REQUEST||'帮我把这条路整平，别动路线。'
    const guard=process.env.EXPECT_SHORE==='1'
    const resize=async()=>{
      const edited=await turn('selected','只把这条路'+(path.body.width>width?'改窄到':'加宽到')+width+'米。')
      const candidate=edited.nodes.find(n=>n.id===path.id)
      record.checks.refined=candidate?.body.width===width
      const expected=structuredClone(checkpoint)
      expected.nodes.find(n=>n.id===path.id).body.width=width
      record.checks.exactWidthOnly=JSON.stringify(expected)===JSON.stringify(edited)
      return edited
    }
    if(guard){
      const old=await rev()
      try{
        await turn('selected',asked,'rejected')
        assert.fail('临水方案未被拦截')
      }catch(e){
        assert.match(String(e),/离水太近/)
        record.refusal=String(e)
      }
      assert.equal(await rev(),old)
      assert.equal(await page.locator('[data-review]').count(),0)
      await snap(id+'/shore')
      if(stop)await page.waitForTimeout(1800)
      await click('关闭提示')
      assert.deepEqual(await save('unchanged'),lit)
      record.checks.rejectedWithoutChange=true
      checkpoint=await resize()
    }
    if(process.env.PLAY_GRADE==='1'){

      const limit=Number(process.env.GRADE_EXPECT||18)/100
      const expected=structuredClone(checkpoint)
      expected.nodes.find(n=>n.id===path.id).body.gradeLimit=limit
      checkpoint=await turn('selected',asked,'grade')
      record.checks.gradeOnly=JSON.stringify(expected)===JSON.stringify(checkpoint)
      const site=compile(readWorld(checkpoint))
      record.earthwork=site.ground.roadbeds?.reports.get(path.id)
      record.checks.slope=!!record.earthwork&&record.earthwork.peakGrade<=limit+1e-6
    }
    const edited=guard?checkpoint:await resize()
    await click('试走');await click('取所选道路端点')
    await button('下载测量 JSON').waitFor({timeout:60000})
    const [dl]=await Promise.all([page.waitForEvent('download'),click('下载测量 JSON')])
    const nav=join(reports,id,'walk.json')
    await dl.saveAs(nav)
    const report=JSON.parse(await readFile(nav,'utf8'))
    record.checks.bothWays=[report.forward,report.reverse].every(r=>r&&r.walk.maxError<=report.rules.radius)
    await snap(id+'/route')
    // The measurement belongs to this revision. Export here, before a
    // project reset clears the transient navigation markers.
    if(process.env.EXCHANGE==='1'){
      await click('导出')
      const [dl]=await Promise.all([page.waitForEvent('download',{timeout:240000}),click('跨引擎场景包')])
      const file=join(reports,id,'exchange.zip')
      await dl.saveAs(file)
      const files=unzipSync(await readFile(file),{filter:f=>['manifest.json','world.json','navigation.json'].includes(f.name)})
      const manifest=readExchange(JSON.parse(strFromU8(files['manifest.json'])))
      const world=JSON.parse(strFromU8(files['world.json']))
      assert.deepEqual(world,edited)
      assert.deepEqual(JSON.parse(strFromU8(files['navigation.json'])),report.data)
      assert.deepEqual(manifest.obstacles,JSON.parse(JSON.stringify(compile(readWorld(world)).obstacles)))
      record.exchange={objects:manifest.nodes.length,meshes:manifest.meshes.length,obstacles:manifest.obstacles.length}
      record.checks.exchange=true
      await ready()
    }
    await click('新建工程');await review();await accept()
    await page.locator('input[aria-label="打开工程"]').setInputFiles(join(reports,id,guard?'grade.zaojing':'selected.zaojing'))
    await review();await accept()
    assert.deepEqual(await save('reopened'),edited)
    record.checks.reopened=true
    await snap(id+'/reopened')
    assert.deepEqual(errors,[])
  }catch(e){
    record.error=String(e).slice(0,600)
    console.log('failure',id,record.error)
    await snap(id+'/failure').catch(()=>{})
  }finally{
    await Promise.all(requests)
    await write('report',results)
    try{if(stop)await stop()}finally{await browser.close()}
  }
}
console.log(JSON.stringify(results.map(({id,checks,error})=>({id,checks,error}))))
if(results.some(x=>x.error||process.env.STRICT_CASES==='1'&&Object.values(x.checks).includes(false)))process.exitCode=1
