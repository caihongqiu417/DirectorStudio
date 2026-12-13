import test from 'node:test'
import assert from 'node:assert/strict'
import { Journal,readLayers,writeLayers,blend,pigment,side,type Stroke,type Brush } from './layers.js'
import {Chart,faceAt,type Hit} from './receivers.js'
import * as T from 'three'

const dye:Brush={tool:'dye',width:.8,opacity:1,hardness:.5,color:'#2090e0'}
const stroke=():Stroke=>({brush:{...dye},face:{owner:'a',normal:[0,0,1],back:false,
  offset:.05,geometry:'g',scale:[1,1,1]},tiles:[{x:-1,y:2,alpha:new Uint8Array(side*side).fill(191)}]})
test('preview, stale approval, lock, discard, undo, redo, reopen and branching',()=>{
  let locked=false
  const j=new Journal(readLayers('w'),()=>!locked)
  const a=stroke(),first=j.propose(a)
  a.tiles[0].alpha[0]=0
  const second=j.propose(stroke())
  assert.equal(j.head.cursor,0)
  assert.throws(()=>j.resolve(first.id,true))
  locked=true;assert.throws(()=>j.resolve(second.id,true))
  j.resolve(second.id,false)
  assert.equal(j.head.cursor,0)
  locked=false
  j.resolve(j.propose(stroke()).id,true)
  j.resolve(j.history(-1).id,true)
  const ext=writeLayers('w',j.head,new Map([['other.bin',new Uint8Array([42])]]))
  assert.equal(ext.get('other.bin')?.[0],42)
  const reopened=new Journal(readLayers('w',ext),()=>true)
  assert.equal(reopened.head.cursor,0)
  reopened.resolve(reopened.history(1).id,true)
  assert.equal(reopened.head.strokes[0].tiles[0].alpha[0],191)
  reopened.resolve(reopened.history(-1).id,true)
  reopened.resolve(reopened.propose(a).id,true)
  assert.throws(()=>reopened.history(1))
  assert.throws(()=>readLayers('wrong-world',ext))
  ext.delete('surface-play/0-0.a8')
  assert.throws(()=>readLayers('w',ext))
})
test('brush falloff, physical repeat and full erasure leave unpainted texels unchanged',()=>{
  assert.equal(pigment(dye,0,0,0,0),255)
  assert.equal(pigment(dye,.4,0,0,0),0)
  assert.ok(Math.abs(pigment(dye,.3,0,0,0)-128)<=1)
  const trim={...dye,tool:'trim' as const}
  for(let i=0;i<50;i++)
    assert.equal(pigment(trim,.11,i*.02,0,0),pigment(trim,.11,i*.02+.7,0,0))
  const base=new Uint8ClampedArray([0,0,0,0,4,12,33,77]),paint=base.slice()
  assert.ok(blend(paint,base,dye,new Uint8Array([255,0])))
  assert.deepEqual([...paint],[32,144,224,255,4,12,33,77])
  blend(paint,paint,{...dye,tool:'erase'},new Uint8Array([255,0]))
  assert.deepEqual(paint,base)
})
test('same mesh with rotation, nonuniform scale and 5 mm thickness rejects sides and reverse',()=>{
  const mesh=new T.Mesh(new T.BoxGeometry(3,3,.005))
  mesh.scale.set(2,.6,1);mesh.rotation.set(.3,.8,-.4);mesh.position.set(-9,2,7);mesh.updateMatrixWorld()
  const hit:Hit={part:{owner:'wall',mesh,geometry:'g'},point:mesh.localToWorld(new T.Vector3(.1,1,.0025)),
    normal:new T.Vector3(0,0,1).applyQuaternion(mesh.quaternion),back:false}
  const chart=new Chart(faceAt(hit),hit.part,120)
  assert.ok(chart.point(hit)!.distanceTo(new T.Vector2(.2,.6))<1e-6)
  assert.equal(chart.point({...hit,back:true}),undefined)
  assert.equal(chart.point({...hit,normal:hit.normal.clone().negate()}),undefined)
  assert.equal(chart.point({...hit,point:mesh.localToWorld(new T.Vector3(.1,1,-.0025))}),undefined)
  assert.equal(chart.tile(0,0).pos.length,18)
})
