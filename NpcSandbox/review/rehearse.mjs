// Empty workbench -> load an editable take -> rehearse -> save and reopen.
import {browser} from './check.mjs'
import assert from 'node:assert/strict'
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {pauseBefore,validate} from '../sdk/index.mjs'
const file=process.argv[2]||'examples/storm.take.json'
const out=process.env.NPC_OUT||'review/tmp'
mkdirSync(out,{recursive:true})
const {b,p}=await browser()
const click=id=>p.locator('#'+id).click()
const shot=i=>p.locator('#strip button').nth(i).click()
const read=path=>validate(JSON.parse(readFileSync(path,'utf8')))
const port=process.env.NPC_PORT||47972
const open=async path=>{
  await p.locator('#project').setInputFiles(path)
  await p.waitForFunction(()=>document.getElementById('status').textContent.startsWith('作品已打开'))
}
const save=async name=>{
  const d=p.waitForEvent('download')
  await click('save')
  const path=join(out,name+'.npc.json')
  await (await d).saveAs(path)
  return read(path)
}
try{
  await p.goto('http://127.0.0.1:'+port+'/')
  await p.waitForSelector('#make:enabled',{timeout:200000})
  assert.equal(await p.inputValue('#story'),'')
  await p.screenshot({path:join(out,'start.jpg')})
  await p.selectOption('#preset','storm')
  await click('fill')
  await p.waitForSelector('#pins .line')
  assert.equal(await p.locator('#pins .line').count(),6)
  await click('add');await click('note')
  await p.locator('#notes input').fill('她听过很多次钟声。')
  const source=read(file)
  await open(file)
  await shot(1)
  assert.equal(await p.inputValue('#outcome'),'miss')
  await p.selectOption('#outcome','hit')
  const marked=await save('preview-hit')
  assert.equal(marked.cues[1].director.result,'hit')
  assert.deepEqual(marked.cues.map(c=>c.pcm),source.cues.map(c=>c.pcm))
  await click('undo')
  await shot(1)
  assert.equal(await p.inputValue('#outcome'),'miss')
  await shot(3)
  await p.selectOption('#camera','pair')
  await click('retake')
  await p.waitForSelector('#cancel[hidden]',{state:'attached'})
  const revised=await save('pair')
  assert.equal(revised.cues[3].camera,'pair')
  assert.equal(revised.cues[3].director.result,'block')
  assert.deepEqual(revised.cues.map(c=>c.pcm),source.cues.map(c=>c.pcm))
  await click('undo')
  for(const [i,n] of [[4,16],[5,12]]){
    await shot(i)
    if(await p.inputValue('#pause')===String(n))await p.selectOption('#pause','0')
    await p.selectOption('#pause',String(n))
  }
  await p.selectOption('#response','stunned')
  const edited=await save('performance')
  const expected=pauseBefore(pauseBefore(source,4,16),5,12)
  expected.cues.at(-1).reaction='stunned'
  assert.deepEqual(edited,expected)
  await open(join(out,'performance.npc.json'))
  await shot(4)
  assert.equal(await p.inputValue('#pause'),'16')
  assert.equal(await p.textContent('#sub'),'')
  await p.selectOption('#view','reverse')
  await p.selectOption('#rate','.5')
  await click('loop')
  await p.waitForTimeout(620)
  await click('loop')
  if(await p.textContent('#play')==='暂停')await click('play')
  await p.selectOption('#view','auto')
  await shot(3)
  await p.locator('#slider').evaluate((el,f)=>{el.value=f;el.dispatchEvent(new Event('input'))},edited.cues[3].frame+47)
  await p.screenshot({path:join(out,'edit.jpg'),fullPage:true})
  assert.deepEqual(await save('reopened'),edited)
  const report={frames:edited.frames,start:edited.cues.map(c=>c.frame),lead:edited.cues.map(c=>c.leadFrames||0),outcomes:edited.cues.map(c=>c.director.result),preservedPCM:6,reopened:true}
  console.log(report)
  writeFileSync(join(out,'rehearse.json'),JSON.stringify(report,null,2))
}finally{await b.close()}
