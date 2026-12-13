import {browser} from './check.mjs'
import assert from 'node:assert/strict'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
const {b,p}=await browser()
const dir='review/tmp'
mkdirSync(dir,{recursive:true})
const click=id=>p.locator('#'+id).click()
const status=()=>p.locator('#status').textContent()
async function save(name){
  const dl=p.waitForEvent('download')
  await click('save')
  await (await dl).saveAs(dir+'/'+name+'.json')
  return JSON.parse(readFileSync(dir+'/'+name+'.json'))
}
try{
  await p.goto('http://127.0.0.1:47972/')
  await p.waitForSelector('#make:enabled')
  await p.selectOption('#preset','moon')
  await click('fill');await p.waitForSelector('#pins .line')
  await click('add');await click('note')
  await p.locator('#notes input').fill('月亮升起来时，信使才说出真相。')
  await p.screenshot({path:dir+'/start.jpg'})
  if(process.argv.includes('--model')){
    await p.locator('#cache').uncheck()
    await click('make')
    await p.waitForSelector('#cancel[hidden]',{state:'attached',timeout:260000})
    console.log(await status())
    await p.waitForSelector('#edit:not([hidden])')
    const generated=await save('generated')
    assert.equal(generated.cues[3].action,'skill')
    assert.ok(generated.notes[0])
    console.log(generated.timing,generated.cues.map(c=>[c.action,c.text]))
  }else await p.locator('#project').setInputFiles('examples/letter.take.json')
  await p.waitForSelector('#strip button')
  const before=await save('before')
  await p.locator('#strip button').nth(5).click()
  await p.locator('#dialog').fill('你拆开看，是你姐姐的回信。')
  await click('retake')
  await p.waitForSelector('#cancel[hidden]',{state:'attached',timeout:250000})
  console.log(await status())
  const after=await save('after')
  assert.equal(after.cues[5].text,'你拆开看，是你姐姐的回信。')
  assert.deepEqual(before.cues.slice(0,5),after.cues.slice(0,5))
  await p.screenshot({path:dir+'/edited.jpg',fullPage:true})
  await click('undo');await click('redo')
  await p.locator('#project').setInputFiles(dir+'/after.json')
  await p.waitForFunction(()=>document.getElementById('status').textContent.includes('作品已打开'))
  await click('play')
  await p.waitForFunction(()=>document.getElementById('play').textContent==='暂停')
  const metrics=await p.evaluate(()=>new Promise(resolve=>{
    let prev=-1,count=0,gaps=0
    const start=performance.now()
    function track(){
      const f=+document.getElementById('slider').value
      if(f>prev){count++;gaps+=f-prev-1;prev=f}
      if(document.getElementById('play').textContent==='播放')resolve({count,gaps,ms:Math.round(performance.now()-start)})
      else requestAnimationFrame(track)
    }
    track()
  }))
  console.log('reopened',after.frames,metrics)
  writeFileSync(dir+'/playback.json',JSON.stringify(metrics))
}finally{console.log(await status().catch(()=>''));await b.close()}
