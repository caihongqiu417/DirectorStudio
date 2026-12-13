import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
import {strFromU8,unzipSync} from 'fflate'
import {blank,readWorld,rect,type XZ} from '../../sdk/index.js'
import {checkDoors,cover,Desk,resize,suggest} from './blocks.js'
import {owner,roofOf,standard} from './roof.js'
import {planesFor} from './pitches.js'

const dir=process.argv[2],archives=[]
for(const file of readdirSync(dir).filter(f=>f.endsWith('.zaojing'))){
  const z=unzipSync(readFileSync(join(dir,file)))
  const world=readWorld(JSON.parse(strFromU8(z['world.json']))),manifest=JSON.parse(strFromU8(z['assemblies.json']))
  const d=new Desk(world,manifest),r=d.book.recipes[0],current=d.book.save()
  const spec=roofOf(world,r.id)!
  assert(spec)
  assert.deepEqual(roofOf({...world,nodes:[...world.nodes].reverse()},r.id),spec)
  const before=checkDoors(d.original,r.id)
  assert(before.length===1+(spec.holes?.length??0)&&before.every(x=>x.test.pass))
  const copy=d.stage(resize(d.original.site,r,r.parameters.height+.3))
  assert.deepEqual(d.session.world,current.world)
  assert.deepEqual(roofOf(d.preview.site.world,r.id),spec)
  d.session.approve(copy.id)
  const raised=d.book.save()
  d.session.approve(d.session.undo().id)
  assert.deepEqual(d.book.save(),current)
  d.session.approve(d.session.redo().id)
  assert.deepEqual(d.book.save(),raised)
  archives.push({file,kind:spec.kind,doors:before.length,nodes:world.nodes.filter(owner).length})
}
// Changing a tier must leave the locked walls of the courtyard untouched.
const shell=rect([0,0],20,14),d=new Desk(blank())
const main=suggest(d.original.site,[[...shell,shell[0]]]).options[0]
const holes=[rect([0,0],4,6)]
const masses=[{points:rect([-6,0],4,6),height:5,kind:'hip' as const},{points:rect([6,0],4,6),height:6,kind:'gable' as const}]
d.session.approve(d.stage({...main,roof:{...standard,holes,masses}}).id)
const locked=structuredClone(d.book.save())
for(const n of locked.world.nodes)if(n.id.includes('_roof_courtwall'))n.locked=true
const test=new Desk(locked.world,locked.manifest),r=test.book.recipes[0]
const separate=structuredClone(masses);separate[1].height+=1
test.stage(cover(r,{...standard,holes,masses:separate}))
const prior=test.preview.site.world
assert.throws(()=>test.stage(cover(r,{...standard,holes,masses:[{...masses[0],points:rect([0,0],3,3)}]})))
assert.deepEqual(prior,test.preview.site.world)
assert.deepEqual(locked.world,test.session.world)
assert.throws(()=>test.stage(cover(r,null)))
assert.deepEqual(prior,test.preview.site.world)
const saw:XZ[]=[[-8.12,-6.12],[8.12,-6.12],[8.12,6.12],[3.88,6.12],[3.88,-.88],[2.12,-.88],
  [2.12,6.12],[-2.12,6.12],[-2.12,-.88],[-3.88,-.88],[-3.88,6.12],[-8.12,6.12]]
for(const i of saw.keys())assert.equal(planesFor([...saw.slice(i),...saw.slice(0,i)],'hip').length,11)
console.log(JSON.stringify({reopened:archives.length,doors:archives.reduce((n,d)=>n+d.doors,0),locked:true,starts:saw.length,archives},null,2))
