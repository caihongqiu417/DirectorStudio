import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { chromium } from 'playwright-core'
import { out, previewServer } from './serve.mjs'

const root = join(out, 'browser-temp')
await mkdir(root, {recursive:true})
process.env.TEMP = root
process.env.TMP = root
process.env.TMPDIR = root
const profile = await mkdtemp(join(root, 'blind-'))
const server = previewServer()
server.listen(0, '127.0.0.1')
await once(server, 'listening')
let browser
try {
  browser = await chromium.launchPersistentContext(profile, {channel:'chrome', headless:true, args:['--disable-gpu']})
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', e => errors.push(String(e)))
  await page.goto('http://127.0.0.1:' + server.address().port + '/blind')
  const start = page.waitForResponse(r => r.url().endsWith('/blind/start'))
  await page.locator('#begin').click()
  const plan = await (await start).json()
  assert.ok(plan.trials.length >= 6)
  for (const trial of plan.trials) {
    assert.deepEqual(Object.keys(trial).sort(), ['question','token'])
    await page.locator('[data-choice="unsure"]').click()
    assert.equal(await page.locator('#next').isDisabled(), true)
    for (const side of ['A','B']) {
      const audio = page.locator('#'+side)
      assert.equal((await audio.getAttribute('src')), '/blind/audio/'+plan.session+'/'+trial.token+'/'+side)
      await audio.evaluate(el => el.play())
      await page.waitForFunction(id => document.getElementById(id).currentTime >= 3.4, side)
    }
    await page.locator('#next').click()
  }
  const download = page.waitForEvent('download')
  await page.locator('#download').click()
  const path = join(out, 'quality', 'blind-ui-probe.json')
  await (await download).saveAs(path)
  const report = JSON.parse(await readFile(path, 'utf8'))
  assert.equal(report.trials.length, plan.trials.length)
  for (const trial of report.trials) {
    assert.equal(trial.choice, 'unsure')
    assert.ok(trial.heardA >= 3 && trial.heardB >= 3)
  }
  assert.deepEqual(errors, [])
  await writeFile(path, JSON.stringify({...report, observer:'automated-chrome', human:false}, null, 2))
  console.log('匿名播放、最低试听时长、逐题选择和本地导出通过，共 '+plan.trials.length+' 组。')
} finally {
  await browser?.close()
  server.close()
  if (dirname(resolve(profile)) === resolve(root)) await rm(profile, {recursive:true, force:true})
}
