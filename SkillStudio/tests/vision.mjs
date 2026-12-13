// Run against the existing local editor. Never starts a server or changes ports.
import {chromium} from 'playwright-core'
import {createHash} from 'node:crypto'
import {homedir} from 'node:os'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import assert from 'node:assert/strict'
import {projectSchema} from '../dist/server/document.js'

const root=join(homedir(),'Documents','SkillStudioDev')
const source=resolve(process.argv[2]??join(root,'film1'))
const dest=resolve(process.argv[3]??join(root,'vision-'+Date.now()))
const origin='http://127.0.0.1:48937'
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
const write=(name,data)=>writeFile(join(dest,name),JSON.stringify(data,null,2))
const elapsed=start=>Math.round(performance.now()-start)

async function localOnly(){
  const response=await fetch(origin+'/api/status',{redirect:'error',signal:AbortSignal.timeout(15000)})
  assert.ok(response.ok)
  const status=await response.json()
  assert.equal(status.app,'skillstudio')
  assert.equal(status.remote,false,'禁止把参考图发送给外部服务')
  assert.equal(status.vision,true,'未配置本机视觉模型')
  return status
}

const result={status:await localOnly(),started:new Date().toISOString(),runs:[]}
await mkdir(dest,{recursive:true})
console.log('Output',dest)
const browser=await chromium.launch({channel:'chrome',headless:true,args:[
  '--disable-background-networking','--disable-component-update','--disable-sync',
  '--enable-webgl','--use-angle=d3d11','--ignore-gpu-blocklist'
]})
result.browser=browser.version()

async function run(id,file,n,log){
  const input=join(source,file)
  log.sha256=digest(await readFile(input))
  const context=await browser.newContext({acceptDownloads:true,serviceWorkers:'block',viewport:{width:1280,height:800}})
  try{
    await context.route('**/*',route=>{
      const url=new URL(route.request().url())
      if(url.origin===origin||url.protocol==='data:')return route.continue()
      return route.abort('blockedbyclient')
    })
    const page=await context.newPage()
    page.setDefaultTimeout(45000)
    const button=name=>page.getByRole('button',{name,exact:true})
    const project=()=>page.evaluate(()=>window.review.state().data.project)
    const ready=()=>page.waitForFunction(()=>window.review?.state().ready)
    page.on('pageerror',error=>log.errors.push(error.message))
    await page.goto(origin+'/?review')
    await ready()
    assert.equal((await project()).skills.length,0)
    assert.equal(await page.locator('.prompt textarea').inputValue(),'')
    const upload=performance.now()
    await page.locator('.prompt input[type=file]').setInputFiles(input)
    await button('移除参考').waitFor()
    log.decodeMs=elapsed(upload)
    await localOnly()
    const reply=page.waitForResponse(r=>r.url()===origin+'/api/design'&&r.request().method()==='POST',{timeout:210000})
    const begin=performance.now()
    await button('生成').click()
    const response=await reply
    await response.finished()
    const request=response.request()
    log.http=response.status()
    log.apiMs=Math.round(request.timing().responseEnd)
    const data=request.postDataJSON()
    assert.equal(data.creating,true)
    assert.ok(!data.offline)
    assert.equal(data.text,'参考画面设计一个技能')
    assert.equal(data.images.length,n)
    log.prompt=data.text
    log.base=data.base
    log.frames=[]
    for(const [i,url] of data.images.entries()){
      assert.match(url,/^data:image\/jpeg;base64,/)
      const jpeg=Buffer.from(url.split(',')[1],'base64')
      log.frames.push({index:i,bytes:jpeg.length,sha256:digest(jpeg)})
      await writeFile(join(dest,id+'-reference-'+i+'.jpg'),jpeg)
    }
    assert.equal(new Set(log.frames.map(x=>x.sha256)).size,n)
    log.reply=await response.json()
    console.log(id,log.apiMs,'ms',log.reply)
    assert.equal(response.ok(),true,log.reply.error)
    assert.ok(log.reply.provider&&!/即时草案|本地参数识别/.test(log.reply.provider))
    await button('采用').waitFor()
    log.previewMs=elapsed(begin)
    assert.ok(await button('保存').isDisabled())
    const draft=projectSchema.parse(await project())
    assert.equal(draft.skills.length,1)
    const skill=draft.skills[0]
    log.changed=Object.keys(skill).filter(k=>JSON.stringify(skill[k])!==JSON.stringify(data.base[k]))
    assert.ok(log.changed.some(k=>k!=='name'),'只返回名称或默认技能')
    await button('对比原版').click()
    assert.equal((await project()).skills.length,0)
    await button('回到预览').click()
    assert.deepEqual(await project(),draft)
    await button('采用').click()
    await button('采用').waitFor({state:'hidden'})
    assert.ok(await button('保存').isEnabled())
    const path=join(dest,id+'.skillproject')
    const download=page.waitForEvent('download')
    await button('保存').click()
    await (await download).saveAs(path)
    assert.deepEqual(projectSchema.parse(JSON.parse(await readFile(path,'utf8'))),draft)
    page.on('dialog',d=>d.accept())
    await button('新建空工程').click()
    await page.waitForFunction(()=>window.review.state().data.project.skills.length===0)
    await page.locator('header input[type=file]').setInputFiles(path)
    await page.waitForFunction(()=>window.review.state().data.project.skills.length===1)
    await ready()
    assert.deepEqual(await project(),draft)
    const frame=Math.ceil((skill.release+.15)*draft.fps)
    const sample=await page.evaluate(i=>window.review.sample(i),frame)
    log.sample={frame,shots:sample.frame.shots.length,contacts:sample.frame.contacts.length}
    await writeFile(join(dest,id+'-preview.jpg'),Buffer.from(sample.image.split(',')[1],'base64'))
    assert.deepEqual(log.errors,[])
    log.savedAndReopened=true
  }finally{await context.close()}
}

try{
  for(const [id,file,frames] of [['image','flight.png',1],['video','全身.mp4',5]]){
    const log={id,file,errors:[]}
    result.runs.push(log)
    try{
      await run(id,file,frames,log)
      console.log(id,'saved and reopened',log.changed,log.sample)
    }catch(e){
      log.failure=e.message.slice(0,800)
      console.error(id,log.failure)
      process.exitCode=1
    }
    await write('vision.json',result)
  }
}finally{await browser.close()}
