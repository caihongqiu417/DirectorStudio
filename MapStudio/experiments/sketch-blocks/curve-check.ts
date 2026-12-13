import assert from 'node:assert/strict'
import {blank,bounds,deg,dist,edgeDistance,inside,type XZ} from '../../sdk/index.js'
import {AssemblyBook,buildAssembly,compileAssembly,throughDoor,worldPoints} from '../../sdk/assembly-query.js'
import {Box3,Group,Mesh,Raycaster,Vector3} from 'three'
import {Palette,TextureBank} from '../../renderer/kit.js'
import {primitive} from '../../renderer/routes.js'
import {makeCurve,spireCount,type CurveRoof} from './curve.js'
import {smoothCurve} from './curve-smooth.js'

const loops:Record<string,XZ[]>={
  rectangle:[[-5,3],[5,3],[5,-3],[-5,-3]],
  sloped:[[-6,3],[4,3],[5,-1],[1,-4],[-4,-3]],
  oval:Array.from({length:24},(_,i)=>[6*Math.cos(i*Math.PI/12),4*Math.sin(i*Math.PI/12)]),
  elbow:[[-6,4],[5,4],[5,0],[-1,0],[-1,-4],[-6,-4]],
  recess:[[-7,4],[-2,4],[-2,-1],[2,-1],[2,4],[7,4],[7,-5],[-7,-5]],
  double:[[-8,-6],[-4,-6],[-4,-2],[4,-2],[4,-6],[8,-6],[8,6],[4,6],[4,2],[-4,2],[-4,6],[-8,6]],
}
const kinds=['vault','dome','swept','spire'] as const
const measurements=[]
let samples=0,exterior=0,nav=0,refused=0
for(const [name,outline] of Object.entries(loops))for(const kind of kinds){
  let rise=0
  for(const scale of [1,.8]){
    const mirror=scale!==1
    const w=blank(),book=new AssemblyBook(w)
    const points=outline.map(([x,z]):XZ=>[(mirror?-x:x)*scale,z*scale])
    const side=points.findIndex((a,i)=>dist(a,points[(i+1)%points.length])>3.5)
    const assembly=buildAssembly(compileAssembly(book),
      {points,closed:true,origin:mirror?[12,0,-9]:[0,0,0],yaw:mirror?37:0},
      {kind:'wall',roof:false,height:3.2,thickness:.24*scale,
        openings:side<0?[]:[{edge:'p'+side,t:.5,width:1.45,height:2.3}]})
    const spec:CurveRoof={kind,pitch:29,eave:.38*scale,surface:'slate'}
    const r=assembly.recipe
    const ns=makeCurve(r,spec,w.terrain.span)
    const multi=name==='recess'||name==='double'
    const spires=spireCount(ns,r.id)
    if(kind==='spire')assert(multi?spires>=2:spires===1)
    else assert.equal(spires,0)
    if(multi&&kind!=='vault'&&kind!=='spire')assert(ns.some(n=>n.name===(kind==='dome'?'连拱穹面':'多峰弧檐')))
    assert.equal(ns.filter(n=>n.id===r.id+'_roof_base').length,1)
    const complete={...assembly,ops:[...assembly.ops,...ns.map(node=>({op:'insert' as const,node}))]}
    const preview=book.stage(complete,'检查屋面')
    assert.equal(book.session.world.nodes.length,0)
    book.session.approve(preview.id)
    const {world,manifest}=book.save()
    manifest.loose.push(...ns.map(n=>({id:n.id,walkable:false,overhead:true})))
    const reopened=JSON.parse(JSON.stringify({world,manifest}))
    const site=compileAssembly(new AssemblyBook(reopened.world,reopened.manifest))
    assert.equal(spireCount(site.world.nodes,r.id),spires)
    const group=new Group(),pal=new Palette(world,new TextureBank())
    for(const n of ns){
      if(!n.id.startsWith(r.id+'_roof_face'))continue
      assert(n.body.kind==='shape')
      const obj=primitive(n.body,pal)
      obj.rotation.set(0,n.rotation[1]*deg,n.rotation[2]*deg,'YXZ')
      obj.position.fromArray(n.position)
      obj.traverse(m=>m.userData.id=n.id)
      group.add(obj)
    }
    group.updateMatrixWorld(true)
    smoothCurve(group)
    const box=new Box3().setFromObject(group,true),peak=box.max.y-3.46
    if(name==='rectangle'){
      const expected=3.5*scale*Math.tan(spec.pitch*deg)*(kind==='spire'?1.85:1)
      assert(Math.abs(peak-expected)<.0001,'矩形屋面抬升量不符')
    }
    if(!mirror)rise=peak
    assert(peak>0&&Math.abs(peak/scale-rise)<.002,name+' '+kind+' height '+peak+' versus '+rise)
    const pts=worldPoints(r),{left,top,width,depth}=bounds(pts)
    const dir=new Vector3(0,-1,0)
    let count=0
    for(let i=0;i<19;i++)for(let j=0;j<19;j++){
      const q:XZ=[left+width*(i+.47)/19,top+depth*(j+.53)/19]
      const room=inside(q,pts)
      if(!room&&edgeDistance(q,pts)<2.1*(spec.eave+r.parameters.thickness/2)+.1)continue
      const ray=new Raycaster(new Vector3(q[0],80,q[1]),dir)
      const hit=ray.intersectObject(group,true)[0]
      if(!room){
        assert(!hit,name+' '+kind+' extended outside eave at '+q)
        exterior++
        continue
      }
      assert(hit&&hit.point.y>3.45,name+' '+kind+' missing panel at '+q)
      if(count%20===0&&edgeDistance(q,pts)>.55){
        const space=site.ground.walkSpace(q,0,.48)
        assert(Math.abs(space.ceiling-3.188)<.001,'净空不符')
      }
      count++
    }
    assert(count>60)
    samples+=count
    for(const door of assembly.passages){
      assert(throughDoor(site,door,r.parameters.thickness))
      nav++
    }
    let changed=0
    group.traverse(m=>{
      if(!(m instanceof Mesh))return
      const normal=m.geometry.attributes.normal
      for(let i=0;i<normal.count;i++){
        const a=normal.getY(i)
        assert(Number.isFinite(a))
        if(a>.8&&a<.99999)changed++
      }
      m.geometry.dispose()
    })
    if(kind!=='spire')assert(changed>0)
    pal.dispose()
    measurements.push({name,kind,scale,spires,nodes:ns.length,faces:group.children.length,rise:peak,count,changed})
  }
}
console.log(JSON.stringify({accepted:measurements.length,refused,samples,exterior,nav,measurements},null,2))
