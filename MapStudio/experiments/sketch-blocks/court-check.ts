import {strict as assert} from 'node:assert'
import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {Group,Mesh,Raycaster,Vector3} from 'three'
import {primitive} from '../../renderer/routes.js'
import {Palette,TextureBank} from '../../renderer/kit.js'
import {AssemblyBook,add,buildAssembly,compileAssembly,place} from '../../sdk/assembly-query.js'
import {blank,bounds,buildNavigation,compile,deg,edgeDistance,inside,rect,replayWalk,type XZ} from '../../sdk/index.js'
import {courtDoors,makeCourt} from './court.js'

const sets:{name:string,wall:XZ[],holes:XZ[][]}[]=[
  {name:'单院',wall:rect([0,0],16,13),holes:[rect([0,0],5,4)]},
  {name:'双院',wall:rect([0,0],22,14),holes:[rect([-5,1],5,5),rect([4,-1],4,4)]},
  {name:'凹形外墙',wall:[[-10,-8],[10,-8],[10,1],[3,1],[3,8],[-10,8]],
    holes:[[[-6,-4],[-1,-3],[0,1],[-4,3],[-7,0]]]},
  {name:'斜边双院',wall:[[-12,-6],[10,-9],[12,6],[4,8],[-10,8]],
    holes:[rect([-5,1],4,5),[[2,-3],[7,-4],[8,0],[5,3],[2,1]]]},
  {name:'折角内院',wall:rect([0,0],20,18),
    holes:[[[-5,-5],[5,-5],[5,0],[0,0],[0,5],[-5,5]]]}
]
const curves=process.argv.includes('--curved')
function run({name,wall,holes}:typeof sets[number],kind:string,flipped:boolean){
  const k=flipped?.84:1
  const map=(points:XZ[])=>points.map(([x,z]):XZ=>[flipped?-k*x:x,k*z])
  const outer=map(wall),inner=holes.map(h=>map(h).reverse())
  const openCeiling=curves&&flipped
  const world=blank(),input={kind,pitch:31,eave:.38,surface:'terracotta' as const,openCeiling}
  const result=buildAssembly(compile(world),{points:outer,closed:true,yaw:flipped?-33:0,origin:flipped?[12,0,-14]:[0,0,0]},
    {kind:'wall',height:3.2,thickness:.24,roof:false,openings:[{edge:'p0',t:.5,width:1.65,height:2.3}]})
  const {recipe:r}=result
  const nodes=makeCourt(r,input,world.terrain.span,inner)
  assert.deepEqual(nodes,makeCourt(r,input,world.terrain.span,inner))
  assert.equal(nodes.filter(n=>n.id===r.id+'_roof_base').length,1)
  assert.equal(nodes.length,new Set(nodes.map(n=>n.id)).size)
  const book=new AssemblyBook(world)
  book.session.approve(book.stage(result,'围墙').id)
  const before=book.save()
  const pending=book.stage(nodes.map(node=>({op:'insert',node})),'内院')
  assert.deepEqual(book.session.world,before.world)
  book.session.approve(pending.id)
  const saved=book.save()
  saved.manifest.loose.push(...nodes.map(n=>({id:n.id,walkable:false,overhead:!n.id.includes('_roof_courtwall')})))
  const site=compileAssembly(new AssemblyBook(saved.world,saved.manifest))
  book.session.approve(book.session.undo().id)
  assert.deepEqual(book.save(),before)
  const doors=courtDoors(saved.world.nodes,r.id)
  assert.equal(doors.length,holes.length)
  for(const door of [...doors,...result.passages.map(d=>({...d,run:1.12}))]){
    const {normal,point,run}=door
    const rules={mode:'links' as const,resolution:.08,height:1.75,radius:.28}
    const graph=buildNavigation(site,{worldId:site.world.id,
      markers:[{id:'a',at:add(point,normal,run)},{id:'b',at:add(point,normal,-run)}],
      links:[{id:'path',from:'a',to:'b',twoWay:true}]},rules)
    for(const [from,to] of [['a','b'],['b','a']]){
      const route=graph.route(from,to)
      assert(route,JSON.stringify(graph.rejections))
      assert((replayWalk(site,route,rules).maxError??Infinity)<1e-5)
    }
    assert(Math.abs(site.ground.walkSpace(point,0,.48).ceiling-door.height)<.001)
  }
  const pal=new Palette(saved.world,new TextureBank()),all=new Group()
  for(const n of nodes){
    assert(n.body.kind==='shape')
    const mesh=primitive(n.body,pal)
    mesh.position.fromArray(n.position)
    mesh.scale.fromArray(n.scale)
    mesh.rotation.set(0,n.rotation[1]*deg,n.rotation[2]*deg,'YXZ')
    mesh.name=n.id
    all.add(mesh)
  }
  all.updateMatrixWorld(true)
  const faces=all.children.filter(c=>c.name.includes('_roof_face'))
  const {left,top,width,depth}=bounds(outer)
  let clear=0,cover=0,wallSamples=0,underside=0,maxHeightError=0
  const resolution=curves?23:37
  for(let i=0;i<resolution;i++)for(let j=0;j<resolution;j++){
    const q:XZ=[left+width*(i+.37)/resolution,top+depth*(j+.29)/resolution]
    if(!inside(q,outer))continue
    const p=place(r.sketch,q),ray=new Raycaster(new Vector3(p[0],100,p[1]),new Vector3(0,-1,0))
    if(inner.some(v=>inside(q,v))){
      if(inner.some(v=>edgeDistance(q,v)<.78))continue
      assert.equal(ray.intersectObject(all,true).length,0,'院子上方有遮挡')
      assert.equal(site.ground.walkSpace(p,0,.48).ceiling,Infinity,'院子仍有顶板碰撞')
      clear++
    }else{
      assert(ray.intersectObjects(faces,true).length,'屋面缺失')
      cover++
      if([outer,...inner].every(v=>edgeDistance(q,v)>.65)){
        const {ceiling}=site.ground.walkSpace(p,0,.48)
        if(openCeiling){
          const hit=new Raycaster(new Vector3(p[0],1.6,p[1]),new Vector3(0,1,0)).intersectObjects(faces,true)[0]
          assert(hit&&ceiling>3.2,'室内吊顶没有打开')
          const error=Math.abs(hit.point.y-ceiling)
          maxHeightError=Math.max(maxHeightError,error)
          assert(error<.002,'房顶内侧的物理净高与可见底面不同 '+error+' m')
          underside++
        }else assert(Math.abs(ceiling-3.188)<.001)
        wallSamples++
      }
    }
  }
  assert(site.sections)
  const sides=site.sections.filter(s=>s.id.includes('_roof_courtwall'))
  assert(sides.length>0)
  for(const side of sides){
    assert(side.side)
    const [a,b]=side.side.outline
    const sample=site.ground.walkSpace([(a[0]+b[0])/2,(a[1]+b[1])/2],0,.48)
    assert(sample.ceiling<=side.side.low+.005)
  }
  all.traverse(obj=>{if(obj instanceof Mesh)obj.geometry.dispose()})
  pal.dispose()
  assert(clear>1&&cover>50&&wallSamples>1)
  return {name,kind,flipped,openCeiling,nodes:nodes.length,faces:faces.length,clear,cover,wallSamples,underside,maxHeightError,
    wallContacts:sides.length,bidirectionalDoors:doors.length+1}
}
const runs=[],errors=[]
if(curves)sets.push({name:'深凹双翼',wall:[[-12,-9],[12,-9],[12,9],[4,9],[4,0],[-4,0],[-4,9],[-12,9]],
  holes:[rect([-8,2],4),rect([8,2],4)]})
