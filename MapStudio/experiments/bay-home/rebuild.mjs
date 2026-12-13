/** Refresh one procedural mesh in a separate review copy. Requires the
 * exact prior content hash. Does not touch archives, shelf or editor state.
 * Run via node --import tsx with input, new path, asset ID and old hash. */
import {readFile,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {basename,dirname,join} from 'node:path'
import {openProject,saveProject,checkedMedia} from '../../app/files.ts'
import {readWorld} from '../../sdk/index.ts'
import {collection} from './props.mjs'

const [src,dest,id,previous]=process.argv.slice(2)
assert.ok(src&&dest?.endsWith('.zaojing')&&id&&/^[0-9a-f]{64}$/.test(previous))
async function load(file){
  if(file.endsWith('.zaojing'))return openProject(new File([await readFile(file)],basename(file)))
  const world=readWorld(JSON.parse(await readFile(file,'utf8'))),media=new Map()
  for(const a of world.assets){
    const bytes=await readFile(join(dirname(file),a.hash+'.glb'))
    media.set(a.hash,await checkedMedia(a,Uint8Array.from(bytes).buffer))
  }
  return {world,media}
}
const {world,media,extensions}=await load(src)
const old=world.assets.find(a=>a.id===id)
assert.equal(old?.hash,previous)
const {asset,bytes}=collection().find(item=>item.asset.id===id)
assert.equal(asset.source,old.source);assert.equal(asset.license,old.license)
assert.ok(!old.portal&&!old.tops?.length,'Recheck any authored model surfaces separately')
assert.notEqual(asset.hash,previous)
assert.ok(Math.abs(asset.height-old.height)<1e-6&&Math.abs(asset.radius-old.radius)<1e-6)
for(const k of ['width','depth','low'])assert.ok(Math.abs(asset.bounds[k]-old.bounds[k])<1e-6)
const revised=readWorld({...world,assets:world.assets.map(a=>a===old?{...a,...asset,name:a.name}:a)})
assert.deepEqual(revised.nodes,world.nodes)
media.set(asset.hash,await checkedMedia(asset,Uint8Array.from(bytes).buffer))
const archive=await saveProject(revised,media,extensions)
await writeFile(dest,new Uint8Array(await archive.arrayBuffer()),{flag:'wx'})
const after=await load(dest)
assert.deepEqual(after.world,revised)
if(extensions?.size)assert.deepEqual(after.extensions,extensions)
console.log({src,dest,previous,replacement:asset.hash,nodes:after.world.nodes.length})
