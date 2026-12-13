import {strict as assert} from 'node:assert'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {unzipSync,strFromU8} from 'fflate'
import {Group,Mesh,Raycaster,Vector3} from 'three'
import {primitive} from '../../renderer/routes.js'
import {Palette,TextureBank} from '../../renderer/kit.js'
import {AssemblyBook,add,compileAssembly,worldPoints,type Recipe} from '../../sdk/assembly-query.js'
import {blank,bounds,deg,edgeDistance,inside,rotate,type World,type XZ} from '../../sdk/index.js'
import {Desk,checkDoors,cover,findPart,resize,suggest} from './blocks.js'
import {owner,roofOf,standard} from './roof.js'

function probe(desk:Desk,id:string){
  const {world,manifest}=desk.book.save()
  const publicView=compileAssembly(new AssemblyBook(world,manifest))
  const r=manifest.recipes.find(r=>r.id===id)!
  const spec=roofOf(world,id)!
  const roof=world.nodes.filter(n=>owner(n)===id)
  const group=new Group(),pal=new Palette(world,new TextureBank())
  for(const n of roof){
    assert(manifest.loose.some(o=>o.id===n.id&&o.overhead))
    assert.equal(findPart(desk.original,n.id)?.id,id)
    if(!n.id.startsWith(id+'_roof_face'))continue
    assert(n.body.kind==='shape')
    const piece=primitive(n.body,pal)
    piece.position.fromArray(n.position);piece.scale.fromArray(n.scale)
    piece.rotation.set(0,n.rotation[1]*deg,n.rotation[2]*deg,'YXZ')
    group.add(piece)
  }
  group.updateMatrixWorld(true)
  const pts=worldPoints(r),{left,top,width,depth}=bounds(pts),start=r.sketch.origin[1]+r.parameters.lift
  const height=r.parameters.height*r.parameters.levels
  const dir=new Vector3(0,-1,0)
  let samples=0,misses=0,exterior=0,leaks=0,low=Infinity,peak=0
  // Cast down only against visible pitch triangles. The ceiling, walls
  // and trim must not hide missing portions of the top surface.
  for(let i=0;i<41;i++)for(let j=0;j<41;j++){
    const q:XZ=[left+width*(i+.47)/41,top+depth*(j+.53)/41]
    const inRoom=inside(q,pts)
    if(!inRoom&&edgeDistance(q,pts)<2.1*(spec.eave+r.parameters.thickness/2))continue
    const ray=new Raycaster(new Vector3(q[0],start+height+120,q[1]),dir)
    const hit=ray.intersectObject(group,true)[0]
    if(!inRoom){exterior++;if(hit)leaks++;continue}
    samples++
    if(!hit){misses++;continue}
    const y=hit.point.y-start-height
    low=Math.min(low,y);peak=Math.max(peak,y)
    if(edgeDistance(q,pts)>.55){
      const space=publicView.ground.walkSpace(q,start,.48)
      assert(Math.abs(space.ceiling-(start+height-.012))<.001,'缺少顶板净空')
    }
  }
  assert(samples>100&&misses===0&&leaks===0)
  assert(spec.kind==='flat'?peak-low<.001:peak-low>.18)
  assert(checkDoors(desk.original,id).every(d=>d.test.pass))
  group.traverse(o=>{if(o instanceof Mesh)o.geometry.dispose()});pal.dispose()
  return {spec,parts:roof.length,panels:group.children.length,samples,misses,exterior,leaks,low,peak}
}
const loops:XZ[][]=[
  [[-5,3],[5,3],[5,-3],[-5,-3]],
  [[-6,4],[5,4],[5,0],[-1,0],[-1,-4],[-6,-4]],
  [[-7,4],[-2,4],[-2,-1],[2,-1],[2,4],[7,4],[7,-5],[-7,-5]],
  [[-6,3],[4,3],[5,-1],[1,-4],[-4,-3]],
]
const outputs=[]
for(const [i,loop] of loops.entries())for(const [k,angle,x,z] of [[1,0,0,0],[-.82,37,-11,9]]){
  const pts=loop.map(([u,v])=>add([x,z],rotate([u*k,v*Math.abs(k)],angle)))
  const desk=new Desk(blank())
  const d=suggest(desk.original.site,[[...pts,pts[0]]]).options[0]
  assert(d.roof)
  desk.session.approve(desk.stage(d).id)
  const part=()=>findPart(desk.original,d.id)! as Recipe
  outputs.push({i,k,...probe(desk,d.id)})
  for(const kind of ['gable','flat'] as const){
    const original=desk.session.world
    const draft=desk.stage(cover(part(),{...standard,kind}))
    assert.equal(desk.session.world,original)
    desk.session.approve(draft.id)
    outputs.push({i,k,...probe(desk,d.id)})
  }
  const withRoof=desk.book.save()
  desk.session.approve(desk.stage(cover(part(),null)).id)
  assert(!desk.session.world.nodes.some(owner))
  desk.session.approve(desk.session.undo().id)
  assert.deepEqual(desk.book.save(),withRoof)
  const locked=structuredClone(withRoof.world)
  locked.nodes.find(n=>owner(n))!.locked=true
  const blocked=new Desk(locked,withRoof.manifest)
  assert.throws(()=>blocked.stage(cover(part(),null)))
  assert.deepEqual(blocked.session.world,locked)
}
const archives=[]
if(process.argv[2])for(const file of ['original','grown','beside','repaired','gable','flat']){
  const zip=unzipSync(readFileSync(join(process.argv[2],file+'.zaojing')))
  const world:World=JSON.parse(strFromU8(zip['world.json']))
  const manifest=JSON.parse(strFromU8(zip['assemblies.json']))
  const desk=new Desk(world,manifest)
  const r=desk.book.recipes[0]
  archives.push({file,...probe(desk,r.id)})
  if(file==='repaired'){
    desk.session.approve(desk.stage(resize(desk.original.site,r,5.2)).id)
    archives.push({file:'resize after reopen',...probe(desk,r.id)})
  }
}
const summary={cases:outputs.length,samples:outputs.reduce((sum,q)=>sum+q.samples,0),
  exterior:outputs.reduce((sum,q)=>sum+q.exterior,0),archives}
console.log(JSON.stringify({summary,outputs},null,2))
