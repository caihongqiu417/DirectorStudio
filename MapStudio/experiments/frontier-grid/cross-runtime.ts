/** CPU regression for Node and browser round trips. No engine or server is needed. */
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {strFromU8,unzipSync} from 'fflate'
import type {Project} from '../../app/files.js'
import {readWorld} from '../../sdk/session.js'
import {Editor} from './build.js'
import {blankLike} from './grid.js'
import {example} from './content.js'
import {makeKit} from './models.js'

const kit=await makeKit()
const hash=(bytes:Uint8Array)=>createHash('sha256').update(bytes).digest('hex')

// The optional CLI inputs are trusted local regression fixtures. Check every asset
// digest before opening the editor, as the workbench does on its normal file path.
function readFixture(path:string):Project{
 const entries=unzipSync(readFileSync(path))
 const world=readWorld(JSON.parse(strFromU8(entries['world.json'])))
 const media:Project['media']=new Map()
 for(const {hash:key} of [...world.assets,...world.boards]){
  const bytes=entries['media/'+key]
  assert.equal(hash(bytes),key)
  media.set(key,new Blob([Uint8Array.from(bytes)]))
 }
 return {world,media,extensions:new Map(Object.entries(entries).filter(([name])=>name!=='world.json'&&!name.startsWith('media/')))}
}

async function roundTrip(project:Project){
 const ed=await Editor.open(kit,project),world=ed.session.world
 const {grid}=ed,next={...grid,metres:grid.metres===9?6:9}
 const preview=ed.preview(next)
 assert.equal(ed.session.world,world)
 assert.equal(ed.grid,grid)
 ed.session.discard(preview.id)
 assert.throws(()=>ed.session.approve(preview.id))
 const changed=ed.session.approve(ed.preview(next).id)
 assert.deepEqual(changed.assets,world.assets)
 assert.deepEqual(changed.nodes.map(n=>n.id),world.nodes.map(n=>n.id))
 assert.deepEqual(ed.grid,next)
 for(const a of world.assets)assert.equal(hash(new Uint8Array(await ed.blobs.get(a.hash)!.arrayBuffer())),a.hash)
 const reopened=await Editor.open(kit,ed.project())
 reopened.session.discard(reopened.preview(grid).id)
 assert.deepEqual(reopened.grid,next)
 assert.deepEqual(ed.session.approve(ed.session.undo().id),world)
 assert.deepEqual(ed.grid,grid)
 assert.deepEqual(ed.session.approve(ed.session.redo().id),changed)
 return {kind:grid.kind,nodes:world.nodes.length,from:grid.metres,to:next.metres}
}

for(const kind of ['hex','square'] as const){
 const board=example(kind,6),fresh=new Editor(kit,blankLike(board,'_'))
 fresh.session.approve(fresh.preview(board).id)
 const base=fresh.project()
 // Emulate an older writer that left a tiny residual on a zero unit-normal
 // component. Do not rely on the local JS runtime producing a particular sin().
 const part=[...kit.values()].find(p=>p.normals&&base.world.assets.some(a=>a.id===p.asset.id))!
 const {offset,count}=part.normals!
 const bytes=new Uint8Array(await part.blob.arrayBuffer()),view=new DataView(bytes.buffer)
 let i=0
 while(i<count&&view.getFloat32(offset+i*4,true)!==0)i++
 assert.ok(i<count)
 view.setFloat32(offset+i*4,Number.EPSILON,true)
 function withModel(raw:Uint8Array<ArrayBuffer>){
  const world=structuredClone(base.world),media=new Map(base.media)
  const asset=world.assets.find(a=>a.id===part.asset.id)!
  media.delete(asset.hash)
  asset.hash=hash(raw)
  asset.id='fg_'+asset.hash.slice(0,24)
  media.set(asset.hash,new Blob([raw]))
  for(const n of world.nodes)if(n.body.kind==='prop'&&n.body.asset===part.asset.id)n.body.asset=asset.id
  return {...base,world,media}
 }
 const legacy=withModel(bytes),slot=legacy.world.nodes.find(n=>n.position[0]!==0)!
 slot.position[0]+=Number.EPSILON*Math.abs(slot.position[0])*2
 assert.notEqual(slot.position[0],base.world.nodes.find(n=>n.id===slot.id)!.position[0])
 console.log('legacy',await roundTrip(legacy))
 assert.equal(hash(new Uint8Array(await part.blob.arrayBuffer())),part.asset.hash)
 const reject=async(p:Project)=>{
  const editor=await Editor.open(kit,p),before=editor.session.world
  assert.throws(()=>editor.preview({...editor.grid,metres:9}),/外部改动/)
  assert.equal(editor.session.world,before)
  assert.equal(editor.session.preview,undefined)
 }
 // Keeping the same name must never authorize replacing a different model.
 const color=bytes.slice()
 color[offset+count*4]^=1
 await reject(withModel(color))
 const vertex=bytes.slice()
 vertex[offset-count*4]^=1
 await reject(withModel(vertex))
 const hand=structuredClone(legacy)
 hand.world.nodes.find(n=>n.id===slot.id)!.position[0]+=1e-7
 await reject(hand)
 const lock=structuredClone(legacy)
 lock.world.nodes.find(n=>n.id===slot.id)!.locked=true
 await reject(lock)
}
for(const path of process.argv.slice(2))console.log(path,await roundTrip(readFixture(path)))
