// Exercise the public workbench controls. Never inject editor state.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {existsSync} from 'node:fs'
import {mkdir,mkdtemp,readFile,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {chromium} from 'playwright-core'
import {controls,edited} from '../../studio/edit.mjs'

const [home,run,editor='director25.html',option]=process.argv.slice(2)
if(!home||!run)throw Error('需要 core 运行根及山道实测目录名')
const core=resolve(home),fixtures=join(core,'grade','port',run),html=join(core,'studio',editor)
const area=join(core,'grade','portui')
for(const [k,v] of Object.entries({TEMP:'tmp',TMP:'tmp',MAP_DIST:'dist'})){
  process.env[k]=join(area,v)
  await mkdir(process.env[k],{recursive:true})
}
const resume=option?.match(/^--record=(run-[a-z0-9]+)$/i)?.[1]
const out=resume?join(area,resume):await mkdtemp(join(area,'run-'))
console.log(out)
const file=name=>join(out,name)
const json=async path=>JSON.parse(await readFile(path,'utf8'))
const sha=buf=>createHash('sha256').update(buf).digest('hex')
const hash=t=>sha(JSON.stringify(t))
const paths=['0-port','1-port','2-port','source-walk'].map(name=>join(fixtures,name+'.take.json'))
const sources=await Promise.all(paths.map(json))
const report=await json(join(fixtures,'report.json'))
assert(report.verified)
const stats={editor,html:sha(await readFile(html)),run,tests:[],dialogs:[],errors:[],network:[]}
if(resume){
  const previous=await json(file('results.json'))
  assert(previous.passed&&previous.html===stats.html&&previous.run===run&&!previous.movies)
  Object.assign(stats,previous)
  delete stats.passed
}
const persist=()=>writeFile(file('results.json'),JSON.stringify(stats,null,2))
const executablePath=process.env.ZAOJING_BROWSER||['C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(f=>existsSync(f))
const browser=await chromium.launch({headless:true,executablePath,downloadsPath:process.env.TMP,
  args:['--disable-gpu','--disable-webgl','--disable-background-networking','--disable-accelerated-video-decode',
        '--disable-component-update','--disable-sync','--no-first-run']})
const context=await browser.newContext({viewport:{width:1480,height:940},deviceScaleFactor:1,offline:true,serviceWorkers:'block'})
await context.route('**/*',route=>{
  const protocol=new URL(route.request().url()).protocol
  if(['file:','data:','blob:'].includes(protocol))return route.continue()
  stats.network.push(protocol)
  return route.abort()
})
const page=await context.newPage()
page.setDefaultTimeout(180000)
page.on('pageerror',err=>stats.errors.push(err.message))
page.on('dialog',async dialog=>{
  stats.dialogs.push(dialog.message())
  if(dialog.type()==='confirm'&&dialog.message().includes('已另存'))await dialog.accept()
  else await dialog.dismiss()
})
const loc=id=>page.locator('#'+id)
const click=id=>loc(id).click()
const label=id=>loc(id).textContent()
const revision=async n=>assert.equal(await label('revision'),'V'+n)
const ready=async id=>{
  await page.waitForFunction(id=>document.querySelector('#status.bad')||!document.getElementById(id).matches(':disabled'),id)
  if(await page.locator('#status.bad').count())throw Error(await label('status'))
}
async function open(path,source){
  await loc('open').setInputFiles(path)
  await ready('open')
  assert((await label('subtitle')).includes(source.title))
  await revision(0)
  assert.equal(Number(await loc('scrub').getAttribute('max')),source.frames.length-1)
  assert(await loc('undo').isDisabled()&&await loc('redo').isDisabled())
}
async function exported(test,stage,expected,keep=false){
  const event=page.waitForEvent('download')
  await click('save')
  const item=await event
  const stream=await item.createReadStream(),chunks=[]
  for await(const bytes of stream)chunks.push(bytes)
  const raw=Buffer.concat(chunks),saved=JSON.parse(raw)
  const name=test.i+'-'+stage+'.take.json'
  if(keep)await writeFile(file(name),raw,{flag:'wx'})
  await item.delete()
  test.exports[stage]={suggested:item.suggestedFilename(),sha:sha(raw),expected:hash(expected),kept:keep}
  assert.equal(hash(saved),hash(expected),stage+' 导出与独立求解不一致')
  return saved
}
async function sample(tick){
  return page.evaluate(t=>{
    const el=id=>document.getElementById(id)
    el('scrub').value=t
    el('scrub').dispatchEvent(new Event('input'))
    const a=el('a').toDataURL(),b=el('b').toDataURL()
    return {tick:t,same:a===b,left:el('stateA').textContent,right:el('stateB').textContent}
  },tick)
}
const snap=async name=>page.screenshot({path:file(name+'.png')})
const box=t=>t.systems.rigid.bodies.find(b=>b.id===t.metadata.port.extras.crate)
function trial(i,source){
  const all=controls(source)
  if(i===0)return all.find(c=>c.label===source.metadata.walkChoices[0].label)
  if(i===3)return {...all.find(c=>c.action==='sole'),value:[0,0,0]}
  const target=box(sources[3-i]).position
  const value=target.map((v,k)=>(v-box(source).position[k])*100/100)
  return {...all.find(c=>c.action==='move'&&c.id===box(source).id),value}
}
async function check(i){
  const source=sources[i],c=trial(i,source)
  const t={i,title:source.title,action:c.label,fps:source.fps,frames:source.frames.length,exports:{}}
  stats.tests.push(t)
  console.log(i,source.title,c.label)
  await open(paths[i],source)
  t.origin=await label('summary')
  await exported(t,'before',source,true)
  const tick=[34,69,26,14][i]
  assert((await sample(tick)).same)
  await loc('choice').selectOption({label:c.label})
  if(c.action==='move')for(const [axis,v] of c.value.entries())await loc('v'+axis).fill(String(v*100))
  const actual=await loc('values').locator('input').evaluateAll(fields=>fields.map(el=>el.valueAsNumber))
  t.cm=actual
  const value=actual.slice(0,3).map(n=>n/100)
  const next=edited(source,{...c,value,tick})
  if(i<3){
    const target=sources[[1,2,1][i]]
    assert.equal(hash(next.frames),hash(target.frames))
    assert(Math.hypot(...box(next).position.map((x,k)=>x-box(target).position[k]))<1e-10)
    t.target=target.title
    t.seedRouteRetained=hash(next.metadata.port.route)===hash(source.metadata.port.route)
  }
  const propose=async button=>{
    await click(button)
    await ready('approve')
    assert(await loc('save').isDisabled())
  }
  await propose('preview')
  t.preview=await label('summary')
  t.compute=await label('status')
  t.sample=await sample(tick)
  if(i<3)assert(!t.sample.same)
  await revision(0)
  await click('discard')
  await ready('open')
  assert((await sample(tick)).same)
  assert(await loc('undo').isDisabled())
  await exported(t,'discard',source)
  await propose('preview')
  assert.equal(await label('summary'),t.preview)
  await snap(i+'-preview')
  await click('approve')
  await revision(1)
  const after=await exported(t,'after',next,true)
  await propose('undo')
  assert((await sample(tick)).same)
  await click('approve')
  await revision(2)
  await exported(t,'undo',source)
  await propose('redo')
  assert.deepEqual(await sample(tick),t.sample)
  await click('approve')
  await revision(3)
  await exported(t,'redo',after)
  await open(file(i+'-after.take.json'),after)
  assert((await sample(tick)).same)
  t.reopened=await label('summary')
  await exported(t,'reopen',after)
  t.controls=await loc('choice').locator('option').allTextContents()
  assert(t.controls.length>0)
  assert.equal(hash(await json(paths[i])),hash(source))
  if(i===3){
    const calf=controls(after).find(c=>c.action==='calf')
    await loc('choice').selectOption({label:calf.label})
    await propose('preview')
    await click('approve')
    const driven=await exported(t,'calf',edited(after,calf),true)
    assert.equal(hash(driven.frames),hash(sources[0].frames))
    assert.equal(hash(driven.systems),hash(sources[0].systems))
    t.fromDraft=true
  }
  console.log('passed',i,t.origin,'→',t.reopened)
  t.passed=true
  await persist()
}
try{
  await page.goto(pathToFileURL(html).href)
  await ready('open')
  if(!resume)for(let i=0;i<4;i++)await check(i)
  if(option==='--video'||resume){
    const {film}=await import('./video.mjs')
    await film({page,context,stats,file,sources,paths,open,click,ready,persist})
  }
  assert.deepEqual(stats.errors,[])
  assert.deepEqual(stats.network,[])
  stats.passed=true
}catch(e){
  stats.failure=e.message.slice(0,400)
  await snap('failure')
  throw e
}finally{
  await persist()
  await browser.close()
}