for(const set of sets)for(const kind of curves?['dome','vault','swept','spire']:['hip','gable','flat'])for(const flipped of [false,true]){
  try{runs.push(run(set,kind,flipped))}
  catch(e){
    errors.push({name:set.name,kind,flipped,reason:(e as Error).stack?.split('\n').slice(0,3)})
    console.error(errors.at(-1))
  }
}
const world=blank(),r=buildAssembly(compile(world),{points:rect([0,0],16,14),closed:true},{kind:'wall'}).recipe
for(const invalid of [
  [rect([8,0],5,4)],[rect([-2,0],5,4),rect([2,0],5,4)],
  [rect([0,0],7,6),rect([0,0],3,3)],[[[-2,-2],[2,2],[2,-2],[-2,2]] as XZ[]]
])assert.throws(()=>makeCourt(r,{kind:'flat',pitch:29,surface:'slate',eave:.38},120,invalid))
const totals={passed:runs.length,failed:errors.length,clear:runs.reduce((sum,t)=>sum+t.clear,0),
  cover:runs.reduce((sum,t)=>sum+t.cover,0),doors:runs.reduce((sum,t)=>sum+t.bidirectionalDoors,0),
  contacts:runs.reduce((sum,t)=>sum+t.wallContacts,0),invalidRejected:4,
  underside:runs.reduce((sum,t)=>sum+t.underside,0),maxHeightError:Math.max(...runs.map(t=>t.maxHeightError))}
console.log(totals)
if(process.argv[2])writeFileSync(join(process.argv[2],curves?'court-curves.json':'court-check.json'),JSON.stringify({totals,runs,errors},null,2))
assert.equal(errors.length,0)
