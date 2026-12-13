/** Optional external conformance pass. The Khronos validator can be installed
 * into a disposable directory, outside the SDK and browser dependency tree. */
import {readFile,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {createRequire} from 'node:module'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {readExchange,meshPath,readWorld,compileLandform,navigationSchema} from '../dist/sdk/index.js'

const [folder,report,prefix,unpackedDirector]=process.argv.slice(2)
if(!folder||!report)throw Error('Specify exchange directory and new report path.')
const require=createRequire(prefix?resolve(prefix,'package.json'):import.meta.url)
const validator=require('gltf-validator')
const doc=readExchange(JSON.parse(await readFile(join(folder,'manifest.json'),'utf8')))
async function verified(file,hash){
  const bytes=await readFile(join(folder,file))
  assert.equal(createHash('sha256').update(bytes).digest('hex'),hash,file)
  return bytes
}
const world=readWorld(JSON.parse(await verified('world.json',doc.worldSHA256)))
assert.equal(world.id,doc.id)
const site=compileLandform(world)
assert.deepEqual(doc.obstacles,JSON.parse(JSON.stringify(site.obstacles,(key,value)=>key==='bridgePart'?undefined:value)))
assert.deepEqual(site.objects.map(n=>n.id),doc.nodes.filter(n=>!n.id.startsWith('@')).map(n=>n.id))
await verified('credits.json',doc.creditsSHA256)
if(doc.navigationSHA256){
  const navigation=navigationSchema.parse(JSON.parse(await verified('navigation.json',doc.navigationSHA256)))
  assert.equal(navigation.worldId,world.id)
  assert.deepEqual(navigation.markers.map(m=>m.id),doc.markers.map(m=>m.id))
}
const results=[]
for(const m of doc.meshes){
  const file=meshPath(m.hash)
  const bytes=await verified(file,m.hash)
  assert.equal(bytes.length,m.bytes)
  const result=await validator.validateBytes(bytes,{uri:file,maxIssues:10000})
  results.push(result)
}
const count=name=>results.reduce((s,r)=>s+r.issues[name],0)
const stats={worldId:doc.id,nodes:doc.nodes.length,markers:doc.markers?.length??0,meshes:results.length,
  bytes:doc.meshes.reduce((s,m)=>s+m.bytes,0),errors:count('numErrors'),warnings:count('numWarnings')}
if(unpackedDirector){
  const project=JSON.parse(await readFile(join(unpackedDirector,'project.director'),'utf8'))
  const hashes=new Set(project.props.map(p=>p.asset.slice(4)))
  const host={meshes:hashes.size,bytes:0,errors:0,warnings:0}
  for(const hash of hashes){
    const file=meshPath(hash)
    const bytes=await readFile(join(unpackedDirector,file))
    assert.equal(createHash('sha256').update(bytes).digest('hex'),hash,file)
    host.bytes+=bytes.length
    // Unchanged hashes have already passed above.
    if(doc.meshes.some(m=>m.hash===hash))continue
    const result=await validator.validateBytes(bytes,{uri:'director/'+file,maxIssues:10000})
    results.push(result)
    host.errors+=result.issues.numErrors
    host.warnings+=result.issues.numWarnings
  }
  stats.director=host
}
await writeFile(report,JSON.stringify({stats,results},null,2),{flag:'wx'})
console.log('ZAOJING_VALIDATE',stats)
assert.equal(count('numErrors'),0)
assert.equal(count('numWarnings'),0)
