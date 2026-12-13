import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Texture,TextureLoader} from 'three'
import {blank,compile,hash,interpret,nodeSchema,readWorld,Session,settle,
  type PlacementSize,type Stroke,type World} from '../sdk/index.js'
import type {Viewport} from '../renderer/viewport.js'

const area:Stroke={tool:'loop',points:[[-5,-4],[5,-4],[5,4],[-5,4]],radius:1}
const selection=(id:string)=>({ids:[id],stroke:{...area,surface:{ids:[id],samples:[]}}})
const patch=(variant?:number)=>nodeSchema.parse({id:'row',name:'道具',body:{
  kind:'scatter',area:area.points,assets:['pipes'],spacing:.25,density:800,
  ...(variant===undefined?{}:{variant}),
}})

test('omitted variant retains legacy spacing, random sequence and extraction reservations',()=>{
  const doc=readWorld({...blank(),nodes:[patch()]})
  assert.ok(!('variant' in doc.nodes[0].body))
  const old=compile(doc).objects
  assert.ok(old.length>100)
  for(const n of old)assert.ok(n.body.kind==='prop'&&n.body.variant===hash(n.id)%3)
  const hidden=readWorld({...doc,nodes:[{...patch(),body:{...patch().body,excluded:[old[3].sample]}}]})
  assert.deepEqual(compile(hidden).objects,old.filter((_,i)=>i!==3))
  assert.deepEqual(compile(readWorld(JSON.parse(JSON.stringify(doc)))).objects,old)
})

test('fixed variants maintain measured spacing through save, undo, and reload',()=>{
  const s=new Session(blank())
  const make=(variant:number)=>s.propose([{op:'insert',node:patch(variant)}])
  const narrow=make(0),thin=compile(narrow.world)
  assert.ok(thin.objects.every(n=>n.body.kind==='prop'&&n.body.variant===0))
  s.discard(narrow.id)
  const wide=make(1)
  const accepted=s.approve(wide.id),site=compile(readWorld(JSON.parse(JSON.stringify(accepted))))
  assert.ok(site.objects.length>2&&site.objects.length<thin.objects.length)
  assert.ok(site.objects.every(n=>n.body.kind==='prop'&&n.body.variant===1))
  for(const [i,a] of site.obstacles.entries())for(const b of site.obstacles.slice(i+1)){
    const distance=Math.hypot(a.center[0]-b.center[0],a.center[1]-b.center[1])
    assert.ok(distance>=Math.hypot(...a.half)+Math.hypot(...b.half))
  }
  assert.equal(s.approve(s.undo().id).nodes.length,0)
  assert.deepEqual(s.approve(s.redo().id),accepted)
})

test('mixed, missing, or grove variants cannot silently switch models',()=>{
  const node=patch(2)
  for(const override of [{assets:['pipes','books']},{variant:3},{assets:['desk']},{grove:{}}]){
    const invalid=nodeSchema.parse({...node,visible:false,body:{...node.body,...override}})
    const doc={...blank(),nodes:[invalid]}
    assert.throws(()=>readWorld(doc),/变体/)
    assert.throws(()=>compile(doc),/变体/)
  }
  const s=new Session({...blank(),nodes:[node]})
  const ops=interpret(compile(s.world),{summary:'换模型',actions:[{action:'edit',asset:'bowl',target:'selection'}]},
    {selection:{ids:[node.id]}})
  assert.ok(!('variant' in s.propose(ops).world.nodes[0].body))
})

// No browser or GPU. Avoid the tree package's eager texture requests during
// module import. Exercise actual hand, stroke and SDK proposal handling.
test('catalogue click, supported placement and surface replacement retain the chosen geometry',async t=>{
  const loader=t.mock.method(TextureLoader.prototype,'load',()=>new Texture())
  const {Workspace}=await import('../app/workspace.js')
  loader.mock.restore()
  const work=new Workspace()
  work.notice=()=>{}
  let size:PlacementSize|undefined
  function load(doc:World){
    work.session=new Session(doc)
    const site=compile(work.session.world)
    work.view={active:{site},support:(hit:Parameters<Viewport['support']>[0],s:PlacementSize)=>{
      size=s
      return settle(site,hit,s,([x,z])=>({id:'desk',point:[x,.78,z],normal:[0,1,0]}))
    }} as unknown as Viewport
    work.selection={ids:[]}
  }
  work.stage=(ops,label)=>{
    work.session.propose(typeof ops==='function'?ops():ops,label)
    return Promise.resolve()
  }
  const desk=nodeSchema.parse({id:'desk',name:'台面',body:{kind:'prop',asset:'desk'}})
  load({...blank(),nodes:[desk]})
  work.useAsset(work.items.get('books')!,19)
  work.place({point:[0,.78,0],id:'desk'})
  assert.equal(size?.variant,19)
  assert.equal(work.session.world.nodes.length,1)
  const draft=work.preview!,book=draft.world.nodes[1]
  assert.equal(book.rest,'desk')
  assert.ok(book.body.kind==='prop'&&book.body.variant===19)
  load(work.session.approve(draft.id))
  work.selection=selection(book.id)
  work.useAsset(work.items.get('condenser')!,1)
  const changed=work.preview!.world
  assert.deepEqual(changed.nodes[0],desk)
  assert.ok(changed.nodes[1].body.kind==='prop'&&changed.nodes[1].body.variant===1)
  assert.ok(Math.abs(compile(changed).obstacles.find(o=>o.id===book.id)!.low-.78)<1e-8)
  load(blank())
  const books=work.items.get('books')!
  work.selection={ids:[],stroke:area}
  work.useAsset(books,19)
  const field=work.preview!.world,instances=compile(field).objects
  assert.ok(instances.length>2&&instances.every(n=>n.body.kind==='prop'&&n.body.variant===19))
  load(field)
  work.selection=selection(instances[0].id)
  work.useAsset(books,0)
  const result=work.preview!.world
  const source=result.nodes[0].body,added=result.nodes[1].body
  assert.ok(source.kind==='scatter'&&source.variant===19)
  assert.deepEqual(source.excluded,[instances[0].sample])
  assert.ok(added.kind==='prop'&&added.variant===0)
  assert.deepEqual(compile(result).objects.filter(n=>n.sample!==undefined),instances.slice(1))
})
