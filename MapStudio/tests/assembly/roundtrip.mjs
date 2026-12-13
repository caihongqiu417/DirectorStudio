/** 仅在临时 Chrome 上执行公共入口的打开、确认和下载。全程截获资源请求，不启动服务。 */
import {chromium} from 'playwright-core'
import {build} from 'esbuild'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {isDeepStrictEqual as equal} from 'node:util'
import {unzipSync} from 'fflate'
import {AssemblyBook,inspectAssembly} from '../../sdk/assembly/index.ts'
import {compile} from '../../sdk/index.ts'

const root=process.env.ASSEMBLY_REVIEW||join(process.env.USERPROFILE,'Documents','ZaojingReview','Assembly-1212-7da1')
const samples=resolve(process.argv[2]||join(root,'run-1797089816035'))
const out=mkdtempSync(join(root,'public-roundtrip-'))
console.log(out)
process.env.TEMP=process.env.TMP=out
const sha=b=>createHash('sha256').update(b).digest('hex')
function inspect(bytes){
  const contents=unzipSync(bytes)
  const parse=name=>contents[name]&&JSON.parse(Buffer.from(contents[name]))
  const manifest=parse('assemblies.json')
  const book=new AssemblyBook(parse('world.json'),manifest)
  const {world}=book.session,site=compile(world)
  const childMaps=book.recipes.map(r=>({group:r.id,children:inspectAssembly(site,r).children}))
  const members=childMaps.flatMap(r=>Object.values(r.children).map(x=>x.id))
  const nodes=world.nodes
  return {world,manifest,childMaps,stats:{sha256:sha(bytes),entries:Object.keys(contents),world:world.id,count:nodes.length,
    manifestSha256:manifest?sha(contents['assemblies.json']):null,
    childMapSha256:sha(JSON.stringify(childMaps)),
    recipes:book.recipes.length,children:members.length,detachedContacts:book.save().manifest.loose.length,
    grouped:nodes.filter(n=>n.group).length,ungrouped:nodes.filter(n=>!n.group).length,
    models:nodes.filter(n=>n.body.kind==='prop').map(n=>[n.id,n.body.asset])}}
}
const sources=Object.fromEntries(['app/files.ts','app/workspace.ts','app/project-layers.ts'].map(p=>[p,sha(readFileSync(p))]))
const {outputFiles}=await build({entryPoints:{index:'app/index.tsx','road-worker':'app/road-worker.ts','traversal-worker':'app/traversal-worker.ts'},
  write:false,bundle:true,splitting:true,chunkNames:'lib/[name]-[hash]',format:'esm',target:'es2022',outdir:out,
  minify:true,define:{'process.env.NODE_ENV':'"production"'}})
const web=new Map(outputFiles.map(f=>[f.path.slice(out.length).replaceAll('\\','/'),f.contents]))
web.set('/',readFileSync('app/index.html'))
const browser=await chromium.launch({headless:true,executablePath:process.env.ZAOJING_BROWSER||'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args:['--disable-gpu','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-background-timer-throttling']})
const results=[]
try{
  for(const name of (process.argv[3]?[process.argv[3]]:['reopened','pair'])){
    if(!['reopened','pair'].includes(name))throw Error('请选择 reopened 或 pair')
    const src=join(samples,name+'.zaojing'),original=readFileSync(src),before=inspect(original)
    const context=await browser.newContext({acceptDownloads:true,serviceWorkers:'block',viewport:{width:1280,height:800},deviceScaleFactor:.5})
    const page=await context.newPage(),errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,300))})
    const origin='http://127.0.0.1:59463'
    await context.route('**/*',route=>{
      const url=new URL(route.request().url()),key=url.pathname
      if(url.origin!==origin||route.request().method()!=='GET')return route.abort()
      if(key==='/api/status')return route.fulfill({json:{ready:false}})
      if(web.has(key))return route.fulfill({body:Buffer.from(web.get(key)),contentType:key==='/'?'text/html; charset=utf-8':key.endsWith('.css')?'text/css':'text/javascript'})
      if(/^\/data\/[\w/-]+\.(jpg|hdr|glb|json)$/.test(key))return route.fulfill({path:key.slice(1)})
      return route.abort()
    })
    page.setDefaultTimeout(150000)
    const ready=()=>page.locator('[data-ready=true]').waitFor()
    try{
      await page.goto(origin+'/')
      await ready()
      await page.locator('header input[accept=".zaojing,.json"]').setInputFiles({name:name+'.zaojing',mimeType:'application/zip',buffer:original})
      await page.locator('[data-review]').waitFor()
      await ready()
      const review=await page.locator('[data-review]').innerText()
      await page.getByRole('button',{name:'确认写入',exact:true}).click({noWaitAfter:true})
      await page.locator('[data-review]').waitFor({state:'detached'})
      await ready()
      await page.screenshot({path:join(out,name+'.jpg'),quality:90})
      const [download]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'保存工程 Ctrl+S',exact:true}).click({noWaitAfter:true})])
      const copy=join(out,name+'-public.zaojing')
      await download.saveAs(copy)
      const after=inspect(readFileSync(copy))
      const byId=new Map(after.world.nodes.map(n=>[n.id,n]))
      const changed=before.world.nodes.filter(n=>!equal(n,byId.get(n.id))).map(n=>n.id)
      const overrides=before.manifest.recipes.flatMap(r=>Object.entries(r.parameters.finishes).map(([key,surface])=>{
        const id=r.id+'_'+key
        return {id,surface,saved:byId.get(id)?.body.surface}
      }))
      const record={name,src,sources,review,sourceUnchanged:sha(readFileSync(src))===before.stats.sha256,before:before.stats,after:after.stats,
        equalWorld:equal(before.world,after.world),equalIDs:equal(before.world.nodes.map(n=>n.id),after.world.nodes.map(n=>n.id)),
        equalChildMaps:equal(before.childMaps,after.childMaps),equalLoose:equal(before.manifest.loose,after.manifest?.loose),
        equalManifestBytes:before.stats.manifestSha256===after.stats.manifestSha256,
        changed,overrides,manifestPreserved:equal(before.manifest,after.manifest),errors}
      results.push(record)
      console.log(JSON.stringify(record))
    }catch(e){console.error((await page.locator('body').innerText()).slice(-600),errors);throw e}
    finally{await context.close()}
  }
}finally{
  await browser.close()
  writeFileSync(join(out,'audit.json'),JSON.stringify(results,null,2),{flag:'wx'})
}
// 缺失配方必须作为回归失败保留，便于主线接入后原样重跑
if(results.some(r=>!r.sourceUnchanged||!r.equalWorld||!r.equalIDs||!r.manifestPreserved||
    !r.equalChildMaps||!r.equalLoose||!r.equalManifestBytes||r.errors.length))process.exitCode=1
