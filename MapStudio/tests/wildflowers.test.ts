import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import * as T from 'three'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
import {library,type Wildflower} from '../sdk/library.js'
import {bindFlowerPicking,flowerDepth,flowerWind,wildflower} from '../renderer/wildflowers.js'

const styles:Wildflower['form'][]=['cup','daisy','spike','plume']
const first=(form:Wildflower['form'],k=0,h=1,pigment='#ff4433')=>
  wildflower({form,pigment},k,h,{value:0},1)[0]

test('each flower variant has a grounded indexed surface in metres and a bounded wind envelope',t=>{
  const axis=new T.Vector3(),a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3()
  const maximumLean=.32*Math.hypot(.277,.042)
  let vertices=0,triangles=0,worst=0
  for(const form of styles)for(let k=0;k<24;k++)for(const h of [.62,1.3]){
    const {geometry:g,material:m}=first(form,k,h)
    const {position:p,normal:n,color}=g.attributes
    assert.ok(g.index&&g.boundingSphere&&g.boundingBox)
    assert.equal(g.boundingBox.min.y,0)
    assert.ok(Math.abs(g.boundingBox.max.y-h)<1e-6)
    assert.equal(m.transparent,false)
    assert.equal(m.side,T.DoubleSide)
    assert.equal(m.map,null)
    assert.ok(m.vertexColors&&p.count===n.count&&n.count===color.count)
    assert.ok(g.index.count>=600&&g.index.count<=1800)
    const seen=new Set<number>()
    for(let i=0;i<g.index.count;i+=3){
      const v=[0,1,2].map(j=>g.index!.getX(i+j))
      for(const j of v)seen.add(j)
      a.fromBufferAttribute(p,v[0]);b.fromBufferAttribute(p,v[1]);c.fromBufferAttribute(p,v[2])
      assert.ok(b.sub(a).cross(c.sub(a)).length()>h*h*1e-9,'degenerate triangle')
    }
    assert.equal(seen.size,p.count)
    let hasPivot=false
    for(let i=0;i<p.count;i++){
      a.fromBufferAttribute(p,i)
      const r=Math.hypot(a.x,a.z),moved=r+a.y*maximumLean
      assert.ok(a.y>=0&&r<=.360001*h&&moved<=.45*h)
      assert.ok(g.boundingSphere.containsPoint(a))
      worst=Math.max(worst,moved/h)
      if(a.y===0&&r===0)hasPivot=true
      assert.ok(Math.abs(axis.fromBufferAttribute(n,i).length()-1)<1e-5,'unstable normal')
      assert.ok(axis.fromBufferAttribute(color,i).toArray().every(v=>v>=0&&v<=1))
    }
    assert.ok(hasPivot)
    triangles+=g.index.count/3;vertices+=p.count
    g.dispose();m.dispose()
  }
  t.diagnostic(JSON.stringify({variants:24,heights:[.62,1.3],vertices,triangles,worst}))
})

