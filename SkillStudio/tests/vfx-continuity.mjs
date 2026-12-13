// 独立检查最新源码的接续性，不替换本地工作台已经分发的静态文件。
// 在工作台服务运行时执行 node tests/vfx-continuity.mjs <新目录>。
import {build} from 'esbuild'
import {chromium} from 'playwright-core'
import {mkdir,writeFile} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import assert from 'node:assert/strict'

const output=resolve(process.argv[2]),root=fileURLToPath(new URL('..',import.meta.url))
const ground=process.argv.includes('--ground')
await mkdir(output)
const {outputFiles}=await build({
  absWorkingDir:root,entryPoints:['app/index.tsx'],bundle:true,format:'esm',outdir:'dist',platform:'browser',
  minify:true,target:'es2022',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'},write:false
})
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--use-angle=d3d11','--enable-webgl','--ignore-gpu-blocklist']})
try {
  const page=await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  for(const ext of ['js','css'])await page.route('**/main.'+ext,r=>r.fulfill({
    body:outputFiles.find(f=>f.path.endsWith('.'+ext)).text,contentType:ext==='js'?'text/javascript':'text/css'
  }))
  const click=name=>page.getByRole('button',{name,exact:true}).click()
  await page.goto('http://127.0.0.1:'+(process.env.SKILL_PORT||48937)+'/?review')
  await page.waitForFunction(()=>window.review?.state().ready)
  assert.equal(await page.evaluate(()=>window.review.state().data.project.skills.length),0)
  await click(ground?'手工新建':'冰蝶追踪')
  await page.waitForSelector('footer')
  if(await page.getByRole('button',{name:'停止生成'}).count())await click('停止生成')
  await click('采用')
  if(ground){
    await click('规则')
    await page.getByLabel('目标',{exact:true}).selectOption('ground')
    await click('动作')
    await page.getByLabel('蓄力色').fill('#ef89f2')
    await click('路线')
    await page.getByLabel('拖尾色').fill('#76aeff')
    await click('视听')
    await page.getByLabel('镜头',{exact:true}).selectOption('push')
    await click('反馈')
    await page.getByLabel('绽放形态').selectOption('wave')
    await page.getByLabel('绽放色').fill('#61f2dc')
    await click('采用')
    const skill=await page.evaluate(()=>window.review.state().data.skill)
    assert.deepEqual(skill.look,{charge:'#ef89f2',trail:'#76aeff',impact:'#61f2dc',burst:'wave'})
    assert.equal(skill.target,'ground')
  }
  await click('收起面板')
  const exported=page.waitForEvent('download')
  await click('保存')
  await (await exported).saveAs(join(output,ground?'wave.skillproject':'flight.skillproject'))
  const end=Number(await page.getByLabel('作品帧').getAttribute('max'))
  const fps=await page.evaluate(()=>window.review.state().data.project.fps)
  const review={}
  const views=ground?[['wide','全身'],['film','演出'],['top','俯视']]:[['wide','全身'],['near','近景']]
  for(const [key,name] of views){
    await click(name)
    await page.waitForFunction(k=>window.review.state().data.camera===k,key)
    const encoder=spawn('ffmpeg',['-v','error','-n','-f','image2pipe','-vcodec','mjpeg','-r',String(fps),
      '-i','pipe:0','-vf','scale=trunc(iw/2)*2:trunc(ih/2)*2','-c:v','libx264','-preset','fast','-crf','15',
      '-pix_fmt','yuv420p','-movflags','+faststart',join(output,key+'.mp4')],{windowsHide:true,stdio:['pipe','ignore','inherit']})
    const log=[]
    let firstHit=-1
    for(let i=0;i<=end;i++){
      const {image,frame}=await page.evaluate(i=>window.review.sample(i),i)
      const bytes=Buffer.from(image.split(',')[1],'base64')
      if(firstHit<0&&frame.contacts.some(c=>c.target===-1))firstHit=i
      if([26,34,40,41,42,45,52,61,68].includes(i)||firstHit>=0&&[0,2,4,6,7,8,13,22].includes(i-firstHit))
        await writeFile(join(output,key+'-'+i+'.jpg'),bytes)
      for(const shot of frame.shots){
        const last=shot.trail.at(-1)
        if(!last)continue
        const delta=Math.hypot(shot.pos.x-last.x,shot.pos.y-last.y,shot.pos.z-last.z)
        log.push({i,shot:shot.id,delta})
        assert.ok(delta<1e-6)
      }
      if(!encoder.stdin.write(bytes))await once(encoder.stdin,'drain')
    }
    encoder.stdin.end()
    assert.equal((await once(encoder,'exit'))[0],0)
    assert.ok(log.length>0)
    if(ground)assert.ok(firstHit>0)
    review[key]={fps,end,firstHit,log}
    console.log(key,'帧',end+1,'尾迹接口采样',log.length,'最大间隙(m)',Math.max(...log.map(l=>l.delta)))
  }
  await writeFile(join(output,'report.json'),JSON.stringify({review,errors},null,2))
  assert.deepEqual(errors,[])
}finally{await browser.close()}
