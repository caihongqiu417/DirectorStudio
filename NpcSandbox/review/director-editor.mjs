// npm ci in both workbenches and npm run build in SkillStudio, then run
// node NpcSandbox/review/director-editor.mjs from the combined repository.
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {createServer} from 'node:http'
import {fileURLToPath} from 'node:url'
import {gateway} from '../../StudioKit/gateway.mjs'
import {readFile,readdir} from 'node:fs/promises'
import {isDeepStrictEqual} from 'node:util'
import {chromium} from 'playwright-core'

const read=async path=>JSON.parse(await readFile(path,'utf8'))
const showcase=new URL('../../StudioKit/showcase/',import.meta.url)
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-unsafe-swiftshader','--disable-background-timer-throttling']})
async function check(npc){
  const dir=new URL(npc?'../':'../../SkillStudio/',import.meta.url)
  const probe=createServer().listen(0,'127.0.0.1')
  await once(probe,'listening')
  const {port}=probe.address()
  await new Promise(done=>probe.close(done))
  const standalone='http://127.0.0.1:'+port
  const id=npc?'npc':'skill'
  const hub=createServer(gateway(fileURLToPath(new URL('../../',import.meta.url)),{[id]:standalone}))
  const page=await browser.newPage({viewport:{width:1500,height:1000},acceptDownloads:true})
  const errors=[]
  page.setDefaultTimeout(60000)
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)})
  const child=spawn(process.execPath,[npc?'server.mjs':'server/start.mjs'],{cwd:dir,windowsHide:true,
    env:{...process.env,[npc?'NPC_PORT':'SKILL_PORT']:String(port)},stdio:['ignore','pipe','inherit']})
  try{
    await once(child.stdout,'data',{signal:AbortSignal.timeout(30000)})
    hub.listen(0,'127.0.0.1')
    await once(hub,'listening')
    const origin='http://127.0.0.1:'+hub.address().port
    await page.route(origin+'/integration-test',r=>r.fulfill({contentType:'text/html',
      body:'<iframe src="/studio/'+id+'/?review" width="1460" height="960"></iframe>'}))
    await page.goto(origin+'/integration-test')
    await page.waitForFunction(()=>window.api=document.querySelector('iframe').contentWindow.directorEditor)
    const frame=page.frames()[1]
    const open=data=>page.evaluate(data=>window.api.open(new TextEncoder().encode(JSON.stringify(data))),data)
    const save=()=>page.evaluate(async()=>{
      const bytes=await window.api.save()
      if(bytes==null)return null
      if(!ArrayBuffer.isView(bytes)||bytes.BYTES_PER_ELEMENT!==1)throw Error('Expected byte array')
      return JSON.parse(new TextDecoder().decode(bytes))
    })
    const download=async button=>{
      const [file]=await Promise.all([page.waitForEvent('download'),button.click()])
      return read(await file.path())
    }
    if(npc)assert.equal(await save(),null)
    else assert.equal((await save()).skills.length,0)
    const examples=new URL('examples/',dir)
    const files=(await readdir(examples)).filter(f=>f.endsWith(npc?'.take.json':'.skillproject')).map(f=>new URL(f,examples))
    const featured=npc?['npc.take.json','performance.npc.json']:['miss.skillproject','impact.skillproject']
    files.push(...featured.map(f=>new URL(f,showcase)))
    const normalize=npc?p=>p:(await import('../../SkillStudio/dist/server/document.js')).projectSchema.parse
    for(const file of files){
      const data=await read(file)
      try{
        await open(data)
        assert.ok(isDeepStrictEqual(await save(),normalize(data)),'unexpected change after import')
      }catch(error){console.error(file.href);throw error}
    }
    console.log(npc?'NPC':'Skill',files.length,'examples and showcase projects reopened')
    const before=await save()
    await assert.rejects(open({}))
    assert.ok(isDeepStrictEqual(before,await save()))
    if(npc){
      await assert.rejects(open({...before,pins:[0]}),/附加字段/)
      assert.ok(isDeepStrictEqual(before,await save()))
      const multi=structuredClone(before)
      multi.cues[0].text='上句\r\n下句'
      await open(multi)
      assert.ok(isDeepStrictEqual(multi,await save()))
      await open(before)
      await frame.fill('#dialog','尚未重拍的台词')
      await assert.rejects(save(),/重拍/)
      await assert.rejects(open({}),/重拍/)
      await frame.locator('#strip button').first().click()
      assert.ok(isDeepStrictEqual(before,await save()))
      const options=await frame.locator('#preset option[data-take]').evaluateAll(os=>os.map(o=>o.value))
      assert.equal(options.length,8)
      for(const value of [...options,'eclipse']){
        await frame.selectOption('#preset',value)
        await frame.evaluate(()=>document.getElementById('status').textContent='')
        await frame.getByRole('button',{name:'打开分镜',exact:true}).click()
        await frame.waitForFunction(()=>document.getElementById('status').textContent.startsWith('样片'))
        const original=await read(new URL(value.replace(/^version-/,'')+'.take.json',examples))
        const current=await save()
        assert.ok(isDeepStrictEqual(current.cues,original.cues),value)
      }
      const original=await save()
      await frame.locator('#strip button').nth(9).click()
      await frame.selectOption('#outcome','miss')
      const edited=await save()
      assert.equal(edited.cues[9].director.result,'miss')
      assert.equal(edited.cues[11].director.warded,true)
      assert.ok(edited.cues.every((c,i)=>c.pcm===original.cues[i].pcm))
      assert.ok(isDeepStrictEqual(edited,await download(frame.locator('#save'))))
      await open(edited)
      assert.ok(isDeepStrictEqual(edited,await save()))
    }else{
      await frame.evaluate(()=>document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'w',bubbles:true})))
      const accept=frame.getByRole('button',{name:'采用',exact:true})
      await accept.waitFor()
      await assert.rejects(save(),/采用/)
      await assert.rejects(open({}),/采用/)
      await accept.click()
      const edited=await save()
      assert.equal(edited.actors[0].pos.z,before.actors[0].pos.z-.25)
      assert.ok(isDeepStrictEqual(edited,await download(frame.getByRole('button',{name:'保存',exact:true}))))
      await open(edited)
      assert.ok(isDeepStrictEqual(edited,await save()))
    }
    await page.goto(standalone+'/?review')
    await page.waitForSelector(npc?'#make:enabled':'.desk')
    assert.equal(await page.evaluate(()=>typeof window.directorEditor),'undefined')
    assert.deepEqual(errors,[])
    console.log(npc?'NPC':'Skill','draft guard, edited file, native download and standalone passed')
  }finally{
    await page.close()
    hub.close()
    hub.closeAllConnections()
    child.kill()
  }
}
try{
  if(!process.argv.includes('--skill'))await check(true)
  if(!process.argv.includes('--npc'))await check(false)
}finally{await browser.close()}
