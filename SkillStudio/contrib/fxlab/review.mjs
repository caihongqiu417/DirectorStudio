import {serve,url} from './server.mjs'
import {chromium} from 'playwright-core'
import {mkdir,writeFile,readFile} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import assert from 'node:assert/strict'

const out=resolve(process.env.USERPROFILE,'Documents/SkillStudioDev/contrib/fxlab',process.argv[2]||'review')
const quick=process.argv.includes('--quick')
const full=process.argv.includes('--full')
const gpu=process.argv.includes('--gpu')
const selected=process.argv.slice(3).filter(a=>!a.startsWith('--'))
const cases=selected.length?selected:['tide-sweep','silk-flight','tide-field','silk-sweep','tide-flight','silk-field']
const width=full?1280:quick?960:768,height=width/16*9
await mkdir(out,{recursive:true})
const server=await serve()
const errors=[],review={},start=Date.now()
let browser
try{
  browser=await chromium.launch({channel:'chrome',headless:true,args:gpu?['--use-angle=d3d11']:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-accelerated-video-decode']})
  const page=await browser.newPage({viewport:{width:width+32,height:height+245},acceptDownloads:true})
  page.on('pageerror',e=>{console.error(e);errors.push(e.message)})
  page.on('console',m=>{if(m.type()==='error'){console.error(m.text());errors.push(m.text())}})
  const click=id=>page.locator('#'+id).click()
  const select=(id,v)=>page.locator('#'+id).selectOption(v)
  const state=()=>page.evaluate(()=>window.lab.state())
  const snap=n=>page.evaluate(n=>window.lab.snap(n),n)
  await page.goto(url)
  await page.addStyleTag({content:'main{max-width:none}canvas{width:'+width+'px;height:'+height+'px}'})
  await page.waitForFunction(()=>window.lab?.state().ready)
  const initial=await state()
  console.log(initial)
  assert(!initial.skill)
  if(full)await page.screenshot({path:join(out,'00-blank.png')})
  await click('tide');await click('no');assert(!(await state()).skill)
  for(const name of cases){
    const [theme,pattern]=name.split('-')
    await select('pattern',pattern)
    await click(theme)
    if(process.argv.includes('--dusk'))await select('stage','dusk')
    assert((await state()).pending)
    if(full)await page.screenshot({path:join(out,name+'-candidate.png')})
    await click('tail');assert(!(await snap(27)).parts.includes('trail'))
    await click('tail');await click('ok')
    const save=async id=>{
      const project=join(out,id+'.skillproject')
      const pending=page.waitForEvent('download')
      await click('save');await (await pending).saveAs(project)
      await page.locator('#open').setInputFiles(project)
      await page.waitForFunction(()=>window.lab.state().pending)
      await click('ok')
      return JSON.parse(await readFile(project))
    }
    const project=await save(name)
    assert.equal(project.skills[0].id,name)
    if(full)await page.screenshot({path:join(out,name+'-accepted.png')})
    const {max,fps}=await state()
    console.log(name,max,fps)
    const views=quick?['film']:process.env.FXLAB_VIEWS?.split(',')??['clean','old','wide','film','back','stack','swap','miss']
    for(const key of views){
      const camera=key==='film'||key==='back'?key:'wide'
      if(['swap','miss','stack'].includes(key)){
        await page.locator('#open').setInputFiles(join(out,name+'.skillproject'))
        await page.waitForFunction(()=>window.lab.state().pending)
        await click('ok');await click(key);await click('ok');await save(name+'-'+key)
      }
      const end=(await state()).max
      await select('camera',camera)
      await select('version',key==='clean'?'off':key==='old'?'old':'art')
      if(process.argv.includes('--bloom'))await page.locator('#high').setChecked(key==='film')
      const slug=name+'-'+key
      const samples=quick?(pattern==='flight'?[17,25,33,40,46,53,61,74]:[17,23,24,27,30,37,44,54]):Array.from({length:end+1},(_,i)=>i)
      let encoder,exit
      if(!quick){
        encoder=spawn('ffmpeg',['-loglevel','error','-y','-f','image2pipe','-framerate',String(fps),'-vcodec','mjpeg','-i','pipe:0','-threads','3','-c:v','libx264','-preset','veryfast','-crf','15','-pix_fmt','yuv420p','-movflags','+faststart',join(out,slug+'.mp4')],{windowsHide:true,stdio:['pipe','inherit','inherit']})
        exit=once(encoder,'exit')
      }
      const rows=[]
      for(const n of samples){
        const {pixels,...data}=await snap(n)
        assert.equal(data.n,n)
        if(errors.length)throw Error(errors[0])
        const bytes=Buffer.from(pixels,'base64')
        if(quick)await writeFile(join(out,slug+'-'+n+'.jpg'),bytes)
        else if(!encoder.stdin.write(bytes))await once(encoder.stdin,'drain')
        rows.push(data)
      }
      if(encoder){encoder.stdin.end();assert.equal((await exit)[0],0)}
      const firstContact=rows.find(r=>r.contacts.some(h=>h.target===7))?.n
      if(key==='miss')assert(firstContact===undefined)
      if(key==='stack')assert(rows.some(r=>r.casts>1))
      review[slug]={fps,end,firstContact,rows}
      console.log(slug,'t',Math.round((Date.now()-start)/1000))
      await writeFile(join(out,'report.json'),JSON.stringify({gpu:initial.gpu,width,height,errors,review},null,2))
    }
  }
  assert.deepEqual(errors,[])
}finally{
  await browser?.close()
  server.close()
}
