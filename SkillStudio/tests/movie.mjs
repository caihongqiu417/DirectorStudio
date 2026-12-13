import {chromium} from 'playwright-core'
import {mkdir,writeFile} from 'node:fs/promises'
import {resolve,join,extname} from 'node:path'
import {homedir} from 'node:os'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'

const out=resolve(process.env.STUDY||join(homedir(),'Documents','SkillStudioDev','movie-'+Date.now()))
await mkdir(out,{recursive:true})
console.log(out)
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--use-angle=d3d11','--enable-webgl','--ignore-gpu-blocklist']})
const page=await browser.newPage({viewport:{width:1440,height:936},acceptDownloads:true})
const errors=[]
page.on('pageerror',e=>{errors.push(e.message);console.log(e.message)})
page.on('console',m=>{if(m.type()==='error')console.error(m.text().slice(0,300))})
page.setDefaultTimeout(60000)
const click=name=>page.getByRole('button',{name,exact:true}).click()
const save=async(label,base)=>{
  const download=page.waitForEvent('download',{timeout:200000})
  await click(label)
  const first=await Promise.race([download,page.getByRole('alert').innerText({timeout:210000})])
  if(typeof first==='string')throw Error(first)
  const dest=join(out,base+extname(first.suggestedFilename()))
  await first.saveAs(dest)
  if(label==='录像'){
    const probe=JSON.parse(execFileSync('ffprobe',['-v','error','-show_entries','stream=codec_name,avg_frame_rate,duration,nb_frames,width,height','-of','json',dest],{encoding:'utf8',windowsHide:true}))
    assert.equal(probe.streams.length,2)
    assert.ok(probe.streams[0].avg_frame_rate==='30/1')
    console.log(dest,probe.streams)
    return probe.streams
  }
}
const shot=name=>page.screenshot({path:join(out,name+'.png')})
const seek=async n=>{
  await page.getByLabel('作品帧').evaluate((el,n)=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,String(n));el.dispatchEvent(new Event('input',{bubbles:true}))},n)
  await page.waitForTimeout(350)
}
try{
  await page.route('**/api/status',route=>route.fulfill({json:{app:'skillstudio'}}))
  await page.goto('http://127.0.0.1:'+(process.env.SKILL_PORT||48937)+'/?review')
  await page.waitForFunction(()=>window.review?.state().ready)
  await shot('empty')
  if(process.env.INPUT){
    await page.locator('header input[type=file]').setInputFiles(process.env.INPUT)
    await page.waitForFunction(()=>window.review.state().ready&&window.review.state().data.skill)
  }else{
    await page.getByLabel('技能描述').fill(process.env.PROMPT||'抬手放出三枚冰蓝色的晶蝶，追踪对手，冻结两秒')
    await click('生成');await seek(40);await shot('editing')
    await click('采用')
    if(await page.getByRole('button',{name:'收起面板'}).count())await click('收起面板')
  }
  await click('试验场')
  if(process.env.SCENE)await page.getByLabel('环境',{exact:true}).selectOption(process.env.SCENE)
  await page.getByLabel('外形',{exact:true}).selectOption(process.env.RIG||'ranger')
  await page.waitForFunction(()=>window.review.state().ready)
  await click('采用');await click('收起面板')
  if(process.env.KEYS){
    await click('视听')
    for(const [i,mode] of [[0,'近景'],[38,'全身'],[87,'俯视'],[145,'全身']]){
      await click(mode);await seek(i)
      await click('记录机位 · '+i+' 帧')
    }
    await click('采用');await click('收起面板');await click('全身')
    assert.equal((await page.evaluate(()=>window.review.state().data.skill.cameraKeys.length)),4)
  }
  await seek(40);await shot('flight')
  const initial=await page.evaluate(()=>window.review.state())
  await save('保存','work')
  await save('导出','work')
  const n=Number(await page.getByLabel('作品帧').getAttribute('max'))
  let cameras=process.env.CAMERAS?.split(',')||['素排','全身','俯视','反面']
  const movies={}
  for(const name of cameras){
    if(name==='素排')await click('显示特效')
    else await click(name)
    movies[name]=await save('录像',name)
    if(name==='素排')await click('显示特效')
  }
  const hits=await page.evaluate(n=>window.review.sample(n).frame.contacts,n)
  if(hits.length){await seek(Math.ceil(hits[0].time*30)+2);await shot('contact')}
  await writeFile(join(out,'review.json'),JSON.stringify({n,hits,movies,errors},null,2))
  assert.deepEqual((await page.evaluate(()=>window.review.state())).data.project,initial.data.project)
  assert.deepEqual(errors,[])
}catch(e){await shot('failure');console.log(await page.locator('body').innerText());throw e}
finally{await browser.close()}
