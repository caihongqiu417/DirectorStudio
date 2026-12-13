import {homedir as reviewHome} from 'node:os'
/** Replay the two original cameras without generating or editing content.
 * MAP_SOURCE points to the earlier pattern-player run. Use a fresh MAP_REPORTS.
 * For a staged build set MAP_DIST, STATIC_PREVIEW=1 and run
 * node --import ./server/dist.mjs tests/pattern-replay.mjs */
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {join,resolve,sep} from 'node:path'
import {readFile,readdir,realpath,writeFile} from 'node:fs/promises'
import {strFromU8,unzipSync} from 'fflate'
import {compileLandform,meshPath,readExchange,readWorld} from '../dist/sdk/index.js'
import {base,reports} from './driver.mjs'

const source=await realpath(process.env.MAP_SOURCE||reviewHome() + '/Documents/ZaojingReview/pattern-ui01')
assert.notEqual(await realpath(reports),source,'MAP_REPORTS 不能覆盖原拍摄目录')
assert.ok(!(await readdir(reports)).some(f=>/\.(?:jpg|png|zaojing|zip|mp4)$|^trace\.json$/i.test(f)),
  '请为 MAP_REPORTS 指定全新的拍摄目录')
const {read,log,file,page,browser,snap,errors,click,ready,save,open,
  capture,startFilm,video,finish}=await import('./flora-tools.mjs')

const digest=data=>createHash('sha256').update(data).digest('hex')
const revision=()=>page.locator('.app').getAttribute('data-rev')
log.src=source
log.captures=[]
log.blockedRequests=[]
async function replay(project,name,camera){
  const path=join(source,project+'.zaojing')
  const world=await read(path)
  await open(path) // File input, preview and explicit confirmation.
  const before=await revision()
  // 12-walk already has its bookmark. Preview the camera without saving it again.
  await capture(name,camera)
  const png=await readFile(file(name+'.png'))
  assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a')
  const saved=await save(project)
  assert.equal(await revision(),before)
  assert.deepEqual(saved,world,project+' 重开、取景和保存后工程发生变化')
  log.captures.push({project,name,camera,width:png.readUInt32BE(16),height:png.readUInt32BE(20),
    sha256:digest(png),id:world.id,nodes:world.nodes.length,unchanged:true})
  return world
}

try{
  const web=process.env.MAP_DIST&&process.env.STATIC_PREVIEW==='1'?resolve(process.env.MAP_DIST,'web'):undefined
  log.stagedUI=!!web
  await page.route(new URL(base).origin+'/**',route=>{
    const p=new URL(route.request().url()).pathname
    if(p.startsWith('/api/')&&p!=='/api/status'){
      log.blockedRequests.push(p)
      return route.abort()
    }
    if(!web||p.startsWith('/api/')||p.startsWith('/data/'))return route.continue()
    const path=resolve(web,p==='/'?'index.html':p.slice(1))
    if(!path.startsWith(web+sep)||!/[.](html|js|css)$/.test(path))return route.continue()
    return route.fulfill({path})
  })
  await page.goto(base);await ready()
  if(video)await startFilm('replay')
  await replay('seats','09-garden',[[13,2,3],[14,1,-5],58])
  const world=await replay('garden','12-walk',[[0,1.74,17],[0,2.5,-5],62])

  await click('导出')
  const t=Date.now()
  let previous,workers=0
  page.on('worker',()=>{workers++})
  const logProgress=setInterval(async()=>{
    const message=await page.locator('.waiting,.notification.error').first().textContent({timeout:900}).catch(()=>'')
    if(message&&message!==previous)console.log('Export',Date.now()-t,message,workers)
    previous=message
  },1000).unref()
  try{
    // Large projects export many distinct textured meshes. Keep the UI error
    // observable instead of spending the whole budget on a missing download.
    const timeout=360000
    const [download]=await Promise.all([Promise.race([
      page.waitForEvent('download',{timeout}),
      page.locator('.notification.error').first().innerText({timeout}).then(reason=>{throw Error(reason)}),
    ]),click('跨引擎场景包')])
    await download.saveAs(file('garden.zip'))
    await ready()
  }finally{clearInterval(logProgress)}
  log.exportMs=Date.now()-t
  const pack=unzipSync(await readFile(file('garden.zip')))
  const manifest=readExchange(JSON.parse(strFromU8(pack['manifest.json'])))
  assert.deepEqual(readWorld(JSON.parse(strFromU8(pack['world.json']))),world)
  assert.equal(manifest.id,world.id)
  assert.equal(digest(pack['world.json']),manifest.worldSHA256)
  assert.equal(digest(pack['credits.json']),manifest.creditsSHA256)
  const expected=compileLandform(world).objects.map(n=>n.id).sort()
  assert.deepEqual(manifest.nodes.map(n=>n.id).filter(id=>!id.startsWith('@')).sort(),expected)
  for(const mesh of manifest.meshes){
    const bytes=pack[meshPath(mesh.hash)]
    assert.equal(bytes.length,mesh.bytes)
    assert.equal(strFromU8(bytes.subarray(0,4)),'glTF')
    assert.equal(digest(bytes),mesh.hash)
  }
  log.exchange={file:'garden.zip',objects:manifest.nodes.length,meshes:manifest.meshes.length,
    worldSHA256:manifest.worldSHA256,verified:true}
  assert.deepEqual(log.blockedRequests,[])
  assert.deepEqual(log.calls,[])
  assert.deepEqual(errors,[])
  log.pass=true
}catch(e){
  log.error=String(e).slice(0,2000)
  await snap('error').catch(()=>{})
  throw e
}finally{
  try{
    await writeFile(file('trace.json'),JSON.stringify({...log,errors},null,2),{flag:'wx'})
    await finish()
  }finally{await browser.close()}
}
