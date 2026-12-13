import {browser} from './check.mjs'
import {validate} from '../sdk/stage.mjs'
import {wardState} from '../app/ward.mjs'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'
const out=process.env.NPC_OUT||'review/tmp/arc'
mkdirSync(out,{recursive:true})
const url='http://127.0.0.1:'+(process.env.NPC_PORT||47972)+'/'
const read=file=>JSON.parse(readFileSync(file,'utf8'))
const source=validate(read('examples/eclipse.take.json'))
const {b,p}=await browser(['--disable-gpu','--use-angle=swiftshader'])
const errors=[]
p.on('pageerror',e=>errors.push(e.message))
const snap=title=>p.screenshot({path:join(out,title+'.jpg'),quality:93,fullPage:true})
const save=async title=>{
  const download=p.waitForEvent('download')
  await p.click('#save')
  const file=join(out,title+'.npc.json')
  await (await download).saveAs(file)
  return validate(read(file))
}
async function ready(){
  await p.goto(url)
  await p.waitForSelector('#blank:enabled')
  await p.waitForSelector('#open:enabled')
  assert.equal(await p.inputValue('#story'),'')
  assert.equal(await p.inputValue('#preset'),'eclipse')
  assert.equal(await p.inputValue('#genre'),'fantasy')
  assert.equal(await p.locator('#actors .team').count(),4)
}
const open=async file=>{
  await p.locator('#project').setInputFiles(file)
  await p.waitForSelector('#strip button:nth-child(12)')
}
const shot=async index=>p.locator('#strip button').nth(index).click()
try{
  await ready()
  await p.fill('#story','守门者的护身术被看穿，姐妹分开攻阵。')
  await p.locator('#actors .wardBy').nth(1).selectOption('d')
  await p.click('#add');await p.click('#note')
  await p.locator('#notes input').last().fill('一人拖住前排，另一人打断护阵。')
  await snap('blank-edit')
  await p.locator('#actors .team').nth(3).selectOption('dawn')
  assert.equal(await p.locator('#actors .wardBy').nth(1).inputValue(),'')
  await p.click('#fill')
  await p.waitForFunction(()=>document.querySelector('#pins').children.length===12)
  const response=p.waitForResponse(r=>r.url()===url+'api/plan')
  await p.click('#draft')
  const raw=await response,draft=await raw.json()
  if(!raw.ok())throw Error(draft.error)
  assert.equal(draft.beats.filter(b=>b.skill).length,9)
  assert.equal(draft.beats[9].down,true)
  assert.equal(draft.beats[11].leap,true)
  await p.waitForSelector('#script[open]')
  await snap('arc-draft')
  await p.keyboard.press('Escape')
  await p.click('#unlock')
  assert.equal(await p.locator('#pins > div').count(),0)
  await open('examples/eclipse.take.json')
  await shot(9)
  assert.ok(await p.isChecked('#leap'))
  assert.ok(await p.isChecked('#down'))
  await p.selectOption('#outcome','miss')
  const miss=await save('eclipse-miss')
  assert.equal(miss.cues[9].director.result,'miss')
  assert.equal(miss.cues[9].director.leap,true)
  assert.equal(miss.cues[11].director.result,'block')
  assert.ok(miss.cues[11].director.warded)
  assert.equal(wardState(miss,miss.frames-1).length,1)
  assert.equal(wardState(source,source.frames-1).length,0)
  await p.click('#undo')
  await shot(9)
  await p.locator('#leap').uncheck()
  await p.locator('#down').uncheck()
  const grounded=await save('eclipse-standing')
  assert.equal(grounded.cues[9].director.down,false)
  assert.equal(grounded.cues[9].director.leap,false)
  await p.locator('#leap').check()
  await p.locator('#down').check()
  await shot(9)
  await p.locator('#slider').evaluate(el=>{el.value='625';el.dispatchEvent(new Event('input'))})
  await snap('arc-stage')
  const fixed=await save('eclipse')
  assert.equal(fixed.cues[9].director.result,'hit')
  assert.equal(fixed.cues[11].director.result,'hit')
  for(const t of [miss,grounded,fixed]){
    assert.equal(t.frames,source.frames)
    assert.ok(t.cues.every((c,i)=>c.pcm===source.cues[i].pcm))
  }
  await ready()
  await open(join(out,'eclipse.npc.json'))
  await shot(9)
  assert.ok(await p.isChecked('#down')&&await p.isChecked('#leap'))
  assert.equal(await p.inputValue('#outcome'),'hit')
  const replay=await save('reopened')
  assert.ok(JSON.stringify(replay)===JSON.stringify(fixed))
  assert.deepEqual(errors,[])
  const result={frames:fixed.frames,fps:fixed.fps,unchangedPCM:fixed.cues.length,opening:fixed.cast.map(p=>p.name),reopened:true,wardAfterMiss:true,wardAfterHit:false,shot:10}
  writeFileSync(join(out,'arc-ui.json'),JSON.stringify(result,null,2))
  console.log(result)
}catch(e){
  console.error(await p.textContent('#status').catch(()=>''))
  await snap('ui-fail').catch(()=>{})
  throw e
}finally{await b.close()}
