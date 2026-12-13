// An offline browser imports the actual three ESM files via data URLs.
// No HTTP server, bundler, host SDK or network access is needed.
import {chromium} from 'playwright-core'
import {existsSync} from 'node:fs'
import {readFile,writeFile} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import assert from 'node:assert/strict'
import {reblock} from './index.mjs'

if(!process.argv[2])throw Error('请提供 run.mjs 的输出目录')
const out=resolve(process.argv[2])
const data=src=>'data:text/javascript;base64,'+Buffer.from(src).toString('base64')
const read=name=>readFile(new URL(name,import.meta.url),'utf8')
const math=data(await read('../../actors/math.mjs'))
const contacts=data((await read('../../actors/contacts.mjs')).replace('./math.mjs',math))
const url=data((await read('./index.mjs')).replace('../../actors/math.mjs',math).replace('../../actors/contacts.mjs',contacts))
const browser=await chromium.launch({headless:true,
  executablePath:process.env.ZAOJING_BROWSER||['C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p=>existsSync(p)),
  args:['--disable-gpu','--disable-background-networking','--disable-webgl','--no-first-run']})
const results=[]
const comparable=obj=>JSON.parse(JSON.stringify(obj,(_,x)=>typeof x==='number'?Math.round(x*1e10)/1e10:x))
try{
  const page=await browser.newPage()
  await page.route('**/*',r=>r.abort())
  for(const [name,offset,yaw] of [['bench',[1,0,0],0],['dock',[0,0,.75],0],['handoff',[1,0,0],Math.PI]]){
    const source=JSON.parse(await readFile(join(out,name+'-original.take.json'),'utf8'))
    const id=source.frames[0].actors[name==='handoff'?1:0].id
    const edit={id,offset,yaw}
    const result=await page.evaluate(async ({url,source,edit})=>{
      const {reblock}=await import(url)
      const orig=JSON.stringify(source)
      const value=reblock(source,edit)
      if(JSON.stringify(source)!==orig)throw Error('浏览器修改了源数据')
      return value
    },{url,source,edit})
    assert.deepEqual(comparable(result),comparable(reblock(source,edit)))
    results.push({name,frames:result.project.frames.length,id,offset,yaw,diagnostics:result.diagnostics})
  }
  const report={version:browser.version(),precision:1e-10,results}
  console.log(report)
  await writeFile(join(out,'browser.json'),JSON.stringify(report))
}finally{await browser.close()}
