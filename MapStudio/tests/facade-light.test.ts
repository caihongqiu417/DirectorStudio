import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import * as T from 'three'
import {blank} from '../sdk/index.js'
import {buildingSchema} from '../sdk/model.js'
import {building} from '../renderer/architecture.js'
import {Palette,TextureBank,disposeGeometry} from '../renderer/kit.js'
import {clusterLights,placeEmitter,type Aperture} from '../renderer/facade-light.js'

function measure(glow:number,frame:'timber'|'portal'|'glass'|'arch',seed:string){
  const world=blank()
  world.sky.hour=21
  const pal=new Palette(world,new TextureBank())
  const lights:Aperture[]=[]
  const root=building(buildingSchema.parse({kind:'building',width:13,depth:9,floors:2,frame,glow,detail:.92,entry:'through'}),
    pal,'test',seed,item=>lights.push(item))
  // Material batching is allowed to change. Compare the actual triangle soup.
  const faces:string[]=[]
  root.traverse(mesh=>{
    if(!(mesh instanceof T.Mesh))return
    const {index,attributes:{position}}=mesh.geometry
    for(let i=0;i<index.count;i+=3){
      const tri=[]
      for(let k=0;k<3;k++){
        const at=index.getX(i+k)
        tri.push(position.getX(at),position.getY(at),position.getZ(at))
      }
      faces.push(tri.join(','))
    }
  })
  disposeGeometry(root);pal.dispose()
  return {lights,hash:createHash('sha256').update(faces.sort().join('|')).digest('hex')}
}

test('熄灭和调亮窗光都不移动窗框、入口或后续墙段',()=>{
  for(const frame of ['timber','portal','glass','arch'] as const)for(const id of ['a','b']){
    const off=measure(0,frame,id),on=measure(.85,frame,id)
    assert.equal(off.lights.length,0)
    assert.ok(on.lights.length>0)
    assert.equal(off.hash,on.hash,frame+id)
    assert.equal(measure(.15,frame,id).hash,on.hash)
  }
})

test('局部发光面受非均匀缩放和旋转影响，日间不分配光照表',()=>{
  const aperture:Aperture={center:[0,1,2],normal:[0,0,1],area:.5,intensity:1,color:new T.Color(1,.6,.1)}
  const pose=new T.Matrix4().makeRotationY(Math.PI/2).scale(new T.Vector3(2,3,4)).setPosition(-10,2,7)
  const source=placeEmitter(aperture,pose,1)
  assert.ok(source.center.distanceTo(new T.Vector3(-2,5,7))<1e-8)
  assert.ok(source.normal.distanceTo(new T.Vector3(1,0,0))<1e-8)
  assert.ok(Math.abs(source.energy.r-12)<1e-8)
  assert.equal(clusterLights([placeEmitter(aperture,pose,0)]),undefined)
})

test('同一空间内的不同楼层、背面与远处空地不会串入不相交的光源列表',()=>{
  const source=placeEmitter({center:[0,0,0],normal:[0,0,1],area:1,intensity:1,color:new T.Color(1,.5,.2)},new T.Matrix4(),1)
  const above={...source,center:new T.Vector3(0,24,0)}
  const packed=clusterLights([source,above])!
  const {cell,dims,origin,data}=packed
  function ids(x:number,y:number,z:number){
    const tile=new T.Vector3(x,y,z).sub(origin).divideScalar(cell).floor()
    const k=4*(tile.x+dims.x*(tile.y+dims.y*tile.z))
    return [...data.slice(data[k],data[k]+data[k+1])].map(i=>data[i*4+1])
  }
  assert.deepEqual(ids(0,0,2),[0])
  assert.deepEqual(ids(0,24,2),[24])
  assert.deepEqual(ids(0,0,-6),[])
  // The complete four-metre cluster must miss both light spheres.
  assert.deepEqual(ids(0,12,2),[])
})
