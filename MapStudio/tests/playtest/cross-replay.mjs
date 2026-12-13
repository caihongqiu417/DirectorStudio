import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {existsSync, readFileSync, writeFileSync, mkdirSync, readdirSync} from 'node:fs'
import {setTimeout as delay} from 'node:timers/promises'
import {dirname, join, resolve, posix, extname} from 'node:path'
import {chromium} from 'playwright-core'
import {record} from '../record.mjs'
import {compare, unpack, routes} from './audit.mjs'

const [studyArg, specArg, outArg, snapshotArg] = process.argv.slice(2)
assert(studyArg && specArg && outArg, 'Expected <old study> <case list.json> <new evidence directory> [archived web directory]')
const study = resolve(studyArg)
const out = resolve(outArg)
mkdirSync(out)
process.env.TMP = process.env.TEMP = out
const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const json = (file, data) => writeFileSync(file, JSON.stringify(data, null, 2))
const load = file => JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/,''))
const spec = load(specArg)
const inputs = load(join(study, 'plan', 'inputs.json'))
const priorStatus = load(join(study, 'trial/run.json')).status
const webSource = resolve(snapshotArg ?? 'dist/web')
const origin = 'http://127.0.0.1:47960'
const types = {'.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.json':'application/json', '.glb':'model/gltf-binary', '.jpg':'image/jpeg', '.png':'image/png', '.webp':'image/webp', '.hdr':'application/octet-stream', '.woff2':'font/woff2'}
const staticFiles = new Map()
const dependencies = {}
function pin(urlPath) {
  if (staticFiles.has(urlPath)) return
  const bytes = readFileSync(join(webSource, urlPath))
  staticFiles.set(urlPath, bytes)
  dependencies[urlPath] = hash(bytes)
  const dest = join(out, 'web', urlPath)
  mkdirSync(dirname(dest), {recursive:true})
  writeFileSync(dest, bytes)
  const refs = bytes.toString().matchAll(/["'](\.\.?\/[^"'\s]+\.(?:js|css))["']/g)
  for (const [,ref] of refs) pin(posix.resolve(posix.dirname(urlPath), ref))
}
pin('/index.html')
for (const [name,digest] of Object.entries(dependencies)) assert.equal(hash(readFileSync(join(webSource,name))), digest)
const executablePath = [process.env.ZAOJING_BROWSER, 'C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p=>p && existsSync(p))
const args = ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-background-networking']
const browser = await chromium.launch({executablePath,headless:true,args})
const assetHashes = {}
const buildHash = hash(JSON.stringify(Object.entries(dependencies).sort()))
json(join(out,'build.json'), {buildHash, dependencies, webSource, browser:browser.version(), args, responseMode:'archived replies routed in isolated browser', cases:spec})
const packs = {}
async function runCase({id, archive, continueInPreview}){
  const dir = join(out,id)
  mkdirSync(dir)
  const archiveBytes = readFileSync(join(study,archive,'events.jsonl'))
  const archiveEvents = archiveBytes.toString().trim().split(/\r?\n/).map(line=>JSON.parse(line))
  const ctx = await browser.newContext({viewport:{width:1280,height:768},deviceScaleFactor:0.75,acceptDownloads:true,serviceWorkers:'block'})
  const events = [], errors = [], unexpected = []
  let turn = 0
  const consumed = {}
  const file = name => join(dir,name)
  function emit(kind,fields={}) {events.push({at:Date.now(),turn,kind,...fields})}
  const page = await ctx.newPage()
  const used = new Set()
  page.on('pageerror', e => errors.push(e.message))
  await ctx.route('**/*', async route=>{
    const req=route.request(), url=new URL(req.url())
    const path=decodeURIComponent(url.pathname)
    if (url.origin!==origin) {unexpected.push(req.method()+' '+url.origin+path);return route.abort()}
    if (req.method()==='GET' && path==='/api/status') return route.fulfill({json:priorStatus})
    if (req.method()==='POST' && path==='/api/chat'){
      const request=req.postDataJSON()
      const responses=archiveEvents.filter(e=>e.kind==='response' && e.url.endsWith('/api/chat') && e.turn===turn)
      const ordinal=consumed[turn]??0
      consumed[turn]=ordinal+1
      const saved=responses[ordinal]
      emit('replay',{ordinal,requestHash:hash(req.postData()),replyHash:saved?hash(JSON.stringify(saved.body)):null,archiveAt:saved?.at,playerTextInRequest:request.messages?.some(m=>JSON.stringify(m.content).includes(inputs[id].rounds[turn-1]))})
      if (!saved){unexpected.push('No recorded reply for '+turn+'/'+ordinal);return route.fulfill({status:409,json:{error:'本轮存档回复已用完'}})}
      return route.fulfill({status:saved.status,json:saved.body})
    }
    if (req.method()==='GET'){
      const key=path==='/'?'/index.html':path
      if (key.startsWith('/data/') && /^\/data\/(?:[\w. -]+\/)*[\w. -]+$/.test(key) && !key.includes('..') && !staticFiles.has(key)){
        const recordedAsset=join(dirname(webSource),key)
        const src=snapshotArg && existsSync(recordedAsset)?recordedAsset:resolve('.'+key)
        if(existsSync(src)){
          const bytes=readFileSync(src)
          staticFiles.set(key,bytes)
          assetHashes[key]=hash(bytes)
          const dst=join(out,key)
          mkdirSync(dirname(dst),{recursive:true})
          writeFileSync(dst,bytes)
        }
      }
      if (staticFiles.has(key)){
        used.add(key)
        return route.fulfill({contentType:types[extname(key)]??'application/octet-stream',body:staticFiles.get(key)})
      }
    }
    unexpected.push(req.method()+' '+path)
    return route.fulfill({status:404,json:{error:'未收录的请求'}})
  })
  page.setDefaultTimeout(45000)
  const btn=name=>page.getByRole('button',{name,exact:true}).first()
  const review=page.locator('[data-review]')
  const ready=()=>page.locator('.app[data-ready=true]').waitFor({timeout:120000})
  const click=async name=>{
    const button=btn(name)
    assert(await button.isVisible() && await button.isEnabled(),name)
    emit('step',{name,activation:'Space'})
    await button.press('Space')
  }
  const capture=await ctx.newCDPSession(page)
  // Allow the software compositor to paint the same browser state as the
  // visible review controls. CDP avoids Playwright's font/animation waits.
  async function shot(name){
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))))
    const {data}=await capture.send('Page.captureScreenshot',{format:'jpeg',quality:89})
    const image=Buffer.from(data,'base64')
    writeFileSync(file(name+'.jpg'),image)
    emit('shot',{name,sha:hash(image)})
  }
  async function emergencyFrame(name){
    const frames=file('play-frames')
    function latest(){return readdirSync(frames).filter(n=>n.endsWith('.jpg')).sort().at(-1)}
    const initial=latest()
    const began=Date.now()
    let frame
    do {
      await delay(240)
      frame=latest()
      if(frame && frame!==initial && Date.now()-began>=800)break
    } while(Date.now()-began<10000)
    assert(frame, 'No screencast frame for '+name)
    let bytes=readFileSync(join(frames,frame))
    if(bytes.length<2 || bytes.readUInt16BE(bytes.length-2)!==0xffd9){
      await delay(150)
      bytes=readFileSync(join(frames,frame))
    }
    assert.equal(bytes.readUInt16BE(bytes.length-2),0xffd9)
    writeFileSync(file(name+'.jpg'),bytes)
    emit('shot',{name,frame,held:initial===frame,sha:hash(bytes)})
  }
  async function save(key){
    await ready()
    assert(!await review.isVisible())
    const [download]=await Promise.all([page.waitForEvent('download'),click('保存工程 Ctrl+S')])
    await download.saveAs(file(key+'.zaojing'))
    await ready()
    const bytes=readFileSync(file(key+'.zaojing'))
    packs[key]=unpack(bytes)
    emit('save',{key,hash:hash(bytes)})
  }
  async function observe(name){
    await ready()
    const question=page.locator('.clarify:visible,.notification.error:visible').first()
    const state=await question.isVisible()?'questionOrError':await review.isVisible()?'preview':'noPreview'
    const ui=await (state==='questionOrError'?question:state==='preview'?review:page.locator('.composer')).innerText()
    const locked=await btn('保存工程 Ctrl+S').isDisabled()
    emit('result',{name,state,ui,locked,reviewId:await review.count()?await review.getAttribute('data-review'):null})
    if(await review.isVisible()) assert(locked)
    await shot(name)
    return state
  }
  async function decide(){
    await click('确认写入')
    await review.waitFor({state:'detached'})
    await ready()
  }
  async function submit(n,inline){
    turn=n
    const label=inline?'继续修改预览':'场景指令'
    const say=inputs[id].rounds[n-1]
    assert.equal(archiveEvents.find(e=>e.turn===n&&e.kind==='start').text,say)
    emit('input',{label,say})
    await page.getByLabel(label,{exact:true}).fill(say)
    await click(inline?'继续预览':'生成预览')
    // React sets busy on the click. The old review may still exist during a continuation.
    await ready()
    return observe('r'+n)
  }
  const stop=await record(page,dir,'play')
  try {
    await page.goto(origin)
    await ready()
    await save('blank')
    assert.equal(packs.blank.world.nodes.length,0)
    await shot('start')
    const first=await submit(1,false)
    let expectedUndo='blank'
    if(first==='preview'){
      await click('对照原版');await btn('返回预览').waitFor();await ready();await shot('original')
      await click('返回预览');await btn('对照原版').waitFor();await ready()
      if(!continueInPreview){await decide();await save('first')}
      const follow=await submit(2,continueInPreview)
      if(follow!=='preview' && await btn('结束提问').isVisible())await click('结束提问')
      if(await review.isVisible()){
        await decide()
        if(!continueInPreview)expectedUndo='first'
      }
      await save('accepted')
    }else{
      if(await btn('结束提问').isVisible())await click('结束提问')
      if(await btn('关闭提示').isVisible())await click('关闭提示')
      await save('first')
      const follow=await submit(2,false)
      if(follow==='preview')await decide()
      await save('accepted')
    }
    turn=0
    let undo=null
    if(await btn('撤销 Ctrl+Z').isEnabled()){
      await click('撤销 Ctrl+Z');await review.waitFor();await observe('undo');await decide()
      await save('restored')
      undo=compare(packs[expectedUndo],packs.restored)
      assert(undo.equal,'Undo differs from the complete expected project')
    }
    const committed=packs.accepted
    json(file('audit.json'),{buildHash,archive,sourceHash:hash(archiveBytes),continueInPreview,
      consumed,expectedUndo,undo,firstToAccepted:compare(packs.first,committed),
      confirmedNodes:committed.world.nodes,expanded:committed.site.objects.map(n=>({id:n.id,name:n.name,position:n.position})),
      route:routes(committed.site),errors,unexpected,loaded:[...used].sort()})
    assert.equal(unexpected.length,0,unexpected.join(', '))
    assert.equal(errors.length,0,errors.join(', '))
  }catch(e){
    emit('driverError',{message:e.message,ui:await page.locator('body').innerText().catch(()=>null)})
    await emergencyFrame('blocked').catch(()=>{})
    throw e
  }finally{
    json(file('events.json'),events)
    writeFileSync(file('events.jsonl'),events.map(e=>JSON.stringify(e)).join('\n')+'\n')
    await stop().finally(()=>ctx.close())
    for(const key of Object.keys(packs))delete packs[key]
  }
}
try { for(const item of spec) await runCase(item) }
finally{json(join(out,'assets.json'),assetHashes);await browser.close()}
