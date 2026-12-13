/** Add two test-only markers to a copy of a browser export. No authoring
 * data, mesh, material, host transform or saved source archive is edited.
 * Feed the resulting probe to exchange-profile.mjs before importing. */
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {readExchange,meshPath,readWorld,compile,buildNavigation,navigationSchema,replayWalk,walker} from '../dist/sdk/index.js'

const [src,out,id]=process.argv.slice(2)
if(!src||!out)throw Error('请指定原始场景包解压目录、全新的测量目录和可选的道路编号')
const manifest=readExchange(JSON.parse(await readFile(join(src,'manifest.json'),'utf8')))
if(manifest.navigationSHA256||manifest.markers)throw Error('已有导航标记，直接使用原工程的试走报告。')
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
const read=async(file,digest)=>{
  const bytes=await readFile(join(src,file))
  assert.equal(sha(bytes),digest,file)
  return bytes
}
const world=readWorld(JSON.parse(await read('world.json',manifest.worldSHA256)))
assert.equal(world.id,manifest.id)
const site=compile(world)
const choices=site.objects.filter(n=>n.body.kind==='path'&&n.body.use==='road'&&(!id||n.id===id))
if(choices.length!==1)throw Error('请指定一条可见的道路。')
const path=choices[0].id
const data=navigationSchema.parse({worldId:world.id,markers:[{id:'a',path,t:0},{id:'b',path,t:1}]})
const {step,height,radius}=walker
const rules={mode:'paths',step,height,radius}
const graph=buildNavigation(site,data,rules)
const forward=graph.route('a','b'),backward=graph.route('b','a')
assert.ok(forward&&backward)
for(const t of [forward,backward])assert.ok(replayWalk(site,t,rules).maxError<.001)
const markers=data.markers.map(({id,tags})=>({id,tags,translation:graph.vertices[graph.markers.get(id)]}))
const nav=Buffer.from(JSON.stringify(data,null,2))
const next=readExchange({...manifest,markers,navigationSHA256:sha(nav)})
const probe={data,rules,from:markers[0].translation,to:markers[1].translation,forward,backward}
await mkdir(out)
const dir=join(out,'marked')
await mkdir(dir)
await mkdir(join(dir,'Models'))
for(const {hash} of manifest.meshes){
  const p=meshPath(hash)
  await writeFile(join(dir,p),await read(p,hash),{flag:'wx'})
}
for(const [p,digest] of [['world.json',manifest.worldSHA256],['credits.json',manifest.creditsSHA256]])
  await writeFile(join(dir,p),await read(p,digest),{flag:'wx'})
await writeFile(join(dir,'navigation.json'),nav,{flag:'wx'})
await writeFile(join(dir,'manifest.json'),JSON.stringify(next,null,2),{flag:'wx'})
await writeFile(join(out,'probe.json'),JSON.stringify(probe,null,2),{flag:'wx'})
console.log(world.id,path,forward.points.length,forward.length,'m')
