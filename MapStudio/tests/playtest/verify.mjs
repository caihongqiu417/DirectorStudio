// Verify the private viewer against actual media, with no application server.
import assert from 'node:assert/strict'
import {existsSync,readFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {pathToFileURL,fileURLToPath} from 'node:url'
import {chromium} from 'playwright-core'
const root=resolve(process.argv[2])
process.env.TEMP=process.env.TMP=root
const {items}=JSON.parse(readFileSync(join(root,'results.json')))
const exe=[process.env.ZAOJING_BROWSER,'C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p=>p&&existsSync(p))
const browser=await chromium.launch({headless:true,executablePath:exe,args:['--disable-gpu']})
try{
  const page=await browser.newPage({viewport:{width:1440,height:900}})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.goto(pathToFileURL(join(root,'index.html')).href)
  assert.equal(await page.locator('article').count(),items.length)
  const files=await page.locator('a,img,video').evaluateAll(nodes=>nodes.map(n=>n.href||n.src))
  for(const url of files)assert(url.startsWith('file:')&&existsSync(fileURLToPath(url)),url)
  for(const c of items){
    const article=page.locator('#c'+c.id)
    assert.equal(await article.locator('section').count(),c.rounds.length)
    assert.equal(c.reviews,c.locked,c.id)
    for(const r of c.rounds)assert(r.frame!=null&&r.last3.length===3,c.path+' turn '+r.turn)
    assert(Object.values(c.checks).every(Boolean),c.id+' comparison')
    if(c.main){
      assert.equal(c.rounds.length,3)
      assert(c.rounds.some(r=>r.models.some(([m,status])=>m&&status===200)))
    }
  }
  const first=page.locator('article').first()
  await first.locator('button').first().click()
  await page.waitForFunction(()=>{const v=document.querySelector('video');return !v.paused&&v.readyState>=2&&v.currentTime>1})
  await page.locator('video').first().evaluate(v=>v.pause())
  assert.deepEqual(errors,[])
  console.log('OK',items.length,'sessions',files.length,'links & media; first replay jump decoded')
}finally{await browser.close()}
