/** MAP_REPORTS=<fresh folder> node tests/portal-player.mjs <original market.zaojing>
 * Drive the workbench through controls and downloads. The straight walk is
 * the published pack acceptance segment in metres, independent of the UI.
 * Build the editor and SDK together before running this script. */
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFile,writeFile} from 'node:fs/promises'
import {unzipSync,strFromU8} from 'fflate'
import {compile,readWorld,walk} from '../dist/sdk/index.js'
import {base} from './driver.mjs'

const path=process.argv[2]
assert.ok(path,'Pass the original market.zaojing as argv[2]')
const index=JSON.parse(await readFile(new URL('../app/openings.json',import.meta.url),'utf8'))
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
async function inspect(path){
  const bytes=await readFile(path),files=unzipSync(bytes)
  const world=readWorld(JSON.parse(strFromU8(files['world.json'])))
  const hashes=[...new Set([...world.assets,...world.boards].map(a=>a.hash))].sort()
  for(const hash of hashes){
    const data=files['media/'+hash]
    assert.ok(data,'Missing attachment '+hash)
    assert.equal(sha(data),hash)
  }
  return {world,hashes,sha256:sha(bytes)}
}

// Reproduce the original independent workshop's 7.5 m, 90-step SDK
// comparison. This measures SDK passage, not video or mesh foot support.
function traverse(world){
  const site=compile(world),feet=[[0,0,6]]
  for(let i=0;i<90;i++)feet.push(walk(site,feet.at(-1),0,-7.5/90,.25,.21,{height:1.8}))
  const [x,,z]=feet.at(-1)
  return {obstacles:site.obstacles.length,end:[x,z],errorM:Math.hypot(x,z+1.5),feet}
}
const original=await inspect(path),expected=structuredClone(original.world)
const additions=expected.assets.filter(a=>index[a.hash]&&!a.portal)
assert.ok(additions.length,'Use an unmodified pack project with audited opening assets')
for(const asset of additions)asset.portal=index[asset.hash]
const added=new Set(additions.map(a=>a.id))
const portals=expected.nodes.filter(n=>n.visible&&n.body.kind==='prop'&&n.body.solid&&added.has(n.body.asset))
assert.ok(portals.length,'No placed entrances')
const before=traverse(original.world)
assert.ok(before.errorM>.1,'The original project already passes the test segment')

const {log,file,page,browser,btn,click,ready,snap,errors,shot,preview,decide,down,startFilm,video,finish}=
  await import('./flora-tools.mjs')
log.original={sha256:original.sha256,assets:original.world.assets.length,nodes:original.world.nodes.length,
  openings:additions.map(({id,hash,portal})=>({id,hash,portal})),instances:portals.map(n=>n.id),before}
log.previews=[]
async function openLegacy(){
  const [picker]=await Promise.all([page.waitForEvent('filechooser'),click('打开工程')])
  await picker.setFiles(path)
  const text=await preview()
  const token=await page.locator('[data-review]').getAttribute('data-review')
  assert.ok(token)
  log.previews.push({text,token})
  assert.ok(text.includes('恢复 '+additions.length+' 种模型的门洞'),text)
}
async function checkSave(name){
  const saved=await inspect(await down(name+'.zaojing'))
  const {world}=saved
  assert.deepEqual(world.nodes.map(n=>n.id),original.world.nodes.map(n=>n.id))
  assert.deepEqual(world.assets.map(a=>a.id),original.world.assets.map(a=>a.id))
  assert.deepEqual(saved.hashes,original.hashes)
  assert.deepEqual(world,expected,'Only the reviewed asset openings may change')
  const site=compile(world)
  const proxies=portals.map(n=>{
    const boxes=site.obstacles.filter(o=>o.id===n.id)
    assert.equal(boxes.length,3,n.id)
    return {id:n.id,boxes}
  })
  const after=traverse(world)
  assert.ok(after.errorM<.001,'Saved project did not pass the published segment')
  assert.equal(after.obstacles,before.obstacles+2*portals.length)
  log[name]={sha256:saved.sha256,verifiedAttachments:saved.hashes.length,stableIds:true,proxies,after}
  return world
}
try{
  await page.goto(base);await ready()
  if(video)await startFilm('portal')
  const empty=await inspect(await down('empty.zaojing'))
  assert.equal(empty.world.nodes.length+empty.world.assets.length,0)
  await openLegacy();await shot('01-preview')
  await click('对照原版');await ready()
  assert.ok(await btn('确认写入').isDisabled())
  await shot('02-original');await click('返回预览');await ready()
  await decide(false)
  const discarded=await inspect(await down('discarded.zaojing'))
  assert.deepEqual(discarded.world,empty.world)
  assert.deepEqual(discarded.hashes,[])
  log.discardedUnchanged=true
  await openLegacy()
  assert.notEqual(log.previews[0].token,log.previews[1].token)
  await shot('03-new-preview');await decide();await shot('04-approved')
  const first=await checkSave('approved')
  await page.reload({waitUntil:'domcontentloaded'});await ready()
  assert.equal(await page.locator('[data-review]').count(),0)
  await shot('05-recovered')
  const second=await checkSave('recovered')
  assert.deepEqual(second,first)
  assert.deepEqual(errors,[])
  log.pass=true
  console.log('SDK walk Z',before.end[1],'→',log.approved.after.end[1],'→',log.recovered.after.end[1])
}catch(e){
  log.failure=String(e)
  await snap('error').catch(()=>{})
  throw e
}finally{
  try{await writeFile(file('trace.json'),JSON.stringify({...log,errors},null,2),{flag:'wx'})}
  finally{try{await finish()}finally{await browser.close()}}
}
