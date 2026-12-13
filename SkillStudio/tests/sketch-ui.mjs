import {homedir as reviewHome} from 'node:os'
// Run against the real local workbench: node tests/sketch-ui.mjs [field|spin|line|import|cross]
// All edits, including re-opening the downloaded project, use the visible UI.
import {chromium} from 'playwright-core'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {Matrix4,PerspectiveCamera,Vector3} from 'three'

const root=resolve(process.env.STUDY||reviewHome() + '/Documents/SkillStudioDev/sketch/run-'+Date.now())
const url='http://127.0.0.1:'+(process.env.SKILL_PORT||48937)+'/?review&graph'
await mkdir(root,{recursive:true})
console.log(root)
const browser=await chromium.launch({channel:'chrome',headless:true,args:[
  '--enable-webgl','--use-angle=d3d11','--ignore-gpu-blocklist','--disable-background-timer-throttling',
]})
const page=await browser.newPage({viewport:{width:1440,height:900},hasTouch:true,deviceScaleFactor:1,acceptDownloads:true})
page.setDefaultTimeout(12000)
const errors=[],history=[]
page.on('pageerror',e=>errors.push(e.message))
await page.route('**/api/status',r=>r.fulfill({json:{app:'skillstudio',model:null,remote:false,vision:false}}))
await page.route('**/api/design',r=>{errors.push('画面修改意外请求了模型服务');return r.abort()})
const button=name=>page.getByRole('button',{name,exact:true})
const label=name=>page.getByLabel(name,{exact:true})
const click=name=>button(name).click()
const surface=page.locator('.studioSketchSurface')
const canvas=label('三维试验场')
const doc=()=>page.evaluate(()=>JSON.parse(JSON.stringify(window.review.state().data.project)))
const ready=()=>page.waitForFunction(()=>window.review?.state().ready,undefined,{timeout:30000})
const pause=async()=>{if(await button('暂停').isVisible())await click('暂停')}
const closeInk=async()=>{if(await surface.isVisible())await click('退出画笔')}
const still=async()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true)))))
const photo=name=>page.screenshot({path:join(root,name+'.jpg'),quality:92})
const write=(name,data)=>writeFile(join(root,name+'.json'),JSON.stringify(data,null,2))
const open=async()=>{
  if(!await surface.isVisible())await click('画一画')
  await surface.waitFor()
  await still()
  assert.deepEqual(await surface.boundingBox(),await canvas.boundingBox(),'笔迹区域须与三维视口一致')
}
const project=id=>page.evaluate(id=>window.review.project(id),id)
const circle=([x,y],radius)=>Array.from({length:61},(_,i)=>{
  const a=i*Math.PI/30
  return [x+radius*Math.cos(a),y+radius*Math.sin(a)]
})
async function draw(points){
  await page.mouse.move(...points[0])
  await page.mouse.down()
  try{for(const [x,y] of points.slice(1))await page.mouse.move(x,y)}
  finally{await page.mouse.up()}
  await still()
}
async function enter(text,sketch=true){
  const input=label('蓝图描述')
  await input.fill(text)
  if(sketch&&await button('预览笔迹').isVisible())await click('预览笔迹')
  else await input.press('Enter')
  await still()
  await button('采用').waitFor()
  return await doc()
}
function compare(a,b,path=''){
  if(a===b)return []
  if(path==='/ink'||!a||!b||typeof a!=='object'||typeof b!=='object')return JSON.stringify(a)===JSON.stringify(b)?[]:[path]
  return [...new Set([...Object.keys(a),...Object.keys(b)])].flatMap(key=>compare(a[key],b[key],path+'/'+key))
}
async function record(name,before,after,text){
  const changed=compare(before,after)
  const ink=(after.ink??[]).map(k=>({part:k.part,id:k.skillId,time:k.time,points:k.strokes.map(s=>s.points.length)}))
  for(const k of after.ink??[])for(const {points} of k.strokes){
    assert.ok(points.length>=8&&points.length<=128)
    assert.ok(points.every(p=>p.x>=0&&p.x<=1&&p.y>=0&&p.y<=1))
  }
  history.push({name,text,changed,ink})
  await write(name,after)
  console.log(name,text,changed,ink)
}
async function playback(name,p,frameIndex,camera='全身'){
  await closeInk()
  await click(camera)
  const play=page.locator('.boardBar').getByRole('button',{name:/^试放(整图)?$/})
  await play.click()
  await page.waitForFunction(()=>window.review.state().data.time>.1)
  await button('从头播放').waitFor()
  const {frame,image,sketch}=await page.evaluate(index=>{
    const {frame,image}=window.review.sample(index)
    return {frame,image,sketch:window.review.sketch()}
  },frameIndex)
  const at=name+'-f'+String(frameIndex).padStart(3,'0')
  await writeFile(join(root,at+'.jpg'),Buffer.from(image.split(',')[1],'base64'))
  history.push({name,camera,fps:p.fps,frame:frameIndex,sketch,contacts:frame.contacts,motion:frame.motion})
  return {frame,sketch}
}
async function blank(){
  if(await button('放弃').isVisible())await click('放弃')
  await closeInk()
  if(!(await doc()).skills.length)return
  page.once('dialog',d=>d.accept())
  await click('新建空工程')
  await page.waitForFunction(()=>window.review.state().data.project.skills.length===0)
  await ready()
}
async function persist(name,p,prior){
  await click('采用')
  await button('采用').waitFor({state:'hidden'})
  await click('撤销')
  if(prior)assert.deepEqual(await doc(),prior)
  else assert.equal((await doc()).skills.length,0)
  await click('重做')
  assert.deepEqual(await doc(),p)
  await saveReopen(name,p)
  history.push({name,undoRedo:true})
}
async function saveReopen(name,p){
  const file=join(root,name+'.skillproject')
  const [download]=await Promise.all([page.waitForEvent('download'),click('保存')])
  await download.saveAs(file)
  assert.deepEqual(JSON.parse(await readFile(file,'utf8')),p)
  await blank()
  const [chooser]=await Promise.all([page.waitForEvent('filechooser'),click('打开工程')])
  await chooser.setFiles(file)
  await page.waitForFunction(()=>window.review.state().data.project.skills.length>0)
  await ready()
  assert.deepEqual(await doc(),p)
  history.push({name,file,reopened:true})
}
// Give the application the unmodified file, including its original JSON wrapper.
// In particular, no parsing/re-serialization or camera transform before Open.
async function importFixture(name,path){
  await blank()
  const file=resolve(path)
  const bytes=await readFile(file)
  const fixture=JSON.parse(bytes.toString('utf8'))
  const sha256=b=>createHash('sha256').update(b).digest('hex')
  const checkSource=async phase=>{
    const [download]=await Promise.all([page.waitForEvent('download'),click('取回原稿')])
    const path=join(root,name+'-'+phase+'-original.json')
    await download.saveAs(path)
    const output=await readFile(path)
    history.push({name,phase,path,bytes:output.length,sha256:sha256(output),byteIdentical:bytes.equals(output)})
    assert.ok(bytes.equals(output),'取回原稿必须与输入文件逐字节相同')
  }
  const [chooser]=await Promise.all([page.waitForEvent('filechooser'),click('打开工程')])
  await chooser.setFiles(file)
  const alert=page.getByRole('alert')
  await alert.waitFor()
  const note=await alert.innerText()
  history.push({name,file,format:fixture.format,directImport:true,note,bytes:bytes.length,sha256:sha256(bytes)})
  assert.match(note,/已导入旧稿/)
  assert.match(note,/圆形范围近似/)
  assert.match(note,/未还原手绘外形/)
  if(fixture.frame!==undefined)assert.ok(note.includes('第 '+fixture.frame+' 帧'))
  else assert.match(note,/第 0 帧俯视笔迹/)
  await ready()
  await photo(name+'-notice')
  await click('关闭提示')
  const original=await doc()
  const work=fixture.work??fixture
  assert.equal(original.sketchSource,bytes.toString('utf8'))
  assert.deepEqual(original.skills.map(s=>s.id),work.project.skills.map(s=>s.id))
  assert.deepEqual(original.graph,work.project.graph)
  assert.deepEqual(original.actors,work.project.actors)
  for(const layer of work.contours.layers){
    const ink=original.ink.find(k=>k.skillId===layer.id)
    assert.equal(ink.part,layer.kind==='field'?'area':'prop')
    if(layer.id===fixture.selection?.nodeId){
      const [w,h]=fixture.camera.cssExtent
      const normalized=points=>({points:points.map(([x,y])=>({x:x/w,y:y/h}))})
      assert.deepEqual(ink.strokes,[normalized(fixture.strokes.lassoCss),normalized(fixture.strokes.outlineCss)])
      assert.equal(ink.time,fixture.frame/fixture.fps)
    }else{
      assert.equal(ink.time,0)
      assert.equal(ink.strokes[0].points.length,layer.outline.length)
    }
  }
  await checkSource('imported')
  await saveReopen(name+'-imported',original)
  assert.equal(await alert.count(),0,'重开已转换工程不应再次执行旧稿转换')
  await checkSource('reopened')
  return {fixture,original,checkSource}
}
function topProjection(rect){
  const {width,height,x,y}=rect,aspect=width/height
  const camera=new PerspectiveCamera(34,aspect,.05,170)
  camera.setViewOffset(width,height,0,height*.051,width,height)
  const center=new Vector3(0,.93,0)
  camera.position.set(0,13.7,4.1).multiplyScalar(Math.max(1,1.69/aspect)).add(center)
  camera.lookAt(center)
  camera.updateMatrixWorld()
  return ([u,v])=>{
    const p=new Vector3(u,0,v).project(camera)
    return [x+width*(1+p.x)/2,y+height*(1-p.y)/2]
  }
}
function matchTip({camera:c,selection:s},rect,view){
  const [w,h]=c.cssExtent
  const camera=new PerspectiveCamera(c.verticalFovDeg,w/h,c.near,c.far)
  camera.position.fromArray(c.eye)
  camera.up.fromArray(c.up)
  camera.lookAt(new Vector3(...c.focus))
  camera.updateMatrixWorld()
  const matrix=new Matrix4().fromArray(s.localToWorld)
  const source=([u,v])=>{
    const p=new Vector3(u,0,v).applyMatrix4(matrix).project(camera)
    return [w*(1+p.x)/2,h*(1-p.y)/2]
  }
  const [x,y]=source([0,0]),[tx,ty]=source(s.bladeEndpoints.tip)
  const dx=tx-x,dy=ty-y,scale=dx*dx+dy*dy
  const ox=rect.x+rect.width*view.caster.x,oy=rect.y+rect.height*view.caster.y
  const vx=rect.width*(view.tip.x-view.caster.x),vy=rect.height*(view.tip.y-view.caster.y)
  const a=(dx*vx+dy*vy)/scale,b=(dx*vy-dy*vx)/scale
  return ([u,v])=>[ox+a*(u-x)-b*(v-y),oy+b*(u-x)+a*(v-y)]
}
async function fieldCircle(size){
  await click('俯视')
  await open()
  const a=await project(2),b=await project(3)
  const center=[a[0]*.7+b[0]*.3,a[1]*.7+b[1]*.3+(await canvas.boundingBox()).height*.03]
  const span=Math.hypot(a[0]-b[0],a[1]-b[1])
  await draw(circle(center,span*size))
}
const cases={
  async field(){
    const original=await doc()
    const prompt='蓄力的时候就亮这块，蓄完让里面的人飞一点'
    await fieldCircle(.83)
    await photo('field-1-input')
    const wide=await enter(prompt)
    await record('field-1',original,wide,prompt)
    assert.equal(wide.ink[0].part,'area')
    const skill=wide.skills.find(s=>s.id===wide.ink[0].skillId)
    assert.ok(skill.showRange&&skill.zone)
    const peak=s=>Math.round((s.release+.325)*wide.fps)
    const lifted=frame=>frame.motion.filter(actor=>actor.pos.y>.1).map(actor=>actor.target)
    assert.deepEqual(lifted((await playback('field-1-wide',wide,peak(skill))).frame),[2,3])

    await fieldCircle(.36)
    await photo('field-2-input')
    const narrow=await enter('')
    await record('field-2',wide,narrow,'重新画小圈')
    assert.equal(narrow.ink.length,1)
    assert.equal(narrow.ink[0].skillId,skill.id)
    const next=narrow.skills.find(q=>q.id===skill.id)
    assert.ok(next.area<skill.area)
    assert.deepEqual(narrow.graph,wide.graph)
    assert.deepEqual(lifted((await playback('field-2-small',narrow,peak(next))).frame),[2])
    const short=await enter('蓄力太久了',false)
    await record('field-3',narrow,short,'蓄力太久了')
    const i=short.skills.findIndex(q=>q.id===skill.id)
    assert.ok(short.skills[i].release<next.release)
    assert.deepEqual(compare(narrow,short),['/skills/'+i+'/release'])
    assert.deepEqual(lifted((await playback('field-3-film',short,peak(short.skills[i]),'演出')).frame),[2])
    await persist('field',short)

    await fieldCircle(.81)
    const reopened=await enter('')
    assert.equal(reopened.ink[0].skillId,skill.id)
    assert.equal(reopened.skills[i].release,short.skills[i].release)
    assert.ok(reopened.skills[i].area>short.skills[i].area)
    await click('放弃')
    assert.deepEqual(await doc(),short)
    await closeInk()
    const [x,y]=await project(2)
    await page.mouse.move(x,y)
    await page.mouse.down()
    await page.mouse.move(x-190,y,{steps:12})
    await page.mouse.up()
    const moved=await doc()
    assert.notDeepEqual(moved.actors[1].pos,short.actors[1].pos)
    assert.deepEqual(lifted((await playback('field-4-moved',moved,peak(short.skills[i]))).frame),[])
    await click('放弃')
    assert.deepEqual(await doc(),short)
  },
  async spin(){
    const initial=await doc()
    await click('全身')
    await open()
    await draw(circle(await project(1),75))
    await photo('spin-1-input')
    const first=await enter('我想这么转')
    await record('spin-1',initial,first,'我想这么转')
    assert.equal(first.ink[0].part,'spin')
    const id=first.ink[0].skillId
    assert.equal(first.skills[0].prop,'blade')
    await pause()
    await closeInk()
    const fast=await enter('想要速度更快',false)
    await record('spin-2',first,fast,'想要速度更快')
    assert.deepEqual(compare(first,fast),['/skills/0/spin'])
    assert.ok(fast.skills[0].spin>first.skills[0].spin)
    await pause()
    const slider=label('回看进度')
    const r=await slider.boundingBox()
    await slider.click({position:{x:r.width*.25,y:r.height*.5}})
    await open()
    const view=await page.evaluate(()=>({time:window.review.state().data.time,...window.review.sketch()}))
    assert.ok(view.tip,'当前帧须有可见剑尖')
    const rect=await canvas.boundingBox()
    const dx=(view.tip.x-view.caster.x)*rect.width,dy=(view.tip.y-view.caster.y)*rect.height
    const length=Math.hypot(dx,dy)
    assert.ok(length>25)
    const point=(t,side=0)=>[rect.x+view.caster.x*rect.width+dx*t-dy/length*side,
      rect.y+view.caster.y*rect.height+dy*t+dx/length*side]
    await draw(circle(point(.96),Math.max(19,length*.23)))
    await draw([point(.65,5),point(1.21,8),point(1.53),point(1.21,-8),point(.65,-5)])
    await photo('spin-3-input')
    const larger=await enter('这把再大点')
    await record('spin-3',fast,larger,'这把再大点')
    assert.deepEqual(compare(fast,larger).sort(),['/ink','/skills/0/propScale'])
    assert.ok(larger.skills[0].propScale>fast.skills[0].propScale)
    const ink=larger.ink.find(k=>k.part==='prop')
    assert.equal(ink.skillId,id)
    assert.equal(ink.strokes.length,2)
    assert.ok(Math.abs(ink.time-view.time)<=1/fast.fps)
    const frame=Math.round(view.time*fast.fps)
    const replay=await playback('spin-3-same-view',larger,frame)
    const span=q=>Math.hypot((q.tip.x-q.caster.x)*rect.width,(q.tip.y-q.caster.y)*rect.height)
    history.push({name:'tip',before:length,after:span(replay.sketch)})
    assert.ok(span(replay.sketch)>length)
    await playback('spin-3-film',larger,frame,'演出')
    await persist('spin',larger)
  },
  async line(){
    await click('俯视')
    await open()
    const r=await canvas.boundingBox(),a=await project(1),b=await project(2)
    const start=[a[0],a[1]+.03*r.height],end=[b[0],b[1]+.03*r.height]
    await page.mouse.click(...start)
    await button('撤一笔').waitFor()
    assert.equal(await surface.locator('circle').count(),2)
    assert.equal(await surface.locator('path').count(),0)
    await click('撤一笔')
    await page.mouse.move(...start)
    await page.mouse.down()
    await page.mouse.move(...end,{steps:8})
    await page.keyboard.press('Escape')
    await page.mouse.up()
    await still()
    await open()
    assert.equal(await surface.locator('circle,path').count(),0)
    assert.equal(await button('撤一笔').count(),0)
    history.push({name:'line-input',tap:true,undoSingleStroke:true,cancelledByEscape:true})
    const touch=await page.context().newCDPSession(page)
    for(let i=0;i<=34;i++){
      const t=i/34
      await touch.send('Input.dispatchTouchEvent',{type:i?'touchMove':'touchStart',touchPoints:[{
        x:start[0]+(end[0]-start[0])*t,y:start[1]+(end[1]-start[1])*t-54*Math.sin(Math.PI*t),
      }]})
    }
    await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
    await touch.detach()
    await surface.locator('path').first().waitFor()
    await photo('line-input')
    const before=await doc(),p=await enter('沿着这条线飞过去')
    await record('line',before,p,'沿着这条线飞过去')
    assert.equal(p.ink[0].part,'path')
    assert.equal(p.ink[0].strokes.length,1)
    assert.equal(p.skills[0].path,'arc')
    await persist('line',p)
  },
  async import(){
    await click('俯视')
    await open()
    const png=await page.evaluate(async()=>{
      const sheet=new OffscreenCanvas(512,512),ctx=sheet.getContext('2d')
      ctx.fillStyle='white';ctx.fillRect(0,0,512,512)
      ctx.strokeStyle='#1b2838';ctx.lineWidth=14;ctx.beginPath();ctx.arc(256,256,166,0,Math.PI*2);ctx.stroke()
      return [...new Uint8Array(await (await sheet.convertToBlob()).arrayBuffer())]
    })
    const input={name:'loop.png',mimeType:'image/png',buffer:Buffer.from(png)}
    await writeFile(join(root,'loop.png'),input.buffer)
    const [chooser]=await Promise.all([page.waitForEvent('filechooser'),click('导入草图')])
    await chooser.setFiles(input)
    await surface.locator('path').first().waitFor()
    await photo('import-input')
    const before=await doc(),p=await enter('蓄力的时候就亮这块，蓄完让里面的人飞一点')
    await record('import',before,p,'导入一张闭合轮廓')
    const pts=p.ink[0].strokes[0].points,rect=await canvas.boundingBox()
    const extent=arr=>Math.max(...arr)-Math.min(...arr)
    assert.deepEqual(pts[0],pts.at(-1))
    assert.ok(Math.abs(extent(pts.map(q=>q.x))*rect.width/extent(pts.map(q=>q.y))/rect.height-1)<.04)
    await persist('import',p)
  },
  async cross(){
    const {fixture:work,original,checkSource:checkWork}=await importFixture('three-lines','contrib/scenarios/three-lines.gesture.json')
    const field=work.contours.layers.find(k=>k.kind==='field')
    const prop=work.contours.layers.find(k=>k.kind==='prop')
    const first=original.skills.findIndex(s=>s.id===field.id)
    const rotating=original.skills.find(s=>s.id===prop.id)
    assert.ok(Math.abs(rotating.spin*2*Math.PI-prop.spin)<1e-6)
    const {zone,area:radius}=original.skills[first]
    assert.ok(field.outline.every(([x,z])=>Math.abs(Math.hypot(x-zone.x,z-zone.z)-radius)<.01))
    const pick=i=>page.locator('[data-cue="'+(i+1)+'"] .cueHead').click()
    await pick(first)
    await click('俯视')
    await open()
    const ring=field.outline.map(([x,z])=>[zone.x+(x-zone.x)*.8,zone.z+(z-zone.z)*.8])
      .map(topProjection(await canvas.boundingBox()))
    await draw([...ring,ring[0]])
    await photo('cross-1-input')
    const prompt='蓄力的时候就亮这块，蓄完让里面的人飞一点'
    const area=await enter(prompt)
    await record('cross-1',original,area,prompt)
    assert.equal(area.ink.at(-1).skillId,field.id)
    assert.deepEqual(area.graph,original.graph)
    assert.equal(area.skills[first].release,field.wait)
    assert.equal(area.ink.length,original.ink.length)
    assert.deepEqual(area.ink.find(k=>k.skillId===prop.id),original.ink.find(k=>k.skillId===prop.id))
    assert.deepEqual(area.skills.find(s=>s.id===prop.id),rotating)
    const updated=area.skills[first]
    assert.ok(Math.abs(updated.area-.8*radius)<.01)
    assert.ok(Math.hypot(updated.zone.x-zone.x,updated.zone.z-zone.z)<.01)
    history.push({name:'three-lines',id:field.id,zone,before:radius,after:updated.area})
    const peak=Math.round((field.wait+.275)*area.fps)
    const sample=await playback('cross-1-wide',area,peak)
    assert.deepEqual(sample.frame.motion.filter(q=>q.pos.y>.1).map(q=>q.target),[2])
    await persist('three-lines-edited',area,original)
    await checkWork('edited')

    const {fixture:source,original:frame,checkSource:checkFrame}=await importFixture('frame12','contrib/gesture/frame12.ink.json')
    const third=frame.skills.findIndex(s=>s.id===source.selection.nodeId)
    assert.ok(third>=0)
    const selected=frame.skills[third]
    assert.ok(selected.propScale>1&&selected.spin>0)
    await pick(third)
    await click('全身')
    const slider=label('回看进度')
    await slider.press('Home')
    for(let i=0;i<source.frame;i++)await slider.press('ArrowRight')
    await open()
    const view=await page.evaluate(()=>({time:window.review.state().data.time,...window.review.sketch()}))
    assert.ok(Math.abs(view.time-source.frame/source.fps)<1e-4)
    assert.ok(view.tip,'原始第 12 帧应有可见剑尖')
    const rect=await canvas.boundingBox()
    const map=matchTip(source,rect,view)
    for(const name of ['lassoCss','outlineCss']){
      const points=source.strokes[name].map(map)
      assert.ok(points.every(([x,y])=>x>=rect.x&&x<=rect.x+rect.width&&y>=rect.y&&y<=rect.y+rect.height))
      await draw(points)
    }
    await photo('cross-2-input')
    const result=await enter(source.text)
    await record('cross-2',frame,result,source.text)
    assert.deepEqual(compare(frame,result).sort(),['/ink','/skills/'+third+'/propScale'])
    assert.ok(result.skills[third].propScale>selected.propScale)
    assert.equal(result.ink.length,frame.ink.length)
    assert.deepEqual(result.ink.find(k=>k.part==='area'),frame.ink.find(k=>k.part==='area'))
    const ink=result.ink.find(k=>k.part==='prop')
    assert.equal(ink.skillId,source.selection.nodeId)
    assert.equal(ink.strokes.length,2)
    assert.ok(Math.abs(ink.time-source.frame/source.fps)<1e-4)
    history.push({name:'frame12',id:selected.id,frame:source.frame,before:selected.propScale,after:result.skills[third].propScale,spin:selected.spin})
    await playback('cross-2-wide',result,source.frame)
    await persist('frame12-edited',result,frame)
    await checkFrame('edited')
  },
}
const selected=process.argv.length>2?process.argv.slice(2):Object.keys(cases)
const results=[]
try{
  await page.goto(url)
  await ready()
  assert.equal((await doc()).skills.length,0)
  for(const name of selected){
    assert.ok(Object.hasOwn(cases,name))
    console.log('START',name)
    try{
      await blank()
      await cases[name]()
      results.push({name,pass:true})
      console.log('PASS',name)
    }catch(e){
      process.exitCode=1
      const message=e.stack?.slice(0,1300)
      const screen=await page.locator('body').innerText()
      results.push({name,pass:false,message,screen})
      await photo(name+'-failed')
      console.error('FAIL',name,message,screen.slice(-500))
    }
  }
  assert.deepEqual(errors,[])
}finally{
  await write('report',{url,results,errors,history})
  await browser.close()
}
