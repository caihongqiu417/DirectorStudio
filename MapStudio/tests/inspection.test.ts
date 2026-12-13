import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Box3,BoxGeometry,DoubleSide,Matrix4,Mesh,MeshBasicMaterial,PerspectiveCamera,Raycaster,Vector3} from 'three'
import {blank,compile,propBox,readWorld,separate,Session,type NewNode,type View,type World} from '../sdk/index.js'
import {detailView,localSubjects,needsInspection,previewBounds,type ClearFrame} from '../renderer/inspection.js'
import type {SceneView} from '../renderer/set.js'

const view:View={eye:[0,1,4],target:[0,1,0],fov:47,aspect:1.5}
const wide={width:1280,height:800,top:74,bottom:498}
const narrow={width:332,height:790,top:70,bottom:505}
const shallow={width:840,height:390,top:59,bottom:193}
const box=(x:number,y:number,z:number,w:number,h=w,d=w)=>
  new Box3().setFromCenterAndSize(new Vector3(x,y,z),new Vector3(w,h,d))
const prop:NewNode={id:'p',name:'陈设',body:{kind:'prop',asset:'bowl'}}
const world=(...nodes:NewNode[])=>readWorld({...blank('局部修改',13,'set'),nodes})

// Use real compiled poses and measured static boxes. Only supply the parts
// of SceneView needed by the camera. No textures, DOM or rendering context.
function scene(doc:World){
  const site=compile(doc),boxes=new Map<string,Box3>()
  for(const n of site.objects){
    if(n.body.kind!=='prop')continue
    const ob=propBox(n,site.library.get(n.body.asset)!)!
    const [x,z]=ob.half,[u,v]=ob.center
    const bounds=new Box3(new Vector3(-x,ob.low,-z),new Vector3(x,ob.high,z))
      .applyMatrix4(new Matrix4().makeRotationY(ob.yaw*Math.PI/180).setPosition(u,0,v))
    boxes.set(n.id,bounds)
    if(n.sample!==undefined)boxes.set(n.sourceId,(boxes.get(n.sourceId)??new Box3()).union(bounds))
  }
  return {site,boxes,parts:[],models:[],land:{mesh:new Mesh()}} as unknown as SceneView
}

// Project all eight corners independently of the fitting algorithm, using
// the viewport's actual perspective near/far planes and CSS pixel extents.
function checkProjection(shot:View,bounds:Box3,frame:ClearFrame){
  const {width,height,top,bottom}=frame
  assert.equal(shot.aspect,width/height)
  const camera=new PerspectiveCamera(shot.fov,width/height,.07,3000)
  camera.position.fromArray(shot.eye)
  camera.lookAt(...shot.target)
  camera.updateMatrixWorld()
  const pixels=new Box3()
  for(const x of [bounds.min.x,bounds.max.x])for(const y of [bounds.min.y,bounds.max.y]){
    for(const z of [bounds.min.z,bounds.max.z]){
      const p=new Vector3(x,y,z).project(camera)
      assert.ok(p.z>-1&&p.z<1,'clipped in depth '+p.z)
      const u=(p.x+1)*width/2,v=(1-p.y)*height/2
      assert.ok(u>0&&u<width,'outside canvas X '+u)
      assert.ok(v>top&&v<bottom,'under controls Y '+v+' clear '+top+'–'+bottom)
      pixels.expandByPoint(new Vector3(u,v,0))
    }
  }
  return pixels
}

test('new, removed, hidden and recoloured props are local, metadata and global edits are not',()=>{
  const a=scene(world(prop)),empty=scene(world())
  assert.deepEqual(localSubjects(empty,a,['p']),['p'])
  assert.deepEqual(localSubjects(a,empty,['p']),['p'])
  assert.deepEqual(localSubjects(a,scene(world({...prop,visible:false})),['p']),['p'])
  assert.deepEqual(localSubjects(a,scene(world({...prop,tint:'#224488'})),['p']),['p'])
  const label=scene(world({...prop,name:'新名字',locked:true,group:'分组',note:'备注'}))
  assert.deepEqual(localSubjects(a,label,['p','absent']),[])
  for(const body of [{kind:'path',points:[[-10,0],[10,0]]},{kind:'light'},
    {kind:'patch',area:[[0,0],[4,0],[1,3]]}] as NewNode['body'][]){
    const b=scene(world(prop,{id:'g',name:'范围',body}))
    b.boxes.set('g',box(0,0,0,20))
    assert.deepEqual(localSubjects(empty,b,['p','g']),[])
  }
})

