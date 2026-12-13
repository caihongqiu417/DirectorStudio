/** Compare the original and migrated project archives using one real GLB.
 * Reopen the newly imported world via IndexedDB in a disposable browser profile. */
import {build} from 'esbuild'
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'

const root=resolve(process.argv[2]),output=resolve(process.argv[3]),publicArchives=resolve(process.argv[4])
await mkdir(output,{recursive:true})
const memory=await build({entryPoints:['tests/packs/door-cross.ts'],bundle:true,write:false,format:'iife',globalName:'doorCheck'})
const chrome=[process.env.ZAOJING_BROWSER,'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p=>p&&existsSync(p))
const browser=await chromium.launch({executablePath:chrome,headless:true,args:['--disable-gpu']})
try{
  const page=await browser.newPage()
  const files=new Map([
    ['/door.glb',join(root,'timber-gate.glb')],['/manifest.json',join(root,'manifest.json')],
    ...['market.zaojing','market-reopened.zaojing'].map(name=>['/'+name,join(root,'release',name)]),
    ...['approved.zaojing','recovered.zaojing'].map(name=>['/'+name,join(publicArchives,name)]),
  ])
  await page.route('http://127.0.0.1/**',async route=>{
    const path=new URL(route.request().url()).pathname
    if(path==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><meta charset=utf-8>'})
    if(path==='/check.js')return route.fulfill({contentType:'text/javascript',body:Buffer.from(memory.outputFiles[0].contents)})
    if(files.has(path))return route.fulfill({body:await readFile(files.get(path))})
    await route.abort()
  })
  await page.goto('http://127.0.0.1/')
  await page.addScriptTag({url:'/check.js'})
  const data=await page.evaluate(()=>doorCheck.capture())
  // Fresh JS context, same dedicated origin. Imports and session variables are gone.
  await page.reload()
  await page.addScriptTag({url:'/check.js'})
  data.recovery=await page.evaluate(()=>doorCheck.reopenSaved())
  await writeFile(join(output,'door-cross.json'),JSON.stringify(data,null,2)+'\n')
  for(const key of ['archivedFull','reopenedFull','legacy','declared','imported']){
    const row=data[key]
    for(const source of ['common','workshop']){
      const q=row[source]
      console.log(key,source,'boxes',q.boxes.length,'walk',q.walker.forward.walkPass,q.walker.reverse.walkPass,
        'navigation',q.walker.forward.navPass,q.walker.reverse.navPass,'tall',q.tall.forward.walkPass,q.tall.reverse.walkPass)
    }
  }
  assert.equal(data.archivedWorldEqual,true)
  for(const hash of [data.sourceSHA256,data.reopenedSHA256,data.recovery.hash])assert.equal(hash,data.glbSHA256)
  assert.deepEqual(data.archivedFull,data.reopenedFull)
  assert.deepEqual(data.legacy,data.legacyReopened)
  assert.deepEqual(data.imported,data.recovery.result)
  assert.equal(data.publicArchive.worldsEqual,true)
  assert.equal(data.publicArchive.matchesCandidate,true)
  assert.equal(data.publicArchive.recoveredHash,data.glbSHA256)
  assert.deepEqual(data.publicArchive.approved,data.publicArchive.recovered)
  const persisted=data.publicArchive.recovered
  assert.deepEqual(persisted.workshop,persisted.common)
  assert.equal(persisted.common.boxes.length,3)
  for(const direction of ['forward','reverse']){
    assert.ok(persisted.common.walker[direction].walkPass)
    assert.equal(persisted.common.tall[direction].walkPass,false)
    assert.equal(persisted.common.tall[direction].navPass,false)
  }
  function expect(query,boxes,through,tall){
    assert.equal(query.boxes.length,boxes)
    for(const side of ['forward','reverse']){
      assert.equal(query.walker[side].walkPass,through)
      assert.equal(query.walker[side].navPass,through)
      assert.equal(query.tall[side].walkPass,tall)
      assert.equal(query.tall[side].navPass,tall)
    }
  }
  expect(data.legacy.common,1,false,false)
  expect(data.legacy.workshop,3,true,false)
  expect(data.declared.common,3,true,false)
  expect(data.declared.workshop,3,true,false)
  assert.deepEqual(data.declared.common,data.declared.workshop)
  assert.deepEqual(data.imported.common,data.declared.common)
  assert.deepEqual(data.imported.workshop,data.imported.common)
  assert.deepEqual(data.imported.portal,data.declared.portal)
  console.log('PASS',join(output,'door-cross.json'))
}finally{
  await browser.close()
}
