import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {blank,compile,Session,walk,type Asset} from '../../sdk/index.js'
import {parseManifest,plan,search,place,withOpenings,readPack,previewPack,type Entry} from '../../app/packs/index.js'

const folder=process.env.PACK_OUTPUT
if(!folder)throw Error('Set PACK_OUTPUT to the generated manifest directory.')
const doc=JSON.parse(readFileSync(join(folder,'manifest.json'),'utf8'))
const {items}=parseManifest(doc)
const entries:Entry[]=items.map(part=>{
  const [width,height,depth]=part.size
  const asset:Asset={hash:part.sha256,id:'glb_'+part.sha256.slice(0,20),height,radius:Math.hypot(width,depth)/2,
    bounds:{width:width/height,depth:depth/height,low:0},tags:part.tags,source:part.source,name:part.name,license:part.license}
  return {part,asset}
})
const files=new Map(items.map(i=>[i.file,new Blob([readFileSync(join(folder!,i.file))])]))
const pack={entries,media:new Map(items.map(i=>[i.sha256,files.get(i.file)!])),stats:{}}

test('three distinct sets with independent parts, source hashes and bilingual lookup',()=>{
  assert.equal(new Set(items.map(i=>i.pack)).size,3)
  assert.equal(items.length,36)
  assert.equal(search(entries,'工业 通行').length,1)
  assert.equal(search(entries,'茶具 stall').length,1)
  assert.equal(search(entries,'拱门 CC0').length,1)
  assert.deepEqual(search(entries,'窗 起重'),[])
})

test('unknown licensing, duplicated entries, unsafe files and changed units are rejected',()=>{
  const item=doc.items[0]
  for(const patch of [{license:'未知'},{file:'../a.glb'},{sha256:'bad'},{portal:[100,100]}])
    assert.throws(()=>parseManifest({...doc,items:[{...item,...patch}]}))
  assert.throws(()=>parseManifest({...doc,units:'cm'}))
  assert.throws(()=>parseManifest({...doc,items:[item,item]}))
  assert.throws(()=>parseManifest({...doc,materials:{}}))
  const altered=structuredClone(doc)
  altered.materials[item.textures[0]].license='unknown'
  assert.throws(()=>parseManifest(altered))
})

test('all missing files reported together, hash mismatch stops before decoding',async()=>{
  const corrupt=new Map(files)
  const [a,b]=items
  corrupt.delete(a.file)
  corrupt.delete(b.file)
  await assert.rejects(readPack(doc,corrupt),e=>String(e).includes(a.file)&&String(e).includes(b.file))
  corrupt.set(a.file,new Blob([new Uint8Array(a.bytes)]))
  corrupt.set(b.file,files.get(b.file)!)
  await assert.rejects(readPack(doc,corrupt),/不符/)
})

test('staged media isolation, discard, stale base, approval, re-import and reuse by existing ID',()=>{
  const s=new Session(blank()),original=new Map()
  const first=previewPack(s,original,pack)
  assert.equal(first.media!.size,36)
  assert.equal(s.world.assets.length,0)
  assert.equal(original.size,0)
  assert.throws(()=>previewPack(s,original,pack))
  s.discard(first.proposal!.id)
  const again=previewPack(s,original,pack)
  assert.throws(()=>s.approve(first.proposal!.id))
  s.approve(again.proposal!.id)
  assert.equal(s.world.assets.length,36)
  assert.throws(()=>previewPack(s,again.media!,pack,0))
  assert.equal(previewPack(s,again.media!,pack).proposal,undefined)
  const existing={...s.world,assets:[{...s.world.assets[0],id:'imported'}]}
  const bound=plan(existing,entries)
  assert.equal(bound.ops.length,35)
  assert.equal(bound.entries[0].asset.id,'imported')
  assert.throws(()=>plan({...existing,assets:[{...existing.assets[0],height:9}]},entries))
})

test('all portal openings work in four rotations, jambs remain solid, original SDK unchanged',()=>{
  const portals=entries.filter(e=>e.part.portal)
  assert.equal(portals.length,3)
  for(const {part} of portals)for(const yaw of [0,45,90,180]){
    const s=new Session(blank())
    const p=s.propose([...plan(s.world,entries).ops,...place(entries,[{key:part.key,id:'door',at:[4,0,2],yaw}])])
    const site=compile(p.world),adapted=withOpenings(site,items)
    const c=Math.cos(yaw*Math.PI/180),d=Math.sin(yaw*Math.PI/180)
    assert.equal(site.obstacles.length,1)
    assert.equal(adapted.obstacles.length,3)
    for(const offset of [0,1.24]){
      const x=4+offset*c+d,z=2-offset*d+c
      const [u,,v]=walk(adapted,[x,0,z],-2*d,-2*c,.25,.21,{height:1.8})
      const moved=Math.hypot(u-x,v-z)
      if(!offset)assert.ok(Math.abs(2-moved)<.001)
      else assert.ok(moved<1.6)
    }
    s.discard(p.id)
  }
})

test('an approved placement can be edited independently, lock and stale proposals still apply',()=>{
  const s=new Session(blank())
  const ops=place(entries,['a','b'].map((id,i)=>({id,key:items[0].key,at:[3*i,0,0]})))
  const first=s.propose([...plan(s.world,entries).ops,...ops])
  const original=s.approve(first.id)
  const moved=s.propose([{op:'replace',node:{...original.nodes[0],rotation:[0,60,0]}}])
  assert.deepEqual(moved.diff.modified,['a'])
  assert.deepEqual(moved.world.nodes[1],original.nodes[1])
  s.discard(moved.id)
  s.approve(s.propose([{op:'lock',id:'a',value:true}]).id)
  assert.throws(()=>s.propose([{op:'delete',id:'a'}]))
})

test('renaming, moving and rescaling never decides which meshes allow passage',()=>{
  const source=entries.find(e=>e.part.portal)!
  const coded={...source,part:{...source.part,pack:'set4',name:'A',key:'a',tags:[]}}
  const wall=entries.find(e=>!e.part.portal&&e.part.seam==='x'&&e.part.size[1]===3)!
  const blocker={...wall,part:{...wall.part,name:source.part.name,key:'b',tags:source.part.tags}}
  const all=[coded,blocker]
  const s=new Session(blank()),c=Math.cos(.63),d=Math.sin(.63)
  for(const entry of all)for(const scale of [.6,1.35]){
    const op=place(all,[{key:entry.part.key,id:'obj',at:[-8,0,11],yaw:.63*180/Math.PI}])[0]
    assert.ok(op.op==='insert')
    op.node.scale=[scale,scale,scale]
    const preview=s.propose([...plan(s.world,all).ops,op])
    const site=withOpenings(compile(preview.world),all.map(e=>e.part))
    const [x,,z]=walk(site,[-8+d,0,11+c],-2*d,-2*c,.25,.21,{height:1.8})
    assert.equal(Math.hypot(x+8+d,z-11+c)<.001,entry===coded&&scale===1.35)
    s.discard(preview.id)
  }
})
