import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {chromium} from 'playwright-core'

const stats=JSON.parse(await readFile(new URL('./stats.json',import.meta.url),'utf8'))
const browser=await chromium.launch({channel:'msedge',headless:true})
try {
  const page=await browser.newPage({offline:true})
  await page.goto(new URL('./coverage.html',import.meta.url).href)
  const visible=page.locator('tbody tr:visible')
  assert.equal(await visible.count(),stats.requirementRows)
  await page.getByLabel('证据').selectOption('缺能力')
  assert.equal(await visible.count(),stats.rowsPerStatus['缺能力'])
  await page.getByRole('searchbox').fill('强制位移')
  assert.equal(await visible.count(),stats.skillsPerTag['强制位移'])
  await page.getByRole('searchbox').fill('无此机制_xyz')
  assert.equal(await visible.count(),0)
  console.log('本机 Edge 离线筛选通过')
} finally {
  await browser.close()
}
