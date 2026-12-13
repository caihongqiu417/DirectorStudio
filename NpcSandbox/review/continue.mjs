import {browser} from './check.mjs'
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
const {b,p}=await browser()
const get=async()=>{
  const wait=p.waitForEvent('download')
  await p.locator('#save').click()
  const download=await wait
  return JSON.parse(readFileSync(await download.path()))
}
const ready=async()=>{
  await p.waitForSelector('#cancel[hidden]',{state:'attached',timeout:255000})
  console.log(await p.locator('#status').textContent())
}
try{
  await p.goto('http://127.0.0.1:47972/')
  await p.waitForSelector('#make:enabled')
  await p.locator('#project').setInputFiles('examples/letter.take.json')
  await p.waitForSelector('#edit:not([hidden])')
  const first=await get()
  await p.locator('#next').fill('小满要立刻送阿澈去见姐姐。六句对话，确认出发时间，最后一起离开。')
  await p.locator('#extend').click()
  await ready()
  const full=await get()
  assert.equal(full.cues.length,12)
  assert.deepEqual(full.cues.slice(0,6),first.cues)
  await p.locator('#strip button').nth(9).click()
  await p.locator('#change').fill('用一个问句确认是明早天亮时出发。')
  await p.locator('#retake').click()
  await ready()
  const edited=await get()
  assert.equal(edited.cues.length,12)
  assert.notEqual(edited.cues[9].text,full.cues[9].text)
  const delta=edited.frames-full.frames
  for(const [i,c] of full.cues.entries()){
    if(i===9)continue
    assert.equal(edited.cues[i].pcm,c.pcm)
    assert.equal(edited.cues[i].frame,c.frame+(i>9?delta:0))
  }
  const summary={originalFrames:first.frames,timing:full.chapters[0].timing,extension:full.cues.slice(6).map(c=>c.text),
    line10:edited.cues[9].text,delta,unchangedPCM:11}
  console.log(summary)
  writeFileSync('review/continued.json',JSON.stringify(summary,null,2))
}finally{await b.close()}
