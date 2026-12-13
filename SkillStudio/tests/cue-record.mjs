// Set STUDY and start the workbench first. Real recorder, fresh browser profile.
import {chromium} from 'playwright-core'
import {mkdir,writeFile,readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
const out=resolve(process.env.STUDY)
await mkdir(out,{recursive:true})
process.env.TEMP=process.env.TMP=out
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--use-angle=d3d11','--ignore-gpu-blocklist','--disable-background-timer-throttling']})
const page=await browser.newPage({viewport:{width:1536,height:966},acceptDownloads:true})
const report={errors:[],review:{},passed:false}
page.on('pageerror',e=>report.errors.push(e.message))
page.on('dialog',async d=>{
  if(d.type()==='confirm'&&d.message().includes('替换当前工程'))await d.accept()
  else{report.errors.push(d.message());await d.dismiss()}
})
const button=name=>page.getByRole('button',{name,exact:true})
const press=name=>button(name).click()
const films=[
  ['27-before-strike','提前突进',['素排','全身','反面']],
  ['28-after-strike','晚突进',['素排','全身']],
  ['29-layered','同时亮盾',['素排','演出']],
  ['30-borrowed','借招连段',['全身','演出']]
]
try{
  await page.goto('http://127.0.0.1:'+(process.env.SKILL_PORT||48938)+'/?graph&review')
  await page.waitForFunction(()=>window.review?.state().ready)
  await press('AI 与精修')
  let initial=true
  for(const [file,shot,modes] of films){
    if(!initial){
      await press('新建空工程')
      await page.waitForFunction(()=>!window.review.state().data.skill)
    }
    initial=false
    const path=resolve('examples',file+'.skillproject')
    const p=JSON.parse(await readFile(path,'utf8'))
    await page.locator('header input[type=file]').setInputFiles(path)
    await page.waitForFunction(id=>window.review.state().ready&&window.review.state().data.skill?.id===id,p.skills[0].id)
    await page.waitForTimeout(350)
    assert.deepEqual(await page.evaluate(()=>window.review.state().data.project),p)
    for(const mode of modes){
      const label=shot+'-'+mode,fx=mode!=='素排'
      await press(fx?mode:'全身')
      if((await button('显示特效').getAttribute('aria-pressed')==='true')!==fx)await press('显示特效')
      await page.waitForTimeout(300)
      const [download]=await Promise.all([page.waitForEvent('download',{timeout:180000}),press('录像')])
      const path=join(out,label+'.mp4')
      await download.saveAs(path)
      await download.delete()
      const streams=JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-of','json',path],{encoding:'utf8',windowsHide:true})).streams
      const v=streams.find(s=>s.codec_type==='video'),a=streams.find(s=>s.codec_type==='audio')
      assert.equal(v.r_frame_rate,p.fps+'/1')
      assert(Math.abs(+v.duration-a.duration)<.05)
      report.review[label]={end:+v.nb_frames-1,fps:p.fps,width:v.width,height:v.height}
      console.log(label,v.nb_frames)
    }
  }
  assert.deepEqual(report.errors,[])
  report.passed=true
}finally{
  await writeFile(join(out,'report.json'),JSON.stringify(report,null,2))
  await browser.close()
}
