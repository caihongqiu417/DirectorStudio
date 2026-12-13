import {readFileSync,writeFileSync} from 'node:fs'
import {unzipSync,strFromU8} from 'fflate'
import assert from 'node:assert/strict'
import {blank,makeId,nodeSchema,rotate,inside,bounds,deg,dist,edgeDistance,polygonArea} from '../../sdk/index.ts'
import {hasDoorFrame} from '../../sdk/structure.ts'
import {Desk,suggest,coverBuilding,cover,checkDoors} from './blocks.ts'
import {standard,owner} from './roof.ts'
import {worldPoints,add} from '../../sdk/assembly-query.ts'
import {Group,Raycaster,Vector3,Mesh} from 'three'
import {primitive} from '../../renderer/routes.ts'
import {Palette,TextureBank} from '../../renderer/kit.ts'
import {building} from '../../renderer/architecture.ts'
import {resolve} from 'node:path'
const base=resolve(process.env.MAP_DIST,'..')
const types=['hip','gable','flat']
const polar=(n,r,s=r)=>Array.from({length:n},(_,i)=>[(i%2?r:s)*Math.cos(i*2*Math.PI/n),(i%2?r:s)*Math.sin(i*2*Math.PI/n)])
const shapes={
 'triangle':[[-8,4],[8,4],[0,-6]],
 'T':[[-8,-6],[8,-6],[8,-1],[2,-1],[2,6],[-2,6],[-2,-1],[-8,-1]],
 'H':[[-8,-6],[-4,-6],[-4,-2],[4,-2],[4,-6],[8,-6],[8,6],[4,6],[4,2],[-4,2],[-4,6],[-8,6]],
 'cross':[[-2,-8],[2,-8],[2,-2],[8,-2],[8,2],[2,2],[2,8],[-2,8],[-2,2],[-8,2],[-8,-2],[-2,-2]],
 'octagon':polar(8,6),'round24':polar(24,9),'star':polar(10,5,9),
 'long':[[-18,-1.6],[18,-1.6],[18,1.6],[-18,1.6]],
 'narrowNotch':[[-7,5],[-.45,5],[-.45,-1],[.45,-1],[.45,5],[7,5],[7,-5],[-7,-5]],
 'oblique':[[-6,6],[1,5],[4,0],[7,3],[9,-4],[-3,-4],[-7,-1]],
 'saw':[[-8,5],[-8,-5],[-4,-1],[0,-5],[4,-1],[8,-5],[8,5]]
}
const tests=[],native=[],existing=[]
function probe(desk,id,truth){
 const snap=desk.preview,world=snap.site.world
 const pal=new Palette(world,new TextureBank()),group=new Group()
 for(const n of world.nodes)if(owner(n)===id&&n.id.startsWith(id+'_roof_face')){
   const g=primitive(n.body,pal);g.position.fromArray(n.position);g.scale.fromArray(n.scale)
   g.rotation.set(0,n.rotation[1]*deg,n.rotation[2]*deg,'YXZ');group.add(g)
 }
 group.updateMatrixWorld(true)
 const pts=worldPoints(snap.manifest.recipes.find(x=>x.id===id))
 const {left,top,width,depth}=bounds(pts)
 let count=0,missed=0
 for(let i=0;i<23;i++)for(let j=0;j<23;j++){
   const q=[left+width*(i+.42)/23,top+depth*(j+.57)/23]; if(!inside(q,pts))continue
   count++
   if(!new Raycaster(new Vector3(q[0],120,q[1]),new Vector3(0,-1,0)).intersectObject(group,true).length)missed++
 }
 const doors=checkDoors(snap,id)
 const result={corners:pts.length,areaRatio:+(polygonArea(pts)/polygonArea(truth)).toFixed(4),panels:group.children.length,count,missed,doors:doors.length}
 group.traverse(o=>{if(o instanceof Mesh)o.geometry.dispose()});pal.dispose()
 assert(count>0&&missed===0&&doors.length&&doors.every(x=>x.test.pass),JSON.stringify(result))
 return result
}
for(const [name,loop] of Object.entries(shapes))for(const flip of [false,true]){
 const pts=flip?loop.map(([x,z])=>add([9,-10],rotate([-x*.8,z*.8],33))).reverse():loop
 const desk=new Desk(blank())
 let d
 try{d=suggest(desk.original.site,[[...pts,pts[0]]],flip?.016:.02).options.find(o=>o.roof);assert(d,'无留门候选')}
 catch(e){for(const kind of types)tests.push({name,flip,kind,error:e.message});continue}
 for(const kind of types){
  const result={name,flip,kind,fit:d.detail};tests.push(result)
  for(const eave of [d.roof.eave]){
   try{
    const preview=desk.stage({...d,roof:{...standard,kind,eave}})
    assert.equal(desk.session.world.nodes.length,0)
    Object.assign(result,probe(desk,d.id,pts),{eave})
    desk.session.discard(preview.id);break
   }catch(e){result.errors??=[];result.errors.push(e.message.slice(0,190));if(desk.session.preview)desk.session.discard(desk.session.preview.id)}
  }
 }
 console.log(name,flip,tests.slice(-3).map(x=>x.eave??'X').join(','))
}
function checkNative(world,n,manifest){
 const desk=new Desk(world,manifest), b=n.body
 const out={id:n.id,frame:b.frame,floors:b.floors,entry:b.entry,original:b.roof,passed:[]}
 for(const kind of types){
  if(kind===b.roof)continue
  const before=desk.book.save()
  try{
   const prop=desk.stage(coverBuilding(desk.original.site,n,kind))
   assert.deepEqual(before.world,desk.session.world)
   const t=desk.preview.site.world.nodes.find(v=>v.id===n.id)
   assert.deepEqual(t,{...n,body:{...b,roof:kind}})
   const doors=checkDoors(desk.preview,n.id)
   assert.equal(doors.length,b.entry==='closed'?0:b.entry==='front'?1:2)
   assert(doors.every(x=>x.test.pass))
   const pal=new Palette(world,new TextureBank())
   const g=building(t.body,pal,t.name,t.id);g.updateMatrixWorld(true)
   let triangles=0
   g.traverse(o=>{if(o instanceof Mesh){triangles+=(o.geometry.index?.count??o.geometry.attributes.position.count)/3;o.geometry.dispose()}});pal.dispose();assert(triangles>0)
   desk.session.approve(prop.id)
   assert.deepEqual(desk.book.save().world.nodes.filter(m=>m.id!==n.id),before.world.nodes.filter(m=>m.id!==n.id))
   desk.session.approve(desk.session.undo().id)
   assert.deepEqual(before,desk.book.save())
   out.passed.push({kind,triangles,doors:doors.length})
  }catch(e){out.error=e.message.slice(0,160);break}
 }
 return out
}
for(const frame of ['timber','arch','beam','glass','colonnade','ruin','portal'])for(const floors of [1,5]){
 const w=blank(),n=nodeSchema.parse({id:makeId('main'),name:'range',position:[5,0,-4],rotation:[0,31,0],body:{kind:'building',width:11,depth:7,frame,entry:hasDoorFrame(frame)?'through':'closed',roof:'open',floors,stepped:floors===5?.42:0}})
 w.nodes.push(n)
 try{native.push(checkNative(w,n))}catch(e){native.push({frame,floors,error:e.message.slice(0,160)})}
}
for(const file of ['grove','mountain','roundtrip']){
 try{
   const z=unzipSync(readFileSync(base+'/../workshop/'+file+'.zaojing'))
   const w=JSON.parse(strFromU8(z['world.json'])),m=z['assemblies.json']&&JSON.parse(strFromU8(z['assemblies.json']))
   const n=w.nodes.find(x=>x.body.kind==='building')
   const original=checkNative(w,n,m)
   const copy=structuredClone(w),b=copy.nodes.find(x=>x.id===n.id)
   b.locked=false
   existing.push({file,lockedCheck:original.error,...checkNative(copy,b,m)})
 }catch(e){existing.push({file,error:e.message.slice(0,160)})}
}
const courtyard=[]
for(const reverse of [false,true])for(const flip of [false,true]){
 const o=polar(4,10),i=polar(4,4)
 const rows=[o,i].map(pts=>[...pts,pts[0]].map(([x,z])=>flip?add([10,5],rotate([-x*.85,z*.85],27)):[x,z]))
 const d=new Desk(blank())
 const c=suggest(d.original.site,reverse?rows.reverse():rows)
 assert.equal(c.options.length,3)
 for(const option of c.options){
   d.stage(option)
   assert.equal(d.session.world.nodes.length,0)
   const doors=checkDoors(d.preview,option.id)
   assert.equal(doors.length,option.roof.holes?2:1)
   assert(doors.every(x=>x.test.pass))
   courtyard.push({reverse,flip,title:option.title,doors:doors.length})
 }
 d.session.discard(d.session.preview.id)
}
const summary={total:tests.length,normal:tests.filter(t=>t.eave===.38).length,short:tests.filter(t=>t.eave<.38).length,failed:tests.filter(t=>t.eave===undefined).length,native:native.reduce((v,n)=>v+(n.passed?.length??0),0),existing:existing.reduce((v,n)=>v+(n.passed?.length??0),0),courtyard}
writeFileSync(process.argv[2]??base+'/ranges-now.json',JSON.stringify({summary,shapes,tests,native,existing},null,2))
console.log(tests.filter(t=>!t.count).map(t=>[t.name,t.flip,t.kind,t.error??t.errors]))
assert.equal(summary.failed,0)
assert.equal(summary.native,42)
if(existing.every(e=>e.id))assert.equal(summary.existing,9)
console.log(summary,[...native,...existing].filter(n=>n.error).map(n=>[n.frame,n.floors,n.error]),tests.filter(t=>t.name==='round24'&&t.kind==='hip'))
