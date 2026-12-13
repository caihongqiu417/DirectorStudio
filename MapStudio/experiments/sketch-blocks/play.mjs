import {chromium} from 'playwright-core'
import {execFileSync} from 'node:child_process'
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import assert from 'node:assert/strict'
import {unzipSync,strFromU8} from 'fflate'
import * as T from 'three'
import {serve} from './serve.mjs'
import {buildingTour} from './tour.mjs'
import {stairTour} from './stair-tour.mjs'

const root=resolve(process.env.MAP_DIST,'..')
const run=join(root,'run-'+Date.now())
mkdirSync(run,{recursive:true})
const temp=join(root,'tmp')
mkdirSync(temp,{recursive:true})
process.env.TEMP=process.env.TMP=temp
console.log(run)
const quick=process.argv.includes('--quick')
const exe=process.env.ZAOJING_BROWSER||'C:/Program Files/Google/Chrome/Application/chrome.exe'
const server=await serve(true)
let browser,page
const errors=[],steps=[],frames=[]
function read(path){
  const files=unzipSync(readFileSync(path))
  return {world:JSON.parse(strFromU8(files['world.json'])),
    manifest:files['assemblies.json']&&JSON.parse(strFromU8(files['assemblies.json']))}
}
try{
  browser=await chromium.launch({executablePath:exe,downloadsPath:temp,args:['--disable-gpu','--use-angle=swiftshader',
    '--enable-unsafe-swiftshader','--disable-background-networking','--disable-background-timer-throttling','--disable-component-update']})
  const p=page=await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true})
  p.setDefaultTimeout(35000)
  p.on('pageerror',e=>{errors.push(e.message);console.error(e.message)})
  p.on('console',msg=>{if(msg.type()==='error'){errors.push(msg.text());console.error(msg.text())}})
  await p.route('**/*',server.route??(route=>route.request().url().startsWith(server.url)?route.continue():route.abort()))
  await p.goto(server.url)
  const wait=ms=>p.waitForTimeout(quick?Math.min(ms,110):ms)
  await p.locator('#badge').getByText('已确认',{exact:false}).waitFor({timeout:16000})
  const b=await p.locator('#view').boundingBox()
  const point=([x,z])=>[b.x+b.width*(.5+x/30),b.y+b.height/2+z*b.width/30]
  const tilt=([x,z],y=0)=>{
    const c=new T.PerspectiveCamera(43,b.width/b.height,.05,2200)
    c.position.setFromSphericalCoords(15/c.aspect/Math.tan(21.5*Math.PI/180),53*Math.PI/180,22*Math.PI/180)
    c.lookAt(0,0,0);c.updateMatrixWorld()
    const v=new T.Vector3(x,y,z).project(c)
    return [b.x+(1+v.x)*b.width/2,b.y+(1-v.y)*b.height/2]
  }
  const check=async()=>{const err=await p.locator('#error').textContent();if(err)throw Error(err)}
  const click=async name=>{await p.locator(name).click();await wait(360);await check()}
  const write=async(points,project=point,jitter=0)=>{
    await p.mouse.move(...project(points[0]),{steps:4});await p.mouse.down()
    for(let j=1;j<points.length;j++){
      const a=project(points[j-1]),b=project(points[j])
      const n=Math.max(5,Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])/20))
      for(let i=1;i<=n;i++)await p.mouse.move(a[0]+(b[0]-a[0])*i/n+Math.sin(2*i+j)*jitter,
        a[1]+(b[1]-a[1])*i/n+Math.cos(2*i-j)*jitter)
    }
    await wait(100);await p.mouse.up();await wait(450);await check()
  }
  const save=async name=>{
    const done=p.waitForEvent('download')
    await click('#save')
    const file=join(run,name+'.zaojing')
    await (await done).saveAs(file)
    return read(file)
  }
  const open=async path=>{
    await p.locator('#file').setInputFiles(path)
    await p.getByText('打开前预览',{exact:true}).waitFor()
    await click('#approve')
  }
  const cdp=await p.context().newCDPSession(p)
  const device=await p.evaluate(()=>{
    const gl=document.getElementById('view').getContext('webgl2'),ext=gl.getExtension('WEBGL_debug_renderer_info')
    const dot=document.createElement('div')
    dot.style.cssText='position:fixed;width:12px;height:12px;border-radius:100%;pointer-events:none;background:#e36027ba;box-shadow:0 0 0 2px #fff9;z-index:5;top:-40px'
    document.body.append(dot)
    document.addEventListener('pointermove',e=>{dot.style.left=e.clientX-6+'px';dot.style.top=e.clientY-6+'px'})
    document.addEventListener('pointerdown',()=>dot.style.transform='scale(1.5)')
    document.addEventListener('pointerup',()=>dot.style.transform='none')
    return gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)
  })
  assert.match(device,/swiftshader/i)
  console.log(device)
  const start=performance.now()
  cdp.on('Page.screencastFrame',e=>{
    void cdp.send('Page.screencastFrameAck',{sessionId:e.sessionId}).catch(()=>{})
    const file='f'+frames.length+'.jpg'
    frames.push({file,time:e.metadata.timestamp})
    writeFileSync(join(run,file),Buffer.from(e.data,'base64'))
  })
  if(!quick)await cdp.send('Page.startScreencast',{format:'jpeg',quality:90,everyNthFrame:1})
  async function shot(name){
    await wait(300)
    const entry={name,seconds:(performance.now()-start)/1000,heading:await p.locator('#heading').innerText(),
      info:await p.locator('#info').innerText(),doors:await p.locator('#doors').innerText()}
    steps.push(entry);console.log(entry)
    await p.screenshot({path:join(run,name+'.jpg'),quality:95})
  }
  let deviations=[]
  if(process.argv.includes('--ridge')){
    await shot('r00-empty')
    const ring=(w,d,n)=>Array.from({length:n+1},(_,i)=>[w*Math.cos(i*2*Math.PI/n),d*Math.sin(i*2*Math.PI/n)])
    await write(ring(9.6,7.3,14),point,.12)
    await click('#dome')
    await p.locator('#pitch').press('End');await wait(450);await check()
    await shot('r01-dome')
    await click('#approve')
    await click('#mass')
    await write(ring(5.3,4.3,10),point,.12)
    const height=Number(await p.locator('#rise').inputValue())
    assert(height>4.2,'没有为高屋脊抬高上层')
    assert((await p.locator('#note').innerText()).includes('避开屋脊'))
    assert.equal(await p.locator('#trips button').count(),4)
    await click('#fit');await shot('r02-fitted')
    await p.locator('#rise').press('ArrowLeft');await wait(440)
    assert.match(await p.locator('#error').innerText(),/屋脊/)
    await shot('r03-reject')
    await click('#compare');await shot('r04-before');await click('#compare')
    assert.equal(Number(await p.locator('#rise').inputValue()),height)
    await p.locator('#cap').selectOption('spire');await wait(440);await check()
    await click('#back');await click('#fit');await shot('r05-spire')
    await click('#approve');await save('ridge')
    await open(join(run,'ridge.zaojing'));await shot('r06-open')
  }else if(process.argv.includes('--stairs')){
    await stairTour({p,b,point,click,write,shot,wait,check,run,open,save,root,quick})
  }else if(process.argv.includes('--advanced')){
    await buildingTour({p,b,point,click,write,shot,wait,check,run,open,save,root,quick})
  }else{
  await shot('00-empty')
  await write([[-6,4],[6,4],[6,-2.8]],point,1.55)
  await shot('01-broken')
  await write([[-5.9,3.8],[-6,-1],[-2,-1],[-2,-4],[3,-5],[5.86,-3.1]],point,1.4)
  await shot('02-fit')
  await click('#tilt')
  assert(await p.locator('#save').isDisabled())
  await shot('02-roof')
  await click('#choices button:has-text("拉成实体")')
  await shot('03-solid')
  await click('#choices button:has-text("连续围墙")')
  await click('#cut')
  await write([[-3.2,4.12],[-1.2,4.12]],v=>tilt(v,1.45))
  await shot('04-cut')
  await click('#hip')
  await shot('04-hip')
  await click('#gable');await shot('04-gable');await click('#back');await shot('04-gable-back');await click('#tilt')
  await click('#flat');await shot('04-flat')
  await click('#hip');await click('#terracotta')
  await click('#peek');await shot('04-inspect')
  await click('#peek')
  await shot('04-clay')
  await click('#compare')
  assert(await p.locator('#approve').isDisabled())
  await shot('05-original')
  await click('#compare')
  await click('#raise')
  await write([[3,1],[3,1.82]],([x,y])=>tilt([x,4.12],y))
  const lifted=Number(await p.locator('#height').inputValue())
  assert(lifted>3.7&&lifted<4.2)
  await shot('05-drag')
  const slider=await p.locator('#height').boundingBox()
  const at=v=>[slider.x+8+(slider.width-16)*(v-.5)/11.5,slider.y+slider.height/2]
  await p.mouse.move(...at(lifted));await p.mouse.down()
  await p.mouse.move(...at(4.4),{steps:16});await p.mouse.up();await wait(420);await check()
  await shot('06-height')
  await click('#approve')
  const original=await save('original')
  const r=original.manifest.recipes[0]
  const parts=doc=>doc.world.nodes.filter(n=>n.note.startsWith('sketch-roof@1/'))
  assert(parts(original).some(n=>n.body.surface==='terracotta'))
  assert.equal(r.parameters.height,4.4)
  assert(Math.abs(r.parameters.openings[0].width-2)<.09)
  await click('#back');await shot('07-back')
  await click('#doors button')
  await p.getByText('正在试走',{exact:true}).waitFor({state:'hidden',timeout:12000})
  await click('#top')
  await click('#walk')
  await p.mouse.click(...point([-2.2,5.55]))
  await check()
  await p.keyboard.down('w')
  await p.waitForFunction(()=>Number(document.getElementById('badge').textContent.split('/')[2]?.split(' ')[1])<3,{},{timeout:15000})
  await p.keyboard.up('w')
  await shot('07-inside')
  await p.mouse.move(b.x+b.width*.5,b.y+b.height*.62)
  await p.mouse.down()
  await p.mouse.move(b.x+b.width*.46,b.y+b.height*.41,{steps:12})
  await p.mouse.up()
  await shot('07-ceiling')
  await p.keyboard.press('Escape')
  await open(join(run,'original.zaojing'))
  await click('#pick')
  await p.mouse.click(...point([1,4]))
  await click('#extend')
  await write([[-2,-4],[-1,-6.6],[2,-6.9],[3,-5]])
  await shot('08-extend')
  await click('#approve')
  await click('#undo')
  await click('#discard')
  const saved=await save('grown')
  assert.equal(saved.manifest.recipes[0].id,r.id)
  assert.equal(saved.manifest.recipes[0].sketch.points.length,r.sketch.points.length+2)
  await click('#undo');await click('#approve')
  assert.deepEqual(await save('undo'),original)
  await click('#redo');await click('#approve')
  assert.deepEqual(await save('redo'),saved)
  await click('#tilt');await shot('09-return')
  const existing=resolve(root,'../pattern-ui03/road.zaojing')
  await open(existing)
  await shot('10-existing')
  await click('#draw')
  const shape=[[2.5,4],[9,4],[9,-3],[5,-5],[2.5,-1]]
  await write([...shape,[2.6,4]],v=>tilt(v),1)
  await shot('11-oblique')
  await click('#approve')
  const edited=await save('beside')
  const road=read(existing)
  assert.deepEqual(edited.world.nodes.slice(0,road.world.nodes.length),road.world.nodes)
  const recipe=edited.manifest.recipes[0]
  const corners=recipe.sketch.points.map(([x,z])=>[x+recipe.sketch.origin[0],z+recipe.sketch.origin[2]])
  deviations=shape.map(([x,z])=>Math.min(...corners.map(([u,v])=>Math.hypot(u-x,v-z))))
  console.log('deviations',deviations)
  assert(Math.max(...deviations)<.25)
  await open(join(run,'beside.zaojing'))
  await shot('12-reopen')
  await click('#back');await shot('13-reverse')
  const oldFile=resolve(root,'run-1797126316445/grown.zaojing')
  if(existsSync(oldFile)){
    const old=read(oldFile)
    await click('#top');await open(oldFile);await click('#pick')
    await p.mouse.click(...point([1,4]))
    await click('#tilt');await shot('13-before')
    await click('#gable')
    await shot('13-gable')
    await click('#hip')
    await click('#terracotta')
    const setValue=async(id,t)=>{
      const s=p.locator(id)
      await s.scrollIntoViewIfNeeded()
      const bounds=await s.boundingBox()
      await p.mouse.click(bounds.x+8+(bounds.width-16)*t,bounds.y+bounds.height/2)
      await wait(350);await check()
    }
    await setValue('#pitch',.62)
    await setValue('#eave',.44)
    await shot('13-after')
    await click('#compare');await shot('13-compare');await click('#compare')
    await click('#approve')
    const repaired=await save('repaired')
    assert.deepEqual(repaired.world.nodes.filter(n=>!parts(repaired).includes(n)),old.world.nodes)
    assert(parts(repaired).length>3)
    await open(join(run,'repaired.zaojing'));await shot('13-loaded')
    await click('#back');await shot('13-roof-back')
    await click('#pick')
    const center=point([0,0])
    await p.mouse.click(...center)
    await click('#gable');await click('#approve')
    await save('gable')
    await shot('13-gable-back')
    await click('#flat');await click('#approve')
    await save('flat');await shot('13-flat-back')
    await click('#undo');await click('#approve')
    await click('#undo');await click('#approve')
    assert.deepEqual(await save('restored-roof'),repaired)
  }
  const pair=resolve(root,'../Assembly-1212-7da1/run-1797089816035/pair.zaojing')
  if(existsSync(pair)){
    const source=read(pair)
    await click('#top');await open(pair)
    await click('#pick');await p.mouse.click(...point([3,0]))
    await click('#extend')
    await write([[6,-5],[2,-7],[-3,-6.5]])
    await click('#tilt');await shot('14-extend-existing')
    await click('#approve')
    const patched=await save('extended-pair')
    const [head,other]=source.manifest.recipes
    assert.equal(patched.manifest.recipes[0].id,head.id)
    assert.equal(patched.manifest.recipes[0].sketch.points.length,head.sketch.points.length+2)
    assert.deepEqual(patched.manifest.recipes[1],other)
    const neighbours=doc=>doc.world.nodes.filter(n=>n.group==='拼造型 '+other.id)
    assert(neighbours(source).length>0)
    assert.deepEqual(neighbours(patched),neighbours(source))
    await open(join(run,'extended-pair.zaojing'));await click('#back');await shot('15-reopen-existing')
  }
  }
  if(!quick)await cdp.send('Page.stopScreencast')
  const seconds=(performance.now()-start)/1000
  const report={device,browser:browser.version(),steps,seconds,errors,deviations,frames:frames.length}
  writeFileSync(join(run,'report.json'),JSON.stringify(report,null,2))
  assert.deepEqual(errors,[])
  await browser.close();browser=undefined
  if(!quick){
    assert(frames.length>25)
    const list=frames.map(({file,time},i)=>{
      const duration=i+1<frames.length?frames[i+1].time-time:Math.max(.04,seconds-(time-frames[0].time))
      return "file '"+file+"'\noption framerate 1000\nduration "+duration.toFixed(6)
    })
    writeFileSync(join(run,'frames.txt'),list.join('\n')+"\nfile '"+frames.at(-1).file+"'\noption framerate 1000\n")
    execFileSync('ffmpeg',['-loglevel','error','-f','concat','-safe','0','-i','frames.txt','-t',String(seconds),
      '-vf','fps=24,format=yuv420p','-threads','3','-c:v','libx264','-crf','18','-movflags','+faststart','walk.mp4'],{cwd:run})
  }
  console.log({seconds,frames:frames.length})
}catch(e){
  if(page&&browser){
    console.log(await page.locator('aside').innerText({timeout:1000}).catch(()=>''))
    await page.screenshot({path:join(run,'failed.jpg')}).catch(()=>{})
  }
  throw e
}finally{await browser?.close();server.close()}
