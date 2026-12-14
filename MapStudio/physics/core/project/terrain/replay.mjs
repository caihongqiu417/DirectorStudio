import assert from 'node:assert/strict'
import {readFile,writeFile,mkdtemp,mkdir} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {unzipSync} from 'fflate'
import {sha,readPack} from '../pack.mjs'
import {offline,watch} from '../desk/play.mjs'

const folder=resolve(process.argv[2])
const temp=await mkdtemp(join(folder,'playback-'))
const root=join(temp,'review')
console.log(temp)
await mkdir(root)
const files=unzipSync(await readFile(join(folder,'review.zip')))
const list=new TextDecoder().decode(files['review/SHA256SUMS.txt']).trim().split('\n')
assert.equal(list.length,Object.keys(files).filter(k=>!k.endsWith('/')).length-1)
for(const row of list){
  const [hash,name]=row.split('  ')
  assert(/^[a-z0-9-]+(?:\.take)?\.[a-z0-9]+$/.test(name))
  const data=files['review/'+name]
  assert.equal(await sha(data),hash)
  assert.equal(await sha(await readFile(join(folder,'review',name))),hash)
  await writeFile(join(root,name),data,{flag:'wx'})
}
await offline(temp,async(page,info)=>{
  await page.goto(pathToFileURL(join(root,'index.html')).href)
  const ready=()=>page.waitForFunction(()=>{const v=document.querySelector('video');return v.readyState>=2&&!v.seeking},null,{timeout:10000})
  const buttons=page.locator('header button')
  const total=await buttons.count()
  assert.equal(total,(list.length-1)/5)
  info.controls=[]
  for(let i=0;i<total;i++){
    await buttons.nth(i).click()
    await ready()
    const links=await page.locator('a').evaluateAll(list=>list.map(a=>a.getAttribute('href')))
    assert.equal(links.length,5)
    const [before,after,input,edited,film]=links.map(n=>files['review/'+n])
    assert(before&&after&&input&&edited&&film)
    const [{doc:a},{doc:b}]=await Promise.all([readPack(before),readPack(after)])
    assert.deepEqual(a.shots,b.shots)
    assert.equal(a.duration,JSON.parse(new TextDecoder().decode(input)).frames.length)
    assert.equal(b.duration,JSON.parse(new TextDecoder().decode(edited)).frames.length)
    await page.locator('select').selectOption('.5')
    await page.locator('#repeat').click()
    await page.locator('#marks button').nth(2).click()
    await ready()
    const sample=()=>page.locator('video').evaluate(v=>[v.currentTime,v.loop,v.playbackRate])
    const [t,loop,rate]=await sample()
    assert(loop&&rate===.5)
    await page.locator('#next').click()
    await ready()
    const [next]=await sample()
    assert(Math.abs((next-t)*a.fps-1)<.001)
    await page.locator('#prev').click()
    await ready()
    assert(Math.abs((await sample())[0]-t)<.001)
    await page.locator('#repeat').click()
    await page.locator('select').selectOption('1')
    await page.locator('#toggle').click()
    await page.waitForFunction(t=>document.querySelector('video').currentTime>t+.06,t)
    await page.locator('#toggle').click()
    assert(await page.locator('video').evaluate(v=>v.paused&&!v.loop&&v.playbackRate===1))
    info.controls.push({label:await buttons.nth(i).innerText(),links,checked:Math.floor(t*a.fps)})
  }
  await page.screenshot({path:join(temp,'review.png')})
  await watch(page,info,root,temp)
  assert.equal(info.summary.movies,total)
  console.log(info.summary)
})
