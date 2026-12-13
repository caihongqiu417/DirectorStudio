import {browser} from './check.mjs'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {validate} from '../sdk/stage.mjs'

const {b,p}=await browser()
const click=id=>p.locator('#'+id).click()
mkdirSync('review/tmp',{recursive:true})
const report=[]
async function save(name){
  const got=p.waitForEvent('download')
  await click('save')
  const file='review/tmp/'+name+'.json'
  await (await got).saveAs(file)
  return validate(JSON.parse(readFileSync(file)))
}
try{
  await p.goto('http://127.0.0.1:47972/')
  await p.waitForSelector('#make:enabled')
  if(process.argv.includes('--new')){
    // Test an empty new story with no shot pins. The model picks all actors and actions.
    await p.fill('#story','夜里收摊，许岚说今天那碗面太咸。许冬是第一次开面摊，问她那为什么连汤都喝光了。她嘴硬，临走还是向他预订了明天的一碗。')
    await click('add');await click('note')
    await p.locator('#notes input').fill('两人是老同学，说得短一点，有点打趣。别解释感情。')
    await p.selectOption('#voice','system')
    await p.uncheck('#cache')
    await click('make')
    await p.waitForSelector('#cancel[hidden]',{state:'attached',timeout:920000})
    console.log(await p.textContent('#status'))
    await p.waitForSelector('#save:enabled',{timeout:10000})
    const newTake=await save('noodles.take')
    assert.ok(!newTake.pins.length)
    console.log(newTake.model,newTake.timing,newTake.cues.map(c=>[c.actor,c.action,c.text]))
    await p.check('#cache')
  }
  for(const [key,name] of [['key','dinner'],['friday','friday']]){
    await p.selectOption('#preset',key)
    await click('sample')
    await p.waitForSelector('#theater[open]')
    await p.waitForFunction(()=>document.querySelector('#movie').ended)
    const v=await p.locator('#movie').evaluate(video=>{
      const q=video.getVideoPlaybackQuality()
      return {duration:video.duration,total:q.totalVideoFrames,dropped:q.droppedVideoFrames}
    })
    console.log(name,v)
    report.push({name,...v})
    await click('back')
    const saved=await save(name)
    assert.deepEqual(saved.cues,JSON.parse(readFileSync('examples/'+name+'.take.json')).cues)
  }
  const before=await save('cast-original')
  await p.locator('#strip button').nth(2).click()
  await p.selectOption('#rate','.5')
  await p.selectOption('#attitude','firm')
  await p.waitForTimeout(700)
  if(await p.textContent('#play')==='暂停')await click('play')
  const edit=await save('cast-edit')
  assert.equal(edit.cues[2].attitude,'firm')
  assert.deepEqual(edit.cues.map(c=>c.pcm),before.cues.map(c=>c.pcm))
  await click('undo')
  assert.equal(await p.inputValue('#attitude'),before.cues[0].attitude||'auto')
  await click('redo')
  await p.locator('#project').setInputFiles('review/tmp/cast-edit.json')
  await p.waitForFunction(()=>document.getElementById('status').textContent.startsWith('作品已打开'))
  await p.locator('#strip button').nth(2).click()
  assert.equal(await p.inputValue('#attitude'),'firm')
  await p.selectOption('#preview','figures')
  await p.selectOption('#preview','human')
  await p.screenshot({path:'review/tmp/casting.jpg',fullPage:true})
  writeFileSync('review/cast-checks.json',JSON.stringify({report,edit:'shot 3 firm',pcmUnchanged:true,reopened:true},null,2))
}finally{await b.close()}
