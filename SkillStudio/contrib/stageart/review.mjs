import {preview,dir,url} from './preview.mjs'
import {chromium} from 'playwright-core'
import {once} from 'node:events'
import {spawn} from 'node:child_process'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {homedir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'

const opts=new Set(process.argv.slice(2))
const out=join(homedir(),'Documents/SkillStudioDev/contrib/stageart',opts.has('draft')?'draft':'review')
await mkdir(out,{recursive:true})
const server=await preview()
const browser=await chromium.launch({channel:'chrome',headless:true,args:[
  '--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-background-timer-throttling']})
const errors=[]
try{
  const page=await browser.newPage({viewport:{width:1360,height:820},acceptDownloads:true})
  page.on('pageerror',e=>{console.error(e);errors.push(e.message)})
  page.on('console',e=>{if(e.type()==='error'){console.error(e.text());errors.push(e.text())}})
  page.on('dialog',d=>d.accept())
  const button=name=>page.getByRole('button',{name,exact:true})
  const click=name=>button(name).click()
  const snapshot=name=>page.screenshot({path:join(out,name+'.png')})
  const ready=()=>page.waitForFunction(()=>window.review?.state().ready&&window.stageView)
  const save=async(name)=>{
    const downloaded=page.waitForEvent('download')
    await click('保存')
    const file=join(out,name+'.skillproject')
    await (await downloaded).saveAs(file)
    console.log(file)
    return file
  }
  const load=async file=>{
    await page.locator('input[accept*=".skillproject"]').setInputFiles(file)
    const data=JSON.parse(await readFile(file,'utf8'))
    await page.waitForFunction(data=>JSON.stringify(window.review.state().data.project)===JSON.stringify(data),data)
    await ready()
  }
  await page.goto(url+'?review&pro'+(opts.has('original')?'&original':''))
  await ready()
  console.log(await page.evaluate(()=>{
    const gl=window.stageView.renderer.getContext()
    return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)
  }))
  if(opts.has('edit')){
    assert.equal(await page.evaluate(()=>window.review.state().data.project.skills.length),0)
    await snapshot('01-empty')
    await click('手工新建')
    if(await button('暂停').isVisible())await click('暂停')
    await click('视听')
    const camera=page.getByRole('combobox',{name:'镜头',exact:true})
    if(await camera.count())await camera.selectOption('push')
    await snapshot('02-preview')
    await click('对比原版')
    await click('回到预览')
    await click('采用')
    await click('收起面板')
    const file=await save('court')
    await click('试验场')
    await click('对手 3')
    await click('改为施法者')
    await page.evaluate(()=>document.activeElement.blur())
    for(const key of ['s','s','s','a','a','a','a'])await page.keyboard.press(key)
    await page.waitForFunction(()=>window.review.state().data.project.actors[0].pos.x===2.55)
    await click('采用')
    await click('收起面板')
    await save('swap')
    await snapshot('03-swap')
    await load(file)
    await snapshot('04-reopened')
  }
  async function capture(name,file,camera,showFx,movie){
    await load(file)
    const info=await page.evaluate(({camera,showFx,width,high,original})=>{
      const v=window.stageView
      if(!v.locked){
        const draw=v.draw.bind(v)
        v.draw=(input,force)=>force?draw(input,true):v.frame
        v.locked=true
      }
      const p=structuredClone(window.review.state().data.project)
      if(original)p.scene='dusk'
      const h=width*9/16
      // Independent fixed frame for comparison. Detach only the preview resize observer.
      v.size.disconnect()
      Object.assign(v.canvas.style,{width:width+'px',height:h+'px',maxWidth:'none',maxHeight:'none'})
      v.resize()
      const input={project:p,skill:p.skills[0],camera,showFx,high,offset:0,drawPath:false,time:0}
      v.reset()
      let span=0
      const old=v.hooks.measured
      v.hooks.measured=(_s,_p,_last,secs)=>{span=secs}
      v.planKey=''
      v.draw(input,true)
      v.hooks.measured=old
      window.sequence=input
      return {fps:p.fps,span,width:v.canvas.width,height:v.canvas.height,actors:p.actors.map(a=>a.rig),camera,showFx,high,
        eye:v.camera.position.toArray(),focus:v.orbit.target.toArray(),stage:v.scene.children.map(o=>o.name).filter(Boolean)}
    },{camera,showFx,width:movie?960:1440,high:!movie||opts.has('bloom'),original:opts.has('original')})
    console.log(info)
    assert.equal(info.stage.includes('栖霞台'),!opts.has('original'))
    assert(info.span>0)
    let enc
    if(movie)enc=spawn('ffmpeg',['-loglevel','error','-y','-threads','2','-f','image2pipe','-vcodec','mjpeg','-framerate',String(info.fps),'-i','-','-c:v','libx264','-threads','3','-pix_fmt','yuv420p','-crf','15','-movflags','+faststart',join(out,name+'.mp4')],{stdio:['pipe','ignore','inherit'],windowsHide:true})
    const frames=movie?Array.from({length:Math.round(info.span*info.fps)+1},(_,i)=>i):[0,37,61]
    const log=[]
    const begin=Date.now()
    for(const i of frames){
      const {image,...rest}=await page.evaluate(i=>{
        const v=window.stageView,q=window.sequence
        const start=performance.now()
        const frame=v.draw({...q,time:i/q.project.fps},true)
        const image=v.canvas.toDataURL('image/jpeg',.97)
        const caster=v.actors.get(q.project.actors[0].id).actor
        const joints=['left','right','chest'].map(id=>caster.point(id).toArray())
        return {i,contacts:frame.contacts,shots:frame.shots.map(s=>s.pos),layers:v.layers.length,joints,ms:performance.now()-start,image}
      },i)
      const bytes=Buffer.from(image.split(',')[1],'base64')
      if(enc&&!enc.stdin.write(bytes))await once(enc.stdin,'drain')
      if([0,24,37,61].includes(i))await writeFile(join(out,name+'-'+i+'.jpg'),bytes)
      log.push(rest)
      if(i%30===0)console.log(name,i,Date.now()-begin)
    }
    if(enc){
      enc.stdin.end()
      assert.equal((await once(enc,'exit'))[0],0)
    }
    await writeFile(join(out,name+'.json'),JSON.stringify({info,log},null,2))
  }
  const file=name=>join(opts.has('edit')?out:dir,name+'.skillproject')
  const names={wide:['court','wide',false],fx:['court','wide',true],film:['court','film',true],
    back:['court','back',true],swap:['swap','wide',true],near:['court','near',true],top:['court','top',true],
    lightPose:['light','wide',false],light:['light','wide',true],heavyPose:['heavy','wide',false],
    heavy:['heavy','wide',true],layers:['layers','wide',true],miss:['miss','wide',true]}
  for(const [id,[sample,cam,fx]] of Object.entries(names)){
    if(opts.has(id))await capture((opts.has('bloom')?'bloom-':'')+(opts.has('original')?'old-':'')+id,file(sample),cam,fx,opts.has('movie'))
  }
  assert.deepEqual(errors,[])
}finally{
  await browser.close()
  server.close()
}
