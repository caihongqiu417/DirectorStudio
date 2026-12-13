import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import * as T from 'three'
import samples from './samples.json'
import {compileBrush,createBrushView,type BrushInput} from './index'
for(const [n,input] of samples.entries())for(const quality of ['low','medium','high'] as const)test('轮廓 '+n+' / '+quality,()=>{
 const r=compileBrush({...input,quality} as BrushInput),scene=new T.Scene(),view=createBrushView(scene)
 const mesh=scene.children[0].children[1] as T.InstancedMesh
 let peak=0
 function snapshot(f:number){
  const {particles}=view.sample(r,f/30,{origin:{x:1,y:2,z:-.5},yaw:.7})
  peak=Math.max(peak,particles)
  const hash=createHash('sha256')
  const body=scene.children[0].children[0] as T.Mesh<T.BufferGeometry,T.MeshBasicMaterial>
  hash.update(String(body.material.color.getHex())+body.visible)
  for(const [a,k] of [[mesh.instanceMatrix,16],[mesh.instanceColor,3]] as const)if(particles)hash.update(Buffer.from(a!.array.buffer,0,particles*k*4))
  return hash.digest('hex')
 }
 const refs=Array.from({length:127},(_,f)=>snapshot(f))
 for(let repeat=0;repeat<10;repeat++)for(let i=0;i<127;i++){const f=(i*47+repeat*13)%127;assert.equal(snapshot(f),refs[f])}
 assert(peak>0);assert.equal(snapshot(126),snapshot(-1));view.dispose();assert.equal(scene.children.length,0)
 console.log({n,quality,peak})
})
