import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import {skyLobe} from '../../renderer/lookdev/sky.js'
import {complete,installLook,filmWithLook} from '../../renderer/lookdev/index.js'
import {Film,type Lighting} from '../../renderer/light.js'
import type {SceneView} from '../../renderer/set.js'

test('HDR lobe uses the sky hemisphere and the equirectangular azimuth convention',()=>{
  const raw=new Float32Array(64*32*4).fill(.1)
  const tex=new T.DataTexture(raw,64,32,T.RGBAFormat,T.FloatType)
  tex.flipY=true
  assert.equal(skyLobe(tex).azimuth,null)
  const paint=(x:number,y:number)=>raw.fill(12,4*(y*64+x),4*(y*64+x)+3)
  paint(32,12)
  paint(6,27)
  assert.ok(Math.abs(skyLobe(tex).azimuth!-(Math.PI/2-Math.PI/64))<1e-6)
  tex.flipY=false
  assert.ok(skyLobe(tex).azimuth!<0)
  tex.dispose()
})

test('only the beauty camera changes and all render state is restored on a failed draw',()=>{
  const film=new Film(),scene=new T.Scene()
  const sun=new T.DirectionalLight(),fill=new T.HemisphereLight()
  const lighting={sun,fill,day:1,dir:new T.Vector3(0,.4,1)} as Lighting
  const src=new T.MeshStandardMaterial()
  src.userData.materialId='surface'
  const root=new T.Group(),mesh=new T.Mesh(new T.BoxGeometry(),src)
  root.add(mesh)
  const active={scene,root,site:{world:{sky:{cloud:.2,wet:.4,sun:1}}}} as unknown as SceneView
  const original=film.render
  const camera=new T.PerspectiveCamera()
  let draws=0,modified=false
  const fake={getDrawingBufferSize:()=>new T.Vector2(16,16),setRenderTarget(){},
    render(){draws++;modified=mesh.material!==src;throw Error('test render interrupted')}} as unknown as T.WebGLRenderer
  const look=installLook({film,active},complete)
  const baseline=[sun.intensity,sun.shadow.radius,fill.intensity,fill.color.getHex(),fill.groundColor.getHex()]
  for(const beauty of [true,false]){
    assert.throws(()=>film.render(fake,scene,camera,lighting,beauty),/test render interrupted/)
    assert.equal(modified,beauty)
    assert.equal(mesh.material,src)
    assert.deepEqual([sun.intensity,sun.shadow.radius,fill.intensity,fill.color.getHex(),fill.groundColor.getHex()],baseline)
  }
  assert.equal(draws,2)
  look.dispose()
  assert.equal(film.render,original)
  film.dispose();src.dispose();mesh.geometry.dispose();sun.dispose()
})
test('shader attaches only to the experiment and retains the output transform',()=>{
  const base=new Film(),next=filmWithLook()
  assert(!base.material.fragmentShader.includes('softPeak'))
  assert(next.material.fragmentShader.includes('surfaceDepth'))
  assert.equal(next.material.fragmentShader.match(/#include <colorspace_fragment>/g)?.length,1)
  base.dispose();next.dispose()
})
