import {browser} from './check.mjs'
import {writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const {b,p}=await browser()
try{
  await p.goto('http://127.0.0.1:47972/')
  await p.waitForSelector('#make:enabled')
  await p.locator('#story').fill('两人正在商量怎么回家。根据参考画面写出他们看到的事物。最后互道晚安，和平结束，不要打斗。')
  for(const file of ['review/tmp/start.jpg','review/tmp/letter-auto.mp4']){
    await p.locator('#add').click()
    const picker=p.waitForEvent('filechooser')
    await p.locator('#media').click()
    await (await picker).setFiles(file)
    await p.waitForFunction(n=>document.querySelectorAll('#refs img').length===n,file.endsWith('jpg')?1:4)
  }
  await p.locator('#cache').uncheck()
  await p.locator('#make').click()
  await p.waitForSelector('#cancel[hidden]',{state:'attached',timeout:250000})
  console.log(await p.locator('#status').textContent())
  await p.waitForSelector('#save:enabled',{timeout:3000})
  const dl=p.waitForEvent('download')
  await p.locator('#save').click()
  const take=JSON.parse((await (await import('node:fs/promises')).readFile(await (await dl).path(),'utf8')))
  assert.ok(take.reference&&take.images.length===4)
  const report={reference:take.reference,timing:take.timing,model:take.model,cues:take.cues.map(({pcm,...c})=>c)}
  console.log(report)
  writeFileSync('review/media.json',JSON.stringify(report,null,2))
  writeFileSync('review/tmp/media.take.json',JSON.stringify(take))
}finally{await b.close()}