test('changing pigment, wind or clock preserves the geometry of a given variant',()=>{
  for(const form of styles){
    const p=first(form),clock={value:41}
    const [q]=wildflower({form,pigment:'#364ffe'},0,1,clock,.5)
    const r=first(form,1)
    assert.deepEqual(q.geometry.attributes.position.array,p.geometry.attributes.position.array)
    assert.deepEqual(q.geometry.attributes.normal.array,p.geometry.attributes.normal.array)
    assert.deepEqual(q.geometry.index!.array,p.geometry.index!.array)
    assert.notDeepEqual(q.geometry.attributes.color.array,p.geometry.attributes.color.array)
    assert.notDeepEqual(r.geometry.attributes.position.array,p.geometry.attributes.position.array)
    const shader={uniforms:{},vertexShader:T.ShaderLib.standard.vertexShader,
      fragmentShader:T.ShaderLib.standard.fragmentShader} as T.WebGLProgramParametersWithUniforms
    q.material.onBeforeCompile(shader,{} as T.WebGLRenderer)
    assert.equal(shader.uniforms.flowerTime,clock)
    assert.equal(shader.uniforms.flowerStrength.value,.5)
    assert.ok(shader.vertexShader.includes(flowerWind)&&shader.vertexShader.includes('bendFlower(position'))
    assert.ok(shader.fragmentShader.includes('shadeFlower('))
    const depth=flowerDepth(clock,.5)
    const shadow={uniforms:{},vertexShader:T.ShaderLib.depth.vertexShader,
      fragmentShader:T.ShaderLib.depth.fragmentShader} as T.WebGLProgramParametersWithUniforms
    depth.onBeforeCompile(shadow,{} as T.WebGLRenderer)
    assert.equal(shadow.uniforms.flowerTime,clock)
    assert.deepEqual(shadow.uniforms.flowerStrength,shader.uniforms.flowerStrength)
    assert.ok(shadow.vertexShader.includes(flowerWind)&&shadow.vertexShader.includes('bendFlower(position'))
    for(const code of [shader.vertexShader,shadow.vertexShader]){
      assert.doesNotMatch(code,/\S[ \t]*#(?:define|include)\b/)
    }
    assert.equal(depth.depthPacking,T.RGBADepthPacking)
    depth.dispose()
    for(const {geometry,material} of [p,q,r]){geometry.dispose();material.dispose()}
  }
})

// Exercise the actual GLB writer. There are no images, only the FileReader
// handoff between its internal buffer and the binary container needs a shim.
test('the single opaque GLB primitive retains positions, normals, colour and index count',async t=>{
  const previous=Object.getOwnPropertyDescriptor(globalThis,'FileReader')
  class Reader{
    result?:ArrayBuffer
    onloadend?:()=>void
    async readAsArrayBuffer(blob:Blob){this.result=await blob.arrayBuffer();this.onloadend?.()}
  }
  Object.defineProperty(globalThis,'FileReader',{configurable:true,value:Reader})
  const rows=[]
  try{
    for(const item of library){
      if(!item.wildflower)continue
      const parts=wildflower(item.wildflower,1,item.height,{value:0},.32)
      assert.equal(parts.length,1)
      const [{geometry,material}]=parts
      const scene=new T.Scene()
      scene.add(new T.Mesh(geometry,material))
      const result=await new GLTFExporter().parseAsync(scene,{binary:true})
      assert.ok(result instanceof ArrayBuffer)
      const bytes=Buffer.from(result)
      const doc=JSON.parse(bytes.toString('utf8',20,20+bytes.readUInt32LE(12)))
      assert.equal(doc.meshes.length,1);assert.equal(doc.meshes[0].primitives.length,1)
      const prim=doc.meshes[0].primitives[0]
      assert.deepEqual(Object.keys(prim.attributes).sort(),['COLOR_0','NORMAL','POSITION'])
      assert.equal(doc.accessors[prim.indices].count,geometry.index!.count)
      assert.equal(doc.materials.length,1)
      assert.equal(doc.materials[0].alphaMode??'OPAQUE','OPAQUE')
      assert.ok(doc.materials[0].doubleSided)
      assert.equal(doc.images,undefined)
      rows.push({id:item.id,form:item.wildflower.form,triangles:geometry.index!.count/3,
        vertices:geometry.attributes.position.count,bytes:bytes.length})
      geometry.dispose();material.dispose()
    }
    assert.equal(new Set(rows.map(r=>r.form)).size,styles.length)
    t.diagnostic(JSON.stringify(rows))
  }finally{
    if(previous)Object.defineProperty(globalThis,'FileReader',previous)
    else Reflect.deleteProperty(globalThis,'FileReader')
  }
})

// A coverage diagnostic, not an image-quality score: rasterise the frontmost
// solid triangle on a unit-height orthographic grid. Probe low views, oblique
// map views and directly overhead, including the opposite viewing direction.
function visible(g:T.BufferGeometry,control:T.BufferGeometry,h:number,yaw:number,angle:number){
  const right=new T.Vector3(Math.cos(yaw),0,-Math.sin(yaw))
  const eye=new T.Vector3(Math.sin(yaw)*Math.cos(angle),Math.sin(angle),Math.cos(yaw)*Math.cos(angle))
  const up=eye.clone().cross(right)
  const {position:p,color}=g.attributes
  const size=192,k=size/(1.4*h)
  const depth=new Float32Array(size*size).fill(-Infinity),mask=new Uint8Array(size*size)
  const points=Array.from({length:p.count},(_,i)=>{
    const a=new T.Vector3().fromBufferAttribute(p,i)
    a.y-=h*.5
    // Isolate the pigment-bearing organs by changing only their pigment.
    // This avoids treating a golden grass stem as a flower.
    const other=control.attributes.color
    const flower=color.getX(i)!==other.getX(i)||color.getY(i)!==other.getY(i)||color.getZ(i)!==other.getZ(i)
    return {x:a.dot(right)*k+size/2,y:a.dot(up)*k+size/2,z:a.dot(eye),flower}
  })
  for(let i=0;i<g.index!.count;i+=3){
    const [a,b,c]=[0,1,2].map(offset=>points[g.index!.getX(i+offset)])
    const bx=b.x-a.x,by=b.y-a.y,cx=c.x-a.x,cy=c.y-a.y
    const area=bx*cy-by*cx
    if(Math.abs(area)<1e-8)continue
    const hi=Math.max(a.x,b.x,c.x),top=Math.max(a.y,b.y,c.y)
    for(let y=Math.ceil(Math.min(a.y,b.y,c.y));y<=top;y++)for(let x=Math.ceil(Math.min(a.x,b.x,c.x));x<=hi;x++){
      const u=((x-a.x)*cy-(y-a.y)*cx)/area,v=((y-a.y)*bx-(x-a.x)*by)/area
      if(u<0||v<0||u+v>1)continue
      const z=a.z+u*(b.z-a.z)+v*(c.z-a.z),slot=y*size+x
      if(depth[slot]>=z)continue
      depth[slot]=z;mask[slot]=a.flower||b.flower||c.flower?1:0
    }
  }
  return mask.reduce((sum,v)=>sum+v,0)/(k*h)**2
}
test('flower heads remain visible in projection from low and overhead views',t=>{
  const results=[]
  for(const item of library){
    if(!item.wildflower)continue
    const views=[5,55,90].map(angle=>{
      const cover:number[]=[]
      for(const v of [0,1,2]){
        const {geometry,material}=wildflower(item.wildflower!,v,item.height,{value:0},0)[0]
        const control=first(item.wildflower!.form,v,item.height,item.wildflower!.pigment==='#000000'?'#ffffff':'#000000')
        for(let i=0;i<8;i++)cover.push(visible(geometry,control.geometry,item.height,i*Math.PI/4,angle*Math.PI/180))
        control.geometry.dispose();control.material.dispose()
        geometry.dispose();material.dispose()
      }
      const min=Math.min(...cover)
      assert.ok(min>.004,'insufficient upper silhouette '+item.id+' '+angle+' '+min)
      return {angle,min,mean:cover.reduce((a,b)=>a+b)/cover.length}
    })
    results.push({id:item.id,views})
  }
  t.diagnostic(JSON.stringify(results))
})

test('CPU picking matches a wind-deformed triangle mesh, ID and world normal',t=>{
  let rays=0,peakDistance=0,peakNormal=0,changed=0
  for(const form of styles){
    const clock={value:0},wind=.94
    const [{geometry:g,material:m}]=wildflower({form,pigment:'#ee609a'},2,.86,clock,wind)
    const instances=new T.InstancedMesh(g,m,2)
    instances.rotation.y=-.43;instances.position.set(1.3,.19,-.66)
    instances.updateMatrixWorld(true)
    for(let i=0;i<2;i++){
      instances.setMatrixAt(i,new T.Matrix4().compose(new T.Vector3(3*i,0,0),
        new T.Quaternion().setFromEuler(new T.Euler(.08*i,2.1*i,.03,'YXZ')),new T.Vector3(.89,1.14,1.17)))
    }
    const snapshot=instances.instanceMatrix.array.slice()
    bindFlowerPicking(instances,clock,wind)
    for(const time of [1.17,3.25,15.27])for(let i=0;i<2;i++){
      clock.value=time
      const model=new T.Matrix4();instances.getMatrixAt(i,model)
      model.premultiply(instances.matrixWorld)
      const root=new T.Vector3().setFromMatrixPosition(model)
      const mixed=Math.sin(2.9*root.x-1.6*root.z+time*3.7)
      const coarse=Math.sin(.52*root.x+.37*root.z+time*1.55)
      const wave=new T.Vector3(.14+.094*coarse+.043*mixed,0,.042*mixed).multiplyScalar(.32*wind)
      const u=wave.dot(new T.Vector3(1,0,0).transformDirection(model))
      const v=wave.dot(new T.Vector3(0,0,1).transformDirection(model))
      // Independent reference: bake local offsets per vertex, convert to world
      // space, then use an ordinary non-instanced raycast on the changed mesh.
      const baked=g.clone(),p=baked.attributes.position
      const q=new T.Vector3()
      for(let j=0;j<p.count;j++){
        q.fromBufferAttribute(p,j)
        q.addScaledVector(new T.Vector3(u,-.5*(u*u+v*v),v),q.y).applyMatrix4(model)
        p.setXYZ(j,q.x,q.y,q.z)
      }
      baked.computeBoundingBox();baked.computeBoundingSphere()
      const reference=new T.Mesh(baked,m)
      const normal=new T.Matrix3().getNormalMatrix(model)
      for(const fraction of [.21,.42,.65,.86]){
        const k=3*Math.floor(fraction*baked.index!.count/3)
        const [a,b,c]=[0,1,2].map(offset=>new T.Vector3().fromBufferAttribute(p,baked.index!.getX(k+offset)))
        const target=a.clone().add(b).add(c).divideScalar(3)
        const direction=b.clone().sub(a).cross(c.clone().sub(a)).normalize().negate()
        const cast=new T.Raycaster(target.clone().addScaledVector(direction,-.45),direction,0,.6)
        const [hit]=cast.intersectObject(instances)
        const [oracle]=cast.intersectObject(reference)
        assert.ok(hit?.face&&oracle?.face)
        assert.equal(hit.instanceId,i);assert.equal(hit.object,instances)
        const error=hit.point.distanceTo(oracle.point)
        const deviation=hit.face.normal.clone().applyNormalMatrix(normal).angleTo(oracle.face.normal)
        assert.ok(error<.00002&&deviation<.001,'moving hit offset '+error+' normal '+deviation)
        peakDistance=Math.max(peakDistance,error)
        peakNormal=Math.max(peakNormal,deviation)
        const stale:T.Intersection[]=[]
        T.InstancedMesh.prototype.raycast.call(instances,cast,stale)
        if(!stale.some(h=>h.point.distanceTo(hit.point)<.00001))changed++
        rays++
      }
      baked.dispose()
    }
    assert.deepEqual(instances.instanceMatrix.array,snapshot)
    instances.dispose();m.dispose();g.dispose()
  }
  assert.ok(changed>rays*.7)
  t.diagnostic(JSON.stringify({rays,changed,peakDistance,peakNormal}))
})
