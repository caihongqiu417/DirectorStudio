import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {strFromU8,strToU8,unzipSync,zipSync} from 'fflate'
import {Group,Mesh,Raycaster,Vector3} from 'three'
import {primitive} from '../../renderer/routes.js'
import {Palette,TextureBank} from '../../renderer/kit.js'
import {buildAssembly,place,worldPoints,type Recipe} from '../../sdk/assembly-query.js'
import {blank,bounds,deg,edgeDistance,inside,polygonArea,readWorld,rect,rotate,type Node,type XZ} from '../../sdk/index.js'
import {Desk,checkDoors,cover,testDoor} from './blocks.js'
import {makeMass,type Mass} from './mass.js'
import {courtDoors} from './court.js'
import {standard,owner,roofOf,type Roof} from './roof.js'

const world=blank()
const base=rect([0,0],18,12)
const layer=(points:XZ[],height=5,kind:Mass['kind']='hip'):Mass=>({points,height,kind})
const samples=[
  [layer(rect([0,0],8,6))],
  [layer(rect([-2,0],4,5),4.1,'flat'),layer(rect([2,0],4,5),6,'gable')],
  [layer(rect([0,0],3,3),4.5),layer(rect([0,0],12,9),5,'flat')],
  [layer([[-7,-3],[-1,-3],[-1,-1],[-4,-1],[-4,4],[-7,4]],5),layer(rect([3,0],4,6).map(p=>rotate(p,14)),6,'gable')],
  [layer([[-7,3],[5,4],[7,-2],[4,-4],[-5,-3]],6,'hip'),layer(rect([1,0],5,4),4,'flat'),layer(rect([1,0],2,2),3,'gable')]
]
function render(nodes:Node[],id:string,recipe:Recipe,masses:Mass[],holes:XZ[][]=[]){
  const pal=new Palette(world,new TextureBank()),root=new Group()
  for(const n of nodes){
    assert(n.id.startsWith(id+'_roof_'))
    assert(n.body.kind==='shape')
    if(n.body.area)assert(polygonArea(n.body.area)>=.0001,n.id)
    if(!n.id.startsWith(id+'_roof_face'))continue
    const g=primitive(n.body,pal)
    g.position.fromArray(n.position);g.scale.fromArray(n.scale)
    g.rotation.set(0,n.rotation[1]*deg,n.rotation[2]*deg,'YXZ')
    g.name=n.id
    root.add(g)
  }
  root.updateMatrixWorld(true)
  const pts=recipe.sketch.points,{left,top,width,depth}=bounds(pts)
  let tested=0,insideTower=0,openSky=0
  const down=new Vector3(0,-1,0)
  for(let i=0;i<24;i++)for(let j=0;j<20;j++){
    const p:XZ=[left+width*(i+.27)/24,top+depth*(j+.53)/20]
    if(!inside(p,pts)||masses.some(m=>edgeDistance(p,m.points)<.14))continue
    const [x,z]=place(recipe.sketch,p)
    const ray=new Raycaster(new Vector3(x,200,z),down)
    const hits=root.children.filter(child=>ray.intersectObject(child,true).length)
    const court=holes.find(h=>inside(p,h))
    if(court){
      if(edgeDistance(p,court)>.68){
        assert(!hits.length,'内院上空被挡住 '+p)
        openSky++
      }
      continue
    }
    assert(hits.length>0,'屋面缺失 '+p)
    const here=masses.map((m,k)=>({...m,index:k+1})).filter(m=>inside(p,m.points)).sort((a,b)=>polygonArea(a.points)-polygonArea(b.points))
    if(here.length){
      // At least 14 cm away from a side, even the rolled prism underside
      // cannot be mistaken for an uncut lower roof.
      // An upper eave can project over the terrace. Only a lower/ancestor
      // face inside its child is a leak.
      const ids=hits.map(n=>Number(/_m(\d+)/.exec(n.name)?.[1]??0))
      assert(ids.includes(here[0].index)&&!ids.includes(0)&&here.slice(1).every(m=>!ids.includes(m.index)),
        p+' 下层屋面未裁掉 '+hits.map(n=>n.name))
      insideTower++
    }
    tested++
  }
  root.traverse(o=>{if(o instanceof Mesh)o.geometry.dispose()});pal.dispose()
  return {tested,insideTower,openSky}
}

function roundtrip(d:Desk,r:Recipe,spec:Roof,name:string){
  const saved=d.book.save()
  const archive=zipSync({'world.json':strToU8(JSON.stringify(saved.world)),
    'assemblies.json':strToU8(JSON.stringify(saved.manifest))})
  const files=unzipSync(archive)
  const reopened=readWorld(JSON.parse(strFromU8(files['world.json'])))
  const again=new Desk(reopened,JSON.parse(strFromU8(files['assemblies.json'])))
  // Signed zero is normalised by JSON. Compare the actual wire values.
  const wire=JSON.parse(JSON.stringify(saved))
  assert.deepEqual(again.book.save(),wire)
  assert.deepEqual(roofOf(reopened,r.id),JSON.parse(JSON.stringify(spec)))
  const changed=structuredClone(spec)
  changed.masses![0].height+=1
  again.session.approve(again.stage(cover(again.book.recipes[0],changed)).id)
  assert.deepEqual(roofOf(again.session.world,r.id),JSON.parse(JSON.stringify(changed)))
  again.session.approve(again.session.undo().id)
  assert.deepEqual(again.book.save(),wire)
  if(process.argv[2])writeFileSync(join(process.argv[2],name+'.zaojing'),archive)
  return again
}

