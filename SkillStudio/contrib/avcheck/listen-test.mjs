import {chromium} from 'playwright-core'
import {mkdir,mkdtemp,readFile,writeFile,rm} from 'node:fs/promises'
import {join,dirname,resolve} from 'node:path'
import {once} from 'node:events'
import assert from 'node:assert/strict'
import {out,previewServer} from './serve.mjs'
const root=join(out,'browser-temp')
await mkdir(root,{recursive:true})
process.env.TEMP=root;process.env.TMP=root;process.env.TMPDIR=root
const server=previewServer();server.listen(0,'127.0.0.1');await once(server,'listening')
const profile=await mkdtemp(join(root,'listen-'))
let browser
try{
  browser=await chromium.launchPersistentContext(profile,{channel:'chrome',headless:true,args:['--disable-gpu']})
  const page=await browser.newPage(),errors=[]
  page.on('pageerror',e=>errors.push(String(e)))
  await page.goto('http://127.0.0.1:'+server.address().port+'/')
  const done=()=>page.waitForFunction(()=>!document.getElementById('draft').disabled)
  const click=async id=>{await page.locator('#'+id).click();await done()}
  const capture=async(action)=>{
    const result=page.waitForResponse(r=>r.url().endsWith('/api/listen')&&r.request().method()==='POST')
    await action()
    const r=await result;assert.ok(r.ok(),await r.text());await done();return await r.json()
  }
  async function save(name){
    const wait=page.waitForEvent('download')
    await click('save')
    const dest=join(out,name);await (await wait).saveAs(dest)
    return JSON.parse(await readFile(dest,'utf8'))
  }
  await page.waitForFunction(()=>document.getElementById('status').textContent.includes('原版'))
  await page.locator('#prompt').fill('两个人聊天的时候，想听悠闲的爵士。')
  const music=await capture(()=>click('draft'))
  assert.equal(music.doc.lane,'music');
  if(process.env.AVCHECK_MODEL) assert.equal(music.decision.device,'CPU');await click('accept')
  const score=await save('player-edit-music.json')
  const before=await capture(()=>page.locator('#lane').selectOption('sfx'))
  await page.locator('#portion').selectOption('front')
  const selected=await capture(async()=>{await page.locator('#quiet').focus();await page.keyboard.press('Enter')})
  assert.notEqual(selected.audio,before.audio)
  const decode=v=>{const b=Buffer.from(v,'base64');return new Int16Array(b.buffer,b.byteOffset+44,(b.length-44)/2)}
  const a=decode(before.audio),b=decode(selected.audio),outside=Math.round(24000*selected.duration/3)*2
  assert.deepEqual(a.slice(outside),b.slice(outside))
  await click('cancel')
  assert.deepEqual(await save('player-edit-cancel.json'),before.doc)
  const rect=await page.locator('#wave').boundingBox()
  await page.locator('#portion').selectOption('tail')
  await page.mouse.move(rect.x+rect.width*0.04,rect.y+rect.height/2);await page.mouse.down()
  await page.mouse.move(rect.x+rect.width*0.34,rect.y+rect.height/2,{steps:15});await page.mouse.up()
  const pointed=await capture(()=>click('quiet'))
  await writeFile(join(out,'player-pointed-original.wav'),Buffer.from(before.audio,'base64'))
  await writeFile(join(out,'player-pointed-softer.wav'),Buffer.from(pointed.audio,'base64'))
  const span=pointed.doc.recipe.windows.at(-1)
  assert.ok(span.start<0.09&&span.end>0.25&&span.end<0.6,JSON.stringify(span))
  await click('regionPlay');await click('stop');await click('candidate');await click('accept')
  const saved=await save('player-edit-sfx.json')
  assert.deepEqual(saved,pointed.doc)
  await capture(()=>page.locator('#kind').selectOption('step'))
  const reopened=await capture(()=>page.locator('#open').setInputFiles(join(out,'player-edit-sfx.json')))
  assert.equal(reopened.audio,pointed.audio)
  assert.deepEqual(reopened.doc,saved)
  // A request applied to a pointed region must obey the same bounds as the direct buttons.
  await page.locator('#portion').selectOption('front')
  await page.locator('#prompt').fill('只让这一声再响一点。')
  const bounded=await capture(()=>click('draft'))
  const beforeText=decode(reopened.audio), afterText=decode(bounded.audio)
  const boundary=Math.round(24000*reopened.duration/3)*2
  assert.deepEqual(afterText.subarray(boundary),beforeText.subarray(boundary))
  assert.notDeepEqual(afterText.subarray(0,boundary),beforeText.subarray(0,boundary))
  await click('cancel')
  await page.locator('#portion').selectOption('all')
  const longer=await capture(()=>click('long'))
  assert.ok(longer.duration>reopened.duration)
  await click('accept');await save('longer-event.json')
  const reopenedLong=await capture(()=>page.locator('#open').setInputFiles(join(out,'longer-event.json')))
  assert.equal(reopenedLong.audio,longer.audio)
  await page.locator('#lane').selectOption('music');await done()
  await page.locator('#ref').selectOption('blues-road')
  const reference=await capture(()=>click('tryRef'))
  assert.equal(reference.doc.recipe.title,'蓝调')
  assert.ok(reference.duration>20);await click('accept');await save('player-reference-edit.json')
  const restored=await capture(()=>page.locator('#open').setInputFiles(join(out,'player-reference-edit.json')))
  assert.equal(restored.audio,reference.audio)
  assert.deepEqual(errors,[])
  await writeFile(join(out,'player-visual.json'),JSON.stringify({errors,range:span,keyboardRange: selected.doc.recipe.windows.at(-1),
    primaryDecision:music.decision?.answer??'native-sdk',selectedTextOutside:true,eventDurationReopened:true,referenceReopened:true,unchangedOutside:true,cancelRestored:true,saveReopenPcmIdentical:true,scoreFormat:score.recipe.format},null,2))
  console.log('通过：口语配乐、键盘选段、拖选音效、局部试听、范围外 PCM 保留、取消、采用、保存和重开',span)
}finally{
  await browser?.close();server.close()
  if(dirname(resolve(profile))===resolve(root))await rm(profile,{recursive:true,force:true})
}
