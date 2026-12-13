import {homedir as reviewHome} from 'node:os'
import {chromium} from 'playwright-core'
import {resolve,join} from 'node:path'
import {existsSync,readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {createTake} from '../../core/take.mjs'
import {createSystem} from '../index.mjs'
import {readBVH} from '../sampling/index.mjs'
import {dist} from '../math.mjs'
import {record} from './record.mjs'

const home=resolve(process.env.ACTOR_HOME??reviewHome() + '/Documents/ZaojingReview/CinePhysics-1213/actors')
const root=join(home,'production'),out=join(root,'browser')
mkdirSync(out,{recursive:true})
const executablePath=[process.env.CHROME,'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(v=>v&&existsSync(v))
const browser=await chromium.launch({executablePath,headless:true,args:['--disable-gpu','--disable-webgl','--disable-background-networking','--no-first-run','--disable-extensions','--renderer-process-limit=2']})
try{
  const context=await browser.newContext({viewport:{width:1380,height:870},acceptDownloads:true,offline:true})
  const p=await context.newPage()
  const errors=[]
  p.on('pageerror',err=>{errors.push(err.message);console.log('error',err.message)})
  p.on('console',msg=>{if(msg.type()==='error')console.warn(msg.text())})
  p.setDefaultTimeout(60000)
  const wait=async()=>{
    await p.locator('#busy').waitFor({state:'hidden'})
    if(await p.locator('#toast').isVisible())throw Error(await p.locator('#toast').textContent())
  }
  const click=async id=>p.locator('#'+id).click()
  const snap=name=>p.screenshot({path:join(out,name+'.png')})
  const read=id=>p.locator('#'+id).textContent()
  const move=async(id,value)=>{
    await p.locator('#'+id).evaluate((node,val)=>{node.value=val;node.dispatchEvent(new Event('input',{bubbles:true}))},value)
    await wait()
  }
  const download=async (fn,name)=>{
    const started=p.waitForEvent('download')
    await fn()
    const d=await started
    await d.saveAs(join(out,name))
    return readFileSync(join(out,name),'utf8')
  }
  const output=async(str,name)=>download(async()=>{
    await click('deliver')
    await p.locator('#modalBody button').filter({hasText:str}).click()
  },name)
  await p.goto(pathToFileURL(join(root,'ActorStudio.html')).href)
  await wait()
  await move('seek',140)
  await snap('original')
  console.log('Loaded',await read('meta'))
  await move('height',48)
  assert.equal(await read('heightOut'),'48 cm')
  assert.ok(await p.locator('#save').isDisabled())
  await snap('preview')
  await click('audit');await wait()
  await snap('audit')
  const report=JSON.parse(await download(()=>p.locator('#modalBody button').filter({hasText:'下载复核'}).click(),'High.audit.json'))
  assert.equal(report.edit.height,.48)
  assert.deepEqual(report.report.issues.map(x=>x.tick),[71,73])
  await p.locator('.findings button').first().click()
  assert.equal(await p.locator('#seek').inputValue(),'71')
  if(process.env.ACTOR_RECORD==='1')await record(p,join(process.env.ACTOR_REPORTS??join(root,'validated'),'edit.mp4'))
  await click('discard')
  assert.equal(await read('heightOut'),'38 cm')
  const discarded=JSON.parse(await output('cine/take','Discarded.take.json'))
  const seat=discarded.bodies[0]
  assert.ok(Math.abs(seat.position[1]+seat.halfExtents[1]-.38)<1e-6)
  await p.locator('#height').evaluate(n=>{
    for(const v of [32,46,48]){n.value=v;n.dispatchEvent(new Event('input',{bubbles:true}))}
  })
  await wait()
  await click('approve')
  await click('undo');await wait()
  assert.equal(await read('heightOut'),'38 cm')
  await click('approve')
  await click('redo');await wait()
  await click('approve')
  assert.equal(await read('heightOut'),'48 cm')
  const saved=JSON.parse(await download(()=>click('save'),'High.actor.json'))
  assert.equal(saved.edit.height,.48)
  await p.locator('#file').setInputFiles(join(out,'High.actor.json'));await wait()
  assert.equal(await read('heightOut'),'48 cm')
  await move('seek',346)
  await p.locator('[data-view="1"]').click()
  await snap('reverse')
  await click('play')
  await p.waitForFunction(()=>Number(document.querySelector('#seek').value)>348)
  await click('play')
  const bvh=await output('BVH','High.bvh')
  const take=JSON.parse(await output('cine/take','High.take.json'))
  const at=createTake(take,{actors:createSystem})
  const decoded=readBVH(bvh,take.fps,1).samples
  assert.equal(decoded.length,take.frames.length)
  let max=0
  for(let i=0;i<decoded.length;i++){
    const j=at.at(i).actors[0].joints
    for(const k of Object.keys(j))max=Math.max(max,dist(j[k],decoded[i][k]))
  }
  at.dispose()
  assert.ok(max<1e-6,'BVH / core mismatch '+max)
  await p.locator('#file').setInputFiles(join(out,'High.bvh'))
  await p.locator('#modalBody button').filter({hasText:'载入动作'}).click()
  await wait()
  assert.ok((await read('meta')).includes('524'))
  await p.locator('#preset').selectOption('1')
  await wait()
  await move('seek',345)
  await snap('wide')
  await p.setViewportSize({width:430,height:840})
  await snap('small')
  const excess=await p.evaluate(()=>document.body.scrollWidth-innerWidth)
  assert.ok(excess<=0,'Small viewport overflow '+excess)
  assert.deepEqual(errors,[])
  const result={fps:take.fps,frames:decoded.length,maxWorldErrorM:max,offline:true,errors,smallOverflow:excess,
    discardHeight:seat.position[1]+seat.halfExtents[1],savedHeight:saved.edit.height,audit:report.report.issues}
  console.log(result)
  writeFileSync(join(out,'check.json'),JSON.stringify(result,null,2))
}finally{await browser.close()}
