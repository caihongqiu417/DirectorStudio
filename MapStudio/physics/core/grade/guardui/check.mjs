import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {signature} from '../portguard/index.mjs'
export async function verifyGuard({page,at,click,wait,seek,pixels,snap,stats,shoot,fixtures,dest,movie,quick}){
  page.setDefaultTimeout(420000)
  const read=async file=>JSON.parse(await readFile(file,'utf8'))
  const source=await read(join(fixtures,'original.take.json'))
  const proof=await read(join(fixtures,'report.json'))
  assert.equal(await signature(source),proof.signature)
  const save=async name=>{
    const saved=page.waitForEvent('download')
    await click('save')
    const file=dest(name+'.take.json')
    await (await saved).saveAs(file)
    await wait('open')
    return signature(await read(file))
  }
  const select=async axis=>{
    const idx=await at('choice').locator('option').evaluateAll(a=>a.findIndex(o=>o.text.includes('试走两侧')))
    assert(idx>=0)
    await at('choice').selectOption({index:idx})
    await at('direction').selectOption(axis)
  }
  const confirm=async id=>{await click(id);await wait('approve');await click('approve');await wait('open')}
  const start=async axis=>{await select(axis);await click('preview');assert(await at('save').isDisabled())}
  await at('open').setInputFiles(join(fixtures,'original.take.json'))
  await wait('preview')
  await start('x')
  await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('原走位'))
  await click('discard')
  assert.equal(await save('interrupted'),proof.signature)
  if(!quick){
    await start('auto')
    await wait('preview')
    assert.match(await at('status').innerText(),/保留原工程.*脚跟偏离动作/)
    await snap('refused')
    assert.equal(await save('unchanged'),proof.signature)
  }
  await start('x')
  await wait('approve')
  const details=await at('status').innerText()
  assert.match(details,/小腿目标穿入/)
  assert.match(details,/箱子水平位移/)
  for(const id of ['save','open','library','preview','undo','redo'])assert(await at(id).isDisabled())
  await seek(proof.before.tick)
  assert(!await pixels())
  await snap('preview')
  if(movie){
    await shoot('front',source,0)
    await shoot('reverse',source,1)
  }
  await click('approve');await wait('open')
  const after=await save('approved')
  const actual=await read(dest('approved.take.json'))
  const {portGuard}=actual.metadata
  assert.equal(portGuard.previous,proof.signature)
  assert.deepEqual(portGuard.offset,proof.offset)
  assert(Math.abs(portGuard.after.shin-proof.after.shin)<.001)
  assert.equal(portGuard.after.hits,proof.after.hits)
  await confirm('undo')
  assert.equal(await save('undo'),proof.signature)
  await confirm('redo')
  assert.equal(await save('redo'),after)
  await at('open').setInputFiles(dest('approved.take.json'));await wait('preview')
  assert.equal(await save('reopen'),after)
  await start('x');await wait('preview')
  assert.match(await at('status').innerText(),/保留原走位/)
  assert.equal(await save('repeat'),after)
  stats.clips.push({before:proof.signature,after,sdk:proof.candidate,details,interrupted:true,auto:!quick,undo:true,redo:true,reopen:true,repeat:true})
  await writeFile(dest('proof.json'),JSON.stringify(portGuard,null,2),{flag:'wx'})
}