test('extracting an outer scatter instance follows the independent object even when the source shrinks',()=>{
  const s=new Session(world({id:'field',name:'散布',body:{kind:'scatter',assets:['books'],
    area:[[-12,-9],[12,-9],[12,9],[-12,9]],spacing:2,density:24}}))
  const a=scene(s.world)
  const edge=a.site.objects.toSorted((i,j)=>a.boxes.get(i.id)!.min.x-a.boxes.get(j.id)!.min.x)[0]
  const {ops,promoted}=separate(a.site,[edge.id])
  const p=s.propose(ops),b=scene(p.world),id=promoted.get(edge.id)!.id
  assert.ok(b.boxes.get('field')!.min.x>a.boxes.get('field')!.min.x)
  const ids=[...p.diff.modified,...p.diff.added]
  assert.deepEqual(localSubjects(a,b,ids),[id])
  assert.deepEqual(localSubjects(b,a,ids.toReversed()),[id])
  assert.deepEqual(previewBounds([a,b],[id]),a.boxes.get(edge.id))
  assert.deepEqual(localSubjects(a,b,['field']),[])
})

test('inspect distant, off-screen or panel-covered objects without moving a readable or inside view',()=>{
  for(const subject of [box(0,1,-38,.24),box(9,1,0,.6),box(0,-.1,0,.6),box(0,1,7,1)])
    assert.ok(needsInspection(subject,view,wide))
  for(const subject of [box(0,1,0,.6),box(0,1,4,.8),new Box3()])
    assert.ok(!needsInspection(subject,view,wide))
  const tiny=box(0,1,0,.03)
  assert.equal(needsInspection(tiny,{...view,ortho:60},wide),false)
  assert.equal(needsInspection(tiny,view,{...wide,bottom:wide.top}),false)
})

test('small, wide and tall subjects remain legible between toolbar and review controls',()=>{
  const a=scene(world(prop))
  for(const frame of [wide,narrow,shallow])for(const fov of [18,47,90]){
    for(const dimensions of [[.09,.045,.08],[8,.09,.12],[.16,8,.12]]){
      const [w,h,d]=dimensions,bounds=box(37,7,-28,w,h,d)
      a.boxes.set('p',bounds)
      const shot=detailView([a],['p'],{...view,fov},frame)
      assert.ok(shot)
      const extent=checkProjection(shot,bounds,frame).getSize(new Vector3())
      assert.ok(Math.max(extent.x,extent.y)>.2*Math.min(frame.width,frame.bottom-frame.top))
      assert.equal(needsInspection(bounds,shot,frame),false)
    }
  }
})

test('the same shot fits old and new positions after changing angle to clear a real wall',()=>{
  const a=scene(world(prop)),b=scene(world({...prop,position:[.29,0,0]}))
  const ids=['p'],bounds=previewBounds([a,b],ids),centre=bounds.getCenter(new Vector3())
  const plain=detailView([a,b],ids,view,wide)!
  const wall=new Mesh(new BoxGeometry(.8,1.7,.06),new MeshBasicMaterial({side:DoubleSide}))
  wall.position.copy(centre).add(new Vector3(0,0,.49))
  wall.updateMatrixWorld()
  a.parts.push({node:{...a.site.byId.get('p')!,id:'wall'},root:wall})
  a.boxes.set('wall',new Box3().setFromObject(wall))
  const blocked=(shot:View)=>{
    const eye=new Vector3(...shot.eye),d=centre.clone().sub(eye)
    return new Raycaster(eye,d.clone().normalize(),0,d.length()).intersectObject(wall).length>0
  }
  assert.ok(blocked(plain))
  const shot=detailView([a,b],ids,view,wide)!
  assert.ok(!blocked(shot))
  assert.deepEqual(shot,detailView([b,a],ids,view,wide))
  for(const s of [a,b])checkProjection(shot,s.boxes.get('p')!,wide)
})

test('the local left-to-right order survives rotation and translation of a shared desk',()=>{
  const ids=['L','C','R']
  for(const yaw of [0,90,127,180,260]){
    const desk:NewNode={id:'desk',name:'桌',body:{kind:'prop',asset:'desk'},position:[12,0,-7],rotation:[0,yaw,0]}
    const items=ids.map((id,i):NewNode=>({...prop,id,rest:'desk',snap:'absolute',position:[(i-1)*.6,.78,0]}))
    const a=scene(world(desk)),b=scene(world(desk,...items))
    for(const frame of [wide,narrow]){
      const shot=detailView([a,b],ids,view,frame)!
      const screen=ids.map(id=>checkProjection(shot,b.boxes.get(id)!,frame).getCenter(new Vector3()).x)
      assert.ok(screen[0]<screen[1]&&screen[1]<screen[2],yaw+'° '+screen)
    }
  }
})

test('near clip for miniatures, and safe fallback for missing, invalid or map-wide bounds',()=>{
  const a=scene(world(prop)),tiny=box(-7,.01,3,.005)
  a.boxes.set('p',tiny)
  checkProjection(detailView([a],['p'],view,wide)!,tiny,wide)
  assert.equal(detailView([a],['absent'],view,wide),undefined)
  assert.equal(detailView([a],['p'],view,{...wide,width:0}),undefined)
  a.boxes.set('p',box(0,0,0,4000,2,100))
  assert.equal(detailView([a],['p'],view,wide),undefined)
})