const out=[],courts=[]
for(const [i,masses] of samples.entries())for(const transform of [false,true]){
  const scale=transform?.84:1
  const local=([x,z]:XZ):XZ=>[x*scale*(transform?-1:1),z*scale]
  const desk=new Desk(blank())
  const built=buildAssembly(desk.original.site,{points:base.map(local),origin:transform?[15,0,-11]:[0,0,0],yaw:transform?37:0,closed:true},
    {kind:'wall',height:3.2,thickness:.24,roof:false,openings:[{edge:'p2',t:.5,width:1.7,height:2.3}]})
  const r=built.recipe,id=r.id
  const layers=masses.map(m=>({...m,points:m.points.map(local)}))
  for(const kind of ['flat','hip','gable'] as const){
    const spec={...standard,kind,masses:layers}
    const nodes=makeMass(r,spec,200,layers)
    assert.deepEqual(nodes,makeMass(r,spec,200,layers))
    assert.equal(new Set(nodes.map(n=>n.id)).size,nodes.length)
    assert.equal(nodes.filter(n=>n.id.endsWith('_roof_base')).length,1)
    assert.equal(nodes.filter(n=>n.id.includes('_roof_tower')).length,layers.length)
    const coverage=render(nodes,id,r,layers)
    const d=new Desk(blank())
    const prop=d.stage({id,title:'加层',detail:'',value:built,points:worldPoints(r),closed:true,roof:spec})
    assert(!d.session.world.nodes.length)
    d.session.approve(prop.id)
    const saved=d.book.save(),again=new Desk(saved.world,saved.manifest)
    assert.deepEqual(again.book.save(),saved)
    assert.deepEqual(roofOf(saved.world,id),JSON.parse(JSON.stringify(spec)))
    if(!transform&&kind===(['hip','gable','flat','hip','flat'] as const)[i])
      roundtrip(d,r,spec,'layer-'+i)
    assert.equal(saved.world.nodes.filter(n=>owner(n)).length,nodes.length)
    const doors=checkDoors(again.original,id)
    assert(doors.length===1&&doors[0].test.pass)
    d.session.approve(d.session.undo().id)
    assert(!d.session.world.nodes.length)
    d.session.approve(d.session.redo().id)
    assert.deepEqual(d.book.save(),saved)
    out.push({i,transform,kind,nodes:nodes.length,...coverage})
  }
  assert.throws(()=>makeMass(r,standard,200,[layer(rect([10,0],4,4))]),/底层/)
  assert.throws(()=>makeMass(r,standard,200,[layer(rect([-1,0],4,4)),layer(rect([1,0],4,4))]),/重叠/)
  assert.throws(()=>makeMass(r,standard,200,[layer(rect([0,0],3,3),.7)]),/挡住/)
  if(i===0){
    const holes=[rect([0,0],4,6).map(local)]
    const wings=[layer(rect([-5,0],4,8).map(local),5,'flat'),layer(rect([5,1],4,5).map(local)),
      layer(rect([-5,0],2,4).map(local),4,'gable')]
    for(const kind of ['flat','hip','gable'] as const){
      const nodes=makeMass(r,{...standard,kind},200,wings,holes)
      const coverage=render(nodes,id,r,wings,holes)
      assert(coverage.openSky>0)
      const d=new Desk(blank())
      const spec={...standard,kind,masses:wings,holes}
      d.session.approve(d.stage({id,title:'加层带院',detail:'',value:built,points:worldPoints(r),closed:true,roof:spec}).id)
      const saved=d.book.save(),again=roundtrip(d,r,spec,'court-'+kind+(transform?'-flipped':''))
      const doors=courtDoors(saved.world.nodes,r.id)
      assert(doors.length===1&&testDoor(again.original.site,doors[0]).pass)
      assert(checkDoors(again.original,id).every(d=>d.test.pass))
      courts.push({kind,transform,...coverage})
    }
    assert.throws(()=>makeMass(r,standard,200,[layer(rect([0,0],1,1).map(local))],holes),/碰到了内院/)
    assert.throws(()=>makeMass(r,standard,200,[layer(rect([0,0],8,8).map(local))],holes),/碰到了内院/)
    assert.throws(()=>makeMass(r,standard,200,[layer(rect([3.05,0],2,4).map(local))],holes),/碰到了内院/)
  }
}
console.log(JSON.stringify({summary:{cases:out.length,samples:out.reduce((a,b)=>a+b.tested,0),
  insideTower:out.reduce((a,b)=>a+b.insideTower,0),largest:Math.max(...out.map(r=>r.nodes)),
  withCourt:courts.length,openSky:courts.reduce((a,b)=>a+b.openSky,0)},courts,out},null,2))
