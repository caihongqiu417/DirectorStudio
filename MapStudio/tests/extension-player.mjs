/** node tests/extension-player.mjs <source.zaojing> [--inspect-only]
 * MAP_URL points to the running workbench. MAP_REPORTS should be a fresh
 * directory. Only public controls and downloaded files cross the UI boundary. */
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFile,readdir,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {basename,join,resolve} from 'node:path'
import {unzipSync,strFromU8} from 'fflate'
import {tsImport} from 'tsx/esm/api'

assert.match(process.argv[2]??'',/\.zaojing$/i,'请指定带工程扩展的 .zaojing 文件')
const src=resolve(process.argv[2])
// ez-tree registers texture images when importing app/files in Node. The
// project readers never draw them. Restore the host before reading any files.
const previous=Object.getOwnPropertyDescriptor(globalThis,'document')
if(!previous)Object.defineProperty(globalThis,'document',{configurable:true,value:{
  createElementNS:()=>({addEventListener(){},removeEventListener(){}}),
}})
const readers=await (async()=>{
  try{
    const {readBook}=await tsImport('../app/assembly/files.ts',import.meta.url)
    const {openProject}=await tsImport('../app/files.ts',import.meta.url)
    return {readBook,openProject}
  }finally{if(!previous)Reflect.deleteProperty(globalThis,'document')}
})()
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
async function inspect(path){
  const bytes=await readFile(path),file=new File([bytes],basename(path))
  let total=0
  const members=unzipSync(bytes,{filter:entry=>{
    total+=entry.originalSize
    assert.ok(total<=1024**3,'工程解压后超过 1 GiB')
    return true
  }})
  const raw=JSON.parse(strFromU8(members['world.json']))
  const files=Object.keys(members).filter(n=>n!=='world.json').sort()
    .map(name=>({name,bytes:members[name].length,sha256:sha(members[name])}))
  // The recipe schema, contact records and their references belong to
  // AssemblyBook. Compare its complete saved manifest without guessing fields.
  const project=members['assemblies.json']?(await readers.readBook(file)).book.save():await readers.openProject(file)
  const {world,manifest}=project
  const info={id:world.id,title:world.title,nodes:world.nodes.length,hour:world.sky.hour,
    worldSha256:sha(members['world.json']),files,assemblyBook:manifest!==undefined}
  return {raw,world:JSON.parse(JSON.stringify(world)),manifest,info}
}

const source=await inspect(src)
assert.ok(source.info.files.some(f=>!f.name.startsWith('media/')),'来源工程中未找到扩展文件')
console.log('source',source.info)
if(process.argv[3]!=='--inspect-only')await exercise()

async function exercise(){
  process.env.MAP_REPORTS??=join(tmpdir(),'Zaojing-dev','reports','extensions-'+Date.now())
  const {base,reports,start}=await import('./driver.mjs')
  assert.ok(!(await readdir(reports)).some(f=>/\.zaojing$|\.jpg$|^trace\.json$/i.test(f)),'请指定新的 MAP_REPORTS 目录')
  console.log('reports',reports)
  const {page,browser,errors,snap}=await start(1600,900)
  const trace={src,source:source.info,steps:[],errors,pass:false}
  const button=name=>page.getByRole('button',{name,exact:true})
  const click=name=>button(name).click({timeout:15000})
  const rev=async()=>Number(await page.locator('.app').getAttribute('data-rev'))
  const ready=async()=>{
    await page.locator('.app[data-ready=true],.notification.error').first().waitFor({timeout:120000})
    const warning=page.locator('.notification.error')
    if(await warning.isVisible())throw Error(await warning.innerText())
  }
  const open=path=>page.locator('input[type=file][aria-label="打开工程"]').setInputFiles(path)
  const saveButton='保存工程 Ctrl+S'
  async function review(name,action,{accept=true,project=false,compare=false}={}){
    const before=await rev()
    await action()
    await page.locator('[data-review],.notification.error').first().waitFor({timeout:120000})
    await ready()
    const card=page.locator('[data-review]')
    const token=await card.getAttribute('data-review')
    assert.ok(token)
    assert.equal(await rev(),before)
    assert.ok(await button(saveButton).isDisabled())
    trace.steps.push({name,before,accept,review:await card.innerText()})
    await snap(name+'-preview')
    if(compare){
      await click('对照原版');await ready()
      assert.ok(await button('确认写入').isDisabled())
      await snap(name+'-before')
      await click('返回预览');await ready()
      assert.equal(await card.getAttribute('data-review'),token)
      assert.equal(await rev(),before)
    }
    await click(accept?'确认写入':'放弃预览')
    await card.waitFor({state:'detached'})
    await ready()
    assert.equal(await rev(),!accept?before:project?0:before+1)
    assert.ok(await button(saveButton).isEnabled())
  }
  async function save(name,expected){
    const path=join(reports,name+'.zaojing')
    const [download]=await Promise.all([page.waitForEvent('download',{timeout:120000}),click(saveButton)])
    await download.saveAs(path)
    await ready()
    const current=await inspect(path)
    trace.steps.push({name,revision:await rev(),saved:current.info})
    if(expected){
      assert.deepEqual(current.info.files,expected.info.files,name+' 扩展或附件有变动')
      assert.deepEqual(current.raw,expected.world,name+' world.json 有非预期改动')
      assert.deepEqual(current.world,expected.world,name+' 工程复开结果不同')
      assert.deepEqual(current.manifest,expected.manifest,name+' 配方复开结果不同')
    }else{
      assert.equal(current.world.nodes.length,0)
      assert.deepEqual(current.info.files,[],name+' 空工程混入其他工程的附件或扩展')
    }
    console.log(name,current.info.id,current.info.hour)
    return {...current,path}
  }
  try{
    await page.goto(base);await ready()
    const blank=await save('00-empty')
    await review('01-discard',()=>open(src),{accept:false,compare:true})
    await save('01-discard',blank)
    await review('02-open',()=>open(src),{project:true})
    await save('02-open',source)

    await page.reload({waitUntil:'domcontentloaded'});await ready()
    assert.equal(await rev(),0)
    await snap('03-recovered')
    await save('03-recovered',source)
    const hour=source.world.sky.hour<12?14:7
    const changed={...source,world:{...source.world,sky:{...source.world.sky,hour}}}
    await click('环境设置')
    await click(hour===14?'午后':'清晨')
    await review('04-light',()=>click('预览环境'),{compare:true})
    await save('04-light',changed)
    await review('05-undo',()=>click('撤销 Ctrl+Z'))
    await save('05-undo',source)
    await review('06-redo',()=>click('重做 Ctrl+Y'))
    const edited=await save('06-redo',changed)

    // Start a different project first, so reopening cannot pass by simply
    // retaining the previous session or its extension map.
    await review('07-new',()=>click('新建工程'),{project:true})
    const cleared=await save('07-new')
    assert.notEqual(cleared.world.id,source.world.id)
    await review('08-reopen',()=>open(edited.path),{project:true})
    await save('08-reopen',changed)
    assert.deepEqual(errors,[])
    trace.pass=true
  }catch(e){
    trace.error=String(e).slice(0,2400)
    await snap('error').catch(()=>{})
    throw e
  }finally{
    try{await writeFile(join(reports,'trace.json'),JSON.stringify(trace,null,2),{flag:'wx'})}
    finally{await browser.close()}
  }
}
