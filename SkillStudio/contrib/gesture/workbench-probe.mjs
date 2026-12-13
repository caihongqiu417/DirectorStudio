import {chromium} from 'playwright-core'
// Inspect a separately running local workbench in a fresh profile. Do not generate,
// adopt, import or save a user's project while checking the published entry points.
const browser=await chromium.launch({channel:'chrome',args:['--disable-gpu']})
try{
 const page=await browser.newPage()
 await page.goto(process.argv[2]??'http://127.0.0.1:48937/')
 await page.getByRole('button',{name:'AI 与精修'}).waitFor()
 async function controls(){
  return page.locator('button,input[type=file],select,textarea').evaluateAll(es=>es.map(e=>({
    control:e.tagName,label:e.getAttribute('aria-label')||e.title||e.textContent?.trim()||e.placeholder,
    ...(e.type==='file'?{accept:e.accept}:{})
  })))
 }
 const blueprint=await controls()
 await page.getByRole('button',{name:'AI 与精修'}).click()
 console.log(JSON.stringify({url:page.url(),title:await page.title(),blueprint,refinement:await controls()},null,2))
}finally{await browser.close()}
