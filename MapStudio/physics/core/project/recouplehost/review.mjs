import {offline,watch} from '../desk/play.mjs'
import {join,resolve} from 'node:path'
import {readFile,mkdtemp} from 'node:fs/promises'
import {pathToFileURL,fileURLToPath} from 'node:url'
import {sha} from '../pack.mjs'
import assert from 'node:assert/strict'
const dir=resolve(process.argv[2]),build=resolve(process.argv[3])
const out=await mkdtemp(join(build,'browser-'))
console.log(out)
const rows=JSON.parse(await readFile(join(build,'report.json')))
await offline(out,async(page,info)=>{
  await page.goto(pathToFileURL(join(dir,'review.html')).href)
  const wait=async()=>page.waitForFunction(()=>{const v=document.querySelector('video')
    return v.readyState>=2&&!v.seeking})
  await wait()
  const links=await page.locator('a[download]').evaluateAll(nodes=>nodes.map(n=>n.href))
  assert.equal(links.length,rows.length)
  for(const [i,url] of links.entries())assert.equal(await sha(await readFile(fileURLToPath(url))),rows[i].digest)
  await page.click('[data-t="72"]')
  await wait()
  for(let i=0;i<3;i++){
    await page.click('[data-c="'+i+'"]')
    await wait()
    assert.equal(await page.textContent('output'),'F072')
    const t=await page.locator('video').evaluate(v=>v.currentTime)
    assert.equal(Math.floor(t*24),124*i+72)
    await page.click('#previous');await wait()
    assert.equal(await page.textContent('output'),'F071')
    await page.click('#next');await wait()
    assert.equal(await page.textContent('output'),'F072')
  }
  await page.click('#play')
  await page.waitForFunction(()=>{const v=document.querySelector('video');return !v.paused&&v.playbackRate===1})
  info.rehearsals=rows.map(r=>r.digest)
  await watch(page,info,dir,out)
  assert.equal(info.movies.length,1)
  assert.equal(info.movies[0].count,372)
  assert.equal(info.movies[0].fps,24)
})
