import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {strFromU8,strToU8,unzipSync,zipSync} from 'fflate'
import {blank,bounds,deg,edgeDistance,inside,rotate,type XZ} from '../../sdk/index.js'
import {AssemblyBook,buildAssembly,compileAssembly,throughDoor,worldPoints} from '../../sdk/assembly-query.js'
import {Group,Mesh,Raycaster,Vector3} from 'three'
import {Palette,TextureBank} from '../../renderer/kit.js'
import {primitive} from '../../renderer/routes.js'
import {curveFaces,makeCurve,spireCount,type CurveRoof} from './curve.js'
import {smoothCurve} from './curve-smooth.js'

const outlines:Record<string,XZ[]>={
  U:[[-7,4],[-2,4],[-2,-1],[2,-1],[2,4],[7,4],[7,-5],[-7,-5]],
  H:[[-8,-6],[-4,-6],[-4,-2],[4,-2],[4,-6],[8,-6],[8,6],[4,6],[4,2],[-4,2],[-4,6],[-8,6]],
  comb:[[-8,6],[-4,6],[-4,-1],[-2,-1],[-2,6],[2,6],[2,-1],[4,-1],[4,6],[8,6],[8,-6],[-8,-6]],
  rect:[[-6,4],[6,4],[6,-4],[-6,-4]],
  octagon:Array.from({length:8},(_,i)=>[6*Math.cos(i*Math.PI/4),5*Math.sin(i*Math.PI/4)]),
}
let seed=3033
const sample=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
const measurements=[]
let rays=0,totalDoors=0,sections=0,maxGap=0
for(const [name,outline] of Object.entries(outlines))for(const kind of ['spire','dome','swept','vault'] as const){
  const repeats=kind==='spire'?6:2
  let expected=-1
  for(let i=0;i<repeats;i++){
    const yaw=i?(sample()-.5)*300:0
    const mirror=i===1||i===4||i===5
    const scale=i?.8+sample()*.6:1
    const jitter=i>3?.026:0
    const turn=i?Math.floor(sample()*outline.length):0
    const pts=outline.slice(turn).concat(outline.slice(0,turn)).map(([x,z]):XZ=>[
      (x+jitter*(sample()-.5))*scale*(mirror?-1:1),(z+jitter*(sample()-.5))*scale])
    if(i===2||i===3||i===4)pts.reverse()
    const points=pts.map(p=>rotate(p,yaw))
    const site=blank(),book=new AssemblyBook(site)
    const edge=points.findIndex(([x,z],j)=>Math.hypot(x-points[(j+1)%points.length][0],z-points[(j+1)%points.length][1])>3.2)
    const assembly=buildAssembly(compileAssembly(book),
      {points,closed:true,origin:i?[sample()*12,0,-6]:[0,0,0],yaw:i?-24:0},
      {kind:'wall',roof:false,thickness:.24*scale,height:3.2,openings:[{edge:'p'+edge,t:.5,width:1.45,height:2.3}]})
    const spec:CurveRoof={kind,pitch:34,eave:.38*scale,surface:'terracotta',openCeiling:true}
    const r=assembly.recipe,ns=makeCurve(r,spec,site.terrain.span)
    const spires=spireCount(ns,r.id)
    if(i===0)expected=spires
    assert.equal(spires,expected,name+' peak count')
    const q=book.stage({...assembly,ops:[...assembly.ops,...ns.map(node=>({op:'insert' as const,node}))]},'挑空')
    assert.equal(book.session.world.nodes.length,0)
    book.session.approve(q.id)
    const data=book.save()
    data.manifest.loose.push(...ns.map(n=>({id:n.id,walkable:false,overhead:true})))
    const bytes=zipSync({'world.json':strToU8(JSON.stringify(data.world)),'assemblies.json':strToU8(JSON.stringify(data.manifest))})
    if(process.argv[2]&&!i)writeFileSync(join(process.argv[2],name+'-'+kind+'.zaojing'),bytes)
    const doc=unzipSync(bytes)
    const saved=compileAssembly(new AssemblyBook(JSON.parse(strFromU8(doc['world.json'])),JSON.parse(strFromU8(doc['assemblies.json']))))
    assert.equal(spireCount(saved.world.nodes,r.id),spires)
    for(const door of assembly.passages){assert(throughDoor(saved,door,r.parameters.thickness));totalDoors++}
    const group=new Group(),pal=new Palette(saved.world,new TextureBank())
    const peaks:Vector3[]=[]
    for(const n of saved.world.nodes){
      if(!n.id.startsWith(r.id+'_roof_'))continue
      assert(n.body.kind==='shape')
      const obj=primitive(n.body,pal)
      obj.rotation.set(0,n.rotation[1]*deg,n.rotation[2]*deg,'YXZ')
      obj.position.fromArray(n.position)
      obj.traverse(m=>m.userData.id=n.id)
      group.add(obj)
    }
    group.updateMatrixWorld(true)
    smoothCurve(group)
    group.traverse(obj=>{
      if(!(obj instanceof Mesh)||!obj.userData.id.includes('_roof_facespire_peak'))return
      const vertices=obj.geometry.attributes.position
      const peak=new Vector3(0,-1,0)
      for(let i=0;i<vertices.count;i++){
        const v=new Vector3().fromBufferAttribute(vertices,i).applyMatrix4(obj.matrixWorld)
        if(v.y>peak.y)peak.copy(v)
      }
      assert(!peaks.some(v=>v.distanceTo(peak)<.01))
      peaks.push(peak)
    })
    assert.equal(peaks.length,spires)
    const path=worldPoints(r),{left,top,width,depth}=bounds(path)
    const up=new Vector3(0,1,0),down=new Vector3(0,-1,0)
    let count=0,ceiling=0
    for(let u=0;u<16;u++)for(let v=0;v<16;v++){
      const at:XZ=[left+(u+.41)*width/16,top+(v+.34)*depth/16]
      if(!inside(at,path)||edgeDistance(at,path)<.46)continue
      const [x,z]=at
      const inner=new Raycaster(new Vector3(x,1.6,z),up).intersectObject(group,true)[0]
      const outer=new Raycaster(new Vector3(x,100,z),down).intersectObject(group,true)[0]
      assert(inner&&outer,'覆盖缺口 '+name+' '+kind+' '+i)
      assert(inner.point.y>=3.1&&outer.point.y>inner.point.y)
      const space=saved.ground.walkSpace(at,0,.48)
      const delta=Math.abs(space.ceiling-inner.point.y)
      assert(delta<.001,'实物与净空不符 '+name+' '+kind+' '+i+' '+delta)
      maxGap=Math.max(delta,maxGap)
      ceiling=Math.max(ceiling,inner.point.y)
      count++
    }
    assert(count>12&&ceiling>3.4)
    // Check oblique rays aimed at the wall head from inside the building,
    // above door height, to catch a hole between infill and pitched lining.
    for(const [j,a] of path.entries()){
      const b=path[(j+1)%path.length],p=new Vector3((a[0]+b[0])/2,0,(a[1]+b[1])/2)
      const into=new Vector3(a[1]-b[1],0,b[0]-a[0]).normalize()
      if(!inside([p.x+into.x*.6,p.z+into.z*.6],path))into.negate()
      for(const height of [3.26,3.38,3.61,3.9,4.3]){
        const from=p.clone().addScaledVector(into,.75).setY(2.86)
        const aim=p.clone().addScaledVector(into,-.12*scale).setY(height)
        const hit=new Raycaster(from,aim.sub(from).normalize()).intersectObject(group,true)[0]
        assert(hit,name+' '+kind+' 檐下漏光 '+j+' '+height)
        sections++
      }
    }
    group.traverse(o=>{if(o instanceof Mesh)o.geometry.dispose()})
    pal.dispose()
    book.session.approve(book.session.undo().id)
    assert.equal(book.session.world.nodes.length,0)
    rays+=count
    measurements.push({name,kind,i,yaw,mirror,scale,jitter,spires,peaks:peaks.map(v=>v.toArray()),count,ceiling,nodes:ns.length})
  }
}
let repeatability=0
seed=117
for(const [shape,count] of [['U',3],['H',3],['comb',4]] as const){
  const outline=outlines[shape]
  for(let i=0;i<100;i++){
    const yaw=sample()*300,start=i%outline.length
    const path=outline.slice(start).concat(outline.slice(0,start)).map(([x,z])=>
      rotate([x+(sample()-.5)*.026,z+(sample()-.5)*.026],yaw))
    if(i%2)path.reverse()
    const result=curveFaces(path,{kind:'spire',pitch:36,eave:.38,surface:'slate'})
    assert.equal(result.spires,count)
    repeatability++
  }
}
console.log(JSON.stringify({cases:measurements.length,rays,sections,totalDoors,maxGap,repeatability,measurements},null,2))
