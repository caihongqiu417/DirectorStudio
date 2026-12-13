import {chromium} from 'playwright-core'
import {existsSync,readFileSync,mkdirSync,writeFileSync} from 'node:fs'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {strict as assert} from 'node:assert'
const root=join(homedir(),'Documents/SkillStudioDev/contrib/music/cross')
const output=join(root,'ui')
mkdirSync(output,{recursive:true})
const browser=await chromium.launch({headless:true,args:['--disable-gpu'],
  executablePath:[process.env.CHROME_PATH,'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(x=>x&&existsSync(x))})
try{
  const page=await browser.newPage({viewport:{width:1360,height:935},acceptDownloads:true})
  const errors=[]
  await page.addInitScript(()=>{
    const native=AudioBufferSourceNode.prototype.start
    window.starts=[]
    AudioBufferSourceNode.prototype.start=function(at,offset,...args){
      window.starts.push({offset:offset??0,at:this.context.currentTime,duration:this.buffer.duration})
      return native.apply(this,arguments)
    }
  })
  page.on('pageerror',e=>{errors.push(String(e));console.error(e.message)})
  const click=async id=>page.locator('#'+id).click()
  const rendered=()=>page.waitForSelector('#wav:enabled')
  const playing=async()=>(await page.locator('#play').innerText()).includes('暂停')
  const pause=async()=>{if(await playing())await click('play')}
  const exportTo=async(id,name)=>{
    const wait=page.waitForEvent('download')
    await click(id)
    await (await wait).saveAs(join(output,name))
    return readFileSync(join(output,name))
  }
  const select=async(id,key)=>{await page.selectOption('#'+id,key);await rendered()}
  const shot=name=>page.screenshot({path:join(output,name+'.png'),fullPage:true})
  const position=async()=>Number(await page.locator('#scrub').inputValue())
  await page.goto(pathToFileURL(join(root,'studio.html')).href)
  await rendered()
  assert.equal(await page.locator('#pair option').count(),18)
  assert.equal(await page.inputValue('#mode'),'flat')
  assert.ok(!await playing())
  const rawA=await exportTo('wav','01a.wav')
  assert.equal(rawA.length,48000*30*4+44)
  await shot('start')
  await click('duet')
  await page.waitForFunction(()=>document.querySelector('#choiceB').getAttribute('aria-pressed')==='true')
  await rendered()
  await page.waitForFunction(()=>document.querySelector('#notice').textContent.includes('前奏对听结束'))
  assert.ok(!await playing())
  const rawB=await exportTo('wav','01b.wav')
  assert.ok(!rawA.equals(rawB))
  await select('pair','17')
  await click('choiceA')
  await page.waitForFunction(()=>Number(document.querySelector('#scrub').value)>.5)
  await pause()
  const pos=await position()
  await click('choiceB');await rendered()
  const start=await page.evaluate(()=>window.starts.at(-1))
  console.log('seek seconds',pos,start)
  assert.ok(Math.abs(start.offset-pos)<.04)
  await pause()
  console.log('18 pairs, alternating intros, same-position switch OK')
  await click('full');await rendered();await pause()
  await shot('stage')
  const full=await exportTo('wav','17b-full.wav')
  await click('sfx');await rendered();await pause()
  const sfx=await exportTo('wav','17b-fx.wav')
  await click('music');await rendered();await pause()
  const bgm=await exportTo('wav','17b-bgm.wav')
  let delta=0,peakFx=0,peakMusic=0
  for(let j=44;j<full.length;j+=2){
    const x=sfx.readInt16LE(j),y=bgm.readInt16LE(j)
    delta=Math.max(delta,Math.abs(x+y-full.readInt16LE(j)))
    peakFx=Math.max(peakFx,Math.abs(x));peakMusic=Math.max(peakMusic,Math.abs(y))
  }
  assert.ok(delta<=1&&peakFx>1000&&peakMusic>1000)
  await click('full');await rendered();await pause()
  await page.locator('#levelSfx').press('Home');await rendered()
  assert.ok((await exportTo('wav','fx-muted.wav')).equals(bgm))
  await click('cancel');await rendered()
  assert.ok((await exportTo('wav','cancel.wav')).equals(full))
  await page.locator('#levelMusic').press('Home');await rendered()
  assert.ok((await exportTo('wav','music-muted.wav')).equals(sfx))
  await click('cancel');await rendered()
  const solo={}
  for(const [k,t] of [['flight',1.86],['contact',2.36],['miss',2.36]]){
    await select('effect',k);await pause()
    const data=await exportTo('wav','solo-'+k+'.wav')
    let first=44
    while(first<data.length&&data.readInt16LE(first)===0)first+=2
    solo[k]=(first-44)/(4*48000)
    assert.ok(solo[k]>=t&&solo[k]<t+.08)
  }
  console.log('Split reconstruction, flight, contact and miss OK',{delta,peakFx,peakMusic,solo})
  await select('mode','flat')
  await click('start')
  await click('hit')
  await page.waitForFunction(()=>Number(document.querySelector('#scrub').value)>.25)
  await rendered();await pause()
  const draft=await exportTo('wav','candidate.wav')
  const before=JSON.parse((await exportTo('save','pre.music.json')).toString())
  assert.equal(before.events.length,0)
  await click('ab');await rendered()
  assert.ok(!(await exportTo('wav','original.wav')).equals(draft))
  await click('ab');await rendered()
  await click('accept');await rendered()
  const saved=JSON.parse((await exportTo('save','hit.music.json')).toString())
  assert.deepEqual(saved.events.map(x=>x.kind),['charge','release','flight','contact'])
  assert.ok(saved.events[0].time<.45)
  await select('mode','flat')
  await click('miss');await rendered();await pause()
  await click('accept');await rendered()
  const more=JSON.parse((await exportTo('save','two.music.json')).toString())
  assert.equal(more.events.length,8)
  assert.ok(more.events.some(e=>e.kind==='miss'))
  await click('undo');await rendered();await select('mode','story')
  assert.ok((await exportTo('wav','undo.wav')).equals(draft))
  await click('choiceA');await rendered();await pause()
  await click('choiceB');await rendered();await pause()
  assert.ok((await exportTo('wav','return.wav')).equals(draft))
  const choose=page.waitForEvent('filechooser')
  await click('open')
  await (await choose).setFiles(join(output,'hit.music.json'))
  await rendered()
  assert.ok((await exportTo('wav','reopened.wav')).equals(draft))
  await page.locator('#levelSfx').press('ArrowLeft');await rendered()
  await click('accept');await rendered()
  const levels=JSON.parse((await exportTo('save','trim.music.json')).toString()).trims
  assert.deepEqual(levels,{music:100,sfx:99})
  const lowered=await exportTo('wav','adjusted.wav')
  assert.ok(!lowered.equals(draft))
  const restore=page.waitForEvent('filechooser')
  await click('open');await (await restore).setFiles(join(output,'trim.music.json'))
  await rendered()
  assert.ok((await exportTo('wav','read-trim.wav')).equals(lowered))
  await click('water');await rendered()
  await select('effect','flight');await pause()
  const water=await exportTo('wav','water-flight.wav')
  assert.ok(water.subarray(44).some(x=>x!==0))
  await page.setViewportSize({width:390,height:844})
  await shot('mobile')
  assert.equal(await page.evaluate(()=>document.body.scrollWidth),390)
  assert.deepEqual(errors,[])
  const report={delta,peakFx,peakMusic,solo,firstEvent:saved.events[0].time,reopenedEqual:true,levels,mutedEqualSolo:true,errors}
  writeFileSync(join(output,'checks.json'),JSON.stringify(report,null,2))
  console.log('Insert, rollback, A/B sessions, accept and reopen, mobile width OK',report)
}finally{await browser.close()}
